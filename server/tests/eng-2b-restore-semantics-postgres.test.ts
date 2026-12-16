import { randomBytes, randomUUID } from 'node:crypto';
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
import { PAIR_OPERATION_KEYS } from '../src/modules/job-cards/sale-pair-policy.js';

/**
 * ENG-2b PostgreSQL acceptance for the restore semantic checks (contract §5).
 * pg_restore loads rows before the 087 triggers exist; this suite mirrors that
 * by disabling user triggers in an isolated schema. CHECK and FK constraints
 * stay active, as they do during a real restore. Every case runs in its own
 * rolled-back transaction because the check scans the whole schema.
 *
 * Fixtures follow the real 049 shape: one client action id, request hash and
 * reservation per operation; the receipt shares the anchor intent identity and a
 * sale participant owns `<anchor key>:participant` on the sale card.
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
  expect(caught, `expected ${category}`).toBeInstanceOf(MeetingHistoryRestoreError);
  expect((caught as MeetingHistoryRestoreError).category).toBe(category);
}

const passes = (q: PoolClient) => expect(assertRestoredMeetingHistory(q, schema)).resolves.toBeUndefined();

let clock = Date.parse('2026-12-03T08:00:00.000Z');
const at = () => new Date((clock += 60_000)).toISOString();
const MEETING_AT = '2026-12-03T07:30:00.000Z';
const PROPOSED_AT = '2026-12-08T09:00:00.000Z';

type Ctx = { org: string; manager: string; admin: string; staffA: string; staffB: string; customer: string };
type Group = {
  proposedAt: string; proposedType: string; proposedAssigneeId: string; instructions: string;
  origin: string; proposedBy: string;
};
type Operation = {
  intentId: string | null; receiptId: string; saleIntentId: string | null; key: string; clientActionId: string;
};
type Submission = Operation & {
  id: string; card: string; activityId: string; previous: number; submitted: number; aGroup: Group | null;
  saleCard: string | null;
};
type Change = {
  id: string; receiptId: string; receiptClientActionId: string; previous: string; from: number; to: number;
  before: Group; after: Group;
};

async function context(q: PoolClient): Promise<Ctx> {
  const org = await insert(q, 'organizations', { name: 'ENG2B Org', timezone: 'Europe/Istanbul' });
  const user = (role: string) => insert(q, 'users', {
    organization_id: org, name: `ENG2B ${role}`, email: `${randomUUID()}@eng2b.test`,
    password_hash: 'synthetic', role,
  });
  return {
    org, manager: await user('MANAGER'), admin: await user('ADMIN'), staffA: await user('STAFF'),
    staffB: await user('STAFF'),
    customer: await insert(q, 'customers', {
      organization_id: org, name: 'ENG2B Klinik', customer_type: 'clinic', status: 'active',
    }),
  };
}

async function visitCard(q: PoolClient, c: Ctx, overrides: Row = {}): Promise<string> {
  const card = await insert(q, 'job_cards', {
    organization_id: c.org, type: 'SALES_MEETING', status: 'IN_PROGRESS', title: 'Rutin ziyaret',
    assigned_to: c.staffA, created_by: c.manager, customer_id: c.customer, engagement_kind: 'FOLLOW_UP',
    accepted_at: MEETING_AT, accepted_by: c.staffA, started_at: MEETING_AT, ...overrides,
  });
  await q.query(`INSERT INTO job_card_meeting_details (job_card_id, organization_id, meeting_at, outcome, meeting_summary)
                 VALUES ($1, $2, $3, 'NO_DECISION', 'Özet')`, [card, c.org, MEETING_AT]);
  return card;
}

async function saleCard(q: PoolClient, c: Ctx): Promise<string> {
  return insert(q, 'job_cards', {
    organization_id: c.org, type: 'GENERAL_TASK', status: 'WAITING_APPROVAL', title: 'Satış kartı',
    assigned_to: c.staffA, created_by: c.manager, customer_id: c.customer,
    accepted_at: MEETING_AT, accepted_by: c.staffA, started_at: MEETING_AT,
    staff_completed_at: MEETING_AT, staff_completed_by: c.staffA,
  });
}

async function receipt(q: PoolClient, c: Ctx, user: string, key: string, clientActionId = randomUUID(),
  requestHash: string | null = null): Promise<string> {
  return insert(q, 'processed_actions', {
    organization_id: c.org, user_id: user, client_action_id: clientActionId, operation_key: key,
    request_hash: requestHash, status: 'completed', status_code: 200, response_body: '{"ok":true}',
    completed_at: MEETING_AT,
  });
}

/** One 049 operation: anchor intent, optional sale participant and the shared receipt. */
async function operation(q: PoolClient, c: Ctx, o: {
  card: string; user: string; command: keyof typeof PAIR_OPERATION_KEYS | 'CANCEL'; expected: number;
  sale?: { card: string; expected: number };
}): Promise<Operation> {
  const clientActionId = randomUUID();
  const requestHash = randomBytes(32).toString('hex');
  const reservedAt = at();
  const expiresAt = new Date(Date.parse(reservedAt) + 60_000).toISOString();
  const key = o.sale
    ? `${PAIR_OPERATION_KEYS[o.command as keyof typeof PAIR_OPERATION_KEYS]}:${o.card}`
    : `JOB_${o.command}:${o.card}`;
  const intent = (card: string, operationKey: string, expected: number) => insert(q, 'job_card_lifecycle_intents', {
    organization_id: c.org, job_card_id: card, user_id: o.user, client_action_id: clientActionId,
    operation_key: operationKey, command: o.command, request_hash: requestHash, expected_version: expected,
    state: 'COMPLETED', reserved_at: reservedAt, expires_at: expiresAt, completed_at: reservedAt,
  });
  const intentId = await intent(o.card, key, o.expected);
  const saleIntentId = o.sale ? await intent(o.sale.card, `${key}:participant`, o.sale.expected) : null;
  return {
    intentId, saleIntentId, key, clientActionId,
    receiptId: await receipt(q, c, o.user, key, clientActionId, requestHash),
  };
}

