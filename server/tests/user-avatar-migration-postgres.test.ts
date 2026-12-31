import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';

import { Pool } from 'pg';
import { describe, expect, it } from 'vitest';

import { PostgresMigrationStore } from '../src/db/index.js';
import { loadMigrationCatalog } from '../src/db/migration-catalog.js';
import { runMigrations } from '../src/db/migrate-runner.js';

/**
 * PEOPLE-001 slice B migration 081 acceptance.
 *
 * Contract sources:
 * - DECISIONS.md "PEOPLE-001 — User profile photos (narrow upload exception)"
 * - docs/features/staff-avatar.md §4 "Storage — migration 081_user_avatars"
 */

const databaseUrl = process.env.TEST_DATABASE_URL;
const migrationsDirectory = fileURLToPath(new URL('../src/db/migrations', import.meta.url));
const MIGRATION_080 = '080_demo_data_retirement';
const MIGRATION_081 = '081_user_avatars';
const MIGRATION_082 = '082_past_meeting_recovery';
const MIGRATION_083 = '083_outcome_review';
const MIGRATION_084 = '084_outcome_review_continuity';
const MIGRATION_085 = '085_outcome_withdrawal_review';
const MIGRATION_086 = '086_outcome_followup_withdrawal';
const MIGRATION_087 = '087_eng_meeting_history';
const MIGRATION_088 = '088_eng_declaration_guard';
const MIGRATION_089 = '089_callback_source_evidence';
const MIGRATION_090 = '090_eng_visit_ledger';

async function withSchema(
  run: (pool: Pool, schema: string) => Promise<void>,
): Promise<void> {
  const admin = new Pool({ connectionString: databaseUrl });
  const schema = `avatar_m081_${randomUUID().replaceAll('-', '')}`;
  const pool = new Pool({
    connectionString: databaseUrl,
    options: `-c search_path=${schema},public`,
  });
  try {
    await admin.query(`CREATE SCHEMA ${schema}`);
    await run(pool, schema);
  } finally {
    await pool.end();
    await admin.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    await admin.end();
  }
}

async function migrateToHead(pool: Pool) {
  return runMigrations({ migrationsDirectory, store: new PostgresMigrationStore(pool) });
}

async function seedUser(pool: Pool): Promise<{ organizationId: string; userId: string }> {
  const organizationId = (await pool.query<{ id: string }>(
    `INSERT INTO organizations (name, timezone) VALUES ('Avatar Klinik', 'Europe/Istanbul') RETURNING id`,
  )).rows[0]!.id;
  const userId = (await pool.query<{ id: string }>(
    `INSERT INTO users (organization_id, name, email, password_hash, role)
     VALUES ($1, 'Avatar Kullanıcı', $2, 'test-hash', 'STAFF') RETURNING id`,
    [organizationId, `${randomUUID()}@test.local`],
  )).rows[0]!.id;
  return { organizationId, userId };
}

function sha256Hex(seed: string): string {
  // The check only constrains the shape; slice B's service writes a real
  // digest. A deterministic 64-character lowercase hex string is enough here.
  return seed.repeat(64).slice(0, 64).toLowerCase();
}

