import { readOpenCycle } from '../job-cards/meeting-resolution.js';
import { meetingHistoryIntegrityViolation, type EngHistoryProposalChangeEvidence } from '../job-cards/meeting-history-evidence.js';
import { addressDigest } from './address-reservation.js';
import { outcomeWriterGeneration } from '../job-cards/outcome-generation.js';
import { createHash } from 'node:crypto';

import type { Pool, PoolClient } from 'pg';

import { AppError } from '../../errors/index.js';
import { retireStaffIdentity } from './retire-identity.js';
import type { SafeUser } from '../auth/types.js';
import {
  canonicalScheduledEnd,
  JOB_CALENDAR_OCCUPIED_ENDS_AT_SQL,
} from '../job-cards/job-card-duration.js';
import { findStaffOccupancyConflicts } from '../job-cards/occupancy.js';
import { isTerminalJobStatus } from '../job-cards/policy.js';
import {
  decideAssignmentOfferOpen,
  isAssignmentOfferJobType,
  nextAssignmentOfferOpenedAt,
} from '../job-cards/assignment-offer-policy.js';
import { materializeLateStartIfBreached, overdueRevisionMissingError } from '../job-cards/overdue-breach-producer.js';
import { PostgresJobCardTransaction } from '../job-cards/repository.js';
import type { JobCardStatus, JobCardType } from '../job-cards/types.js';
import { acquireRealtimeOrderingLock } from '../realtime/ordering.js';
import { saleDeliveryContextHintSql } from '../realtime/repository.js';
import type { RealtimeEventPublisher } from '../realtime/event-bus.js';
import type { RealtimeService } from '../realtime/service.js';
import type { RealtimeEventRecord, RealtimeEventType } from '../realtime/types.js';

export const STAFF_OFFBOARDING_REASON_CODES = [
  'ACCESS_ENDED',
  'ROLE_CHANGED',
  'ACCOUNT_CORRECTION',
  'OTHER_ADMINISTRATIVE',
] as const;

export type StaffOffboardingReasonCode = (typeof STAFF_OFFBOARDING_REASON_CODES)[number];
export type OffboardingCustomerAction = 'REASSIGN' | 'UNASSIGN';
export type OffboardingReminderAction = 'TRANSFER' | 'CANCEL';

const ACTIVE_JOB_STATUSES = [
  'NEW',
  'ACCEPTED',
  'IN_PROGRESS',
  'WAITING_APPROVAL',
  'REVISION_REQUESTED',
] as const;

const WEEKLY_REPORT_BLOCKER_LIMIT = 50;
const WEEKLY_REPORT_BLOCKER_FROM = `FROM job_cards j
  LEFT JOIN weekly_reports r
    ON r.organization_id = j.organization_id AND r.job_card_id = j.id
 WHERE j.organization_id = $1 AND j.status = ANY($3::varchar[])
   AND (j.type = 'WEEKLY_REPORT' OR r.id IS NOT NULL)
   AND (j.assigned_to = $2 OR r.staff_user_id = $2)`;

type WeeklyReportBlockerRow = {
  id: string; status: JobCardStatus; version: number; assigned_to: string; type: string;
  report_id: string | null; staff_user_id: string | null;
  period_start: string | null; report_version: number | null;
};
export type WeeklyReportBlockerCursor = Readonly<{ jobCardId: string; periodStart: string | null }>;

function weeklyReportBlockerItem(row: WeeklyReportBlockerRow) {
  return {
    jobCardId: row.id, reportId: row.report_id, staffUserId: row.staff_user_id,
    assignedTo: row.assigned_to, periodStart: row.period_start, status: row.status,
    jobVersion: row.version, reportVersion: row.report_version,
    reason: row.report_id === null ? 'MISSING_REPORT'
      : row.type !== 'WEEKLY_REPORT' ? 'ROOT_TYPE_MISMATCH'
        : row.staff_user_id !== row.assigned_to ? 'OWNER_ASSIGNEE_MISMATCH' : 'UNFINISHED',
  };
}

type Queryable = Pick<Pool, 'query'> | Pick<PoolClient, 'query'>;

type UserSnapshot = Readonly<{
  id: string;
  organizationId: string;
  role: string;
  isActive: boolean;
  version: number;
}>;

export type StaffOffboardingPlan = Readonly<{
  target: UserSnapshot;
  jobs: readonly Readonly<{
    id: string;
    status: string;
    version: number;
    assignedTo: string;
    outcomeToken?: string;
  }>[];
  customers: readonly Readonly<{
    id: string;
    assignedStaffUserId: string;
    version: number;
  }>[];
  calendar: readonly Readonly<{
    id: string;
    assignedUserId: string;
    status: string;
    version: number;
    startsAt: string;
    endsAt: string;
  }>[];
  followUps: readonly Readonly<{
    jobCardId: string;
    proposedAssignee: string;
    proposedAt: string;
    version: number;
  }>[];
  reminders: readonly Readonly<{
    id: string;
    recipientUserId: string;
    state: string;
    remindAt: string;
    nextAttemptAt: string;
  }>[];
  jobConversations: readonly Readonly<{
    jobCardId: string;
    conversationId: string;
  }>[];
  sessions: Readonly<{ activeCount: number }>;
  planHash: string;
}>;

export type OffboardingDecisionInput = Readonly<{
  clientActionId: string;
  planHash: string;
  reasonCode: StaffOffboardingReasonCode;
  jobDecisions: readonly Readonly<{ jobCardId: string; replacementUserId: string }>[];
  calendarDecisions: readonly Readonly<{ calendarEventId: string; replacementUserId: string }>[];
  followUpDecisions: readonly Readonly<{ jobCardId: string; replacementUserId: string }>[];
  customerDecisions: readonly Readonly<{
    customerId: string;
    action: OffboardingCustomerAction;
    replacementUserId?: string;
  }>[];
  reminderDecisions: readonly Readonly<{
    reminderId: string;
    action: OffboardingReminderAction;
    replacementUserId?: string;
  }>[];
}>;

type OffboardingDecisionWithTarget = OffboardingDecisionInput & Readonly<{
  targetUserId: string;
}>;

export type OffboardingSummary = Readonly<{
  jobCardsTransferred: number;
  customersReassigned: number;
  customersUnassigned: number;
  calendarAssignmentsTransferred: number;
  followUpAssignmentsTransferred: number;
  remindersHandled: number;
}>;

export type OffboardingResponse = Readonly<{
  status: 'OFFBOARDED';
  targetUserId: string;
  planHash: string;
  summary: OffboardingSummary;
}>;

function forbidden() {
  return new AppError('FORBIDDEN', 403, 'Bu işlem için yetkiniz yok.');
}

function notFound() {
  return new AppError('USER_NOT_FOUND', 404, 'Kullanıcı bulunamadı.');
}

function validation(message: string) {
  return new AppError('VALIDATION_ERROR', 400, message);
}

function sha256(value: string) {
  return createHash('sha256').update(value).digest('hex');
}

function sortById<T extends { id: string }>(items: readonly T[]) {
  return [...items].sort((a, b) => a.id.localeCompare(b.id));
}

function canonicalPlan(plan: Omit<StaffOffboardingPlan, 'planHash'>) {
  return {
    target: plan.target,
    jobs: sortById(plan.jobs),
    customers: sortById(plan.customers),
    calendar: sortById(plan.calendar),
    followUps: [...plan.followUps].sort((a, b) => a.jobCardId.localeCompare(b.jobCardId)),
    reminders: sortById(plan.reminders),
    jobConversations: [...plan.jobConversations].sort((a, b) => a.conversationId.localeCompare(b.conversationId)),
  };
}

export function computeStaffOffboardingPlanHash(plan: Omit<StaffOffboardingPlan, 'planHash'>) {
  return sha256(JSON.stringify(canonicalPlan(plan)));
}

// PostgreSQL compares UUID bytes and returns lowercase, hyphenated text.
// Use the same representation before partitioning the staff locks around
// the actor, deduplicating replacements or constructing a receipt key.
function canonicalUuid(value: string): string {
  if (typeof value !== 'string') throw validation('Geçersiz UUID.');
  const text = value.startsWith('{') && value.endsWith('}') ? value.slice(1, -1) : value;
  // PostgreSQL also accepts omitted separators and groups of four digits.
  if (!/^(?:[0-9a-f]{4}-?){7}[0-9a-f]{4}$/i.test(text)) throw validation('Geçersiz UUID.');
  const hex = text.replaceAll('-', '').toLowerCase();
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
}

function normalizeDecisionIds(input: OffboardingDecisionInput): OffboardingDecisionInput {
  const job = (item: OffboardingDecisionInput['jobDecisions'][number]) => ({
    ...item, jobCardId: canonicalUuid(item.jobCardId), replacementUserId: canonicalUuid(item.replacementUserId),
  });
  const optional = (id?: string) => id === undefined ? undefined : canonicalUuid(id);
  return {
    ...input,
    jobDecisions: input.jobDecisions.map(job),
    followUpDecisions: input.followUpDecisions.map(job),
    calendarDecisions: input.calendarDecisions.map(item => ({
      ...item, calendarEventId: canonicalUuid(item.calendarEventId), replacementUserId: canonicalUuid(item.replacementUserId),
    })),
    customerDecisions: input.customerDecisions.map(item => ({
      ...item, customerId: canonicalUuid(item.customerId), replacementUserId: optional(item.replacementUserId),
    })),
    reminderDecisions: input.reminderDecisions.map(item => ({
      ...item, reminderId: canonicalUuid(item.reminderId), replacementUserId: optional(item.replacementUserId),
    })),
  };
}