const group = (c: Ctx, assignee: string): Group => ({
  proposedAt: PROPOSED_AT, proposedType: 'SALES_MEETING', proposedAssigneeId: assignee,
  instructions: 'Rutin ziyaret.', origin: 'SYSTEM', proposedBy: c.manager,
});

function canonicalFor(c: Ctx, assignee: string) {
  return JSON.stringify([
    'opnex.eng-a2.1.routine-effect', 1, 'HELD', MEETING_AT, 'DECISION_PENDING', null, 'FOLLOW_UP', c.customer,
    'CONFIRM_ROUTINE_PLAN', 'ON_SITE', null, null, assignee, 'SALES_MEETING', 'FLEXIBLE', 7, null,
    'Europe/Istanbul', 60,
  ]);
}

async function submit(q: PoolClient, c: Ctx, card: string, o: {
  previous: number; aGroup?: Group | null; confirmation?: string | null;
  sale?: { card: string; previous: number; submitted: number };
}): Promise<Submission> {
  const id = randomUUID();
  const submitted = o.previous + 1;
  const op = await operation(q, c, {
    card, user: c.staffA, command: 'SUBMIT_FOR_APPROVAL', expected: o.previous,
    sale: o.sale && { card: o.sale.card, expected: o.sale.previous },
  });
  const confirmation = o.confirmation ?? null;
  const activityId = await insert(q, 'job_card_activity_logs', {
    organization_id: c.org, job_card_id: card, actor_id: c.staffA, event_type: 'JOB_SUBMITTED_FOR_APPROVAL',
    created_at: at(), client_action_id: op.clientActionId,
    metadata: JSON.stringify({ engHistory: {
      evidenceVersion: 1, kind: 'SUBMIT', submissionId: id, previousJobVersion: o.previous,
      resultingJobVersion: submitted, effectConfirmationUsed: confirmation !== null,
    } }),
  });
  const aGroup = o.aGroup ?? null;
  await insert(q, 'job_card_meeting_submissions', {
    id, organization_id: c.org, job_card_id: card, submitted_by: c.staffA, assigned_to_at_submit: c.staffA,
    previous_version: o.previous, submitted_version: submitted, submitted_at: MEETING_AT,
    submit_actor_role: 'STAFF', submit_activity_id: activityId, submit_intent_id: op.intentId,
    submit_receipt_id: op.receiptId, snapshot_version: 1, source: 'TYPED', validation_policy_version: 1,
    validation_branch: 'TYPED_HELD', customer_id: c.customer, engagement_kind: 'FOLLOW_UP', meeting_at: MEETING_AT,
    meeting_summary: 'Özet', occurrence: 'HELD', typed_outcome: 'DECISION_PENDING',
    follow_up_intent: 'CONFIRM_ROUTINE_PLAN', requested_channel: 'ON_SITE', declaration_actor_id: c.staffA,
    declaration_customer_id: c.customer, declaration_engagement_kind: 'FOLLOW_UP', declaration_at: MEETING_AT,
    confirmed_effect_version: confirmation === null ? null : 10,
    confirmed_effect_policy_version: confirmation === null ? null : 1,
    confirmed_effect_signature: confirmation === null ? null : confirmationDigest(confirmation),
    confirmed_effect_canonical_input: confirmation,
    a_proposed_at: aGroup?.proposedAt ?? null, a_proposed_type: aGroup?.proposedType ?? null,
    a_proposed_assignee_id: aGroup?.proposedAssigneeId ?? null, a_instructions: aGroup?.instructions ?? null,
    a_origin: aGroup?.origin ?? null, a_proposed_by: aGroup?.proposedBy ?? null,
    sale_job_card_id: o.sale?.card ?? null, sale_previous_version: o.sale?.previous ?? null,
    sale_submitted_version: o.sale?.submitted ?? null, sale_submit_intent_id: op.saleIntentId,
  });
  return { ...op, id, card, activityId, previous: o.previous, submitted, aGroup, saleCard: o.sale?.card ?? null };
}

