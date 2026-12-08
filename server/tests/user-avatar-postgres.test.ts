import { createHash, randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';

import { Pool } from 'pg';
import { afterAll, describe, expect, it } from 'vitest';

import { PostgresMigrationStore } from '../src/db/index.js';
import { runMigrations } from '../src/db/migrate-runner.js';
import { PostgresSessionRevocationPort } from '../src/modules/auth/admin-ports.js';
import type { SafeUser } from '../src/modules/auth/types.js';
import { PeopleService } from '../src/modules/people/service.js';
import { PostgresPeopleRepository } from '../src/modules/people/repository.js';
import { jpegAvatarBytes, webpAvatarBytes } from './avatar-fixtures.js';

/**
 * PEOPLE-001 slice B PostgreSQL acceptance: the real repository round trip
 * (PUT → GET bytes → idempotent replay → DELETE), the audit trail, role and
 * organization boundaries, and the ON DELETE CASCADE from the user row.
 */

const databaseUrl = process.env.TEST_DATABASE_URL;
const migrationsDirectory = fileURLToPath(new URL('../src/db/migrations', import.meta.url));
const adminPool = databaseUrl ? new Pool({ connectionString: databaseUrl }) : null;

afterAll(async () => {
  await adminPool?.end();
});

async function withIsolatedDatabase(run: (pool: Pool, store: PostgresMigrationStore) => Promise<void>) {
  const schema = `user_avatar_${randomUUID().replaceAll('-', '')}`;
  await adminPool!.query(`CREATE SCHEMA ${schema}`);
  const pool = new Pool({
    connectionString: databaseUrl,
    options: `-c search_path=${schema},public`,
  });
  const store = new PostgresMigrationStore(pool);

  try {
    await run(pool, store);
  } finally {
    await pool.end();
    await adminPool!.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
  }
}

async function createOrganization(pool: Pool, name: string) {
  return (await pool.query<{ id: string }>(
    'INSERT INTO organizations (name) VALUES ($1) RETURNING id', [name],
  )).rows[0]!.id;
}

async function createUser(
  pool: Pool,
  organizationId: string,
  role: SafeUser['role'],
): Promise<SafeUser> {
  const row = (await pool.query<SafeUser>(
    `INSERT INTO users (
       organization_id, name, email, password_hash, role, is_active
     ) VALUES ($1, $2, $3, 'u3-test-hash', $4, TRUE)
     RETURNING id, organization_id AS "organizationId", name, email, role,
       must_change_password AS "mustChangePassword", is_active AS "isActive", version`,
    [organizationId, `${role}-${randomUUID()}`, `${randomUUID()}@avatar.test`, role],
  )).rows[0]!;
  if (role === 'STAFF') {
    await pool.query(
      `INSERT INTO staff_profiles (organization_id, user_id, title)
       VALUES ($1, $2, 'Avatar test staff')`,
      [organizationId, row.id],
    );
  }
  return row;
}

async function createService(pool: Pool) {
  const repository = new PostgresPeopleRepository(
    pool,
    { validateNewPassword() {}, hashPassword: async () => 'unused' },
    new PostgresSessionRevocationPort(),
  );
  return new PeopleService(
    repository,
    { validateNewPassword() {}, hashPassword: async () => 'unused' },
    {} as never,
    () => new Date('2026-12-08T10:00:00.000Z'),
  );
}

const sha = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');

describe.skipIf(!databaseUrl)('User avatar PostgreSQL acceptance', () => {
  it('round trips the photo, audits metadata only, and is idempotent on replay', async () => {
    await withIsolatedDatabase(async (pool, store) => {
      await runMigrations({ migrationsDirectory, store, logger: { info() {}, error() {} } });
      const organizationId = await createOrganization(pool, 'Avatar organization');
      const otherOrganizationId = await createOrganization(pool, 'Avatar other organization');
      const admin = await createUser(pool, organizationId, 'ADMIN');
      const manager = await createUser(pool, organizationId, 'MANAGER');
      const staff = await createUser(pool, organizationId, 'STAFF');
      const foreignAdmin = await createUser(pool, otherOrganizationId, 'ADMIN');
      const service = await createService(pool);

      const webp = webpAvatarBytes();
      const first = await service.putUserAvatar(staff, staff.id, { contentType: 'image/webp', bytes: webp });
      expect(first).toEqual({ avatarVersion: sha(webp) });

      const stored = (await pool.query<{
        content_type: string; byte_size: number; sha256: string; octets: number;
      }>(
        `SELECT content_type, byte_size, sha256, octet_length(image) AS octets
           FROM user_avatars WHERE organization_id = $1 AND user_id = $2`,
        [organizationId, staff.id],
      )).rows;
      expect(stored).toEqual([{
        content_type: 'image/webp', byte_size: webp.length, sha256: sha(webp), octets: webp.length,
      }]);

      // Any authenticated user of the organization reads the exact bytes.
      const read = await service.getUserAvatar(admin, staff.id);
      expect(read.contentType).toBe('image/webp');
      expect(read.sha256).toBe(first.avatarVersion);
      expect(Buffer.compare(read.image, webp)).toBe(0);
      await expect(service.getUserAvatar(manager, staff.id)).resolves.toMatchObject({ sha256: first.avatarVersion });

      // Same bytes → same state, no second audit row.
      await expect(service.putUserAvatar(staff, staff.id, { contentType: 'image/webp', bytes: webp }))
        .resolves.toEqual(first);
      expect((await pool.query(
        `SELECT COUNT(*)::int AS count FROM audit_events
          WHERE organization_id = $1 AND event_type = 'USER_AVATAR_SET'`,
        [organizationId],
      )).rows).toEqual([{ count: 1 }]);

      // A different photo replaces the row and audits the previous metadata.
      const jpeg = jpegAvatarBytes(1);
      const second = await service.putUserAvatar(staff, staff.id, { contentType: 'image/jpeg', bytes: jpeg });
      expect(second.avatarVersion).toBe(sha(jpeg));
      const auditRows = (await pool.query<{
        old_value: Record<string, unknown> | null; new_value: Record<string, unknown> | null;
      }>(
        `SELECT old_value, new_value FROM audit_events
          WHERE organization_id = $1 AND event_type = 'USER_AVATAR_SET'
          ORDER BY created_at, id`,
        [organizationId],
      )).rows;
      expect(auditRows).toHaveLength(2);
      expect(auditRows[0]).toEqual({
        old_value: null,
        new_value: { sha256: sha(webp), contentType: 'image/webp', byteSize: webp.length },
      });
      expect(auditRows[1]).toEqual({
        old_value: { sha256: sha(webp), contentType: 'image/webp', byteSize: webp.length },
        new_value: { sha256: sha(jpeg), contentType: 'image/jpeg', byteSize: jpeg.length },
      });
      for (const row of auditRows) {
        expect(Object.keys(row.new_value!).sort()).toEqual(['byteSize', 'contentType', 'sha256']);
        if (row.old_value !== null) {
          expect(Object.keys(row.old_value).sort()).toEqual(['byteSize', 'contentType', 'sha256']);
        }
      }
      await expect(service.getUserAvatar(admin, staff.id)).resolves.toMatchObject({
        contentType: 'image/jpeg', sha256: sha(jpeg),
      });
      expect(Buffer.compare((await service.getUserAvatar(admin, staff.id)).image, jpeg)).toBe(0);

      // Only self may upload; the Admin cannot upload for someone else.
      await expect(service.putUserAvatar(admin, staff.id, { contentType: 'image/webp', bytes: webp }))
        .rejects.toMatchObject({ code: 'FORBIDDEN', statusCode: 403 });
      // Manager and Staff cannot remove another user's photo.
      await expect(service.deleteUserAvatar(manager, staff.id)).rejects.toMatchObject({ code: 'FORBIDDEN' });
      await expect(service.deleteUserAvatar(staff, admin.id)).rejects.toMatchObject({ code: 'FORBIDDEN' });

      // Cross-organization targets are concealed as not found.
      await expect(service.deleteUserAvatar(foreignAdmin, staff.id)).rejects.toMatchObject({ code: 'USER_NOT_FOUND' });
      await expect(service.getUserAvatar(foreignAdmin, staff.id)).rejects.toMatchObject({ code: 'AVATAR_NOT_FOUND' });
      expect((await pool.query(
        'SELECT COUNT(*)::int AS count FROM user_avatars WHERE user_id = $1', [staff.id],
      )).rows).toEqual([{ count: 1 }]);

      // ADMIN removal of another user's photo in the same organization.
      await expect(service.deleteUserAvatar(admin, staff.id)).resolves.toBeUndefined();
      expect((await pool.query(
        'SELECT COUNT(*)::int AS count FROM user_avatars WHERE user_id = $1', [staff.id],
      )).rows).toEqual([{ count: 0 }]);
      await expect(service.getUserAvatar(admin, staff.id)).rejects.toMatchObject({ code: 'AVATAR_NOT_FOUND' });
      await expect(service.getUserAvatar(admin, manager.id)).rejects.toMatchObject({ code: 'AVATAR_NOT_FOUND' });

      // Deleting a missing photo is a no-op with no audit row.
      await expect(service.deleteUserAvatar(admin, staff.id)).resolves.toBeUndefined();
      const removed = (await pool.query<{ old_value: Record<string, unknown> | null }>(
        `SELECT old_value FROM audit_events
          WHERE organization_id = $1 AND event_type = 'USER_AVATAR_REMOVED'`,
        [organizationId],
      )).rows;
      expect(removed).toEqual([{
        old_value: { sha256: sha(jpeg), contentType: 'image/jpeg', byteSize: jpeg.length },
      }]);
      expect((await pool.query(
        `SELECT COUNT(*)::int AS count FROM audit_events
          WHERE organization_id = $1 AND event_type = 'USER_AVATAR_REMOVED'`,
        [organizationId],
      )).rows).toEqual([{ count: 1 }]);
    });
  });

  it('keeps a self-uploading user permanently deletable and removes the photo with the row (D5)', async () => {
    await withIsolatedDatabase(async (pool, store) => {
      await runMigrations({ migrationsDirectory, store, logger: { info() {}, error() {} } });
      const organizationId = await createOrganization(pool, 'Avatar cascade organization');
      const admin = await createUser(pool, organizationId, 'ADMIN');
      const disposable = await createUser(pool, organizationId, 'STAFF');
      const service = await createService(pool);
      const bytes = webpAvatarBytes();

      // The user's own upload writes USER_AVATAR_SET with themselves as actor;
      // PEOPLE-001 D5 says that is not business history.
      await service.putUserAvatar(disposable, disposable.id, { contentType: 'image/webp', bytes });
      await expect(service.getUser(admin, disposable.id)).resolves.toMatchObject({
        canPermanentlyDelete: true, permanentDeleteBlockers: [],
      });

      await service.deleteUser(admin, disposable.id, disposable.version);

      expect((await pool.query('SELECT id FROM users WHERE id = $1', [disposable.id])).rows).toEqual([]);
      expect((await pool.query(
        'SELECT user_id FROM user_avatars WHERE organization_id = $1', [organizationId],
      )).rows).toEqual([]);
      // The avatar audit row is kept and detached from the deleted actor.
      expect((await pool.query(
        `SELECT actor_user_id, actor_user_id_snapshot FROM audit_events
          WHERE organization_id = $1 AND event_type = 'USER_AVATAR_SET'`,
        [organizationId],
      )).rows).toEqual([{ actor_user_id: null, actor_user_id_snapshot: disposable.id }]);
    });
  });
});
