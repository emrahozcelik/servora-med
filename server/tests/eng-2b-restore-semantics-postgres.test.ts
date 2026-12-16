import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';

import { Pool, type PoolClient } from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { PostgresMigrationStore } from '../src/db/index.js';
import { runMigrations } from '../src/db/migrate-runner.js';
import {
  assertRestoredMeetingHistory,
  confirmationDigest,
  MeetingHistoryRestoreError,
} from '../src/modules/job-cards/meeting-history-restore.js';

/**
 * ENG-2b PostgreSQL acceptance for the restore semantic checks (contract §5).
 * pg_restore loads rows before the 087 triggers exist; this suite mirrors that
 * by disabling user triggers in an isolated schema. CHECK and FK constraints
 * stay active, as they do during a real restore. Every case runs in its own
 * rolled-back transaction because the check scans the whole schema.
 */

const url = process.env.TEST_DATABASE_URL;
const schema = `eng2b_restore_${randomUUID().replaceAll('-', '')}`;
const adminPool = url ? new Pool({ connectionString: url }) : null;
const pool = url ? new Pool({ connectionString: url, options: `-c search_path=${schema},public` }) : null;

const TABLES = [
  'job_cards', 'job_card_meeting_details', 'job_card_activity_logs', 'job_card_meeting_submissions',
  'job_card_meeting_submission_resolutions', 'job_card_lifecycle_intents', 'processed_actions',
];

beforeAll(async () => {
  if (!pool || !adminPool) return;
  await adminPool.query(`CREATE SCHEMA ${schema}`);
  await runMigrations({
    migrationsDirectory: fileURLToPath(new URL('../src/db/migrations', import.meta.url)),
    store: new PostgresMigrationStore(pool),
  });
  for (const table of TABLES) await pool.query(`ALTER TABLE ${schema}.${table} DISABLE TRIGGER USER`);
}, 180_000);

afterAll(async () => {
  await pool?.end();
  if (adminPool) {
    await adminPool.query(`DROP SCHEMA ${schema} CASCADE`);
    await adminPool.end();
  }
});

type Row = Record<string, unknown>;

async function insert(q: PoolClient, table: string, columns: Row): Promise<string> {
  const names = Object.keys(columns);
  const result = await q.query<{ id: string }>(
    `INSERT INTO ${table} (${names.join(', ')}) VALUES (${names.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING id`,
    Object.values(columns),
  );
  return result.rows[0]!.id;
}

async function inTransaction(run: (q: PoolClient) => Promise<void>) {
  const q = await pool!.connect();
  try {
    await q.query('BEGIN');
    await run(q);
  } finally {
    await q.query('ROLLBACK');
    q.release();
  }
}

async function expectCategory(q: PoolClient, category: string) {
  let caught: unknown;
  try {
    await assertRestoredMeetingHistory(q, schema);
  } catch (error) {
    caught = error;
  }
  expect(caught).toBeInstanceOf(MeetingHistoryRestoreError);
  expect((caught as MeetingHistoryRestoreError).category).toBe(category);
}

const T = {
  meeting: '2026-12-03T07:30:00.000Z',
  submitted: '2026-12-03T08:00:00.000Z',
  changed: '2026-12-03T09:00:00.000Z',
  resolved: '2026-12-03T10:00:00.000Z',
  proposedAt: '2026-12-08T09:00:00.000Z',
  childAt: '2026-12-08T09:00:00.000Z',
};

type Graph = {
  org: string; manager: string; staffA: string; staffB: string; customer: string; card: string;
  submissionId: string; submitActivityId: string; changeActivityId: string; resolutionId: string;
  resolutionActivityId: string; resolutionIntentId: string; childCard: string; canonical: string;
};