/** Holds the open slot like the 087 submit trigger would. */
async function holdSlot(q: PoolClient, c: Ctx, sub: Submission, tip: string) {
  await q.query(`UPDATE job_cards SET status = 'WAITING_APPROVAL', staff_completed_at = $2, staff_completed_by = $3
                  WHERE id = $1`, [sub.card, MEETING_AT, c.staffA]);
  await q.query('UPDATE job_card_meeting_details SET open_submission_id = $2, current_proposal_activity_id = $3 WHERE job_card_id = $1',
    [sub.card, sub.id, tip]);
}

async function change(q: PoolClient, c: Ctx, sub: Submission, o: {
  previous: string; before: Group; after: Group; from: number;
  shared?: { receiptId: string; clientActionId: string }; boundTo?: string;
}): Promise<Change> {
  // offboarding.ts: one USER_OFFBOARDING receipt, activity `<client action id>:follow-up:<card>`.
  const clientActionId = o.shared?.clientActionId ?? randomUUID();
  const receiptId = o.shared?.receiptId
    ?? await receipt(q, c, c.manager, `USER_OFFBOARDING:${o.before.proposedAssigneeId}`, clientActionId);
  const id = await insert(q, 'job_card_activity_logs', {
    organization_id: c.org, job_card_id: sub.card, actor_id: c.manager, event_type: 'JOB_FIELDS_UPDATED',
    created_at: at(), client_action_id: `${clientActionId}:follow-up:${sub.card}`,
    meeting_proposal_submission_id: o.boundTo ?? sub.id,
    meeting_proposal_previous_activity_id: o.previous, meeting_proposal_receipt_id: receiptId,
    metadata: JSON.stringify({ engHistory: {
      evidenceVersion: 1, kind: 'PROPOSAL_CHANGE', source: 'STAFF_OFFBOARDING',
      previousJobVersion: o.from, resultingJobVersion: o.from + 1, before: o.before, after: o.after,
    } }),
  });
  return {
    id, receiptId, receiptClientActionId: clientActionId, previous: o.previous, from: o.from, to: o.from + 1,
    before: o.before, after: o.after,
  };
}

type Kind = 'APPROVE' | 'REQUEST_REVISION' | 'WITHDRAW_FROM_APPROVAL' | 'CANCEL' | 'INVALIDATE';
const RESOLUTION_EVENT: Record<Kind, string> = {
  APPROVE: 'JOB_APPROVED', REQUEST_REVISION: 'JOB_REVISION_REQUESTED', WITHDRAW_FROM_APPROVAL: 'JOB_APPROVAL_WITHDRAWN',
  CANCEL: 'JOB_CANCELLED', INVALIDATE: 'JOB_INVALIDATED',
};

async function resolve(q: PoolClient, c: Ctx, sub: Submission, o: {
  kind: Kind; previous: number; chain?: Change[]; child?: string;
  sale?: { previous: number; resolved: number }; overrides?: Row;
}) {
  const id = randomUUID();
  const chain = o.chain ?? [];
  const tip = chain.length === 0 ? sub.activityId : chain[chain.length - 1]!.id;
  const resolver = o.kind === 'INVALIDATE' ? c.admin : c.manager;
  const invalidateActionId = randomUUID();
  const op: Operation = o.kind === 'INVALIDATE'
    ? { intentId: null, saleIntentId: null, key: `JOB_INVALIDATE:${sub.card}`, clientActionId: invalidateActionId,
      receiptId: await receipt(q, c, c.admin, `JOB_INVALIDATE:${sub.card}`, invalidateActionId) }
    : await operation(q, c, {
      card: sub.card, user: resolver, command: o.kind, expected: o.previous,
      sale: o.sale && { card: sub.saleCard!, expected: o.sale.previous },
    });
  const activityId = await insert(q, 'job_card_activity_logs', {
    organization_id: c.org, job_card_id: sub.card, actor_id: resolver, event_type: RESOLUTION_EVENT[o.kind],
    created_at: at(), client_action_id: op.clientActionId,
    metadata: JSON.stringify({ engHistory: {
      evidenceVersion: 1, kind: 'RESOLUTION', submissionId: sub.id, resolutionId: id, resolutionKind: o.kind,
      previousJobVersion: o.previous, resultingJobVersion: o.previous + 1,
    } }),
  });
  const columns: Row = {
    id, organization_id: c.org, job_card_id: sub.card, submission_id: sub.id, resolved_by: resolver,
    resolution_version: 1, resolution_kind: o.kind, resolved_at: at(),
    resolver_role: o.kind === 'INVALIDATE' ? 'ADMIN' : 'MANAGER', previous_version: o.previous,
    resolved_version: o.previous + 1, proposal_tip_activity_id: tip, resolution_activity_id: activityId,
    resolution_receipt_id: op.receiptId, resolution_intent_id: op.intentId,
  };
  if (o.kind === 'REQUEST_REVISION' || o.kind === 'CANCEL') columns.reason = 'Gerekçe.';
  if (o.kind === 'INVALIDATE') columns.invalidation_reason_code = 'DUPLICATE';
  if (o.sale) {
    Object.assign(columns, {
      sale_job_card_id: sub.saleCard, sale_previous_version: o.sale.previous,
      sale_resolved_version: o.sale.resolved, sale_resolution_intent_id: op.saleIntentId,
    });
  }
  if (o.kind === 'APPROVE') {
    const b = chain.length === 0 ? sub.aGroup : chain[chain.length - 1]!.after;
    Object.assign(columns, {
      decision_kind: o.child ? 'ROUTINE_CONTINUE' : 'LEGACY_APPROVAL',
      proposal_change_evidence: JSON.stringify(chain.map((link) => ({
        activityId: link.id, previousActivityId: link.previous, receiptId: link.receiptId, actorId: c.manager,
        previousJobVersion: link.from, resultingJobVersion: link.to, source: 'STAFF_OFFBOARDING',
        before: link.before, after: link.after,
      }))),
      proposal_preserved: chain.length > 0, preapproval_operational_change: chain.length > 0,
      manager_adjusted: false, system_rescheduled: false,
      b_proposed_at: b?.proposedAt ?? null, b_proposed_type: b?.proposedType ?? null,
      b_proposed_assignee_id: b?.proposedAssigneeId ?? null, b_instructions: b?.instructions ?? null,
      b_origin: b?.origin ?? null, b_proposed_by: b?.proposedBy ?? null,
    });
    if (o.child) {
      Object.assign(columns, {
        c_scheduled_at: PROPOSED_AT, c_scheduled_ends_at: '2026-12-08T10:00:00.000Z', c_type: 'SALES_MEETING',
        c_assignee_id: b!.proposedAssigneeId, c_instructions: 'Rutin ziyaret.', c_priority: 'normal',
        follow_up_job_card_id: o.child,
      });
    }
  }
  await insert(q, 'job_card_meeting_submission_resolutions', { ...columns, ...o.overrides });
  return { id, activityId, ...op };
}

