import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';

import { Pool } from 'pg';
import { describe, expect, it } from 'vitest';

import { PostgresMigrationStore } from '../src/db/index.js';
import { runMigrations } from '../src/db/migrate-runner.js';
import { PostgresJobCardRepository } from '../src/modules/job-cards/repository.js';
import { JobCardService } from '../src/modules/job-cards/service.js';
import type { JobCardActor, JobCardListQuery } from '../src/modules/job-cards/types.js';
import { addRealtimeDeliveryLinkColumn } from './support/realtime-delivery-link-column.js';

const databaseUrl = process.env.TEST_DATABASE_URL;
const migrationsDirectory = fileURLToPath(new URL('../src/db/migrations', import.meta.url));

function listQuery(overrides: Partial<JobCardListQuery> = {}): JobCardListQuery {
  return {
    q: null, type: null, assignedTo: null, customerId: null, priority: null,
    dueBefore: null, dueAfter: null, followUp: null,
    status: 'all', limit: 25, offset: 0, overdue: false,
    ...overrides,
  };
}

describe.skipIf(!databaseUrl)('JobCard workspace follow-up filter PostgreSQL contract', () => {
  it('lists and boards only follow-up children with Staff scoping preserved', async () => {
    const adminPool = new Pool({ connectionString: databaseUrl });
    const schema = `job_workspace_followup_${randomUUID().replaceAll('-', '')}`;
    let pool: Pool | null = null;
    try {
      await adminPool.query(`CREATE SCHEMA ${schema}`);
      pool = new Pool({ connectionString: databaseUrl, options: `-c search_path=${schema},public` });
      await runMigrations({ migrationsDirectory, store: new PostgresMigrationStore(pool) });
      await addRealtimeDeliveryLinkColumn(pool);

      const organizationId = (await pool.query<{ id: string }>(
        `INSERT INTO organizations (name) VALUES ('Follow-up workspace') RETURNING id`,
      )).rows[0]!.id;
      async function user(name: string, role: 'MANAGER' | 'STAFF') {
        return (await pool!.query<{ id: string }>(
          `INSERT INTO users (organization_id, name, email, password_hash, role)
           VALUES ($1, $2, $3, 'unused-test-hash', $4) RETURNING id`,
          [organizationId, name, `${randomUUID()}@test.local`, role],
        )).rows[0]!.id;
      }
      const managerId = await user('Yönetici', 'MANAGER');
      const staffAId = await user('Ayşe Personel', 'STAFF');
      const staffBId = await user('Başka Personel', 'STAFF');
      await pool.query(
        `INSERT INTO staff_profiles (organization_id, user_id, manager_user_id)
         VALUES ($1, $2, $3), ($1, $4, $3)`,
        [organizationId, staffAId, managerId, staffBId],
      );
      const customerId = (await pool.query<{ id: string }>(
        `INSERT INTO customers (organization_id, name, customer_type, status)
         VALUES ($1, 'ABC Klinik', 'clinic', 'active') RETURNING id`, [organizationId],
      )).rows[0]!.id;

      const repository = new PostgresJobCardRepository(pool);
      const service = new JobCardService(repository, () => new Date('2026-07-14T09:00:00.000Z'));
      const manager: JobCardActor = { id: managerId, organizationId, role: 'MANAGER' };
      const staffA: JobCardActor = { id: staffAId, organizationId, role: 'STAFF' };
      const staffB: JobCardActor = { id: staffBId, organizationId, role: 'STAFF' };

      let source = await service.create(staffA, {
        clientActionId: 'create-followup-source', type: 'GENERAL_TASK',
        title: 'Kaynak iş', description: null,
        customerId, contactId: null, assignedTo: staffAId,
        priority: 'normal', dueDate: null, scheduledAt: null,
      });
      source = await service.start(staffA, source.id, {
        clientActionId: 'start-followup-source', expectedVersion: source.version,
      });
      source = await service.submitForApproval(staffA, source.id, {
        clientActionId: 'submit-followup-source', expectedVersion: source.version,
        note: 'Kaynak tamamlandı.',
      });
      source = await service.approve(manager, source.id, {
        clientActionId: 'approve-followup-source', expectedVersion: source.version,
      });
      expect(source).toMatchObject({ status: 'COMPLETED' });

      const childA = await service.createFollowUp(manager, source.id, {
        clientActionId: 'create-followup-a', type: 'GENERAL_TASK',
        title: 'Takip işi A', followUpInstructions: 'Klinik dönüşünü takip et.',
        scheduledAt: null, assignedTo: staffAId,
        priority: 'normal', dueDate: null, contactId: null, engagementKind: null,
      });
      const childB = await service.createFollowUp(manager, source.id, {
        clientActionId: 'create-followup-b', type: 'GENERAL_TASK',
        title: 'Takip işi B', followUpInstructions: 'Numune sonucunu takip et.',
        scheduledAt: null, assignedTo: staffBId,
        priority: 'normal', dueDate: null, contactId: null, engagementKind: null,
      });

      const managerFollowUps = await service.list(manager, listQuery({ followUp: 'only' }));
      expect(managerFollowUps.items.map((item) => item.id).sort())
        .toEqual([childA.id, childB.id].sort());
      expect(managerFollowUps.items.map((item) => item.id)).not.toContain(source.id);

      const managerAll = await service.list(manager, listQuery());
      expect(managerAll.items.map((item) => item.id)).toEqual(
        expect.arrayContaining([source.id, childA.id, childB.id]),
      );

      const staffAFollowUps = await service.list(staffA, listQuery({ followUp: 'only' }));
      expect(staffAFollowUps.items.map((item) => item.id)).toEqual([childA.id]);

      const staffBFollowUps = await service.list(staffB, listQuery({ followUp: 'only' }));
      expect(staffBFollowUps.items.map((item) => item.id)).toEqual([childB.id]);

      const board = await service.board(manager, {
        q: null, type: null, assignedTo: null, customerId: null, priority: null,
        dueBefore: null, dueAfter: null, followUp: 'only', limit: 25,
      });
      const boardIds = Object.values(board.columns).flatMap((column) => column.items.map((item) => item.id));
      expect(boardIds.sort()).toEqual([childA.id, childB.id].sort());
      expect(boardIds).not.toContain(source.id);
    } finally {
      await pool?.end();
      await adminPool.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
      await adminPool.end();
    }
  });
});