function canonicalDecisions(input: OffboardingDecisionWithTarget) {
  return {
    targetUserId: input.targetUserId,
    planHash: input.planHash,
    reasonCode: input.reasonCode,
    jobDecisions: sortById(input.jobDecisions.map((item) => ({ id: item.jobCardId, replacementUserId: item.replacementUserId }))),
    calendarDecisions: sortById(input.calendarDecisions.map((item) => ({ id: item.calendarEventId, replacementUserId: item.replacementUserId }))),
    followUpDecisions: sortById(input.followUpDecisions.map((item) => ({ id: item.jobCardId, replacementUserId: item.replacementUserId }))),
    customerDecisions: sortById(input.customerDecisions.map((item) => ({ id: item.customerId, action: item.action, replacementUserId: item.replacementUserId ?? null }))),
    reminderDecisions: sortById(input.reminderDecisions.map((item) => ({ id: item.reminderId, action: item.action, replacementUserId: item.replacementUserId ?? null }))),
  };
}

export function computeStaffOffboardingRequestHash(input: OffboardingDecisionWithTarget) {
  return sha256(JSON.stringify(canonicalDecisions(input)));
}

function assertAdmin(actor: SafeUser) {
  if (actor.role !== 'ADMIN') throw forbidden();
}

function assertReasonCode(value: unknown): asserts value is StaffOffboardingReasonCode {
  if (!STAFF_OFFBOARDING_REASON_CODES.includes(value as StaffOffboardingReasonCode)) {
    throw validation('reasonCode geçersizdir.');
  }
}

function assertActionId(value: string) {
  if (!value.trim() || value.length > 255) throw validation('clientActionId geçersizdir.');
}

function asUser(row: {
  id: string; organization_id: string; role: string; is_active: boolean; version: number;
}): UserSnapshot {
  return {
    id: row.id,
    organizationId: row.organization_id,
    role: row.role,
    isActive: row.is_active,
    version: row.version,
  };
}

/**
 * SALE-003.1B P2-01b: the published record mirrors what the insert stored.
 * `resource_keys` comes back from the database, so it already carries the
 * hidden linked-delivery hint. The bus only routes the wake-up; every client
 * payload is still produced by replay under current access.
 */
function appendedJobCardEvent(
  row: { id: string; resource_keys: string[] },
  input: {
    organizationId: string;
    sourceActivityId: string;
    type: RealtimeEventType;
    entityId: string;
    actorUserId: string;
    audienceUserIds: readonly string[];
    occurredAt: Date;
  },
): RealtimeEventRecord {
  return {
    id: BigInt(row.id),
    organizationId: input.organizationId,
    sourceActivityId: input.sourceActivityId,
    messagingActivityId: null,
    type: input.type,
    entityType: 'job-card',
    entityId: input.entityId,
    actorUserId: input.actorUserId,
    audience: { roles: ['ADMIN', 'MANAGER'], userIds: input.audienceUserIds },
    resourceKeys: row.resource_keys,
    occurredAt: input.occurredAt,
  };
}

export class PostgresStaffOffboardingService {
  constructor(
    private readonly pool: Pool,
    private readonly realtime?: Pick<RealtimeService, 'disconnectUser'>,
    private readonly now: () => Date = () => new Date(),
    /**
     * JOB-010 release 2b: when the assignment acceptance window is enabled, an
     * offboarding transfer of a NEW/ACCEPTED job opens an assignment offer for
     * the replacement (and notifies them), exactly like a management
     * reassignment.
     */
    private readonly assignmentWindow: Readonly<{ enabled: boolean }> = { enabled: false },
    /**
     * Staff occupancy is core and always counts jobs; manual calendar events
     * count only when the calendar module is enabled.
     */
    private readonly calendar: Readonly<{ enabled: boolean }> = { enabled: false },
    /**
     * SALE-003.1B P2-01b: the job-card events this service appends are
     * published after commit, exactly like every other producer, so a connected
     * sale owner is woken live instead of waiting for a reconnect. Publishing is
     * a transport concern only: the stored event and its audience are unchanged.
     */
    private readonly publisher?: RealtimeEventPublisher,
  ) {}

  async preview(actor: SafeUser, targetUserId: string): Promise<StaffOffboardingPlan> {
    assertAdmin(actor);
    const actorRow = await this.pool.query<{ role: string; is_active: boolean }>(
      `SELECT role, is_active FROM users WHERE organization_id = $1 AND id = $2`,
      [actor.organizationId, actor.id],
    );
    if (actorRow.rows[0]?.role !== 'ADMIN' || actorRow.rows[0]?.is_active !== true) throw forbidden();
    const target = await this.pool.query<{
      id: string; organization_id: string; role: string; is_active: boolean; version: number;
    }>(
      `SELECT id, organization_id, role, is_active, version
         FROM users WHERE organization_id = $1 AND id = $2`,
      [actor.organizationId, targetUserId],
    );
    const row = target.rows[0];
    if (!row) throw notFound();
    if (row.role !== 'STAFF') throw new AppError('OFFBOARDING_TARGET_NOT_STAFF', 409, 'Offboarding hedefi Staff olmalıdır.');
    return this.readPlan(this.pool, asUser(row), false);
  }