/** A complete approved cycle: confirmed submit → A→B offboarding change → APPROVE with a child. */
async function approvedCycle(q: PoolClient) {
  const c = await context(q);
  const card = await visitCard(q, c);
  const sub = await submit(q, c, card, {
    previous: 11, aGroup: group(c, c.staffA), confirmation: canonicalFor(c, c.staffA),
  });
  const link = await change(q, c, sub, {
    previous: sub.activityId, before: group(c, c.staffA), after: group(c, c.staffB), from: 13,
  });
  const child = await insert(q, 'job_cards', {
    organization_id: c.org, type: 'SALES_MEETING', status: 'NEW', title: 'Takip ziyareti',
    assigned_to: c.staffB, created_by: c.manager, customer_id: c.customer, engagement_kind: 'FOLLOW_UP',
    source_job_card_id: card, follow_up_instructions: 'Rutin ziyaret.',
  });
  const resolution = await resolve(q, c, sub, { kind: 'APPROVE', previous: 14, chain: [link], child });
  return { c, card, sub, link, child, resolution };
}

/** A pair cycle whose sale participant is already waiting and stays unchanged at submit. */
async function pairCycle(q: PoolClient) {
  const c = await context(q);
  const card = await visitCard(q, c);
  const sale = await saleCard(q, c);
  const sub = await submit(q, c, card, { previous: 3, sale: { card: sale, previous: 5, submitted: 5 } });
  const resolution = await resolve(q, c, sub, { kind: 'APPROVE', previous: 4, sale: { previous: 5, resolved: 6 } });
  return { c, card, sale, sub, resolution };
}