describe.skipIf(!databaseUrl)('PEOPLE-001 migration 081', () => {
  it('follows 080 in the complete catalog and applies once', async () => {
    const catalog = await loadMigrationCatalog(migrationsDirectory);
    expect(catalog.count).toBe(90);
    const versions = catalog.entries
      .filter(entry => entry.number >= 80 && entry.number <= 90)
      .map(entry => entry.version);
    expect(versions).toEqual([
      MIGRATION_080, MIGRATION_081, MIGRATION_082,
      MIGRATION_083, MIGRATION_084, MIGRATION_085,
      MIGRATION_086, MIGRATION_087, MIGRATION_088, MIGRATION_089, MIGRATION_090,
    ]);
    expect(catalog.head?.version).toBe(MIGRATION_090);
    expect(catalog.head?.number).toBe(90);

    await withSchema(async (pool) => {
      const applied = await migrateToHead(pool);
      expect(applied.appliedVersions.at(-1)).toBe(MIGRATION_090);
      expect(await migrateToHead(pool)).toEqual({ appliedVersions: [] });

      const head = await pool.query<{ version: string }>(
        'SELECT version FROM schema_migrations ORDER BY version DESC LIMIT 1',
      );
      expect(head.rows[0]!.version).toBe(MIGRATION_090);
    });
  });

  it('creates user_avatars with the contract columns, checks and cascade', async () => {
    await withSchema(async (pool) => {
      await migrateToHead(pool);

      const columns = (await pool.query<{
        column_name: string;
        data_type: string;
        is_nullable: string;
      }>(
        `SELECT column_name, data_type, is_nullable
           FROM information_schema.columns
          WHERE table_schema = current_schema() AND table_name = 'user_avatars'
          ORDER BY ordinal_position`,
      )).rows;
      expect(columns.map((column) => column.column_name)).toEqual([
        'organization_id',
        'user_id',
        'content_type',
        'image',
        'byte_size',
        'sha256',
        'created_at',
        'updated_at',
      ]);
      expect(columns.map((column) => column.data_type)).toEqual([
        'uuid',
        'uuid',
        'character varying',
        'bytea',
        'integer',
        'character',
        'timestamp with time zone',
        'timestamp with time zone',
      ]);
      expect(columns.every((column) => column.is_nullable === 'NO')).toBe(true);

      const constraints = (await pool.query<{ conname: string; definition: string }>(
        `SELECT conname, pg_get_constraintdef(oid) AS definition
           FROM pg_constraint
          WHERE conrelid = 'user_avatars'::regclass
          ORDER BY conname`,
      )).rows;
      expect(constraints.map((constraint) => constraint.conname)).toEqual([
        'user_avatars_check',
        'user_avatars_content_type_check',
        'user_avatars_organization_id_user_id_fkey',
        'user_avatars_pkey',
        'user_avatars_sha256_check',
      ]);
      const definitions = Object.fromEntries(
        constraints.map((constraint) => [constraint.conname, constraint.definition]),
      );
      expect(definitions.user_avatars_content_type_check).toContain(
        "'image/webp'::character varying",
      );
      expect(definitions.user_avatars_content_type_check).toContain(
        "'image/jpeg'::character varying",
      );
      expect(definitions.user_avatars_check).toContain('octet_length(image)');
      expect(definitions.user_avatars_check).toContain('204800');
      expect(definitions.user_avatars_sha256_check).toContain('^[0-9a-f]{64}$');
      expect(definitions.user_avatars_organization_id_user_id_fkey).toContain(
        'ON DELETE CASCADE',
      );
      expect(definitions.user_avatars_organization_id_user_id_fkey).toContain(
        'FOREIGN KEY (organization_id, user_id) REFERENCES users(organization_id, id)',
      );
    });
  });

  it('enforces content_type, byte_size = octet_length(image) and the sha256 shape', async () => {
    await withSchema(async (pool) => {
      await migrateToHead(pool);
      const { organizationId, userId } = await seedUser(pool);
      const image = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);

      await expect(pool.query(
        `INSERT INTO user_avatars (organization_id, user_id, content_type, image, byte_size, sha256)
         VALUES ($1, $2, 'image/png', $3, $4, $5)`,
        [organizationId, userId, image, image.length, sha256Hex('a')],
      )).rejects.toMatchObject({
        code: '23514',
        constraint: 'user_avatars_content_type_check',
      });

      await expect(pool.query(
        `INSERT INTO user_avatars (organization_id, user_id, content_type, image, byte_size, sha256)
         VALUES ($1, $2, 'image/jpeg', $3, $4, $5)`,
        [organizationId, userId, image, image.length + 1, sha256Hex('b')],
      )).rejects.toMatchObject({
        code: '23514',
        constraint: 'user_avatars_check',
      });

      await expect(pool.query(
        `INSERT INTO user_avatars (organization_id, user_id, content_type, image, byte_size, sha256)
         VALUES ($1, $2, 'image/jpeg', $3, $4, $5)`,
        [organizationId, userId, image, image.length, 'A'.repeat(64)],
      )).rejects.toMatchObject({
        code: '23514',
        constraint: 'user_avatars_sha256_check',
      });

      await expect(pool.query(
        `INSERT INTO user_avatars (organization_id, user_id, content_type, image, byte_size, sha256)
         VALUES ($1, $2, 'image/jpeg', $3, $4, $5)`,
        [organizationId, userId, image, image.length, 'a'.repeat(63)],
      )).rejects.toMatchObject({
        code: '23514',
        constraint: 'user_avatars_sha256_check',
      });

      const inserted = await pool.query<{ byte_size: number; sha256: string }>(
        `INSERT INTO user_avatars (organization_id, user_id, content_type, image, byte_size, sha256)
         VALUES ($1, $2, 'image/jpeg', $3, $4, $5)
         RETURNING byte_size, sha256`,
        [organizationId, userId, image, image.length, sha256Hex('c')],
      );
      expect(inserted.rows[0]!.byte_size).toBe(image.length);
      expect(inserted.rows[0]!.sha256).toBe(sha256Hex('c'));
    });
  });

  it('cascades on user deletion and accepts the new audit event types', async () => {
    await withSchema(async (pool) => {
      await migrateToHead(pool);
      const { organizationId, userId } = await seedUser(pool);
      const actorId = (await pool.query<{ id: string }>(
        `INSERT INTO users (organization_id, name, email, password_hash, role)
         VALUES ($1, 'Avatar Admin', $2, 'test-hash', 'ADMIN') RETURNING id`,
        [organizationId, `${randomUUID()}@test.local`],
      )).rows[0]!.id;
      const image = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);

      await pool.query(
        `INSERT INTO user_avatars (organization_id, user_id, content_type, image, byte_size, sha256)
         VALUES ($1, $2, 'image/webp', $3, $4, $5)`,
        [organizationId, userId, image, image.length, sha256Hex('d')],
      );

      for (const eventType of ['USER_AVATAR_SET', 'USER_AVATAR_REMOVED']) {
        await pool.query(
          `INSERT INTO audit_events (organization_id, actor_user_id, subject_type, subject_id, event_type)
           VALUES ($1, $2, 'USER', $3, $4)`,
          [organizationId, actorId, userId, eventType],
        );
      }
      await expect(pool.query(
        `INSERT INTO audit_events (organization_id, actor_user_id, subject_type, subject_id, event_type)
         VALUES ($1, $2, 'USER', $3, 'USER_AVATAR_UPLOADED')`,
        [organizationId, actorId, userId],
      )).rejects.toMatchObject({
        code: '23514',
        constraint: 'audit_events_event_type_check',
      });

      await pool.query('DELETE FROM users WHERE id = $1', [userId]);
      const remaining = await pool.query<{ count: string }>(
        'SELECT COUNT(*)::text AS count FROM user_avatars',
      );
      expect(remaining.rows[0]!.count).toBe('0');
    });
  });
});