/** A complete, valid approved cycle: submit (with confirmation) → offboarding change → APPROVE. */
async function buildApprovedGraph(q: PoolClient): Promise<Graph> {
  const org = await insert(q, 'organizations', { name: 'ENG2B Org', timezone: 'Europe/Istanbul' });
  const user = (role: string) => insert(q, 'users', {
    organization_id: org, name: `ENG2B ${role}`, email: `${randomUUID()}@eng2b.test`,
    password_hash: 'synthetic', role,
  });
  const manager = await user('MANAGER');
  const staffA = await user('STAFF');
  const staffB = await user('STAFF');
  const customer = await insert(q, 'customers', {
    organization_id: org, name: 'ENG2B Klinik', customer_type: 'clinic', status: 'active',
  });
  const card = await insert(q, 'job_cards', {
    organization_id: org, type: 'SALES_MEETING', status: 'IN_PROGRESS', title: 'Rutin ziyaret',
    assigned_to: staffA, created_by: manager, customer_id: customer, engagement_kind: 'FOLLOW_UP',
    accepted_at: T.meeting, accepted_by: staffA, started_at: T.meeting,
  });
  await q.query(`INSERT INTO job_card_meeting_details (job_card_id, organization_id, meeting_at, outcome, meeting_summary)
                 VALUES ($1, $2, $3, 'NO_DECISION', 'Özet')`, [card, org, T.meeting]);
  const childCard = await insert(q, 'job_cards', {
    organization_id: org, type: 'SALES_MEETING', status: 'NEW', title: 'Takip ziyareti',
    assigned_to: staffB, created_by: manager, customer_id: customer, engagement_kind: 'FOLLOW_UP',
    source_job_card_id: card, follow_up_instructions: 'Rutin ziyaret.',
  });

  const receipt = (userId: string, operationKey: string) => insert(q, 'processed_actions', {
    organization_id: org, user_id: userId, client_action_id: randomUUID(), operation_key: operationKey,
    status: 'completed', status_code: 200, response_body: '{"ok":true}', completed_at: T.resolved,
  });
  const intent = (userId: string, command: string, expected: number, cardId = card) => insert(q, 'job_card_lifecycle_intents', {
    organization_id: org, job_card_id: cardId, user_id: userId, client_action_id: randomUUID(),
    operation_key: command, command, expected_version: expected, state: 'COMPLETED',
    reserved_at: T.submitted, expires_at: T.resolved, completed_at: T.submitted,
  });

  const groupA = {
    proposedAt: T.proposedAt, proposedType: 'SALES_MEETING', proposedAssigneeId: staffA,
    instructions: 'Rutin ziyaret.', origin: 'SYSTEM', proposedBy: manager,
  };
  const groupB = { ...groupA, proposedAssigneeId: staffB };
  const canonical = JSON.stringify([
    'opnex.eng-a2.1.routine-effect', 1, 'HELD', T.meeting, 'DECISION_PENDING', null, 'FOLLOW_UP', customer,
    'CONFIRM_ROUTINE_PLAN', 'ON_SITE', null, null, staffA, 'SALES_MEETING', 'FLEXIBLE', 7, null,
    'Europe/Istanbul', 60,
  ]);

  const submissionId = randomUUID();
  const submitActivityId = await insert(q, 'job_card_activity_logs', {
    organization_id: org, job_card_id: card, actor_id: staffA, event_type: 'JOB_SUBMITTED_FOR_APPROVAL',
    created_at: T.submitted,
    metadata: JSON.stringify({ engHistory: {
      evidenceVersion: 1, kind: 'SUBMIT', submissionId, previousJobVersion: 11, resultingJobVersion: 12,
      effectConfirmationUsed: true,
    } }),
  });
  await insert(q, 'job_card_meeting_submissions', {
    id: submissionId, organization_id: org, job_card_id: card, submitted_by: staffA,
    assigned_to_at_submit: staffA, previous_version: 11, submitted_version: 12, submitted_at: T.submitted,
    submit_actor_role: 'STAFF', submit_activity_id: submitActivityId,
    submit_intent_id: await intent(staffA, 'SUBMIT_FOR_APPROVAL', 11),
    submit_receipt_id: await receipt(staffA, 'SUBMIT_FOR_APPROVAL'),
    snapshot_version: 1, source: 'TYPED', validation_policy_version: 1, validation_branch: 'TYPED_HELD',
    customer_id: customer, engagement_kind: 'FOLLOW_UP', meeting_at: T.meeting, meeting_summary: 'Özet',
    occurrence: 'HELD', typed_outcome: 'DECISION_PENDING', follow_up_intent: 'CONFIRM_ROUTINE_PLAN',
    requested_channel: 'ON_SITE', declaration_actor_id: staffA, declaration_customer_id: customer,
    declaration_engagement_kind: 'FOLLOW_UP', declaration_at: T.meeting,
    confirmed_effect_version: 10, confirmed_effect_policy_version: 1,
    confirmed_effect_signature: confirmationDigest(canonical), confirmed_effect_canonical_input: canonical,
    a_proposed_at: T.proposedAt, a_proposed_type: 'SALES_MEETING', a_proposed_assignee_id: staffA,
    a_instructions: 'Rutin ziyaret.', a_origin: 'SYSTEM', a_proposed_by: manager,
  });

  const changeReceipt = await receipt(manager, `USER_OFFBOARDING:${staffA}`);
  const changeActivityId = await insert(q, 'job_card_activity_logs', {
    organization_id: org, job_card_id: card, actor_id: manager, event_type: 'JOB_FIELDS_UPDATED',
    created_at: T.changed, meeting_proposal_submission_id: submissionId,
    meeting_proposal_previous_activity_id: submitActivityId, meeting_proposal_receipt_id: changeReceipt,
    metadata: JSON.stringify({ engHistory: {
      evidenceVersion: 1, kind: 'PROPOSAL_CHANGE', source: 'STAFF_OFFBOARDING',
      previousJobVersion: 13, resultingJobVersion: 14, before: groupA, after: groupB,
    } }),
  });

  const resolutionId = randomUUID();
  const resolutionActivityId = await insert(q, 'job_card_activity_logs', {
    organization_id: org, job_card_id: card, actor_id: manager, event_type: 'JOB_APPROVED',
    created_at: T.resolved,
    metadata: JSON.stringify({ engHistory: {
      evidenceVersion: 1, kind: 'RESOLUTION', submissionId, resolutionId, resolutionKind: 'APPROVE',
      previousJobVersion: 14, resultingJobVersion: 15,
    } }),
  });
  const resolutionIntentId = await intent(manager, 'APPROVE', 14);
  await insert(q, 'job_card_meeting_submission_resolutions', {
    id: resolutionId, organization_id: org, job_card_id: card, submission_id: submissionId,
    resolved_by: manager, resolution_version: 1, resolution_kind: 'APPROVE', resolved_at: T.resolved,
    resolver_role: 'MANAGER', previous_version: 14, resolved_version: 15,
    proposal_tip_activity_id: changeActivityId, resolution_activity_id: resolutionActivityId,
    resolution_receipt_id: await receipt(manager, 'APPROVE'), resolution_intent_id: resolutionIntentId,
    decision_kind: 'ROUTINE_CONTINUE',
    proposal_change_evidence: JSON.stringify([{
      activityId: changeActivityId, previousActivityId: submitActivityId, receiptId: changeReceipt,
      actorId: manager, previousJobVersion: 13, resultingJobVersion: 14, source: 'STAFF_OFFBOARDING',
      before: groupA, after: groupB,
    }]),
    proposal_preserved: true, preapproval_operational_change: true, manager_adjusted: false,
    system_rescheduled: false,
    b_proposed_at: T.proposedAt, b_proposed_type: 'SALES_MEETING', b_proposed_assignee_id: staffB,
    b_instructions: 'Rutin ziyaret.', b_origin: 'SYSTEM', b_proposed_by: manager,
    c_scheduled_at: T.childAt, c_scheduled_ends_at: '2026-12-08T10:00:00.000Z', c_type: 'SALES_MEETING',
    c_assignee_id: staffB, c_instructions: 'Rutin ziyaret.', c_priority: 'normal',
    follow_up_job_card_id: childCard,
  });
  return {
    org, manager, staffA, staffB, customer, card, submissionId, submitActivityId, changeActivityId,
    resolutionId, resolutionActivityId, resolutionIntentId, childCard, canonical,
  };
}