describe.skipIf(!url)('ENG-2b restore semantic checks — PostgreSQL (§5)', () => {
  it('accepts an empty history and every valid cycle shape', async () => {
    await inTransaction(async (q) => {
      await passes(q);
      await approvedCycle(q);
      const pair = await pairCycle(q);
      // The receipt completes after the intents (NOW() vs statement instant); no equality is imposed.
      await q.query(`UPDATE processed_actions SET completed_at = completed_at + interval '5 seconds' WHERE id = $1`,
        [pair.resolution.receiptId]);
      await passes(q);

      const c = await context(q);
      // Revision → second cycle → INVALIDATE (no intent, critical-action receipt).
      const card = await visitCard(q, c);
      const first = await submit(q, c, card, { previous: 1 });
      await resolve(q, c, first, { kind: 'REQUEST_REVISION', previous: 2 });
      const second = await submit(q, c, card, { previous: 5 });
      await resolve(q, c, second, { kind: 'INVALIDATE', previous: 7 });
      // Open cycle with an offboarding change; one offboarding receipt shared by two cards.
      const openCard = await visitCard(q, c);
      const otherCard = await visitCard(q, c);
      const open = await submit(q, c, openCard, { previous: 1, aGroup: group(c, c.staffA) });
      const other = await submit(q, c, otherCard, { previous: 1, aGroup: group(c, c.staffA) });
      const sharedActionId = randomUUID();
      const shared = {
        clientActionId: sharedActionId,
        receiptId: await receipt(q, c, c.manager, `USER_OFFBOARDING:${c.staffA}`, sharedActionId),
      };
      const openLink = await change(q, c, open, {
        previous: open.activityId, before: group(c, c.staffA), after: group(c, c.staffB), from: 2, shared,
      });
      const otherLink = await change(q, c, other, {
        previous: other.activityId, before: group(c, c.staffA), after: group(c, c.staffB), from: 2, shared,
      });
      await holdSlot(q, c, open, openLink.id);
      await resolve(q, c, other, { kind: 'WITHDRAW_FROM_APPROVAL', previous: 3, chain: [otherLink] });
      await passes(q);
    });
  });

  describe('P1-03 — intent, receipt, activity and sale participant belong to one operation', () => {
    const cases: Array<[string, string, (q: PoolClient) => Promise<void>]> = [
      ['submit receipt from another client action', 'SUBMIT_EVIDENCE', async (q) => {
        const g = await approvedCycle(q);
        await q.query('UPDATE processed_actions SET client_action_id = $2 WHERE id = $1', [g.sub.receiptId, randomUUID()]);
      }],
      ['submit intent with another command', 'SUBMIT_EVIDENCE', async (q) => {
        const g = await approvedCycle(q);
        await q.query(`UPDATE job_card_lifecycle_intents SET command = 'APPROVE' WHERE id = $1`, [g.sub.intentId]);
      }],
      ['submit intent and receipt of another user', 'SUBMIT_EVIDENCE', async (q) => {
        const g = await approvedCycle(q);
        await q.query('UPDATE job_card_lifecycle_intents SET user_id = $2 WHERE id = $1', [g.sub.intentId, g.c.manager]);
        await q.query('UPDATE processed_actions SET user_id = $2 WHERE id = $1', [g.sub.receiptId, g.c.manager]);
      }],
      ['submit intent with another expected version', 'SUBMIT_EVIDENCE', async (q) => {
        const g = await approvedCycle(q);
        await q.query('UPDATE job_card_lifecycle_intents SET expected_version = 9 WHERE id = $1', [g.sub.intentId]);
      }],
      ['single submit filed under the pair namespace', 'SUBMIT_EVIDENCE', async (q) => {
        const g = await approvedCycle(q);
        const key = `JOB_SUBMIT_FOR_APPROVAL_PAIR:${g.card}`;
        await q.query('UPDATE job_card_lifecycle_intents SET operation_key = $2 WHERE id = $1', [g.sub.intentId, key]);
        await q.query('UPDATE processed_actions SET operation_key = $2 WHERE id = $1', [g.sub.receiptId, key]);
      }],
      ['submit activity of another actor', 'SUBMIT_EVIDENCE', async (q) => {
        const g = await approvedCycle(q);
        await q.query('UPDATE job_card_activity_logs SET actor_id = $2 WHERE id = $1', [g.sub.activityId, g.c.manager]);
      }],
      ['submit receipt with a failed HTTP result', 'SUBMIT_EVIDENCE', async (q) => {
        const g = await approvedCycle(q);
        await q.query('UPDATE processed_actions SET status_code = 409 WHERE id = $1', [g.sub.receiptId]);
      }],
      ['submit receipt with another request hash', 'SUBMIT_EVIDENCE', async (q) => {
        const g = await approvedCycle(q);
        await q.query('UPDATE processed_actions SET request_hash = $2 WHERE id = $1',
          [g.sub.receiptId, randomBytes(32).toString('hex')]);
      }],
      ['resolution activity with another event type', 'RESOLUTION_EVIDENCE', async (q) => {
        const g = await approvedCycle(q);
        await q.query(`UPDATE job_card_activity_logs SET event_type = 'JOB_REVISION_REQUESTED' WHERE id = $1`,
          [g.resolution.activityId]);
      }],
      ['resolution activity of another actor', 'RESOLUTION_EVIDENCE', async (q) => {
        const g = await approvedCycle(q);
        await q.query('UPDATE job_card_activity_logs SET actor_id = $2 WHERE id = $1', [g.resolution.activityId, g.c.staffA]);
      }],
      ['resolution receipt from another client action', 'RESOLUTION_EVIDENCE', async (q) => {
        const g = await approvedCycle(q);
        await q.query('UPDATE processed_actions SET client_action_id = $2 WHERE id = $1',
          [g.resolution.receiptId, randomUUID()]);
      }],
      ['resolution intent with another command', 'RESOLUTION_EVIDENCE', async (q) => {
        const g = await approvedCycle(q);
        await q.query(`UPDATE job_card_lifecycle_intents SET command = 'REQUEST_REVISION' WHERE id = $1`,
          [g.resolution.intentId]);
      }],
      ['resolution intent with another expected version', 'RESOLUTION_EVIDENCE', async (q) => {
        const g = await approvedCycle(q);
        await q.query('UPDATE job_card_lifecycle_intents SET expected_version = 12 WHERE id = $1', [g.resolution.intentId]);
      }],
      ['INVALIDATE with a receipt of another operation', 'RESOLUTION_EVIDENCE', async (q) => {
        const c = await context(q);
        const card = await visitCard(q, c);
        const sub = await submit(q, c, card, { previous: 1 });
        const r = await resolve(q, c, sub, { kind: 'INVALIDATE', previous: 2 });
        await q.query('UPDATE processed_actions SET operation_key = $2 WHERE id = $1', [r.receiptId, `JOB_CANCEL:${card}`]);
      }],
      ['offboarding change receipt of another actor', 'CHAIN_SET', async (q) => {
        const g = await approvedCycle(q);
        await q.query('UPDATE processed_actions SET user_id = $2 WHERE id = $1', [g.link.receiptId, g.c.staffB]);
      }],
      ['offboarding change receipt for another target user', 'CHAIN_SET', async (q) => {
        const g = await approvedCycle(q);
        await q.query('UPDATE processed_actions SET operation_key = $2 WHERE id = $1',
          [g.link.receiptId, `USER_OFFBOARDING:${g.c.staffB}`]);
      }],
      ['sale submit participant from another client action', 'SALE_LINKS', async (q) => {
        const g = await pairCycle(q);
        await q.query('UPDATE job_card_lifecycle_intents SET client_action_id = $2 WHERE id = $1',
          [g.sub.saleIntentId, randomUUID()]);
      }],
      ['sale submit participant with another expected version', 'SALE_LINKS', async (q) => {
        const g = await pairCycle(q);
        await q.query('UPDATE job_card_lifecycle_intents SET expected_version = 4 WHERE id = $1', [g.sub.saleIntentId]);
      }],
      ['sale submit participant with another reservation', 'SALE_LINKS', async (q) => {
        const g = await pairCycle(q);
        await q.query(`UPDATE job_card_lifecycle_intents
                          SET reserved_at = reserved_at - interval '1 second' WHERE id = $1`, [g.sub.saleIntentId]);
      }],
      ['sale resolution participant outside the anchor key', 'SALE_LINKS', async (q) => {
        const g = await pairCycle(q);
        await q.query(`UPDATE job_card_lifecycle_intents SET operation_key = operation_key || ':1' WHERE id = $1`,
          [g.resolution.saleIntentId]);
      }],
      // Re-review P1-03: the activity carries the same operation identity.
      ['submit activity from another client action', 'SUBMIT_EVIDENCE', async (q) => {
        const g = await approvedCycle(q);
        await q.query('UPDATE job_card_activity_logs SET client_action_id = $2 WHERE id = $1',
          [g.sub.activityId, randomUUID()]);
      }],
      ['resolution activity from another client action', 'RESOLUTION_EVIDENCE', async (q) => {
        const g = await approvedCycle(q);
        await q.query('UPDATE job_card_activity_logs SET client_action_id = $2 WHERE id = $1',
          [g.resolution.activityId, randomUUID()]);
      }],
      ['INVALIDATE activity from another client action', 'RESOLUTION_EVIDENCE', async (q) => {
        const c = await context(q);
        const sub = await submit(q, c, await visitCard(q, c), { previous: 1 });
        const r = await resolve(q, c, sub, { kind: 'INVALIDATE', previous: 2 });
        await q.query('UPDATE job_card_activity_logs SET client_action_id = $2 WHERE id = $1', [r.activityId, randomUUID()]);
      }],
      ['offboarding change bound to another offboarding receipt for the same target', 'CHAIN_SET', async (q) => {
        const g = await approvedCycle(q);
        const otherActionId = randomUUID();
        const other = await receipt(q, g.c, g.c.manager, `USER_OFFBOARDING:${g.c.staffA}`, otherActionId);
        await q.query('UPDATE job_card_activity_logs SET meeting_proposal_receipt_id = $2 WHERE id = $1', [g.link.id, other]);
        await q.query(`UPDATE job_card_meeting_submission_resolutions
                          SET proposal_change_evidence = jsonb_set(proposal_change_evidence, '{0,receiptId}', to_jsonb($2::text))
                        WHERE id = $1`, [g.resolution.id, other]);
      }],
      ['offboarding change activity id of another card', 'CHAIN_SET', async (q) => {
        const g = await approvedCycle(q);
        await q.query('UPDATE job_card_activity_logs SET client_action_id = $2 WHERE id = $1',
          [g.link.id, `${g.link.receiptClientActionId}:follow-up:${g.child}`]);
      }],
      ['sale submit participant completed at another instant', 'SALE_LINKS', async (q) => {
        const g = await pairCycle(q);
        await q.query(`UPDATE job_card_lifecycle_intents
                          SET completed_at = completed_at + interval '1 millisecond' WHERE id = $1`, [g.sub.saleIntentId]);
      }],
      ['sale resolution participant completed at another instant', 'SALE_LINKS', async (q) => {
        const g = await pairCycle(q);
        await q.query(`UPDATE job_card_lifecycle_intents
                          SET completed_at = completed_at - interval '1 second' WHERE id = $1`, [g.resolution.saleIntentId]);
      }],
    ];
    for (const [label, category, mutate] of cases) {
      it(`${category}: ${label}`, async () => {
        await inTransaction(async (q) => {
          await mutate(q);
          await expectCategory(q, category);
        });
      });
    }
  });

  describe('P1-04 — causal version order', () => {
    it('VERSION_ORDER: a resolution before its submit', async () => {
      await inTransaction(async (q) => {
        const c = await context(q);
        const sub = await submit(q, c, await visitCard(q, c), { previous: 11 });
        await resolve(q, c, sub, { kind: 'APPROVE', previous: 8 });
        await expectCategory(q, 'VERSION_ORDER');
      });
    });

    it('VERSION_ORDER: a resolution before the last proposal change', async () => {
      await inTransaction(async (q) => {
        const c = await context(q);
        const sub = await submit(q, c, await visitCard(q, c), { previous: 11, aGroup: group(c, c.staffA) });
        const link = await change(q, c, sub, {
          previous: sub.activityId, before: group(c, c.staffA), after: group(c, c.staffB), from: 13,
        });
        await resolve(q, c, sub, { kind: 'REQUEST_REVISION', previous: 12, chain: [link] });
        await expectCategory(q, 'VERSION_ORDER');
      });
    });

    it('VERSION_ORDER: a later submit before the earlier cycle closed, or after an unresolved cycle', async () => {
      await inTransaction(async (q) => {
        const c = await context(q);
        const card = await visitCard(q, c);
        const first = await submit(q, c, card, { previous: 1 });
        await resolve(q, c, first, { kind: 'REQUEST_REVISION', previous: 4 });
        const second = await submit(q, c, card, { previous: 3 });
        await resolve(q, c, second, { kind: 'REQUEST_REVISION', previous: 6 });
        await expectCategory(q, 'VERSION_ORDER');
      });
      await inTransaction(async (q) => {
        const c = await context(q);
        const card = await visitCard(q, c);
        await submit(q, c, card, { previous: 1 });
        const second = await submit(q, c, card, { previous: 5 });
        await resolve(q, c, second, { kind: 'REQUEST_REVISION', previous: 6 });
        await expectCategory(q, 'VERSION_ORDER');
      });
    });

    it('accepts version gaps between submit, changes and resolution', async () => {
      await inTransaction(async (q) => {
        const c = await context(q);
        const card = await visitCard(q, c);
        const sub = await submit(q, c, card, { previous: 2, aGroup: group(c, c.staffA) });
        const one = await change(q, c, sub, {
          previous: sub.activityId, before: group(c, c.staffA), after: group(c, c.staffB), from: 7,
        });
        const two = await change(q, c, sub, {
          previous: one.id, before: group(c, c.staffB), after: group(c, c.staffA), from: 11,
        });
        await resolve(q, c, sub, { kind: 'APPROVE', previous: 20, chain: [one, two] });
        const next = await submit(q, c, card, { previous: 30 });
        await resolve(q, c, next, { kind: 'CANCEL', previous: 31 });
        await passes(q);
      });
    });
  });

  describe('PG07d / PG12c — chain set on open and non-APPROVE cycles', () => {
    const stray = async (q: PoolClient, c: Ctx, sub: Submission) => change(q, c, sub, {
      previous: sub.activityId, before: group(c, c.staffA), after: group(c, c.staffA), from: 2,
    });

    it('CHAIN_SET: a bound change off the tip chain in an open cycle', async () => {
      await inTransaction(async (q) => {
        const c = await context(q);
        const sub = await submit(q, c, await visitCard(q, c), { previous: 1, aGroup: group(c, c.staffA) });
        await holdSlot(q, c, sub, sub.activityId);
        await stray(q, c, sub);
        await expectCategory(q, 'CHAIN_SET');
      });
    });

    for (const kind of ['REQUEST_REVISION', 'WITHDRAW_FROM_APPROVAL', 'CANCEL', 'INVALIDATE'] as const) {
      it(`CHAIN_SET: a bound change off the tip chain in a ${kind} cycle`, async () => {
        await inTransaction(async (q) => {
          const c = await context(q);
          const sub = await submit(q, c, await visitCard(q, c), { previous: 1, aGroup: group(c, c.staffA) });
          await stray(q, c, sub);
          await resolve(q, c, sub, { kind, previous: 4 });
          await expectCategory(q, 'CHAIN_SET');
        });
      });
    }

    it('CHAIN_SET: a change on the tip chain but bound to another snapshot', async () => {
      await inTransaction(async (q) => {
        const c = await context(q);
        const card = await visitCard(q, c);
        const first = await submit(q, c, card, { previous: 1, aGroup: group(c, c.staffA) });
        await resolve(q, c, first, { kind: 'REQUEST_REVISION', previous: 2 });
        const second = await submit(q, c, card, { previous: 4, aGroup: group(c, c.staffA) });
        const link = await change(q, c, second, {
          previous: second.activityId, before: group(c, c.staffA), after: group(c, c.staffB), from: 5,
          boundTo: first.id,
        });
        await holdSlot(q, c, second, link.id);
        await expectCategory(q, 'CHAIN_SET');
      });
    });
  });

  describe('PG08c — confirmation evidence', () => {
    it('CONFIRMATION: a correct digest over input that contradicts the snapshot', async () => {
      await inTransaction(async (q) => {
        const g = await approvedCycle(q);
        const wrong = canonicalFor(g.c, g.c.staffA).replace(g.c.customer, randomUUID());
        await q.query(`UPDATE job_card_meeting_submissions
                          SET confirmed_effect_canonical_input = $2, confirmed_effect_signature = $3 WHERE id = $1`,
        [g.sub.id, wrong, confirmationDigest(wrong)]);
        await expectCategory(q, 'CONFIRMATION');
      });
    });

    it('CONFIRMATION: a correct digest over a non-canonical format or an unsupported policy version', async () => {
      await inTransaction(async (q) => {
        const g = await approvedCycle(q);
        const spaced = canonicalFor(g.c, g.c.staffA).replace(',1,', ', 1,');
        await q.query(`UPDATE job_card_meeting_submissions
                          SET confirmed_effect_canonical_input = $2, confirmed_effect_signature = $3 WHERE id = $1`,
        [g.sub.id, spaced, confirmationDigest(spaced)]);
        await expectCategory(q, 'CONFIRMATION');
      });
      await inTransaction(async (q) => {
        const g = await approvedCycle(q);
        await q.query('UPDATE job_card_meeting_submissions SET confirmed_effect_policy_version = 2 WHERE id = $1', [g.sub.id]);
        await expectCategory(q, 'CONFIRMATION');
      });
    });

    it('SUBMIT_EVIDENCE: the marker and the confirmation quartet disagree in either direction', async () => {
      await inTransaction(async (q) => {
        const g = await approvedCycle(q);
        await q.query(`UPDATE job_card_activity_logs
                          SET metadata = jsonb_set(metadata, '{engHistory,effectConfirmationUsed}', 'false') WHERE id = $1`,
        [g.sub.activityId]);
        await expectCategory(q, 'SUBMIT_EVIDENCE');
      });
      await inTransaction(async (q) => {
        const g = await approvedCycle(q);
        await q.query(`UPDATE job_card_meeting_submissions
                          SET confirmed_effect_version = NULL, confirmed_effect_policy_version = NULL,
                              confirmed_effect_signature = NULL, confirmed_effect_canonical_input = NULL WHERE id = $1`,
        [g.sub.id]);
        await expectCategory(q, 'SUBMIT_EVIDENCE');
      });
    });
  });

  it('ORPHAN_MARKER: a SUBMIT marker without its snapshot', async () => {
    await inTransaction(async (q) => {
      const g = await approvedCycle(q);
      await insert(q, 'job_card_activity_logs', {
        organization_id: g.c.org, job_card_id: g.card, actor_id: g.c.staffA, event_type: 'JOB_SUBMITTED_FOR_APPROVAL',
        created_at: MEETING_AT,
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
      const g = await approvedCycle(q);
      await q.query(`UPDATE job_card_lifecycle_intents SET state = 'PENDING', completed_at = NULL WHERE id = $1`,
        [g.resolution.intentId]);
      await expectCategory(q, 'RESOLUTION_EVIDENCE');
    });
  });

  it('ABC: approval evidence array or B that does not match the chain, and a child from another source', async () => {
    await inTransaction(async (q) => {
      const g = await approvedCycle(q);
      await q.query(`UPDATE job_card_meeting_submission_resolutions SET proposal_change_evidence = '[]' WHERE id = $1`,
        [g.resolution.id]);
      await expectCategory(q, 'ABC');
    });
    await inTransaction(async (q) => {
      const g = await approvedCycle(q);
      await q.query('UPDATE job_card_meeting_submission_resolutions SET b_proposed_assignee_id = $2 WHERE id = $1',
        [g.resolution.id, g.c.staffA]);
      await expectCategory(q, 'ABC');
    });
    await inTransaction(async (q) => {
      const g = await approvedCycle(q);
      const otherSource = await visitCard(q, g.c);
      await q.query('UPDATE job_cards SET source_job_card_id = $2 WHERE id = $1', [g.child, otherSource]);
      await expectCategory(q, 'ABC');
    });
  });

  it('SALE_LINKS: a snapshot sale participant intent that belongs to another card', async () => {
    await inTransaction(async (q) => {
      const g = await pairCycle(q);
      await q.query('UPDATE job_card_lifecycle_intents SET job_card_id = $2 WHERE id = $1', [g.sub.saleIntentId, g.card]);
      await expectCategory(q, 'SALE_LINKS');
    });
  });

  it('CURRENT_CYCLE: a waiting card whose marked current cycle is already closed', async () => {
    await inTransaction(async (q) => {
      const g = await approvedCycle(q);
      await q.query(`UPDATE job_cards SET status = 'WAITING_APPROVAL', staff_completed_at = $2, staff_completed_by = $3
                      WHERE id = $1`, [g.card, MEETING_AT, g.c.staffA]);
      await q.query(`UPDATE job_card_activity_logs SET created_at = now() + interval '1 day' WHERE id = $1`,
        [g.sub.activityId]);
      await expectCategory(q, 'CURRENT_CYCLE');
    });
  });
});