  async listWeeklyReportBlockers(
    actor: SafeUser, targetUserId: string, limit: number, after: WeeklyReportBlockerCursor | null,
  ) {
    assertAdmin(actor);
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
      const actorRow = await client.query<{ role: string; is_active: boolean }>(
        `SELECT role, is_active FROM users WHERE organization_id = $1 AND id = $2`,
        [actor.organizationId, actor.id],
      );
      if (actorRow.rows[0]?.role !== 'ADMIN' || actorRow.rows[0]?.is_active !== true) throw forbidden();
      const target = await client.query<{ role: string }>(
        `SELECT role FROM users WHERE organization_id = $1 AND id = $2`,
        [actor.organizationId, targetUserId],
      );
      if (!target.rows[0]) throw notFound();
      if (target.rows[0].role !== 'STAFF') {
        throw new AppError('OFFBOARDING_TARGET_NOT_STAFF', 409, 'Offboarding hedefi Staff olmalıdır.');
      }
      const args = [actor.organizationId, targetUserId, ACTIVE_JOB_STATUSES];
      const count = await client.query<{ total: string }>(
        `SELECT COUNT(*)::text AS total ${WEEKLY_REPORT_BLOCKER_FROM}`, args,
      );
      const page = await client.query<WeeklyReportBlockerRow>(
        `SELECT j.id, j.status, j.version, j.assigned_to, j.type,
                r.id AS report_id, r.staff_user_id, r.period_start::text,
                r.version AS report_version
           ${WEEKLY_REPORT_BLOCKER_FROM}
          AND ($4::uuid IS NULL
            OR ($5::date IS NULL AND r.period_start IS NULL AND j.id > $4::uuid)
            OR ($5::date IS NOT NULL AND (
              r.period_start > $5::date
              OR (r.period_start = $5::date AND j.id > $4::uuid)
              OR r.period_start IS NULL)))
          ORDER BY r.period_start NULLS LAST, j.id
          LIMIT $6`,
        [...args, after?.jobCardId ?? null, after?.periodStart ?? null, limit + 1],
      );
      await client.query('COMMIT');
      return {
        total: Number(count.rows[0]!.total), limit, hasMore: page.rows.length > limit,
        items: page.rows.slice(0, limit).map(weeklyReportBlockerItem),
      };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async execute(user: SafeUser, target: string, original: OffboardingDecisionInput): Promise<OffboardingResponse> {
    assertAdmin(user);
    assertActionId(original.clientActionId);
    assertReasonCode(original.reasonCode);
    if (!/^[0-9a-f]{64}$/.test(original.planHash)) throw validation('planHash geçersizdir.');

    const actor = { ...user, id: canonicalUuid(user.id), organizationId: canonicalUuid(user.organizationId) };
    const targetUserId = canonicalUuid(target);
    const input = normalizeDecisionIds(original);
    const requestHash = computeStaffOffboardingRequestHash({ ...input, targetUserId });
    // Earlier successful transfers used the database target ID but could
    // hash replacement IDs exactly as supplied. Only replay may use that hash.
    const legacyHash = computeStaffOffboardingRequestHash({ ...original, targetUserId });
    for (let attempt = 0; ; attempt += 1) {
      try {
        return await this.executeOnce(actor, targetUserId, input, requestHash, legacyHash);
      } catch (error) {
        if ((error as { code?: string }).code !== '40001' || attempt >= 2) throw error;
      }
    }
  }

  private async executeOnce(actor: SafeUser, targetUserId: string, input: OffboardingDecisionInput,
    requestHash: string, legacyHash: string): Promise<OffboardingResponse> {
    const client = await this.pool.connect();
    let committed = false;
    try {
      // Lock all User rows before any mutable responsibility row. READ
      // COMMITTED is intentional: the conflict statements issued after a
      // replacement lock must observe commits that won while this transaction
      // was waiting for that lock.
      await client.query('BEGIN ISOLATION LEVEL READ COMMITTED');
      const replacementIds = this.replacementIds(input);
      // Place the actor's shared lock between the two sorted staff ranges.
      // A foreign key referencing the admin must still be able to take KEY SHARE.
      const staffIds = [...new Set([targetUserId, ...replacementIds])].sort();
      const lockStaff = async (ids: string[]) => ids.length ? (await client.query<{
        id: string; organization_id: string; role: string; is_active: boolean; version: number; address_digest: string;
      }>(
        `SELECT id, organization_id, role, is_active, version,
                ${addressDigest('users', 'email')} AS address_digest FROM users
          WHERE organization_id = $1 AND id = ANY($2::uuid[])
          ORDER BY id FOR UPDATE`,
        [actor.organizationId, ids],
      )).rows : [];
      const lockedUsers = await lockStaff(staffIds.filter(id => id < actor.id));
      const { rows: [admin] } = await client.query<{ role: string; is_active: boolean }>(
        `SELECT role, is_active FROM users WHERE organization_id = $1 AND id = $2 FOR SHARE`,
        [actor.organizationId, actor.id],
      );
      if (admin?.role !== 'ADMIN' || !admin.is_active) throw forbidden();
      lockedUsers.push(...await lockStaff(staffIds.filter(id => id > actor.id)));
      if (targetUserId === actor.id) throw new AppError('OFFBOARDING_TARGET_NOT_STAFF', 409, 'Offboarding hedefi Staff olmalıdır.');
      const lockedTarget = lockedUsers.find(item => item.id === targetUserId);
      if (!lockedTarget) throw notFound();
      const operationKey = `USER_OFFBOARDING:${targetUserId}`;
      const receipt = await client.query<{
        status: string; request_hash: string | null; status_code: number | null; response_body: OffboardingResponse | null;
      }>(
        `SELECT status, request_hash, status_code, response_body
           FROM processed_actions
          WHERE organization_id = $1 AND user_id = $2
            AND client_action_id = $3 AND operation_key = $4`,
        [actor.organizationId, actor.id, input.clientActionId, operationKey],
      );
      const existing = receipt.rows[0];
      if (existing) {
        if (existing.request_hash !== requestHash
          && !(existing.status === 'completed' && existing.response_body && existing.request_hash === legacyHash)) {
          throw new AppError('CLIENT_ACTION_REUSED', 409, 'clientActionId farklı bir işlem için kullanılamaz.');
        }
        if (existing.status === 'completed' && existing.response_body) {
          await client.query('COMMIT');
          committed = true;
          return existing.response_body;
        }
        throw new AppError('ACTION_IN_PROGRESS', 409, 'Aynı işlem halen devam ediyor.');
      }

      await client.query(
        `INSERT INTO processed_actions
          (organization_id, user_id, client_action_id, operation_key, status, request_hash)
         VALUES ($1, $2, $3, $4, 'processing', $5)
         ON CONFLICT (organization_id, user_id, client_action_id, operation_key) DO NOTHING`,
        [actor.organizationId, actor.id, input.clientActionId, operationKey, requestHash],
      );
      const claimed = await client.query<{ status: string; request_hash: string | null; response_body: OffboardingResponse | null }>(
        `SELECT status, request_hash, response_body FROM processed_actions
          WHERE organization_id = $1 AND user_id = $2 AND client_action_id = $3 AND operation_key = $4
          FOR UPDATE`,
        [actor.organizationId, actor.id, input.clientActionId, operationKey],
      );
      const claim = claimed.rows[0];
      if (!claim || claim.request_hash !== requestHash) throw new AppError('CLIENT_ACTION_REUSED', 409, 'clientActionId farklı bir işlem için kullanılamaz.');
      if (claim.status === 'completed' && claim.response_body) {
        await client.query('COMMIT');
        committed = true;
        return claim.response_body;
      }
      if (claim.status !== 'processing') throw new AppError('ACTION_IN_PROGRESS', 409, 'Aynı işlem halen devam ediyor.');

      if (lockedTarget.role !== 'STAFF') throw new AppError('OFFBOARDING_TARGET_NOT_STAFF', 409, 'Offboarding hedefi Staff olmalıdır.');
      if (!lockedTarget.is_active) throw new AppError('USER_ALREADY_INACTIVE', 409, 'Staff zaten pasiftir.');

      const currentPlan = await this.readPlan(client, asUser(lockedTarget), true);
      if (currentPlan.planHash !== input.planHash) throw new AppError('STALE_PLAN', 409, 'Offboarding planı güncel değil.');
      this.validateDecisions(currentPlan, input);

      const replacements = lockedUsers.filter(item => item.id !== targetUserId);
      if (replacements.length !== replacementIds.length
        || replacements.some((item) => item.role !== 'STAFF' || !item.is_active)) {
        throw new AppError('INVALID_REPLACEMENT_STAFF', 409, 'Replacement Staff geçersiz veya aktif değil.');
      }

      const appended: RealtimeEventRecord[] = [];
      const deferred: Array<(receipt: string) => Promise<void>> = [];
      const summary = await this.applyMutations(client, actor, targetUserId, input, currentPlan, appended, deferred);
      const { removedAvatar, retired } = await retireStaffIdentity(client, actor.organizationId, targetUserId, this.now());
      if (removedAvatar) {
        await client.query(
          `INSERT INTO audit_events
            (organization_id, actor_user_id, subject_type, subject_id, event_type, old_value, new_value, metadata)
           VALUES ($1, $2, 'USER', $3, 'USER_AVATAR_REMOVED', $4::jsonb, NULL, $5::jsonb)`,
          [
            actor.organizationId,
            actor.id,
            targetUserId,
            JSON.stringify({
              sha256: removedAvatar.sha256,
              contentType: removedAvatar.content_type,
              byteSize: removedAvatar.byte_size,
            }),
            JSON.stringify({ reason: 'OFFBOARDING' }),
          ],
        );
      }

      await client.query(
        `INSERT INTO audit_events
          (organization_id, actor_user_id, subject_type, subject_id, event_type, old_value, new_value, metadata)
         VALUES ($1, $2, 'USER', $3, 'USER_OFFBOARDED', $4::jsonb, $5::jsonb, $6::jsonb)`,
        [
          actor.organizationId,
          actor.id,
          targetUserId,
          JSON.stringify({ role: 'STAFF', isActive: true }),
          JSON.stringify({ role: 'STAFF', isActive: false }),
          JSON.stringify({
            targetUserId, reasonCode: input.reasonCode, previousRole: 'STAFF', responsibilitySummary: summary,
            addressReservationVersion: retired.version,
            addressDigest: lockedTarget.address_digest, alias: retired.email,
          }),
        ],
      );

      const response: OffboardingResponse = {
        status: 'OFFBOARDED', targetUserId, planHash: input.planHash, summary,
      };
      const completed = await client.query<{ id: string }>(
        `UPDATE processed_actions SET status = 'completed', status_code = 200,
            response_body = $2::jsonb, completed_at = $3
          WHERE organization_id = $1 AND user_id = $4
            AND client_action_id = $5 AND operation_key = $6 RETURNING id`,
        [actor.organizationId, JSON.stringify(response), this.now(), actor.id, input.clientActionId, operationKey],
      );
      // Migration 087 freezes a linked receipt as soon as its activity exists.
      for (const write of deferred) await write(completed.rows[0]!.id);
      await client.query('COMMIT');
      committed = true;
      // SALE-003.1B P2-01b: the job-card events this transaction appended are
      // published only after commit, exactly like the JobCardService producers.
      // Without this a linked delivery's transfer stayed invisible to connected
      // clients until their next reconnect.
      for (const event of appended) {
        try { this.publisher?.publish(event); } catch { /* transport is not authoritative */ }
      }
      try { this.realtime?.disconnectUser(actor.organizationId, targetUserId); } catch { /* durable state is authoritative */ }
      return response;
    } catch (error) {
      if (!committed) await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }

  private replacementIds(input: OffboardingDecisionInput) {
    return [...new Set([
      ...input.jobDecisions.map((item) => item.replacementUserId),
      ...input.calendarDecisions.map((item) => item.replacementUserId),
      ...input.followUpDecisions.map((item) => item.replacementUserId),
      ...input.customerDecisions.flatMap((item) => item.replacementUserId ? [item.replacementUserId] : []),
      ...input.reminderDecisions.flatMap((item) => item.replacementUserId ? [item.replacementUserId] : []),
    ])].sort();
  }

  private validateDecisions(plan: StaffOffboardingPlan, input: OffboardingDecisionInput) {
    const exact = (actual: readonly string[], expected: readonly string[], label: string) => {
      const a = [...actual].sort();
      const e = [...expected].sort();
      if (a.length !== e.length || a.some((value, index) => value !== e[index])) throw validation(`${label} kararları eksik veya fazladır.`);
    };
    exact(input.jobDecisions.map((item) => item.jobCardId), plan.jobs.map((item) => item.id), 'JobCard');
    exact(input.calendarDecisions.map((item) => item.calendarEventId), plan.calendar.map((item) => item.id), 'Calendar');
    exact(input.followUpDecisions.map((item) => item.jobCardId), plan.followUps.map((item) => item.jobCardId), 'Follow-up');
    exact(input.customerDecisions.map((item) => item.customerId), plan.customers.map((item) => item.id), 'Customer');
    exact(input.reminderDecisions.map((item) => item.reminderId), plan.reminders.map((item) => item.id), 'Reminder');
    for (const item of [...input.jobDecisions, ...input.calendarDecisions, ...input.followUpDecisions]) {
      if (!item.replacementUserId?.trim()) throw validation('Her transfer kararı için replacementUserId zorunludur.');
    }
    if (new Set(input.jobDecisions.map((item) => item.jobCardId)).size !== input.jobDecisions.length) throw validation('JobCard kararı tekrarlanamaz.');
    if (new Set(input.calendarDecisions.map((item) => item.calendarEventId)).size !== input.calendarDecisions.length) throw validation('Calendar kararı tekrarlanamaz.');
    if (new Set(input.followUpDecisions.map((item) => item.jobCardId)).size !== input.followUpDecisions.length) throw validation('Follow-up kararı tekrarlanamaz.');
    if (new Set(input.customerDecisions.map((item) => item.customerId)).size !== input.customerDecisions.length) throw validation('Customer kararı tekrarlanamaz.');
    if (new Set(input.reminderDecisions.map((item) => item.reminderId)).size !== input.reminderDecisions.length) throw validation('Reminder kararı tekrarlanamaz.');
    for (const item of input.customerDecisions) {
      if (item.action !== 'REASSIGN' && item.action !== 'UNASSIGN') throw validation('Customer kararı geçersizdir.');
      if (item.action === 'REASSIGN' && !item.replacementUserId) throw validation('REASSIGN için replacementUserId zorunludur.');
      if (item.action === 'UNASSIGN' && item.replacementUserId) throw validation('UNASSIGN replacementUserId içeremez.');
    }
    for (const item of input.reminderDecisions) {
      if (item.action !== 'TRANSFER' && item.action !== 'CANCEL') throw validation('Reminder kararı geçersizdir.');
      if (item.action === 'TRANSFER' && !item.replacementUserId) throw validation('TRANSFER için replacementUserId zorunludur.');
      if (item.action === 'CANCEL' && item.replacementUserId) throw validation('CANCEL replacementUserId içeremez.');
    }
  }

  private async applyMutations(
    client: PoolClient,
    actor: SafeUser,
    targetUserId: string,
    input: OffboardingDecisionInput,
    plan: StaffOffboardingPlan,
    appended: RealtimeEventRecord[],
    deferred: Array<(receipt: string) => Promise<void>>,
  ): Promise<OffboardingSummary> {
    const jobDecision = new Map(input.jobDecisions.map((item) => [item.jobCardId, item.replacementUserId]));
    const followUpDecision = new Map(input.followUpDecisions.map((item) => [item.jobCardId, item.replacementUserId]));
    const currentJobs = new Map(plan.jobs.map((item) => [item.id, item]));
    const currentFollowUps = new Map(plan.followUps.map((item) => [item.jobCardId, item]));
    for (const jobId of [...new Set([...jobDecision.keys(), ...followUpDecision.keys()])].sort()) {
      const replacementForJob = jobDecision.get(jobId);
      const previousJob = currentJobs.get(jobId);
      let transferredJob: {
        type: JobCardType | null;
        scheduledAt: string | null;
        scheduledEndsAt: string | null;
      } | null = null;
      if (replacementForJob) {
        await supersedePendingReview(client,actor.organizationId,actor.id,jobId,targetUserId,
          replacementForJob,input,previousJob?.outcomeToken);
        const jobInterval = await client.query<{
          type: JobCardType;
          scheduled_at: Date | null; scheduled_ends_at: Date | null; occupied_ends_at: Date | null;
        }>(
          `SELECT j.type, j.scheduled_at, j.scheduled_ends_at,
                  ${JOB_CALENDAR_OCCUPIED_ENDS_AT_SQL} AS occupied_ends_at
             FROM job_cards j WHERE j.organization_id = $1 AND j.id = $2`,
          [actor.organizationId, jobId],
        );
        const row = jobInterval.rows[0];
        const scheduledAt = row?.scheduled_at ? row.scheduled_at.toISOString() : null;
        const scheduledEndsAt = row?.scheduled_ends_at ? row.scheduled_ends_at.toISOString() : null;
        transferredJob = {
          type: row?.type ?? null,
          scheduledAt,
          scheduledEndsAt,
        };
        // JOB-007: the replacement is checked against the transferred job's
        // occupied interval; lateness below keeps the planned end.
        const occupiedEndsAt = row?.scheduled_ends_at && row.occupied_ends_at
          && row.scheduled_at && row.occupied_ends_at > row.scheduled_at
          ? row.occupied_ends_at.toISOString() : null;
        await this.assertJobCardAssignmentAvailable(client, actor.organizationId, replacementForJob, jobId, scheduledAt, occupiedEndsAt);
        if (previousJob?.status === 'ACCEPTED' && previousJob.assignedTo !== replacementForJob) {
          // Preserve an already-breached commitment against the old ownership
          // history before the current acceptance is cleared (JOB-006 / OVR-2).
          const breach = await materializeLateStartIfBreached(new PostgresJobCardTransaction(client), {
            organizationId: actor.organizationId, jobCardId: jobId, scheduledEndsAt,
            scheduleRevisionNo: null, revisionEffectiveAt: null, source: 'MUTATION', requestTime: this.now(),
          });
          if (breach.kind === 'unprovable' && breach.reason === 'REVISION_MISSING') throw overdueRevisionMissingError();
        }
      }
      const cycle = followUpDecision.has(jobId)
        ? await readOpenCycle(client, actor.organizationId, jobId) : null;
      if (cycle && (cycle.b?.proposedAssigneeId !== targetUserId
        || cycle.version !== currentFollowUps.get(jobId)?.version)) throw meetingHistoryIntegrityViolation();
      const updated = await client.query(
        `UPDATE job_cards SET
            status = CASE WHEN status = 'ACCEPTED' AND $2::uuid IS NOT NULL
              AND assigned_to IS DISTINCT FROM $2::uuid THEN 'NEW' ELSE status END,
            accepted_at = CASE WHEN status = 'ACCEPTED' AND $2::uuid IS NOT NULL
              AND assigned_to IS DISTINCT FROM $2::uuid THEN NULL ELSE accepted_at END,
            accepted_by = CASE WHEN status = 'ACCEPTED' AND $2::uuid IS NOT NULL
              AND assigned_to IS DISTINCT FROM $2::uuid THEN NULL ELSE accepted_by END,
            assigned_to = CASE WHEN $2::uuid IS NULL THEN assigned_to ELSE $2::uuid END,
            follow_up_proposed_assignee = CASE WHEN $3::uuid IS NULL THEN follow_up_proposed_assignee ELSE $3::uuid END,
            version = version + 1, updated_at = $4
          WHERE organization_id = $1 AND id = $5 AND status = ANY($7::varchar[])
            AND type <> 'WEEKLY_REPORT'
            AND NOT EXISTS (SELECT 1 FROM weekly_reports r
              WHERE r.organization_id = $1 AND r.job_card_id = $5)
            AND (assigned_to = $6 OR follow_up_proposed_assignee = $6)`,
        [actor.organizationId, jobDecision.get(jobId) ?? null, followUpDecision.get(jobId) ?? null, this.now(), jobId, targetUserId, ACTIVE_JOB_STATUSES],
      );
      if (updated.rowCount !== 1) throw new AppError('VERSION_CONFLICT', 409, 'JobCard başka bir işlem tarafından güncellendi.');
      const previousFollowUp = currentFollowUps.get(jobId);
      if (previousJob && jobDecision.get(jobId)
        && previousJob.assignedTo !== jobDecision.get(jobId)) {
        // Only touch the restricted v2 columns when a confirmed declaration exists.
        const tx = new PostgresJobCardTransaction(client);
        const details = await tx.getSubmissionMeetingDetails(actor.organizationId, jobId);
        if (details?.confirmation) await tx.invalidateMeetingEffect(actor.organizationId, jobId);
        // JOB-010 §1a: the transfer reassigns ownership, so a live early-start
        // authorization held by the offboarded Staff member is voided one-way
        // in this same transaction.
        await client.query(
          `UPDATE job_card_early_start_authorizations
              SET voided_at = $3, void_reason = 'OFFBOARDING_TRANSFER'
            WHERE organization_id = $1 AND job_card_id = $2
              AND voided_at IS NULL AND assignee_user_id = $4`,
          [actor.organizationId, jobId, this.now(), targetUserId],
        );
      }
      if (jobDecision.has(jobId) && previousJob) {
        appended.push(await this.appendJobAssignmentEffect(client, actor, input, jobId, previousJob.assignedTo, jobDecision.get(jobId)!,
          previousJob.status === 'ACCEPTED' && previousJob.assignedTo !== jobDecision.get(jobId)));
        // JOB-010 release 2b: a NEW/ACCEPTED transfer is a management
        // assignment, so the replacement receives an offer (compound rules:
        // no acknowledgement, a planned window that no longer fits is
        // recorded and withdrawn at once). Started jobs never get an offer.
        const nextAssignee = jobDecision.get(jobId)!;
        const resultingNew = previousJob.status === 'NEW'
          || (previousJob.status === 'ACCEPTED' && previousJob.assignedTo !== nextAssignee);
        if (this.assignmentWindow.enabled
          && resultingNew
          && transferredJob !== null
          && transferredJob.type !== null
          && isAssignmentOfferJobType(transferredJob.type)
          && transferredJob.scheduledAt !== null) {
          appended.push(...await this.appendAssignmentOfferEffect(client, actor, input, {
            jobCardId: jobId,
            assigneeUserId: nextAssignee,
            previousAssigneeUserId: previousJob.assignedTo,
            type: transferredJob.type,
            scheduledAt: transferredJob.scheduledAt,
            scheduledEndsAt: transferredJob.scheduledEndsAt,
          }));
        }
      }
      if (followUpDecision.has(jobId) && previousFollowUp) {
        const replacement = followUpDecision.get(jobId)!;
        const write = async (receiptId?: string) => {
          const link = cycle && cycle.b && receiptId ? {
            submission: cycle.id, tip: cycle.tip, receiptId,
            evidence: {
              evidenceVersion: 1, kind: 'PROPOSAL_CHANGE', source: 'STAFF_OFFBOARDING',
              previousJobVersion: cycle.version, resultingJobVersion: cycle.version + 1,
              before: cycle.b, after: { ...cycle.b, proposedAssigneeId: replacement },
            } satisfies EngHistoryProposalChangeEvidence,
          } : undefined;
          appended.push(await this.appendJobFieldsEffect(client, actor, input, jobId,
            { followUpProposedAssignee: previousFollowUp.proposedAssignee },
            { followUpProposedAssignee: replacement }, replacement, link));
          if (cycle) await readOpenCycle(client, actor.organizationId, jobId);
        };
        if (cycle) deferred.push(write);
        else await write();
      }
    }

    for (const decision of [...input.customerDecisions].sort((a, b) => a.customerId.localeCompare(b.customerId))) {
      const updated = await client.query(
        `UPDATE customers SET assigned_staff_user_id = $3, version = version + 1, updated_at = $4
          WHERE organization_id = $1 AND id = $2 AND assigned_staff_user_id = $5`,
        [actor.organizationId, decision.customerId, decision.action === 'REASSIGN' ? decision.replacementUserId : null, this.now(), targetUserId],
      );
      if (updated.rowCount !== 1) throw new AppError('VERSION_CONFLICT', 409, 'Customer başka bir işlem tarafından güncellendi.');
      await client.query(
        `INSERT INTO audit_events
          (organization_id, actor_user_id, subject_type, subject_id, event_type, old_value, new_value, metadata)
         VALUES ($1, $2, 'CUSTOMER', $3, 'CUSTOMER_ASSIGNEE_CHANGED', $4::jsonb, $5::jsonb, $6::jsonb)`,
        [actor.organizationId, actor.id, decision.customerId,
          JSON.stringify({ assignedStaffUserId: targetUserId }),
          JSON.stringify({ assignedStaffUserId: decision.action === 'REASSIGN' ? decision.replacementUserId : null }),
          JSON.stringify({ reason: 'STAFF_OFFBOARDED' })],
      );
    }
    for (const decision of [...input.calendarDecisions].sort((a, b) => a.calendarEventId.localeCompare(b.calendarEventId))) {
      const current = plan.calendar.find((item) => item.id === decision.calendarEventId);
      if (!current) throw new AppError('VERSION_CONFLICT', 409, 'Calendar kaydı başka bir işlem tarafından güncellendi.');
      await this.assertCalendarAssignmentAvailable(client, actor.organizationId, decision.replacementUserId, current);
      const updated = await client.query(
        `UPDATE calendar_events SET assigned_user_id = $3, updated_by = $4, version = version + 1, updated_at = $5
          WHERE organization_id = $1 AND id = $2 AND assigned_user_id = $6 AND status = 'ACTIVE'`,
        [actor.organizationId, decision.calendarEventId, decision.replacementUserId, actor.id, this.now(), targetUserId],
      );
      if (updated.rowCount !== 1) throw new AppError('VERSION_CONFLICT', 409, 'Calendar kaydı başka bir işlem tarafından güncellendi.');
      await this.appendCalendarAssignmentEffect(client, actor, input, decision.calendarEventId, decision.replacementUserId);
    }
    for (const decision of [...input.reminderDecisions].sort((a, b) => a.reminderId.localeCompare(b.reminderId))) {
      if (decision.action === 'TRANSFER') {
        const updated = await client.query(
          `UPDATE calendar_reminders SET recipient_user_id = $3, updated_at = $4
            WHERE organization_id = $1 AND id = $2 AND recipient_user_id = $5 AND state IN ('PENDING', 'CLAIMED')`,
          [actor.organizationId, decision.reminderId, decision.replacementUserId, this.now(), targetUserId],
        );
        if (updated.rowCount !== 1) throw new AppError('VERSION_CONFLICT', 409, 'Reminder başka bir işlem tarafından güncellendi.');
      } else {
        const updated = await client.query(
          `UPDATE calendar_reminders SET state = 'CANCELLED', cancelled_at = $3,
              lease_token = NULL, lease_until = NULL, updated_at = $3
            WHERE organization_id = $1 AND id = $2 AND recipient_user_id = $4 AND state IN ('PENDING', 'CLAIMED')`,
          [actor.organizationId, decision.reminderId, this.now(), targetUserId],
        );
        if (updated.rowCount !== 1) throw new AppError('VERSION_CONFLICT', 409, 'Reminder başka bir işlem tarafından güncellendi.');
      }
    }
    await this.syncJobConversations(client, actor, targetUserId, input, plan);
    return {
      jobCardsTransferred: input.jobDecisions.length,
      customersReassigned: input.customerDecisions.filter((item) => item.action === 'REASSIGN').length,
      customersUnassigned: input.customerDecisions.filter((item) => item.action === 'UNASSIGN').length,
      calendarAssignmentsTransferred: input.calendarDecisions.length,
      followUpAssignmentsTransferred: input.followUpDecisions.length,
      remindersHandled: input.reminderDecisions.length,
    };
  }

  private async appendJobAssignmentEffect(
    client: PoolClient,
    actor: SafeUser,
    input: OffboardingDecisionInput,
    jobCardId: string,
    previousAssignee: string,
    nextAssignee: string,
    acceptanceReset: boolean,
  ) {
    const activity = await client.query<{ id: string; created_at: Date }>(
      `INSERT INTO job_card_activity_logs
        (organization_id, job_card_id, actor_id, event_type, old_value, new_value, metadata, client_action_id)
       VALUES ($1, $2, $3, 'JOB_ASSIGNED', $4::jsonb, $5::jsonb, $6::jsonb, $7)
       RETURNING id, created_at`,
      [actor.organizationId, jobCardId, actor.id,
        JSON.stringify({ assignedTo: previousAssignee, ...(acceptanceReset ? { status: 'ACCEPTED' } : {}) }),
        JSON.stringify({ assignedTo: nextAssignee, ...(acceptanceReset ? { status: 'NEW' } : {}) }),
        JSON.stringify({ reason: 'STAFF_OFFBOARDED' }), `${input.clientActionId}:job:${jobCardId}`],
    );
    // FOUNDATION-1: authoritative ownership history rides the same database
    // transaction as the assigned_to mutation.
    await client.query(
      `INSERT INTO job_card_assignment_history
        (organization_id, job_card_id, from_user_id, to_user_id, changed_by, source, changed_at, activity_id)
       VALUES ($1, $2, $3, $4, $5, 'OFFBOARDING', $6, $7)`,
      [actor.organizationId, jobCardId, previousAssignee, nextAssignee, actor.id,
        activity.rows[0]!.created_at, activity.rows[0]!.id],
    );
    await acquireRealtimeOrderingLock(client, actor.organizationId);
    // JOB-010 release 2b: only while the assignment window is enabled does the
    // replacement receive the same `job.reassigned` notice a management
    // reassignment sends. With the flag off this keeps the release 2a surface
    // exactly: no notification row and unchanged realtime resource keys.
    // SALE-003.1B P2-01b: the only stored addition is the hidden, never
    // presented 'sale-delivery-context' hint, and only when the transferred
    // card is a delivery linked to a sale.
    const notifyReplacement = this.assignmentWindow.enabled;
    const realtime = await client.query<{ id: string; resource_keys: string[] }>(
      `INSERT INTO realtime_events
        (organization_id, source_activity_id, event_type, entity_type, entity_id, actor_user_id,
         audience_roles, audience_user_ids, resource_keys, created_at)
       VALUES ($1, $2, 'job.assignment_changed', 'job-card', $3::uuid, $4,
         ARRAY['ADMIN','MANAGER']::varchar(20)[], ARRAY[$5]::uuid[],
         ${saleDeliveryContextHintSql(`ARRAY['jobs','job:' || $3::text,'overview']
           || CASE WHEN $7::boolean THEN ARRAY['notifications']::text[] ELSE ARRAY[]::text[] END`,
    '$1', '$3')},
         $6)
       RETURNING id, resource_keys`,
      [actor.organizationId, activity.rows[0]!.id, jobCardId, actor.id,
        nextAssignee, activity.rows[0]!.created_at, notifyReplacement],
    );
    if (notifyReplacement) {
      await client.query(
        `INSERT INTO in_app_notifications
          (organization_id, recipient_user_id, source_realtime_event_id, kind,
           entity_type, entity_id, created_at)
         VALUES ($1, $2, $3, 'job.reassigned', 'job-card', $4::uuid, $5)
         ON CONFLICT (recipient_user_id, source_realtime_event_id) DO NOTHING`,
        [actor.organizationId, nextAssignee, realtime.rows[0]!.id, jobCardId,
          activity.rows[0]!.created_at],
      );
    }
    return appendedJobCardEvent(realtime.rows[0]!, {
      organizationId: actor.organizationId,
      sourceActivityId: activity.rows[0]!.id,
      type: 'job.assignment_changed',
      entityId: jobCardId,
      actorUserId: actor.id,
      audienceUserIds: [nextAssignee],
      occurredAt: activity.rows[0]!.created_at,
    });
  }

  /**
   * JOB-010 release 2b: offboarding transfer producer. Compound semantics:
   * it cannot ask for a past-start acknowledgement, and a planned window that
   * can no longer fit an on-time answer is recorded and closed at once as
   * `PLANNED_WINDOW_PASSED`, putting the job in the management list.
   */
  private async appendAssignmentOfferEffect(
    client: PoolClient,
    actor: SafeUser,
    input: OffboardingDecisionInput,
    offer: {
      jobCardId: string;
      assigneeUserId: string;
      previousAssigneeUserId: string;
      type: JobCardType;
      scheduledAt: string;
      scheduledEndsAt: string | null;
    },
  ): Promise<RealtimeEventRecord[]> {
    if (offer.assigneeUserId === actor.id) return [];
    const appended: RealtimeEventRecord[] = [];
    const requestTime = this.now();
    // The locked execute plan already holds this JobCard row for the transfer.
    const transaction = new PostgresJobCardTransaction(client);
    const latest = await transaction.getLatestAssignmentOffer(actor.organizationId, offer.jobCardId);
    const openedAt = nextAssignmentOfferOpenedAt(requestTime, latest?.openedAt ?? null);
    // JOB-010 §3: the planned interval is canonical when the row carries no
    // explicit end, exactly as the JobCardService producers compute it.
    const scheduledEndsAt = offer.scheduledEndsAt
      ?? canonicalScheduledEnd(offer.type, offer.scheduledAt);
    const decision = decideAssignmentOfferOpen({
      openedAt,
      scheduledAt: new Date(offer.scheduledAt),
      scheduledEndsAt: scheduledEndsAt === null ? null : new Date(scheduledEndsAt),
      direct: false,
      acknowledgement: null,
    });
    if (decision.kind === 'window-too-short' || decision.kind === 'acknowledgement-required') {
      // Unreachable for a compound producer (it never rejects); fail closed.
      throw new AppError('ASSIGNMENT_WINDOW_TOO_SHORT', 409, 'Planlanan zaman kabul için çok kısa.');
    }
    // A legacy OPEN row can sit behind a newer closed offer. Inspect it
    // separately so the canonical read cannot hide an ownership conflict.
    const openOffer = (await client.query<{ id: string; assignee_user_id: string }>(
      `SELECT id, assignee_user_id
         FROM job_card_assignment_offers
        WHERE organization_id = $1 AND job_card_id = $2 AND state = 'OPEN'
        FOR UPDATE`,
      [actor.organizationId, offer.jobCardId],
    )).rows[0];
    if (openOffer) {
      if (openOffer.assignee_user_id !== offer.previousAssigneeUserId) {
        throw new AppError('VERSION_CONFLICT', 409, 'Bu işin açık atama teklifi başka bir personele ait. Devirden önce teklifi inceleyin.');
      }
      const withdrawn = await transaction.closeAssignmentOffer({
        organizationId: actor.organizationId,
        jobCardId: offer.jobCardId,
        offerId: openOffer.id,
        expectedState: 'OPEN',
        state: 'WITHDRAWN',
        closedAt: openedAt,
        closedBy: actor.id,
        closeReason: 'OFFBOARDING_TRANSFER',
        closeText: null,
      });
      if (!withdrawn) {
        throw new AppError('VERSION_CONFLICT', 409, 'Açık atama teklifi başka bir işlem tarafından güncellendi.');
      }
      appended.push(await this.appendAssignmentOfferFact(client, actor, input, {
        jobCardId: offer.jobCardId,
        assigneeUserId: offer.assigneeUserId,
        event: 'JOB_ASSIGNMENT_OFFER_WITHDRAWN',
        metadata: { offerId: openOffer.id, closeReason: 'OFFBOARDING_TRANSFER' },
        at: openedAt,
        resourceKeySuffix: `offer-withdrawn:${openOffer.id}`,
      }));
    }
    const plannedWindowPassed = decision.kind === 'planned-window-passed';
    const inserted = await client.query<{ id: string; acceptance_due_at: Date }>(
      `INSERT INTO job_card_assignment_offers
          (organization_id, job_card_id, assignee_user_id, opened_at, opened_reason,
           opened_by, assignment_history_id, acceptance_due_at, urgent_reason,
           ack_code, ack_text, state, closed_at, closed_by, close_reason, close_text)
       VALUES ($1, $2, $3, $4, 'OFFBOARDING_TRANSFER', $5, NULL, $6, $7,
         NULL, NULL, $8::varchar(10), $9, $10, $11, NULL)
       RETURNING id, acceptance_due_at`,
      [actor.organizationId, offer.jobCardId, offer.assigneeUserId, openedAt, actor.id,
        decision.acceptanceDueAt, decision.urgentReason,
        plannedWindowPassed ? 'WITHDRAWN' : 'OPEN',
        plannedWindowPassed ? openedAt : null,
        plannedWindowPassed ? actor.id : null,
        plannedWindowPassed ? 'PLANNED_WINDOW_PASSED' : null],
    );
    const created = inserted.rows[0]!;
    appended.push(await this.appendAssignmentOfferFact(client, actor, input, {
      jobCardId: offer.jobCardId,
      assigneeUserId: offer.assigneeUserId,
      event: 'JOB_ASSIGNMENT_OFFER_OPENED',
      metadata: {
        offerId: created.id,
        openedReason: 'OFFBOARDING_TRANSFER',
        acceptanceDueAt: created.acceptance_due_at.toISOString(),
        urgentReason: decision.urgentReason,
      },
      at: openedAt,
      resourceKeySuffix: `offer-opened:${created.id}`,
    }));
    if (plannedWindowPassed) {
      appended.push(await this.appendAssignmentOfferFact(client, actor, input, {
        jobCardId: offer.jobCardId,
        assigneeUserId: offer.assigneeUserId,
        event: 'JOB_ASSIGNMENT_OFFER_WITHDRAWN',
        metadata: { offerId: created.id, closeReason: 'PLANNED_WINDOW_PASSED' },
        at: openedAt,
        resourceKeySuffix: `offer-window:${created.id}`,
      }));
    }
    return appended;
  }

  private async appendAssignmentOfferFact(
    client: PoolClient,
    actor: SafeUser,
    input: OffboardingDecisionInput,
    fact: {
      jobCardId: string;
      assigneeUserId: string;
      event: 'JOB_ASSIGNMENT_OFFER_OPENED' | 'JOB_ASSIGNMENT_OFFER_WITHDRAWN';
      metadata: Record<string, unknown>;
      at: Date;
      resourceKeySuffix: string;
    },
  ) {
    const activity = await client.query<{ id: string }>(
      `INSERT INTO job_card_activity_logs
        (organization_id, job_card_id, actor_id, event_type, metadata, client_action_id)
       VALUES ($1, $2, $3, $4, $5::jsonb, $6)
       RETURNING id`,
      [actor.organizationId, fact.jobCardId, actor.id, fact.event,
        JSON.stringify(fact.metadata),
        `${input.clientActionId}:${fact.resourceKeySuffix}`],
    );
    await acquireRealtimeOrderingLock(client, actor.organizationId);
    const realtime = await client.query<{ id: string; resource_keys: string[] }>(
      `INSERT INTO realtime_events
        (organization_id, source_activity_id, event_type, entity_type, entity_id, actor_user_id,
         audience_roles, audience_user_ids, resource_keys, created_at)
       VALUES ($1, $2, 'job.updated', 'job-card', $3::uuid, $4,
         ARRAY['ADMIN','MANAGER']::varchar(20)[], ARRAY[$5]::uuid[],
         ${saleDeliveryContextHintSql(
    `ARRAY['jobs','job:' || $3::text,'overview','assignment-offers']`, '$1', '$3')}, $6)
       RETURNING id, resource_keys`,
      [actor.organizationId, activity.rows[0]!.id, fact.jobCardId, actor.id,
        fact.assigneeUserId, fact.at],
    );
    return appendedJobCardEvent(realtime.rows[0]!, {
      organizationId: actor.organizationId,
      sourceActivityId: activity.rows[0]!.id,
      type: 'job.updated',
      entityId: fact.jobCardId,
      actorUserId: actor.id,
      audienceUserIds: [fact.assigneeUserId],
      occurredAt: fact.at,
    });
  }

  private async appendJobFieldsEffect(
    client: PoolClient,
    actor: SafeUser,
    input: OffboardingDecisionInput,
    jobCardId: string,
    oldValue: Record<string, unknown>,
    newValue: Record<string, unknown>,
    audienceUserId: string,
    link?: { submission: string; tip: string; receiptId: string; evidence: EngHistoryProposalChangeEvidence },
  ) {
    const activity = await client.query<{ id: string }>(
      `INSERT INTO job_card_activity_logs
        (organization_id, job_card_id, actor_id, event_type, old_value, new_value, metadata, client_action_id
          ${link ? ', meeting_proposal_submission_id, meeting_proposal_previous_activity_id, meeting_proposal_receipt_id' : ''})
       VALUES ($1, $2, $3, 'JOB_FIELDS_UPDATED', $4::jsonb, $5::jsonb, $6::jsonb, $7${link ? ', $8, $9, $10' : ''})
       RETURNING id`,
      [actor.organizationId, jobCardId, actor.id, JSON.stringify(oldValue), JSON.stringify(newValue),
        JSON.stringify({ reason: 'STAFF_OFFBOARDED', engHistory: link?.evidence }), `${input.clientActionId}:follow-up:${jobCardId}`,
        ...(link ? [link.submission, link.tip, link.receiptId] : [])],
    );
    await acquireRealtimeOrderingLock(client, actor.organizationId);
    const occurredAt = this.now();
    const realtime = await client.query<{ id: string; resource_keys: string[] }>(
      `INSERT INTO realtime_events
        (organization_id, source_activity_id, event_type, entity_type, entity_id, actor_user_id,
         audience_roles, audience_user_ids, resource_keys, created_at)
       VALUES ($1, $2, 'job.updated', 'job-card', $3::uuid, $4,
         ARRAY['ADMIN','MANAGER']::varchar(20)[], ARRAY[$5]::uuid[],
         ${saleDeliveryContextHintSql(
    `ARRAY['jobs','job:' || $3::text,'overview']`, '$1', '$3')}, $6)
       RETURNING id, resource_keys`,
      [actor.organizationId, activity.rows[0]!.id, jobCardId, actor.id, audienceUserId, occurredAt],
    );
    return appendedJobCardEvent(realtime.rows[0]!, {
      organizationId: actor.organizationId,
      sourceActivityId: activity.rows[0]!.id,
      type: 'job.updated',
      entityId: jobCardId,
      actorUserId: actor.id,
      audienceUserIds: [audienceUserId],
      occurredAt,
    });
  }

  private async appendCalendarAssignmentEffect(
    client: PoolClient,
    actor: SafeUser,
    input: OffboardingDecisionInput,
    calendarEventId: string,
    audienceUserId: string,
  ) {
    const activity = await client.query<{ id: string }>(
      `INSERT INTO calendar_event_activity_logs
        (organization_id, calendar_event_id, actor_user_id, action, changed_fields, reason, client_action_id)
       VALUES ($1, $2, $3, 'UPDATED', ARRAY['assignedUserId'], 'STAFF_OFFBOARDED', $4)
       RETURNING id`,
      [actor.organizationId, calendarEventId, actor.id, `${input.clientActionId}:calendar:${calendarEventId}`],
    );
    await acquireRealtimeOrderingLock(client, actor.organizationId);
    await client.query(
      `INSERT INTO realtime_events
        (organization_id, source_activity_id, calendar_activity_id, event_type, entity_type, entity_id,
         actor_user_id, audience_roles, audience_user_ids, resource_keys, created_at)
       VALUES ($1, NULL, $2, 'calendar.updated', 'calendar-event', $3::uuid, $4,
         ARRAY['ADMIN','MANAGER']::varchar(20)[], ARRAY[$5]::uuid[],
         ARRAY['calendar','calendar:' || $3::text,'overview'], $6)`,
      [actor.organizationId, activity.rows[0]!.id, calendarEventId, actor.id, audienceUserId, this.now()],
    );
  }

  private async assertCalendarAssignmentAvailable(
    client: PoolClient,
    organizationId: string,
    replacementUserId: string,
    event: StaffOffboardingPlan['calendar'][number],
  ) {
    // Explicit manual-event transfer preserves manual-to-manual conflict checks
    // even when the optional Calendar UI is off; on-site job occupancy comes
    // from the shared SCH-001 reader.
    const conflicts = await findStaffOccupancyConflicts(client, {
      organizationId,
      assignedUserId: replacementUserId,
      startsAt: event.startsAt,
      endsAt: event.endsAt,
      excludeCalendarEventId: event.id,
      includeCalendarEvents: true,
    }, 1);
    if (conflicts.length > 0) {
      throw new AppError('CALENDAR_CONFLICT', 409, 'Seçilen replacement Staff için çakışan bir takvim sorumluluğu bulunuyor.');
    }
  }

  private async assertJobCardAssignmentAvailable(
    client: PoolClient,
    organizationId: string,
    replacementUserId: string,
    jobCardId: string,
    scheduledAt: string | null,
    scheduledEndsAt: string | null,
  ) {
    if (!scheduledAt || !scheduledEndsAt) return;
    const conflicts = await findStaffOccupancyConflicts(client, {
      organizationId,
      assignedUserId: replacementUserId,
      startsAt: scheduledAt,
      endsAt: scheduledEndsAt,
      excludeJobCardId: jobCardId,
      includeCalendarEvents: this.calendar.enabled,
    }, 1);
    if (conflicts.length > 0) {
      throw new AppError('CALENDAR_CONFLICT', 409, 'Seçilen replacement Staff için çakışan bir takvim sorumluluğu bulunuyor.');
    }
  }

  private async syncJobConversations(
    client: PoolClient,
    actor: SafeUser,
    targetUserId: string,
    input: OffboardingDecisionInput,
    plan: StaffOffboardingPlan,
  ) {
    const transfers = input.jobDecisions.filter((item) => item.replacementUserId);
    const replacementRoles = new Map<string, string | null>();
    for (const transfer of transfers.sort((a, b) => a.jobCardId.localeCompare(b.jobCardId))) {
      const conversations = plan.jobConversations.filter((item) => item.jobCardId === transfer.jobCardId);
      if (conversations.length === 0) continue;
      let replacementRole = replacementRoles.get(transfer.replacementUserId);
      if (replacementRole === undefined) {
        const roleResult = await client.query<{ role: string }>(
          `SELECT role FROM users WHERE organization_id = $1 AND id = $2`,
          [actor.organizationId, transfer.replacementUserId],
        );
        replacementRole = roleResult.rows[0]?.role ?? null;
        replacementRoles.set(transfer.replacementUserId, replacementRole);
      }
      const isStaffReplacement = replacementRole === 'STAFF';
      for (const conversation of conversations) {
        await client.query(
          `DELETE FROM conversation_participants WHERE conversation_id = $1 AND user_id = $2`,
          [conversation.conversationId, targetUserId],
        );
        const addedUserIds: string[] = [];
        if (isStaffReplacement) {
          const latestMessage = await client.query<{ id: string }>(
            `SELECT id
               FROM messages
              WHERE organization_id = $1 AND conversation_id = $2
              ORDER BY created_at DESC, id DESC
              LIMIT 1`,
            [actor.organizationId, conversation.conversationId],
          );
          const latestMessageId = latestMessage.rows[0]?.id ?? null;
          await client.query(
            `INSERT INTO conversation_participants
               (conversation_id, user_id, organization_id, last_read_message_id)
             VALUES ($1, $2, $3, $4)
             ON CONFLICT (conversation_id, user_id) DO NOTHING`,
            [conversation.conversationId, transfer.replacementUserId, actor.organizationId, latestMessageId],
          );
          addedUserIds.push(transfer.replacementUserId);
        }
        const actionId = `${input.clientActionId}:${conversation.conversationId}`;
        const activity = await client.query<{ id: string }>(
          `INSERT INTO messaging_activity_logs
             (organization_id, conversation_id, actor_user_id, action, client_action_id, details)
           VALUES ($1, $2, $3, 'PARTICIPANTS_CHANGED', $4, $5::jsonb)
           ON CONFLICT (organization_id, actor_user_id, client_action_id, action) DO NOTHING
           RETURNING id`,
          [actor.organizationId, conversation.conversationId, actor.id, actionId,
            JSON.stringify({ removedUserIds: [targetUserId], addedUserIds })],
        );
        if (activity.rows[0]) {
          await acquireRealtimeOrderingLock(client, actor.organizationId);
          await client.query(
            `INSERT INTO realtime_events
              (organization_id, source_activity_id, messaging_activity_id, event_type,
               entity_type, entity_id, actor_user_id, audience_roles, audience_user_ids,
               resource_keys, created_at)
             VALUES ($1, NULL, $2, 'conversation.participants_changed', 'conversation', $3::uuid,
               $4, ARRAY['ADMIN','MANAGER']::VARCHAR(20)[], $5::UUID[],
               ARRAY['messaging','conversation:' || $3::text], $6)`,
            [actor.organizationId, activity.rows[0].id, conversation.conversationId, actor.id,
              addedUserIds, this.now()],
          );
        }
      }
    }
  }

  private async assertWeeklyReportsResolved(queryable: Queryable, target: UserSnapshot) {
    const result = await queryable.query<WeeklyReportBlockerRow & { total: string }>(
      `SELECT j.id, j.status, j.version, j.assigned_to, j.type,
              r.id AS report_id, r.staff_user_id, r.period_start::text,
              r.version AS report_version, COUNT(*) OVER()::text AS total
         ${WEEKLY_REPORT_BLOCKER_FROM}
        ORDER BY r.period_start NULLS LAST, j.id
        LIMIT $4`,
      [target.organizationId, target.id, ACTIVE_JOB_STATUSES, WEEKLY_REPORT_BLOCKER_LIMIT],
    );
    if (result.rows.length === 0) return;
    const total = Number(result.rows[0]!.total);
    throw new AppError(
      'OFFBOARDING_WEEKLY_REPORT_REQUIRES_RESOLUTION',
      409,
      `Bu personele bağlı ${total} sonuçlandırılmamış haftalık rapor var. Raporların sahipliği devredilemez. Yetkili yönetici incelemesi veya gerekçeli iptal sonrasında sorumlulukları yeniden yükleyin.`,
      { weeklyReports: {
        total, limit: WEEKLY_REPORT_BLOCKER_LIMIT, hasMore: total > result.rows.length,
        items: result.rows.map(weeklyReportBlockerItem),
      } },
    );
  }

  private async readPlan(queryable: Queryable, target: UserSnapshot, lock: boolean): Promise<StaffOffboardingPlan> {
    const suffix = lock ? ' FOR UPDATE' : '';
    const at = this.now();
    const discoverJobs = () => queryable.query<{
      id: string;
      customer_id: string | null;
      status: JobCardStatus;
      version: number;
      assigned_to: string;
      outcome_token: string | null;
      follow_up_proposed_assignee: string | null;
      follow_up_proposed_at: Date | null;
    }>(
      `SELECT id, customer_id, status, version, assigned_to,
              follow_up_proposed_type, follow_up_proposal_instructions, follow_up_proposal_origin, follow_up_proposed_by,
              (SELECT jsonb_build_array(to_jsonb(d)->>'open_submission_id', to_jsonb(d)->>'current_proposal_activity_id')
                 FROM job_card_meeting_details d WHERE d.organization_id=$1 AND d.job_card_id=job_cards.id) AS cycle,
              follow_up_proposed_assignee, follow_up_proposed_at,
              (SELECT r.review_id::text||':'||r.version::text FROM job_outcome_reviews r
                WHERE r.organization_id=$1 AND r.job_card_id=job_cards.id AND r.closed_at IS NULL) AS outcome_token
         FROM job_cards
        WHERE organization_id = $1
          AND (
            (assigned_to = $2 AND status = ANY($3::varchar[]))
            OR (follow_up_proposed_assignee = $2 AND follow_up_proposed_at > $4)
          )
        ORDER BY id`,
      [target.organizationId, target.id, ACTIVE_JOB_STATUSES, at],
    );
    const discoverCustomers = () => queryable.query<{ id: string; assigned_staff_user_id: string; version: number }>(
      `SELECT id, assigned_staff_user_id, version FROM customers
        WHERE organization_id = $1 AND assigned_staff_user_id = $2 ORDER BY id`,
      [target.organizationId, target.id],
    );
    // Discover without taking a card lock. Never extend the reference set
    // underneath a locked card, even when a concurrent writer changed it.
    let affectedJobs = await discoverJobs();
    let changed = false;
    const customers = await discoverCustomers();
    if (lock) {
      const customerIds = new Set(customers.rows.map(row => row.id));
      for (const row of affectedJobs.rows) if (row.customer_id) customerIds.add(row.customer_id);
      const jobIds = affectedJobs.rows.map(row => row.id);
      const refs = await queryable.query(`SELECT id FROM customers
        WHERE organization_id=$1 AND id=ANY($2::uuid[]) ORDER BY id FOR UPDATE`,
      [target.organizationId, [...customerIds]]);
      const cards = await queryable.query(`SELECT id FROM job_cards
        WHERE organization_id=$1 AND id=ANY($2::uuid[]) ORDER BY id FOR UPDATE`,
      [target.organizationId, jobIds]);
      await queryable.query(`SELECT job_card_id FROM job_card_meeting_details
        WHERE organization_id=$1 AND job_card_id=ANY($2::uuid[]) ORDER BY job_card_id FOR UPDATE`,
      [target.organizationId, jobIds]);
      const lockedJobs = await discoverJobs();
      const lockedCustomers = await discoverCustomers();
      changed = refs.rows.length !== customerIds.size || cards.rows.length !== jobIds.length
        || JSON.stringify(lockedJobs.rows) !== JSON.stringify(affectedJobs.rows)
        || JSON.stringify(lockedCustomers.rows) !== JSON.stringify(customers.rows);
      affectedJobs = lockedJobs;
    }
    // A terminal proposal is frozen provenance, not a mutable assignment.
    // A linked child does not prove which proposal was consumed (approval may
    // override it and post-hoc follow-ups also use that link). Until that
    // responsibility is explicitly resolved, neither hide it nor rewrite it.
    if (affectedJobs.rows.some((row) => isTerminalJobStatus(row.status))) {
      throw new AppError(
        'OFFBOARDING_TERMINAL_FOLLOW_UP_REQUIRES_REVIEW',
        409,
        'Geçmiş bir işte bu personele ait ileri tarihli takip planı var. Takip sorumluluğu ayrıca incelenmeden personel devre dışı bırakılamaz.',
      );
    }
    if (changed) throw new AppError('STALE_PLAN', 409, 'Offboarding planı güncel değil.');
    // Execute holds the ordered target/replacement user locks. Weekly create
    // and reassignment use those same locks; cancellation cannot reopen work.
    // The complete count is independent of the bounded metadata page. Keep
    // SOF-1 above this check so terminal proposal provenance retains priority.
    await this.assertWeeklyReportsResolved(queryable, target);
    const jobs = affectedJobs.rows.filter((row) => row.assigned_to === target.id);
    const followUps = affectedJobs.rows.filter((row) => (
      row.follow_up_proposed_assignee === target.id
      && row.follow_up_proposed_at !== null
      && row.follow_up_proposed_at > at
    ));
    const calendar = await queryable.query<{ id: string; assigned_user_id: string; status: string; version: number; starts_at: Date; ends_at: Date }>(
      `SELECT id, assigned_user_id, status, version, starts_at, ends_at FROM calendar_events
        WHERE organization_id = $1 AND assigned_user_id = $2 AND status = 'ACTIVE' AND starts_at > $3
        ORDER BY id${suffix}`,
      [target.organizationId, target.id, at],
    );
    const reminders = await queryable.query<{ id: string; recipient_user_id: string; state: string; remind_at: Date; next_attempt_at: Date }>(
      `SELECT id, recipient_user_id, state, remind_at, next_attempt_at FROM calendar_reminders
        WHERE organization_id = $1 AND recipient_user_id = $2 AND state IN ('PENDING', 'CLAIMED')
          AND (remind_at > $3 OR next_attempt_at > $3)
        ORDER BY id${suffix}`,
      [target.organizationId, target.id, at],
    );
    const conversations = await queryable.query<{ job_id: string; id: string }>(
      `SELECT id, job_id FROM conversations
        WHERE organization_id = $1 AND context_type = 'JOB'
          AND job_id = ANY($2::uuid[]) ORDER BY id${suffix}`,
      [target.organizationId, jobs.map((item) => item.id)],
    );
    const sessions = await queryable.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM sessions
        WHERE user_id = $1 AND revoked_at IS NULL AND expires_at > $2`,
      [target.id, at],
    );
    const base = {
      target,
      jobs: jobs.map((row) => ({ id: row.id, status: row.status, version: row.version, assignedTo: row.assigned_to,
        ...(row.outcome_token ? {outcomeToken:row.outcome_token} : {}) })),
      customers: customers.rows.map((row) => ({ id: row.id, assignedStaffUserId: row.assigned_staff_user_id, version: row.version })),
      calendar: calendar.rows.map((row) => ({ id: row.id, assignedUserId: row.assigned_user_id, status: row.status, version: row.version, startsAt: row.starts_at.toISOString(), endsAt: row.ends_at.toISOString() })),
      followUps: followUps.map((row) => ({ jobCardId: row.id, proposedAssignee: row.follow_up_proposed_assignee!, proposedAt: row.follow_up_proposed_at!.toISOString(), version: row.version })),
      reminders: reminders.rows.map((row) => ({ id: row.id, recipientUserId: row.recipient_user_id, state: row.state, remindAt: row.remind_at.toISOString(), nextAttemptAt: row.next_attempt_at.toISOString() })),
      jobConversations: conversations.rows.map((row) => ({ jobCardId: row.job_id, conversationId: row.id })),
      sessions: { activeCount: Number(sessions.rows[0]?.count ?? 0) },
    };
    return { ...base, planHash: computeStaffOffboardingPlanHash(base) };
  }
}

// The caller has locked the actor, both staff rows and the plan's job rows.
// Bind the supersession to the verified offboarding plan in this same transaction.
async function supersedePendingReview(client:PoolClient,org:string,actor:string,job:string,staff:string,
  next:string,input:OffboardingDecisionInput,expected?:string) {
  const {rows:[review]}=await client.query(`SELECT review_id,version,request_id,phase FROM job_outcome_reviews
    WHERE organization_id=$1 AND job_card_id=$2 AND staff_id=$3 AND (closed_at IS NULL OR phase='APPLIED') FOR UPDATE`,[org,job,staff]);
  if (review?.phase==='APPLIED') throw new AppError('VERSION_CONFLICT',409,
    'Gerçekleşme kanıtı bulunan işin sorumlusu değiştirilemez. Önce sonuç ve randevu kararını tamamlayın.');
  if (!review && !expected) return;
  if (!review || review.review_id+':'+review.version!==expected) throw new AppError('STALE_PLAN',409,'İnceleme değişti.');
  if (review.request_id || (await client.query(`SELECT FROM job_card_lifecycle_intents
      WHERE organization_id=$1 AND job_card_id=$2 AND state='PENDING' AND expires_at>clock_timestamp()`,[org,job])).rowCount) {
    throw new AppError('VERSION_CONFLICT',409,'Önce bekleyen görüşme talebini veya kart işlemini sonuçlandırın.');
  }
  const payload={planHash:input.planHash,previous:staff,replacement:next,source:'STAFF_OFFBOARDING'};
  const key='offboard-'+sha256(JSON.stringify([input.clientActionId,job,review.review_id]));
  const hash=sha256(JSON.stringify([key,payload]));
  const {rowCount}=await client.query(`WITH closed AS (
      UPDATE job_outcome_reviews SET phase='SUPERSEDED',version=version+1,closed_at=clock_timestamp()
      WHERE organization_id=$1 AND job_card_id=$2 AND review_id=$3 AND closed_at IS NULL
      RETURNING version,closed_at
    ), receipt AS (
      INSERT INTO processed_actions(organization_id,user_id,client_action_id,operation_key,status,request_hash,
        response_body,status_code,completed_at,writer_generation_id)
      SELECT $1,$4,$5,'JOB_OUTCOME_REVIEW','completed',$6,
        jsonb_build_object('phase','SUPERSEDED','reviewId',$3::uuid,'reviewVersion',version),200,closed_at,$9
      FROM closed RETURNING id
    ) INSERT INTO job_outcome_events(organization_id,job_card_id,review_id,event_no,actor_id,action,
      reason,recorded_at,payload,receipt_id,request_hash,writer_generation_id)
      SELECT $1,$2,$3,closed.version,$4,'SUPERSEDE',$7,closed.closed_at,$8,receipt.id,$6,$9
      FROM closed CROSS JOIN receipt`,[org,job,review.review_id,actor,key,hash,input.reasonCode,payload,outcomeWriterGeneration]);
  if (rowCount!==1) throw new AppError('STALE_PLAN',409,'İnceleme değişti.');
}