describe.skipIf(!url)('ENG-2b restore semantic checks — PostgreSQL (§5)', () => {
  it('accepts an empty history and a complete approved cycle with confirmation and offboarding change', async () => {
    await inTransaction(async (q) => {
      await expect(assertRestoredMeetingHistory(q, schema)).resolves.toBeUndefined();
      await buildApprovedGraph(q);
      await expect(assertRestoredMeetingHistory(q, schema)).resolves.toBeUndefined();
    });
  });

  it('SUBMIT_EVIDENCE: marker that contradicts the confirmation quartet', async () => {
    await inTransaction(async (q) => {
      const g = await buildApprovedGraph(q);
      await q.query(
        `UPDATE job_card_activity_logs
            SET metadata = jsonb_set(metadata, '{engHistory,effectConfirmationUsed}', 'false') WHERE id = $1`,
        [g.submitActivityId],
      );
      await expectCategory(q, 'SUBMIT_EVIDENCE');
    });
  });

  it('ORPHAN_MARKER: a SUBMIT marker without its snapshot', async () => {
    await inTransaction(async (q) => {
      const g = await buildApprovedGraph(q);
      await insert(q, 'job_card_activity_logs', {
        organization_id: g.org, job_card_id: g.card, actor_id: g.staffA, event_type: 'JOB_SUBMITTED_FOR_APPROVAL',
        created_at: T.meeting,
        metadata: JSON.stringify({ engHistory: {
          evidenceVersion: 1, kind: 'SUBMIT', submissionId: randomUUID(), previousJobVersion: 1,
          resultingJobVersion: 2, effectConfirmationUsed: false,
        } }),
      });
      await expectCategory(q, 'ORPHAN_MARKER');
    });
  });

  it('RESOLUTION_EVIDENCE: a resolution intent that never completed', async () => {
    await inTransaction(async (q) => {
      const g = await buildApprovedGraph(q);
      await q.query(`UPDATE job_card_lifecycle_intents SET state = 'PENDING', completed_at = NULL WHERE id = $1`,
        [g.resolutionIntentId]);
      await expectCategory(q, 'RESOLUTION_EVIDENCE');
    });
  });

  it('CHAIN_SET: a valid-FK change bound to the snapshot but not on the tip chain (PG07d/PG12c)', async () => {
    await inTransaction(async (q) => {
      const g = await buildApprovedGraph(q);
      const receipt = await insert(q, 'processed_actions', {
        organization_id: g.org, user_id: g.manager, client_action_id: randomUUID(),
        operation_key: `USER_OFFBOARDING:${g.staffB}`, status: 'completed', status_code: 200,
        response_body: '{"ok":true}', completed_at: T.changed,
      });
      const group = (assignee: string) => ({
        proposedAt: T.proposedAt, proposedType: 'SALES_MEETING', proposedAssigneeId: assignee,
        instructions: 'Rutin ziyaret.', origin: 'SYSTEM', proposedBy: g.manager,
      });
      await insert(q, 'job_card_activity_logs', {
        organization_id: g.org, job_card_id: g.card, actor_id: g.manager, event_type: 'JOB_FIELDS_UPDATED',
        created_at: T.changed, meeting_proposal_submission_id: g.submissionId,
        meeting_proposal_previous_activity_id: g.submitActivityId, meeting_proposal_receipt_id: receipt,
        metadata: JSON.stringify({ engHistory: {
          evidenceVersion: 1, kind: 'PROPOSAL_CHANGE', source: 'STAFF_OFFBOARDING',
          previousJobVersion: 13, resultingJobVersion: 14, before: group(g.staffA), after: group(g.staffA),
        } }),
      });
      await expectCategory(q, 'CHAIN_SET');
    });
  });

  it('ABC: approval evidence array or B that does not match the chain, and a child from another source', async () => {
    await inTransaction(async (q) => {
      const g = await buildApprovedGraph(q);
      await q.query(`UPDATE job_card_meeting_submission_resolutions SET proposal_change_evidence = '[]' WHERE id = $1`,
        [g.resolutionId]);
      await expectCategory(q, 'ABC');
    });
    await inTransaction(async (q) => {
      const g = await buildApprovedGraph(q);
      await q.query(`UPDATE job_card_meeting_submission_resolutions SET b_proposed_assignee_id = $2 WHERE id = $1`,
        [g.resolutionId, g.staffA]);
      await expectCategory(q, 'ABC');
    });
    await inTransaction(async (q) => {
      const g = await buildApprovedGraph(q);
      const otherSource = await insert(q, 'job_cards', {
        organization_id: g.org, type: 'SALES_MEETING', status: 'NEW', title: 'Başka kaynak',
        assigned_to: g.staffA, created_by: g.manager, customer_id: g.customer, engagement_kind: 'FOLLOW_UP',
      });
      await q.query('UPDATE job_cards SET source_job_card_id = $2 WHERE id = $1', [g.childCard, otherSource]);
      await expectCategory(q, 'ABC');
    });
  });

  it('CONFIRMATION: a correct digest over semantically wrong input is rejected', async () => {
    await inTransaction(async (q) => {
      const g = await buildApprovedGraph(q);
      const wrong = g.canonical.replace(g.customer, randomUUID());
      await q.query(
        `UPDATE job_card_meeting_submissions
            SET confirmed_effect_canonical_input = $2, confirmed_effect_signature = $3 WHERE id = $1`,
        [g.submissionId, wrong, confirmationDigest(wrong)],
      );
      await expectCategory(q, 'CONFIRMATION');
    });
  });

  it('SALE_LINKS: a snapshot sale participant intent that belongs to another card', async () => {
    await inTransaction(async (q) => {
      const g = await buildApprovedGraph(q);
      const saleCard = await insert(q, 'job_cards', {
        organization_id: g.org, type: 'GENERAL_TASK', status: 'IN_PROGRESS', title: 'Satış kartı',
        assigned_to: g.staffA, created_by: g.manager, customer_id: g.customer,
        accepted_at: T.meeting, accepted_by: g.staffA, started_at: T.meeting,
      });
      const visitIntent = await insert(q, 'job_card_lifecycle_intents', {
        organization_id: g.org, job_card_id: g.card, user_id: g.staffA, client_action_id: randomUUID(),
        operation_key: 'SUBMIT_FOR_APPROVAL', command: 'SUBMIT_FOR_APPROVAL', expected_version: 1,
        state: 'COMPLETED', reserved_at: T.submitted, expires_at: T.resolved, completed_at: T.submitted,
      });
      await q.query(
        `UPDATE job_card_meeting_submissions
            SET sale_job_card_id = $2, sale_previous_version = 1, sale_submitted_version = 2,
                sale_submit_intent_id = $3
          WHERE id = $1`,
        [g.submissionId, saleCard, visitIntent],
      );
      await expectCategory(q, 'SALE_LINKS');
    });
  });

  it('CURRENT_CYCLE: a waiting card whose marked current cycle is already closed', async () => {
    await inTransaction(async (q) => {
      const g = await buildApprovedGraph(q);
      await q.query(
        `UPDATE job_cards SET status = 'WAITING_APPROVAL', staff_completed_at = $2, staff_completed_by = $3
          WHERE id = $1`,
        [g.card, T.submitted, g.staffA],
      );
      await q.query(`UPDATE job_card_activity_logs SET created_at = $2 WHERE id = $1`, [g.submitActivityId, T.resolved]);
      await expectCategory(q, 'CURRENT_CYCLE');
    });
  });
});
