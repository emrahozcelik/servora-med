import { meetingHistoryIntegrityViolation } from './meeting-history-evidence.js';
import type { EngAdmission } from '../installation-modules/eng-rollout.js';
import { BRING_FORWARD_OPERATION } from './bring-forward.js';
import { ROUTINE_START_OPERATION } from './routine-start-command.js';
import { assertPreferenceSchema, hasRetryTable, preferenceSchemaRequired, type PreferenceSchema } from './preference-schema.js';
import { lastPreference, preferenceReceipt, recordPreference, submissionPreference, type DraftTimePreference } from './draft-time-preference.js';
import { readVisitSource, supportsOneOff, supportsRoutineReview, visitOrigin, visitCycleWriter } from './visit-cycle.js';
import { hasOpenRoutinePurpose, reviewRoutineStart, type RoutineReview } from './routine-start.js';
import type { JobCardMutationReceipt } from './types.js';
import { meetingSourceFrom, type MeetingSourceReader } from './meeting-source.js';
import { RESOLUTION_EVENT } from './meeting-history-restore.js';
import { reviewOpenCycle, routineTargetDays, prepareResolution, finishResolution, type PendingResolution, type ResolutionRequest, type CycleWriter } from './meeting-resolution.js';
import { insertMeetingSubmission, type MeetingLookup, type PendingSubmission } from './meeting-submission.js';
import type { Confirmation, Draft, StoredMeeting } from './meeting-draft.js';
import {
  type MeetingReadModel,
  type MeetingSubmissionRaw, type ManagerMeetingReview, projectSubmissionDetail,
  type MeetingTypedState,
} from './meeting-history-reader.js';
import { isSalePairCommand, PAIR_OPERATION_KEYS } from './sale-pair-policy.js';
import { productiveWorkOnly } from './productive-work-sql.js';
import { resolveGoverningRevision } from './overdue-breach-producer.js';
import { assigneeAtInstantSql } from './assignment-history-sql.js';
import { avatarVersionSql } from '../people/avatar-version-sql.js';
import {
  parseRecoveryEvidence,
  validRecoveryEvidenceSql,
  type RecoveryOfferSourceState,
  type RecoverySnapshot,
} from './intervention-recovery-evidence.js';
import { PostgresSaleReader, type SaleReadPort } from './sale-reader.js';
import {
  DELIVERY_CHAIN_READ_LIMIT,
  selectLegacyLinkedDelivery,
  type DeliveryContinuityAttempt,
  type DeliveryRetryRisk,
  type SaleDeliveryContinuitySnapshot,
} from './delivery-continuity.js';
import { PostgresSaleTransaction, selectSaleSubmission, type SaleTransaction, type SaleSubmissionSnapshot } from './sale-repository.js';
import { FREQUENCY_ENGAGEMENT_KINDS, type CustomerVisitDuplicateInput, type CustomerVisitDuplicate } from './customer-schedule.js';
import { canonicalScheduledDurationMs } from './job-card-duration.js';
import {
  findStaffOccupancyConflicts,
  listStaffOccupiedIntervals,
  staffOccupancyConflictExistsSql,
} from './occupancy.js';
import { PAST_MEETING_RESULT_PENDING_STATUSES } from './policy.js';
import {
  ACTIVE_JOB_CARD_STATUSES,
  OPEN_WORK_STATUSES,
  FOLLOW_UP_CYCLE_END_REASONS,
  JOB_CARD_STATUSES,
  type DeliveryItem,
  type EarlyStartAuthorizationRecord,
  type EarlyStartVoidReason,
  type FollowUpCycleEndReason,
  type JobCard,
  type JobCardActivityEvent,
  type JobCardActor,
  type JobCardAssignee,
  type JobCardBaseFilters,
  type JobCardBoard,
  type JobCardBoardQuery,
  type JobCardListQuery,
  type JobCardInvalidationReasonCode,
  type JobCardOperationalNoteContext,
  type JobCardPriority,
  type JobCardStatus,
  type JobCardStatusFilter,
  type JobCardType,
  type JobAssignmentOfferAckCode,
  type JobAssignmentOfferOpenedReason,
  type JobAssignmentOfferState,
  type JobAssignmentOfferSuggestedSolution,
  type JobAssignmentOfferUrgentReason,
  type JobAssignmentOfferWithdrawReasonCode,
  type JobChangeRequestReasonCode,
  type JobChangeRequestResolution,
  type JobLifecycleFacts,
  type LifecycleCommand,
  type MeetingHeldDeclarationView,
  type Paginated,
  type PastMeetingEligibilityChangeRequest,
  type PersistedJobCardDetail,
  type PersistedJobCardListItem,
  type JobCardNoteDto,
  type JobCardNoteCursor,
  type PaginatedJobCardNotes,
  type MeetingDetailsCandidate,
  type MeetingDetailsView,
  type MeetingOutcome,
  type UnsuccessfulVisitReasonCode,
  type ReferenceContact,
  type ReferenceCustomer,
  type RecoveryStaffCandidate,
  type RelatedIdentity,
} from './types.js';
import {
  currentOverduePredicateSql,
  latenessSecondsSql,
  overdueSinceSql,
} from './overdue-contract.js';
import type {
  DeliveryEvidence,
  DeliveryEvidenceHistoryActivity,
  DeliveryEvidenceHistoryItem,
  DeliveryEvidenceSource,
} from './delivery-evidence.js';
import type { LatenessAlertKind } from './lateness-alert-policy.js';
import {
  DEFAULT_NOTIFICATION_WINDOW,
  type NotificationWindowPolicy,
} from '../notifications/quiet-hours.js';
import type { Pool, PoolClient } from 'pg';
import {
  assertCriticalActionRequestHash,
  clientActionReused,
  retryableTransactionConflict,
  runCriticalAction,
  type CriticalActionClaim,
  type CriticalActionResult,
  type CriticalActionWorkResult,
} from '../../db/critical-action.js';
export type {
  CriticalActionClaim,
  CriticalActionResult,
  CriticalActionWorkResult,
} from '../../db/critical-action.js';
export { runCriticalAction };
import type { SqlExecutor } from '../../db/executor.js';
import type { WeeklyReportCreationTransaction } from '../weekly-reports/create.js';
import type { WeeklyReportDraftTransaction } from '../weekly-reports/draft.js';
import type { WeeklyReportReadRepository } from '../weekly-reports/read.js';
import type { WeeklyReportRemovalTransaction } from '../weekly-reports/removal.js';
import type {
  WeeklyReportSubmissionReader,
  WeeklyReportSubmissionWriter,
} from '../weekly-reports/submission.js';
import {
  findWeeklyReportByStaffWeek,
  getNextWeeklyReportSubmissionSeqNo,
  insertWeeklyReportRow,
  insertWeeklyReportSubmissionRow,
  listWeeklyReportSubmissionRows as selectWeeklySubmissions,
  removeWeeklyReportRow,
  selectWeeklyReportByJob,
  selectWeeklyReportSubmissionBySeq,
  selectWeeklySourceWork,
  updateWeeklyReportDraftRow,
  type WeeklyDraftRowUpdate,
  type WeeklyReportInsert,
  type WeeklyReportRemovalUpdate,
  type WeeklyReportSubmissionInsert,
} from '../weekly-reports/repository.js';
import type { WeeklySourceWorkRow } from '../weekly-reports/types.js';
import type { ApprovalQueueItemPort } from '../reports/ports.js';
import type { ApprovalItem } from '../reports/types.js';
import type {
  RealtimeEventInput,
  RealtimeEventRecord,
} from '../realtime/types.js';
import type {
  CustomerJobHistoryQuery,
  CustomerOperationalSummary,
  CustomerOperationalSummaryQuery,
  JobHistoryItem,
  JobHistoryReadPort,
  PaginatedJobHistory,
  StaffJobHistoryQuery,
} from './history-port.js';
import {
  PostgresRealtimeEventTransaction,
} from '../realtime/repository.js';
import {
  PostgresNotificationTransaction,
} from '../notifications/repository.js';
import {
  PostgresWebPushTransaction,
} from '../web-push/repository.js';
import type {
  NotificationAppendInput,
  NotificationRecord,
} from '../notifications/types.js';
import type {
  AppendJobActionLocationInput,
  JobActionLocationComparisonOutcome,
  JobActionLocationRecord,
  LocationFailureReason,
  LocationGeocodingStatus,
} from './location-types.js';
import type { AppendWebPushDeliveriesInput } from '../web-push/repository.js';
import type {
  OverdueAccountableRole,
  OverdueAccountableSource,
  OverdueIncidentDelayType,
  OverdueIncidentEndReason,
  OverdueIncidentIdentity,
  OverdueIncidentSource,
} from './overdue-incidents.js';
import {
  overdueReminderDueCutoff,
  type OverdueReminderKind,
  type ResolvedOverdueReminderTiming,
} from './overdue-reminder-policy.js';
import {
  APPROVAL_WAIT_BREACH_HOURS,
  approvalWaitBoundarySql,
  effectiveSubmissionDeadlineSql,
  lateStartBoundarySql,
  submissionBreachInstantSql,
} from './overdue-incidents.js';
import { AppError } from '../../errors/index.js';
import type {
  ActiveOnSiteJobRecord,
  RecentOnSiteVisitRecord,
} from './customer-schedule.js';

export type AppendedActivity = {
  id: string;
  createdAt: Date;
};

/**
 * 049: lifecycle intent claim. The semantic identity is the same
 * (organization_id, user_id, client_action_id, operation_key) contract as
 * critical actions; `command` and `expectedVersion` participate in the
 * request hash, never in the identity.
 */
export type LifecycleIntentClaim = {
  callbackBaseHash?: string;
  releaseHeldSlot?: string;
  organizationId: string;
  userId: string;
  clientActionId: string;
  operationKey: string;
  command: LifecycleCommand;
  requestHash?: string;
  expectedVersion: number;
};

export type LifecycleIntentReservationInput = {
  replayOnly?: boolean;
  jobCardId: string;
  ttlMs: number;
  /**
   * SALE-002 §4.6 (R19): participant cards reserved in the same transaction.
   * The whole lock set is locked FOR UPDATE in sorted id order before the
   * receipt recheck and the `reservedAt` sample, so reservation and
   * finalization take the same rows in the same order. A participant owns its
   * own PENDING intent row (no `processed_actions` claim); the anchor keeps
   * the receipt.
   */
  additionalJobCardIds?: readonly string[];
  /**
   * Version fence per locked card. The anchor falls back to
   * `claim.expectedVersion`; every participant must name its expected version
   * explicitly.
   */
  expectedVersions?: Readonly<Record<string, number>>;
  /** Receives every locked card row (anchor and participants) by id. */
  preflight?: (
    tx: JobCardTransaction,
    jobs: ReadonlyMap<string, JobCard>,
    reservedAt: Date,
  ) => Promise<void>;
};

/** Match the persisted operation key conventions without changing either namespace. */
function alternateLifecycleOperationKey(claim: LifecycleIntentClaim, jobCardId: string): string | undefined {
  if (!isSalePairCommand(claim.command)) return undefined;
  const singleKey = `JOB_${claim.command}:${jobCardId}`;
  const pairKey = `${PAIR_OPERATION_KEYS[claim.command]}:${jobCardId}`;
  if (claim.operationKey === singleKey) return pairKey;
  if (claim.operationKey === pairKey) return singleKey;
  return undefined;
}

/**
 * SALE-002 §4.6: the deterministic participant operation key of a pair
 * reservation. Index 0 is the contract's `<anchor>:participant`; further
 * participants (none today) get a stable suffix. Both stay under the
 * 100-character `processed_actions.operation_key` limit because the anchor
 * key is at most 64 characters (`<PAIR_OPERATION>_PAIR:<uuid>`).
 */
export function lifecycleParticipantIntentKey(anchorKey: string, index: number): string {
  return index === 0 ? `${anchorKey}:participant` : `${anchorKey}:participant:${index}`;
}

/** One side of a sale pair, as far as the pair state machine reads it. */
export type LifecyclePairSide = {
  id: string;
  status: JobCardStatus;
  version: number;
  assignedTo: string;
};

export type LifecycleActionIdentity = {
  schemaRetry?: boolean;
  operationKey: string;
  requestHash: string | null;
  receipt: unknown;
  participantId: string | null;
};

/**
 * SALE-002 §4.1: the UNLOCKED pair-discovery snapshot a command uses to choose
 * its identity (pair vs single) and its operation key. Planning only: the
 * authoritative read happens again inside the reservation and the
 * finalization transaction under the sorted JobCard locks.
 */
export type LifecyclePairSnapshot = {
  cardId: string;
  cardType: JobCardType;
  cardStatus: JobCardStatus;
  cardVersion: number;
  cardAssignedTo: string;
  /** The source visit of a sale (null for a standalone sale or non-sale card). */
  visit: LifecyclePairSide | null;
  /** The one active sale of a visit (null when the card is not a visit or has no active sale). */
  sale: LifecyclePairSide | null;
};

/** §4.1 pair discovery: at most one partner row, whichever side the card is. */
const LIFECYCLE_PAIR_QUERY = `SELECT c.id, c.type, c.status, c.version, c.assigned_to,
       p.id AS partner_id, p.status AS partner_status, p.version AS partner_version,
       p.assigned_to AS partner_assigned_to
  FROM job_cards c
  LEFT JOIN LATERAL (
    SELECT x.id, x.status, x.version, x.assigned_to
      FROM job_cards x
     WHERE x.organization_id = c.organization_id
       AND (
         (c.type = 'SALE' AND x.id = c.sale_source_visit_id)
         OR (c.type = 'SALES_MEETING' AND x.sale_source_visit_id = c.id
             AND x.type = 'SALE' AND x.status = ANY($3::varchar[]))
       )
     LIMIT 1
  ) p ON TRUE
 WHERE c.organization_id = $1 AND c.id = $2`;

async function selectLifecyclePair(
  executor: SqlExecutor,
  organizationId: string,
  jobCardId: string,
): Promise<LifecyclePairSnapshot | null> {
  const result = await executor.query<{
    id: string; type: JobCardType; status: JobCardStatus; version: number; assigned_to: string;
    partner_id: string | null; partner_status: JobCardStatus | null;
    partner_version: number | null; partner_assigned_to: string | null;
  }>(LIFECYCLE_PAIR_QUERY, [organizationId, jobCardId, [...ACTIVE_JOB_CARD_STATUSES]]);
  const row = result.rows[0];
  if (!row) return null;
  const partner: LifecyclePairSide | null = row.partner_id === null
    ? null
    : {
      id: row.partner_id,
      status: row.partner_status!,
      version: Number(row.partner_version),
      assignedTo: row.partner_assigned_to!,
    };
  return {
    cardId: row.id,
    cardType: row.type,
    cardStatus: row.status,
    cardVersion: Number(row.version),
    cardAssignedTo: row.assigned_to,
    visit: row.type === 'SALE' ? partner : null,
    sale: row.type === 'SALES_MEETING' ? partner : null,
  };
}

/**
 * SALE-002 §5.5: the delivery <-> sale link of one card, read unscoped (the
 * presenter applies the viewer rule). Only a PRODUCT_DELIVERY or a SALE can have
 * one, so every other card type costs no query and never touches the 071
 * column.
 */
export type SaleDeliveryLinks = {
  /** The sale a delivery was opened from. */
  deliverySourceSale: { id: string; assignedTo: string } | null;
  /** The one delivery opened from a sale. */
  linkedDelivery: { id: string; status: JobCardStatus; assignedTo: string } | null;
};

/**
 * SALE-003.1B §5.1 (P3-01): the legacy job-detail reader is bounded too, but it
 * must never fail because of that bound. One creation-ordered page of
 * `DELIVERY_CHAIN_READ_LIMIT + 1` rows decides the path:
 *
 * - at most the limit: the shared pure selection over the loaded chain;
 * - more rows: one bounded fallback that applies the same creation-order
 *   priority in SQL, so a long chain still yields one delivery panel row.
 *
 * Exported for the repository unit tests: they assert the LIMIT parameter and
 * the fallback statement against a stub executor.
 */
export async function selectSaleDeliveryLinks(
  executor: SqlExecutor,
  organizationId: string,
  jobCardId: string,
  type: JobCardType,
): Promise<SaleDeliveryLinks> {
  const none: SaleDeliveryLinks = { deliverySourceSale: null, linkedDelivery: null };
  if (type === 'PRODUCT_DELIVERY') {
    const result = await executor.query<{ id: string; assigned_to: string }>(
      `SELECT sale.id, sale.assigned_to
         FROM job_cards delivery
         JOIN job_cards sale
           ON sale.organization_id = delivery.organization_id
          AND sale.id = delivery.delivery_source_sale_id AND sale.type = 'SALE'
        WHERE delivery.organization_id = $1 AND delivery.id = $2`,
      [organizationId, jobCardId],
    );
    const row = result.rows[0];
    return row ? { ...none, deliverySourceSale: { id: row.id, assignedTo: row.assigned_to } } : none;
  }
  if (type === 'SALE') {
    // SALE-003.1B §5.1: the linked delivery is the current attempt by chain
    // order, not `rows[0]`. 071 still allows one row per sale; the ordering
    // rule is already in place for the day slice C lifts that index.
    const result = await executor.query<{
      id: string; status: JobCardStatus; assigned_to: string; delivery_predecessor_id: string | null;
    }>(
      `SELECT id, status, assigned_to, delivery_predecessor_id FROM job_cards
        WHERE organization_id = $1 AND delivery_source_sale_id = $2 AND type = 'PRODUCT_DELIVERY'
        ORDER BY created_at, id
        LIMIT $3`,
      [organizationId, jobCardId, DELIVERY_CHAIN_READ_LIMIT + 1],
    );
    if (result.rows.length <= DELIVERY_CHAIN_READ_LIMIT) {
      const current = selectLegacyLinkedDelivery(result.rows.map((row) => ({
        id: row.id,
        organizationId,
        deliverySourceSaleId: jobCardId,
        status: row.status,
        deliveryPredecessorId: row.delivery_predecessor_id,
        assignedTo: row.assigned_to,
      })));
      return current === null
        ? none
        : { ...none, linkedDelivery: { id: current.id, status: current.status, assignedTo: current.assignedTo } };
    }
    // Over the bound: one row, chosen with the same priority in creation order
    // (newest live, else newest completed, else newest attempt).
    const fallback = await executor.query<{ id: string; status: JobCardStatus; assigned_to: string }>(
      `SELECT id, status, assigned_to FROM job_cards
        WHERE organization_id = $1 AND delivery_source_sale_id = $2 AND type = 'PRODUCT_DELIVERY'
        ORDER BY (status NOT IN ('COMPLETED', 'CANCELLED', 'INVALIDATED')) DESC,
                 (status = 'COMPLETED') DESC,
                 created_at DESC, id DESC
        LIMIT 1`,
      [organizationId, jobCardId],
    );
    const row = fallback.rows[0];
    return row
      ? { ...none, linkedDelivery: { id: row.id, status: row.status, assignedTo: row.assigned_to } }
      : none;
  }
  return none;
}

/** Attaches the link only for the two card types that can carry one. */
async function withSaleDeliveryLinks(
  executor: SqlExecutor,
  detail: PersistedJobCardDetail,
): Promise<PersistedJobCardDetail> {
  if (detail.type !== 'PRODUCT_DELIVERY' && detail.type !== 'SALE') return detail;
  return {
    ...detail,
    ...await selectSaleDeliveryLinks(executor, detail.organizationId, detail.id, detail.type),
  };
}

async function selectJobLifecycleInstants(
  executor: SqlExecutor,
  organizationId: string,
  jobCardId: string,
): Promise<JobLifecycleInstants> {
  const result = await executor.query<{
    accepted_at: Date | null; started_at: Date | null; revision_requested_at: Date | null;
  }>(
    `SELECT accepted_at, started_at, revision_requested_at
       FROM job_cards
      WHERE organization_id = $1 AND id = $2`,
    [organizationId, jobCardId],
  );
  const row = result.rows[0];
  return {
    acceptedAt: row?.accepted_at ?? null,
    startedAt: row?.started_at ?? null,
    revisionRequestedAt: row?.revision_requested_at ?? null,
  };
}

async function selectPastMeetingEligibilityChangeRequests(
  executor: SqlExecutor,
  organizationId: string,
  jobCardId: string,
): Promise<PastMeetingEligibilityChangeRequest[]> {
  const result = await executor.query<{
    job_status_at_request: JobCardStatus;
    requested_by: string;
    requested_at: Date;
    state: 'OPEN' | 'CLOSED';
    resolution: JobChangeRequestResolution | null;
  }>(
    `SELECT job_status_at_request, requested_by, requested_at, state, resolution
       FROM job_card_change_requests
      WHERE organization_id = $1 AND job_card_id = $2`,
    [organizationId, jobCardId],
  );
  return result.rows.map((row) => ({
    jobStatusAtRequest: row.job_status_at_request,
    requestedBy: row.requested_by,
    requestedAt: row.requested_at,
    state: row.state,
    resolution: row.resolution,
  }));
}

async function selectCurrentScheduleRevisionNo(
  executor: SqlExecutor,
  organizationId: string,
  jobCardId: string,
): Promise<number | null> {
  const result = await executor.query<{ revision_no: number | null }>(
    `SELECT MAX(revision_no) AS revision_no FROM job_card_schedule_revisions
      WHERE organization_id = $1 AND job_card_id = $2`,
    [organizationId, jobCardId],
  );
  const revisionNo = result.rows[0]?.revision_no;
  return revisionNo === null || revisionNo === undefined ? null : Number(revisionNo);
}

async function selectScheduleRevision(
  executor: SqlExecutor,
  organizationId: string,
  jobCardId: string,
  revisionNo: number,
) {
  const result = await executor.query<ScheduleRevisionRow>(
    `SELECT ${SCHEDULE_REVISION_COLUMNS}
       FROM job_card_schedule_revisions
      WHERE organization_id = $1 AND job_card_id = $2 AND revision_no = $3`,
    [organizationId, jobCardId, revisionNo],
  );
  const row = result.rows[0];
  return row ? mapScheduleRevision(row) : null;
}

/**
 * Attaches past-meeting eligibility facts only for `SALES_MEETING` cards in
 * `ACCEPTED`, so unrelated detail projections stay untouched and one shared
 * evaluator owns rules 1–5.
 */
async function withPastMeetingEligibilityFacts(
  executor: SqlExecutor,
  detail: PersistedJobCardDetail,
): Promise<PersistedJobCardDetail> {
  if (detail.type !== 'SALES_MEETING' || detail.status !== 'ACCEPTED') return detail;
  const revision = await resolveGoverningRevision(
    {
      getCurrentScheduleRevisionNo: (organizationId, jobCardId) =>
        selectCurrentScheduleRevisionNo(executor, organizationId, jobCardId),
      getScheduleRevision: (organizationId, jobCardId, revisionNo) =>
        selectScheduleRevision(executor, organizationId, jobCardId, revisionNo),
    },
    detail.organizationId,
    detail.id,
  );
  const changeRequests = await selectPastMeetingEligibilityChangeRequests(
    executor, detail.organizationId, detail.id,
  );
  return {
    ...detail,
    pastMeetingEligibility: {
      revisionEffectiveAt: revision?.createdAt ?? null,
      changeRequests,
    },
  };
}

async function selectLatestMeetingHeldDeclaration(
  executor: SqlExecutor,
  organizationId: string,
  jobCardId: string,
): Promise<MeetingHeldDeclarationView | null> {
  const result = await executor.query<{
    id: string;
    reported_meeting_at: Date;
    resolved_at: Date;
    resolution_note: string | null;
    declared_by_id: string | null;
    declared_by_name: string | null;
  }>(
    `SELECT cr.id,
            cr.reported_meeting_at,
            cr.resolved_at,
            cr.resolution_note,
            declarer.id AS declared_by_id,
            declarer.name AS declared_by_name
       FROM job_card_change_requests cr
       LEFT JOIN users declarer
         ON declarer.organization_id = cr.organization_id
        AND declarer.id = cr.resolved_by
      WHERE cr.organization_id = $1
        AND cr.job_card_id = $2
        AND cr.state = 'CLOSED'
        AND cr.resolution = 'MEETING_HELD'
      ORDER BY cr.resolved_at DESC, cr.id DESC
      LIMIT 1`,
    [organizationId, jobCardId],
  );
  const row = result.rows[0];
  if (!row) return null;
  return {
    changeRequestId: row.id,
    reportedMeetingAt: row.reported_meeting_at.toISOString(),
    declaredBy: row.declared_by_id === null
      ? null
      : { id: row.declared_by_id, name: row.declared_by_name },
    declaredAt: row.resolved_at.toISOString(),
    note: row.resolution_note,
  };
}

/**
 * Loads the latest closed `MEETING_HELD` declaration for `SALES_MEETING` cards
 * across all statuses, so completed/submitted/revision cards keep it visible.
 */
async function withMeetingHeldDeclaration(
  executor: SqlExecutor,
  detail: PersistedJobCardDetail,
): Promise<PersistedJobCardDetail> {
  if (detail.type !== 'SALES_MEETING') return detail;
  return {
    ...detail,
    meetingHeldDeclaration: await selectLatestMeetingHeldDeclaration(
      executor, detail.organizationId, detail.id,
    ),
  };
}

async function hydrateJobCardDetail(
  executor: SqlExecutor,
  row: JobCardDetailRow,
): Promise<PersistedJobCardDetail> {
  const withLinks = await withSaleDeliveryLinks(executor, mapJobCardDetail(row));
  const withDeclaration = await withMeetingHeldDeclaration(executor, withLinks);
  return withPastMeetingEligibilityFacts(executor, withDeclaration);
}

function lifecycleIntentError(code: string): AppError {
  return new AppError(code, 409, code === 'LIFECYCLE_INTENT_EXPIRED'
    ? 'İşlem rezervasyon süresi doldu. Yeni bir işlem anahtarıyla tekrar deneyin.'
    : 'Bu işlem tamamlanamadı. Yeni bir işlem anahtarıyla tekrar deneyin.');
}

export type LifecycleIntentReservation = {
  intentId: string;
  reservedAt: Date;
};

export type LifecycleIntentReservationResult<T> =
  | { kind: 'reserved'; reservation: LifecycleIntentReservation }
  | { kind: 'replay'; response: T; reservedAt: Date };

type LifecycleIntentRow = {
  id: string;
  request_hash: string | null;
  expected_version: number;
  state: string;
  reserved_at: Date;
  expires_at: Date;
  live: boolean;
  failure_code: string | null;
};

export type JobCardInvalidationUpdateInput = {
  organizationId: string;
  jobCardId: string;
  expectedVersion: number;
  invalidatedAt: Date;
  invalidatedBy: string;
  reasonCode: JobCardInvalidationReasonCode;
};

export type JobCardAuditInput = {
  eventType?: 'JOB_CARD_INVALIDATED' | 'WEEKLY_REPORT_REMOVED';
  organizationId: string;
  actorUserId: string;
  subjectId: string;
  oldValue: unknown;
  newValue: unknown;
  metadata?: Record<string, unknown>;
};

export type TransitionInput = {
  organizationId: string;
  jobCardId: string;
  expectedVersion: number;
  command: LifecycleCommand;
  status: JobCardStatus;
  occurredAt: Date;
  actorId?: string;
  note?: string | null;
  revisionReason?: string | null;
  cancelReason?: string | null;
  followUpCycleEndReason?: FollowUpCycleEndReason | null;
  /**
   * JOB-012: the acceptance is recorded for the assigned Staff member, while
   * the acting management user owns the activity that proves it. Defaults to
   * the actor, exactly like every pre-JOB-012 transition.
   */
  acceptedBy?: string | null;
  /**
   * JOB-012: the confirmed proposal moves the planned interval in the same
   * statement as the transition, so the reschedule and the acceptance are one
   * fact. Absent means "keep the current schedule".
   */
  schedule?: {
    scheduledAt: Date | null;
    scheduledEndsAt: Date | null;
  } | null;
  followUpProposal?: {
    scheduledAt: Date;
    type: JobCardType;
    assignedTo: string;
    instructions: string;
    origin: JobCard['followUpProposalOrigin'];
    proposedBy: string | null;
  } | null;
};

export type ActivityInput = {
  correctedTime?: { prior: string; actual: string | null; itemId?: string };
  organizationId: string;
  jobCardId: string;
  /**
   * OVR-4: null marks a system-authored fact (automatic reminder /
   * escalation). The DB column has always been nullable; human lifecycle
   * paths keep passing their actor id.
   */
  actorId: string | null;
  event: JobCardActivityEvent;
  clientActionId?: string;
  oldValue?: unknown;
  newValue?: unknown;
  metadata?: unknown;
};

export type CreateNoteRecord = {
  id: string;
  organizationId: string;
  jobCardId: string;
  authorId: string;
  authorNameSnapshot: string;
  authorRoleSnapshot: JobCardAssignee['role'];
  workflowStage: JobCardStatus;
  context: JobCardOperationalNoteContext;
  relatedActivityId: string;
  note: string;
  invoiceNumber: string | null;
};
export type NoteAuthorSnapshot = Pick<JobCardAssignee, 'id' | 'role' | 'isActive'> & {
  name: string;
};

export type JobCardScheduleRevisionSource =
  | 'CREATE'
  | 'RESCHEDULE'
  | 'FOLLOW_UP_CREATE'
  | 'BASELINE';
export type JobCardAssignmentHistorySource =
  | 'CREATE'
  | 'PATCH_REASSIGN'
  | 'OFFBOARDING'
  | 'FOLLOW_UP_CREATE'
  | 'BASELINE';
/** Creation-time history source; distinguishes ordinary creates from linked follow-up children. */
export type JobCardCreationHistorySource = Extract<
  JobCardScheduleRevisionSource,
  'CREATE' | 'FOLLOW_UP_CREATE'
>;

export type CreateJobCardRecord = {
  organizationId: string; type: JobCard['type']; status: JobCard['status'];
  title: string; description: string | null;
  customerId: string | null; contactId: string | null; assignedTo: string; createdBy: string;
  priority: JobCardPriority; dueDate: string | null; scheduledAt: string | null;
  scheduledEndsAt: string | null;
  engagementKind: JobCard['engagementKind'];
  acceptedAt: Date | null; acceptedBy: string | null;
  sourceJobCardId: string | null; followUpInstructions: string | null;
  saleSourceVisitId?: string | null;
  /** SALE-002 §5.3: the approved sale a PRODUCT_DELIVERY was opened from. */
  deliverySourceSaleId?: string | null;
  /**
   * SALE-003.1C §2.2: the attempt this delivery replaces. Only a linked
   * PRODUCT_DELIVERY carries one (migration 078's shape CHECK).
   */
  deliveryPredecessorId?: string | null;
  historySource: JobCardCreationHistorySource;
  historyRecordedAt: Date;
};
export type ScheduleRevisionRecord = {
  id: string;
  organizationId: string;
  jobCardId: string;
  revisionNo: number;
  scheduledAt: Date | null;
  scheduledEndsAt: Date | null;
  dueDate: string | null;
  organizationTimezone: string;
  source: JobCardScheduleRevisionSource;
  createdBy: string | null;
  createdAt: Date;
};
export type AssignmentHistoryRecord = {
  id: string;
  organizationId: string;
  jobCardId: string;
  fromUserId: string | null;
  toUserId: string;
  changedBy: string | null;
  source: JobCardAssignmentHistorySource;
  changedAt: Date;
  activityId: string | null;
};
export type AppendScheduleRevisionInput = {
  organizationId: string;
  jobCardId: string;
  scheduledAt: string | null;
  scheduledEndsAt: string | null;
  dueDate: string | null;
  source: JobCardScheduleRevisionSource;
  createdBy: string | null;
  /**
   * Domain-effective instant of the revision (the appending request's
   * requestTime). OVR-2 breach derivation uses this as the revision's
   * activation lower bound, so history stays on the injected request clock
   * instead of the DB statement clock.
   */
  createdAt: Date;
};

/** OVR-2: requestTime-stamped lifecycle instants read from the locked job row. */
export type JobLifecycleInstants = {
  acceptedAt: Date | null;
  startedAt: Date | null;
  revisionRequestedAt: Date | null;
};
export type AppendAssignmentHistoryInput = {
  organizationId: string;
  jobCardId: string;
  fromUserId: string | null;
  toUserId: string;
  changedBy: string | null;
  source: JobCardAssignmentHistorySource;
  changedAt: Date;
  activityId: string | null;
};
/** FOUNDATION-2 accountability fact type. Scanner types belong to OVR. */
export type JobCardAccountabilityFactType = 'STARTED' | 'SUBMITTED';
export type AppendAccountabilityFactInput = {
  organizationId: string;
  jobCardId: string;
  factType: JobCardAccountabilityFactType;
  seqNo: number;
  occurredAt: Date;
  scheduleRevisionNo: number;
  responsibleUserId: string;
  actorUserId: string;
  sourceActivityId: string;
};
/** OVR-2 immutable overdue incident write model. No generic update path. */
export type InsertOverdueIncidentInput = {
  organizationId: string;
  jobCardId: string;
  delayType: OverdueIncidentDelayType;
  episodeNo: number;
  scheduleRevisionNo: number;
  deadlineAt: Date;
  breachedAt: Date;
  accountableUserId: string | null;
  accountableRole: OverdueAccountableRole;
  accountableSource: OverdueAccountableSource;
  source: OverdueIncidentSource;
};

/**
 * OVR-5b §4.1: one still-open deadline incident of a job. `deadlineAt` is the
 * row's own first-late boundary and `breachedAt` orders the canonical row of
 * an episode (earliest breach), exactly as the reminder worker selects it.
 */
export type OpenDeadlineIncident = {
  id: string;
  delayType: Extract<OverdueIncidentDelayType, 'LATE_START' | 'LATE_SUBMISSION'>;
  episodeNo: number;
  deadlineAt: Date;
  breachedAt: Date;
};

/** OVR-5b §4.6: the authorized extension that ends an open obligation. */
export type EndOverdueIncidentEpisodeInput = {
  organizationId: string;
  jobCardId: string;
  delayType: Extract<OverdueIncidentDelayType, 'LATE_START' | 'LATE_SUBMISSION'>;
  episodeNo: number;
  endedAt: Date;
  endedByUserId: string;
  endReason: OverdueIncidentEndReason;
  endNote: string;
  endedByScheduleRevisionNo: number;
};

/** OVR-5b §4.7: one ended row, enough to record the old boundary. */
export type EndedOverdueIncident = {
  id: string;
  deadlineAt: Date;
  breachedAt: Date;
};
/**
 * OVR-3 discovery candidate: organization + job identity only. Discovery must
 * never derive eligibility, so it carries no breach or evidence decision.
 */
export type OverdueScanCandidate = {
  organizationId: string;
  jobCardId: string;
};

/**
 * OVR-3 ordering evidence: a persisted lifecycle reservation that was accepted
 * (reserved) before the shared producer's eligible breach instant and whose
 * processing budget has not run out yet. Its existence proves a valid
 * lifecycle request is still in flight with business time before the breach.
 */
export type LiveLifecycleIntent = {
  intentId: string;
  command: LifecycleCommand;
  reservedAt: Date;
};

export type LatestSubmittedFact = {
  seqNo: number;
  occurredAt: Date;
  scheduleRevisionNo: number;
};

/**
 * OVR-4: durable automatic delivery state. `sentAt` is the injected domain
 * clock (never DB NOW()); `incidentId` is the canonical (earliest open)
 * incident the delivery was anchored to. OVR-5 keys the identity on
 * (organization, incident, kind); the episode columns stay for provenance and
 * the 053 compatibility key.
 */
export type OverdueNotificationDelivery = {
  id: string;
  organizationId: string;
  jobCardId: string;
  delayType: OverdueIncidentDelayType;
  episodeNo: number;
  kind: OverdueReminderKind;
  incidentId: string;
  sentAt: Date;
  recipientUserId: string | null;
};

export type InsertOverdueNotificationDeliveryInput = {
  organizationId: string;
  jobCardId: string;
  delayType: OverdueIncidentDelayType;
  episodeNo: number;
  kind: OverdueReminderKind;
  incidentId: string;
  sentAt: Date;
  recipientUserId: string | null;
};

/**
 * OVR-4: immutable manual manager-reminder fact. `sentAt` is the injected
 * request clock so the post-reminder delay is measurable without guessing
 * from activity `created_at` (DB clock) or mutable `updated_at`.
 */
export type SubmissionReminderRecord = {
  id: string;
  organizationId: string;
  jobCardId: string;
  incidentId: string;
  episodeNo: number;
  scheduleRevisionNo: number;
  managerUserId: string;
  targetStaffUserId: string;
  sentAt: Date;
  clientActionId: string;
  operationKey: string;
};

export type InsertSubmissionReminderInput = {
  organizationId: string;
  jobCardId: string;
  incidentId: string;
  episodeNo: number;
  scheduleRevisionNo: number;
  managerUserId: string;
  targetStaffUserId: string;
  sentAt: Date;
  clientActionId: string;
  operationKey: string;
};

/**
 * OVR-4: manual-reminder rollup of one *incident*. Episode numbers repeat per
 * delay type and per schedule revision, so the incident is the only identity
 * that can never leak a previous cycle's reminders into an open obligation.
 */
export type SubmissionReminderIncidentStats = {
  incidentId: string;
  episodeNo: number;
  count: number;
  latestSentAt: Date;
};

/**
 * OVR-4: one currently open LATE_SUBMISSION episode for the manager list.
 * The incident columns describe the canonical (earliest open) breach of the
 * episode; the job/customer/staff columns are read at the query instant for
 * navigation context (they never rewrite incident history).
 */
export type OpenSubmissionLateRow = {
  organizationId: string;
  jobCardId: string;
  jobTitle: string;
  episodeNo: number;
  scheduleRevisionNo: number;
  incidentId: string;
  deadlineAt: Date;
  breachedAt: Date;
  staffId: string;
  staffName: string | null;
  customerId: string | null;
  customerName: string | null;
};
export type PersistedOverdueIncident = {
  id: string;
  organizationId: string;
  jobCardId: string;
  delayType: OverdueIncidentDelayType;
  episodeNo: number;
  scheduleRevisionNo: number;
  deadlineAt: Date;
  breachedAt: Date;
  accountableUserId: string | null;
  accountableUserName: string | null;
  accountableRole: OverdueAccountableRole;
  accountableSource: OverdueAccountableSource;
  source: OverdueIncidentSource;
  recordedAt: Date;
  recoveredAt: Date | null;
  recoveryActorUserId: string | null;
  recoveryActorUserName: string | null;
  /**
   * OVR-5: a reasoned ending by an authorized deadline extension. Separate
   * from recovery and mutually exclusive with it; an ended row keeps every
   * evidence column untouched and is never open again.
   */
  endedAt: Date | null;
  endedByUserId: string | null;
  endedByUserName: string | null;
  endReason: OverdueIncidentEndReason | null;
  endNote: string | null;
  endedByScheduleRevisionNo: number | null;
};

/** One joined incident row; actor names come from the users projection. */
type OverdueIncidentRow = {
  id: string; organization_id: string; job_card_id: string;
  delay_type: OverdueIncidentDelayType; episode_no: number; schedule_revision_no: number;
  deadline_at: Date; breached_at: Date;
  accountable_user_id: string | null; accountable_user_name: string | null;
  accountable_role: OverdueAccountableRole; accountable_source: OverdueAccountableSource;
  source: OverdueIncidentSource; recorded_at: Date;
  recovered_at: Date | null; recovery_actor_user_id: string | null;
  recovery_actor_user_name: string | null;
  ended_at: Date | null; ended_by_user_id: string | null;
  ended_by_user_name: string | null; end_reason: OverdueIncidentEndReason | null;
  end_note: string | null; ended_by_schedule_revision_no: number | null;
};

/**
 * The joined incident projection, shared by the per-job readers so every
 * caller maps the same columns through {@link mapPersistedOverdueIncident}.
 * The caller supplies the joins for the three actor name lookups.
 */
const OVERDUE_INCIDENT_COLUMNS = `i.id, i.organization_id, i.job_card_id, i.delay_type,
  i.episode_no, i.schedule_revision_no, i.deadline_at, i.breached_at,
  i.accountable_user_id, au.name AS accountable_user_name,
  i.accountable_role, i.accountable_source, i.source, i.recorded_at,
  i.recovered_at, i.recovery_actor_user_id, ru.name AS recovery_actor_user_name,
  i.ended_at, i.ended_by_user_id, eu.name AS ended_by_user_name,
  i.end_reason, i.end_note, i.ended_by_schedule_revision_no`;

function mapPersistedOverdueIncident(row: OverdueIncidentRow): PersistedOverdueIncident {
  return {
    id: row.id,
    organizationId: row.organization_id,
    jobCardId: row.job_card_id,
    delayType: row.delay_type,
    episodeNo: Number(row.episode_no),
    scheduleRevisionNo: Number(row.schedule_revision_no),
    deadlineAt: row.deadline_at,
    breachedAt: row.breached_at,
    accountableUserId: row.accountable_user_id,
    accountableUserName: row.accountable_user_name,
    accountableRole: row.accountable_role,
    accountableSource: row.accountable_source,
    source: row.source,
    recordedAt: row.recorded_at,
    recoveredAt: row.recovered_at,
    recoveryActorUserId: row.recovery_actor_user_id,
    recoveryActorUserName: row.recovery_actor_user_name,
    endedAt: row.ended_at,
    endedByUserId: row.ended_by_user_id,
    endedByUserName: row.ended_by_user_name,
    endReason: row.end_reason,
    endNote: row.end_note,
    endedByScheduleRevisionNo: row.ended_by_schedule_revision_no === null
      ? null
      : Number(row.ended_by_schedule_revision_no),
  };
}
export type MeetingDetailsRecord = MeetingDetailsCandidate & {
  declaration?: {
    draft: Draft; confirmation: Confirmation | null; actorId: string;
    customerId: string; contactId: string | null; engagementKind: string;
  };
  organizationId: string;
  jobCardId: string;
};

export type JobCardReadScope = { organizationId: string; assignedTo: string | null };
export type UpdateJobCardFields = Partial<Pick<
  JobCard,
  'title' | 'description' | 'customerId' | 'contactId' | 'assignedTo' | 'priority' | 'dueDate'
  | 'scheduledAt' | 'scheduledEndsAt' | 'status' | 'engagementKind'
>> & {
  clearAcceptance?: boolean;
};
export type UpdateJobCardInput = {
  organizationId: string; jobCardId: string; expectedVersion: number; fields: UpdateJobCardFields;
};
export type JobCalendarSchedule = Readonly<{
  organizationId: string;
  /** null on create-time availability checks (no job row exists yet). */
  jobCardId: string | null;
  assignedUserId: string;
  startsAt: string | null;
  endsAt: string | null;
  version: number;
  active: boolean;
  now: Date;
  reminderLeadMinutes: number;
}>;
type JobReminderSync = JobCalendarSchedule & Readonly<{
  pushCancellationReason?: 'JOB_COMPLETED' | 'SCHEDULE_CHANGED';
}>;
export type CalendarAvailabilityInput =
  Omit<JobCalendarSchedule, 'version' | 'active' | 'now' | 'reminderLeadMinutes'>
  & Readonly<{ includeCalendarEvents: boolean }>;
export type AssigneeCalendarInterval = Readonly<{
  startsAt: string;
  endsAt: string;
}>;
export type ProductReference = {
  id: string; organizationId: string; name: string; sku: string | null; model: string | null;
  unit: string | null; isActive: boolean;
};
export type DeliveryItemRecord = DeliveryItem & {
  id: string; organizationId: string; jobCardId: string; unit: string | null;
  productNameSnapshot: string; productSkuSnapshot: string | null; productModelSnapshot: string | null;
  lotNo: string | null; serialNo: string | null; expiryDate: string | null; deliveryNote: string | null;
};
export type SubmissionDeliveryItem = DeliveryItemRecord;

/**
 * SALE-003.1A §2.1: the one write of the delivery evidence marker.
 * `occurredAt` is the source event instant or null when unknown; `recordedAt`
 * is when the fact was written.
 */
export type MarkDeliveryEvidenceInput = {
  organizationId: string;
  jobCardId: string;
  evidence: DeliveryEvidence;
  source: DeliveryEvidenceSource;
  occurredAt: Date | null;
  recordedAt: Date;
};
export type ActivityRecord = {
  id: string; jobCardId: string; actorId: string | null; actorName: string | null;
  eventType: JobCardActivityEvent;
  oldValue: unknown; newValue: unknown; metadata: unknown; clientActionId: string | null; createdAt: Date;
  startLocation: null | {
    outcome: 'CAPTURED'; approximateLabel: string | null;
    accuracyMeters: number; capturedAt: Date;
    geocodingProvider: 'GOOGLE' | null;
    /**
     * Slice 2 advisory comparison, present only on SUBMIT location rows that
     * were classified. Raw coordinates are never projected here.
     */
    comparison: null | {
      referenceActivityId: string;
      distanceMeters: number;
      outcome: JobActionLocationComparisonOutcome;
    };
  } | {
    outcome: 'UNAVAILABLE'; reason: LocationFailureReason;
  };
};
/**
 * Canonical START evidence for a SUBMIT comparison (coordinates stay
 * server-side; only the activity identity leaves the repository for audit
 * linkage, the snapshots feed the distance computation).
 */
export type StartActionLocationReference = {
  activityId: string;
  latitude: number;
  longitude: number;
  accuracyMeters: number;
};
export type PageQuery = { limit: number; offset: number; includeSaleCapability?: boolean };
export type NotePageQuery = {
  limit: number;
  before: JobCardNoteCursor | null;
};
export type JobCustomerReference = { id: string; status: 'prospect' | 'active' | 'inactive' };
export type ActiveManagementRecipient = {
  id: string;
  role: 'ADMIN' | 'MANAGER';
  isActive: boolean;
};
export type SubmissionCustomer = JobCustomerReference & { organizationId: string };
export type JobContactReference = {
  id: string; customerId: string; isActive: boolean; name: string; title: string | null;
};

/**
 * JOB-010 release 2a: one persisted change/termination request row. The
 * request never changes the JobCard; only these columns are written.
 */
export type ChangeRequestRecord = {
  id: string;
  jobCardId: string;
  requestedBy: string;
  requestedAt: Date;
  jobStatusAtRequest: JobCardStatus;
  reasonCode: JobChangeRequestReasonCode;
  reasonText: string;
  state: 'OPEN' | 'CLOSED';
  resolution: JobChangeRequestResolution | null;
  resolvedBy: string | null;
  resolvedAt: Date | null;
  resolutionNote: string | null;
  linkedJobCardId: string | null;
  reportedMeetingAt: Date | null;
};

/** JOB-010 release 2a management list row with navigation context. */
export type OpenChangeRequestRow = {
  organizationId: string;
  changeRequestId: string;
  jobCardId: string;
  jobTitle: string;
  jobType: JobCardType;
  jobStatus: JobCardStatus;
  reasonCode: JobChangeRequestReasonCode;
  reasonText: string;
  requestedAt: Date;
  requestedById: string;
  requestedByName: string | null;
  customerId: string | null;
  customerName: string | null;
};

/**
 * JOB-010 release 2b: one persisted assignment offer row. Closed offers are
 * append-only history; the partial UNIQUE index keeps at most one OPEN row per
 * job.
 */
export type AssignmentOfferRecord = {
  id: string;
  organizationId: string;
  jobCardId: string;
  assigneeUserId: string;
  openedAt: Date;
  openedReason: JobAssignmentOfferOpenedReason;
  openedBy: string;
  assignmentHistoryId: string | null;
  acceptanceDueAt: Date;
  urgentReason: JobAssignmentOfferUrgentReason | null;
  ackCode: JobAssignmentOfferAckCode | null;
  ackText: string | null;
  state: JobAssignmentOfferState;
  closedAt: Date | null;
  closedBy: string | null;
  closeReason: string | null;
  closeText: string | null;
  /** JOB-012: the Staff proposal stored on the answer that closed it. */
  proposedScheduledAt: Date | null;
  /** RESCUE-002: the typed solution stored on the answer that closed it. */
  suggestedSolution: JobAssignmentOfferSuggestedSolution | null;
  /** JOB-012: the one-way management confirmation, or null. */
  proposalAcceptedAt: Date | null;
  proposalAcceptedBy: string | null;
};

export type AssignmentOfferResponseSnapshot = AssignmentOfferRecord & {
  acceptanceOnTime: boolean;
};

/** JOB-010 release 2b: one management needs-action row with navigation context. */
export type NeedsActionAssignmentOfferRow = {
  organizationId: string;
  jobCardId: string;
  jobTitle: string;
  jobType: JobCardType;
  offerId: string;
  state: JobAssignmentOfferState;
  closeReason: string | null;
  closeText: string | null;
  acceptanceDueAt: Date;
  urgentReason: JobAssignmentOfferUrgentReason | null;
  scheduledAt: Date | null;
  /** JOB-012: the pending Staff proposal, or null. */
  proposedScheduledAt: Date | null;
  assigneeId: string;
  assigneeName: string | null;
  customerId: string | null;
  customerName: string | null;
};

/** JOB-010 release 2b: durable once-per-offer automatic delivery identity. */
export type AssignmentOfferNotificationKind = 'ACCEPTANCE_REMINDER' | 'ACCEPTANCE_EXPIRED';

/**
 * OVR-6 §6.1: one management "unaccepted past-start" row. The assignee's
 * activity is read at the query instant and never rewrites history.
 */
export type UnacceptedPastStartRow = {
  organizationId: string;
  jobCardId: string;
  jobTitle: string;
  jobType: JobCardType;
  scheduledAt: Date;
  assigneeId: string;
  /** `users.name` is NOT NULL and the query inner-joins `users`. */
  assigneeName: string;
  assigneeActive: boolean;
  hasOpenChangeRequest: boolean;
};

/**
 * OVR-6 §7: one discipline-neutral snapshot of the job facts every lateness
 * alert re-checks under the JobCard lock. `startedAt` is not part of the
 * public `JobCard` shape, so the start-reminder condition reads it here.
 */
export type LatenessAlertJobSnapshot = {
  status: JobCardStatus;
  type: JobCardType;
  assignedTo: string;
  scheduledAt: Date | null;
  startedAt: Date | null;
};

/** OVR-6 §7.7: durable delivery identity of one automatic lateness alert. */
export type InsertLatenessAlertDeliveryInput = {
  organizationId: string;
  jobCardId: string;
  kind: LatenessAlertKind;
  /** Set for START_REMINDER / PENDING_ACCEPTANCE_ALERT, NULL otherwise. */
  plannedStartAt: Date | null;
  /** Set for START_REMINDER, NULL otherwise. */
  recipientUserId: string | null;
  /** Set for APPROVAL_WAIT_ALERT, NULL otherwise. */
  incidentId: string | null;
  sentAt: Date;
};

/** OVR-6: bounded start-reminder candidate (due instant = planned start). */
export type StartReminderCandidate = {
  organizationId: string;
  jobCardId: string;
  plannedStartAt: Date;
  assignedTo: string;
};

/** OVR-6: bounded approval-wait alert candidate (due instant = breach). */
export type ApprovalWaitAlertCandidate = {
  organizationId: string;
  jobCardId: string;
  incidentId: string;
  breachedAt: Date;
};

/** OVR-6: bounded unaccepted past-start candidate (due instant = planned start). */
export type PendingAcceptanceAlertCandidate = {
  organizationId: string;
  jobCardId: string;
  plannedStartAt: Date;
};

/**
 * Read-only snapshot of the direct follow-up source card plus the minimal
 * customer/contact references and meeting outcome needed for eligibility
 * checks and the restricted source summary (design §6.2, §7).
 */
export type FollowUpSourceReference = {
  id: string;
  organizationId: string;
  type: JobCardType;
  status: JobCardStatus;
  customerId: string | null;
  contactId: string | null;
  sourceJobCardId: string | null;
  assignedTo: string;
  scheduledAt: string | null;
  startedAt: string | null;
  staffCompletedAt: string | null;
  managerApprovedAt: string | null;
  customer: ReferenceCustomer | null;
  contact: ReferenceContact | null;
  meetingAt: string | null;
  outcome: MeetingOutcome | null;
};

/** Persisted children-list row: every child carries its direct source link. */
export type PersistedFollowUpListItem = PersistedJobCardListItem & {
  sourceJobCardId: string;
};

export interface SubmissionReader extends WeeklyReportSubmissionReader {
  readonly meetingSource?: MeetingLookup;
  getSubmissionSale(organizationId: string, jobCardId: string): Promise<SaleSubmissionSnapshot | null>;
  getAssignee(organizationId: string, userId: string): Promise<JobCardAssignee | null>;  getSubmissionCustomer(
    organizationId: string,
    customerId: string,
  ): Promise<SubmissionCustomer | null>;
  getSubmissionMeetingDetails(
    organizationId: string,
    jobCardId: string,
  ): Promise<StoredMeeting | null>;
  getSubmissionDeliveryItems(
    organizationId: string,
    jobCardId: string,
  ): Promise<SubmissionDeliveryItem[]>;
  getSubmissionLifecycleInstants?(
    organizationId: string,
    jobCardId: string,
  ): Promise<JobLifecycleInstants>;
}

import { readFieldVerification, recordFieldVerification, type FieldVerificationInput } from './field-verification.js';

type MeetingReferenceRequest = {
  organizationId: string;
  jobCardId: string;
  expectedVersion: number;
  staffId?: string;
  metContactId?: string | null;
};

type LockedMeetingReferences = {
  customerId: string | null;
  plannedContactId: string | null;
  previousMetContactId: string | null;
  metContact: JobContactReference | null;
};

export interface JobCardTransaction
  extends SubmissionReader, WeeklyReportSubmissionWriter, WeeklyReportDraftTransaction,
    WeeklyReportCreationTransaction, WeeklyReportRemovalTransaction {
  readonly preference?: {
    lockVisit(job: JobCard): ReturnType<typeof readVisitSource>;
    append(org: string, activity: string, choice: DraftTimePreference): Promise<void>;
  };
  lockVisitForMove?(job: JobCard): ReturnType<typeof readVisitSource>;
  reviewRoutineStart?: RoutineReview;
  hasOpenRoutinePurpose(actor: JobCardActor, customerId: string, title: string): Promise<boolean>;
  lockMeetingReferences(input: MeetingReferenceRequest): Promise<LockedMeetingReferences | null>;
  submissionPreference?: (job: JobCard, signature: string) => Promise<DraftTimePreference | null>;
  pendingMeetingSubmission?: PendingSubmission;
  readonly nonRoutinePlan?: boolean;
  readonly routineDecision?: PendingResolution['routineDecision'];
  readonly resolutionReceipt?: Pick<JobCardMutationReceipt, 'meetingSubmissionId' | 'meetingResolutionId' | 'visitCycle'>;
  stageMeetingResolution?(request: ResolutionRequest): Promise<void>;
  lockUserForShare?(organizationId: string, userId: string): Promise<void>;
  readFieldVerification?(actor: JobCardActor, id: string): ReturnType<typeof readFieldVerification>;
  recordFieldVerification?(actor: JobCardActor, id: string,
    evidence: FieldVerificationInput | undefined, clientActionId: string, callbackBaseHash?: string): Promise<void>;
  readonly sale: SaleTransaction;
  getJob(organizationId: string, jobCardId: string): Promise<JobCard | null>;
  getJobForUpdate(organizationId: string, jobCardId: string): Promise<JobCard | null>;
  /**
   * SALE-002 §4.1 pair discovery: the one active `SALE` whose
   * `sale_source_visit_id` is this visit (the partial unique index guarantees
   * at most one). Null when the visit has no active linked sale.
   */
  getActiveSaleForVisit(
    organizationId: string,
    visitId: string,
    forUpdate?: boolean,
  ): Promise<JobCard | null>;
  /**
   * SALE-002 §4.2: the source visit of a sale, or null for a standalone sale
   * (and for a card that is not a sale). Read-only; callers that need the
   * pair lock both rows themselves.
   */
  getSaleSourceVisit(organizationId: string, saleId: string): Promise<JobCard | null>;
  /** SALE-002 §5.5: whether any delivery (of any status) already hangs on this sale. */
  hasDeliveryForSale(organizationId: string, saleId: string): Promise<boolean>;
  /**
   * SALE-003.1C §4.2: the ids of the sale's linked delivery attempts in
   * creation order. Read BEFORE the FOR UPDATE lock so the locked set can be
   * compared with a re-read afterwards (`SALE_DELIVERY_ATTEMPTS_CHANGED`).
   */
  listSaleDeliveryAttemptIds(organizationId: string, saleId: string): Promise<string[]>;
  /**
   * SALE-003.1C §4.2: the same attempts locked `FOR UPDATE` by id, each with
   * the history the command re-derives its evidence class from. The caller
   * holds the sale row lock, so no attempt of this sale can be added while
   * these rows are locked.
   */
  lockSaleDeliveryAttempts(
    organizationId: string,
    saleId: string,
    attemptIds: readonly string[],
  ): Promise<SaleDeliveryAttemptRecord[]>;
  /** SALE-002 §4.1: the card plus its one pair partner, for planning guards. */
  getLifecyclePair(
    organizationId: string,
    jobCardId: string,
  ): Promise<LifecyclePairSnapshot | null>;
  getJobDetail(organizationId: string, jobCardId: string): Promise<PersistedJobCardDetail | null>;
  getFollowUpSource(
    organizationId: string,
    sourceJobCardId: string,
    forUpdate?: boolean,
  ): Promise<FollowUpSourceReference | null>;
  listActiveFollowUpChildrenForUpdate(
    organizationId: string,
    sourceJobCardId: string,
  ): Promise<Array<{ id: string; status: JobCardStatus }>>;
  transitionWithVersion(input: TransitionInput): Promise<JobCard | null>;
  invalidateWithVersion(input: JobCardInvalidationUpdateInput): Promise<JobCard | null>;
  appendActivity(input: ActivityInput): Promise<AppendedActivity>;
  appendAudit(input: JobCardAuditInput): Promise<void>;
  appendJobActionLocation(
    input: AppendJobActionLocationInput,
  ): Promise<JobActionLocationRecord>;
  findStartActionLocationForComparison(
    organizationId: string,
    jobCardId: string,
  ): Promise<StartActionLocationReference | null>;
  appendRealtimeEvent(
    input: RealtimeEventInput,
  ): Promise<RealtimeEventRecord>;
  listActiveManagementRecipients(
    organizationId: string,
  ): Promise<readonly ActiveManagementRecipient[]>;
  appendNotifications(
    input: NotificationAppendInput,
  ): Promise<readonly NotificationRecord[]>;
  appendWebPushDeliveries(
    input: AppendWebPushDeliveriesInput,
  ): Promise<readonly string[]>;
  getNoteAuthorSnapshot(
    organizationId: string,
    authorId: string,
  ): Promise<NoteAuthorSnapshot | null>;
  createNote(input: CreateNoteRecord): Promise<JobCardNoteDto>;
  getAssigneeForUpdate(organizationId: string, userId: string): Promise<JobCardAssignee | null>;
  findCustomerVisitDuplicate(input: CustomerVisitDuplicateInput): Promise<CustomerVisitDuplicate | null>;
  getCustomerForUpdate(organizationId: string, customerId: string): Promise<JobCustomerReference | null>;
  customerExists(organizationId: string, customerId: string): Promise<boolean>;
  getOrganizationTimezone(organizationId: string): Promise<string>;
  getSubmissionLifecycleInstants?(
    organizationId: string,
    jobCardId: string,
  ): Promise<JobLifecycleInstants>;
  listActiveOnSiteJobs(
    organizationId: string,
    customerId: string,
    from: Date,
    to: Date,
  ): Promise<ActiveOnSiteJobRecord[]>;
  listRecentOnSiteVisits(
    organizationId: string,
    customerId: string,
    from: Date,
    to: Date,
  ): Promise<RecentOnSiteVisitRecord[]>;
  listAssigneeCalendarIntervals(
    organizationId: string,
    assignedUserId: string,
    from: Date,
    to: Date,
    excludeJobId: string | null,
    includeCalendarEvents: boolean,
  ): Promise<AssigneeCalendarInterval[]>;
  getContactForUpdate(organizationId: string, contactId: string): Promise<JobContactReference | null>;
  createJobCard(input: CreateJobCardRecord): Promise<JobCard>;
  appendScheduleRevision(
    input: AppendScheduleRevisionInput,
  ): Promise<{ id: string; revisionNo: number }>;
  appendAssignmentHistory(input: AppendAssignmentHistoryInput): Promise<void>;
  /** Current governing schedule revision number, or null when none exists. */
  getCurrentScheduleRevisionNo(organizationId: string, jobCardId: string): Promise<number | null>;
  /** OVR-2: a governing schedule revision row, or null when it does not exist. */
  getScheduleRevision(
    organizationId: string,
    jobCardId: string,
    revisionNo: number,
  ): Promise<ScheduleRevisionRecord | null>;
  /**
   * OVR-2: requestTime-stamped lifecycle instants (accepted/started/
   * revision-requested) from the locked job row. Null fields mean the
   * transition never happened — never fall back to another clock.
   */
  getJobLifecycleInstants(
    organizationId: string,
    jobCardId: string,
  ): Promise<JobLifecycleInstants>;
  /** PM past-meeting recovery: change-request facts under the JobCard lock. */
  listPastMeetingEligibilityChangeRequests(
    organizationId: string,
    jobCardId: string,
  ): Promise<PastMeetingEligibilityChangeRequest[]>;
  /** Next SUBMITTED seq_no for the JobCard, serialized under the caller's job lock. */
  getNextSubmittedSeqNo(organizationId: string, jobCardId: string): Promise<number>;
  /**
   * JOB-010 §1a: the live (non-voided) early-start authorization of one job.
   * Read under the caller's job lock; validity still depends on the locked
   * job's current assignee and planned interval.
   */
  getLiveEarlyStartAuthorization(
    organizationId: string,
    jobCardId: string,
  ): Promise<EarlyStartAuthorizationRecord | null>;
  /** JOB-010 §1a: durable authorization row; caller holds the job lock. */
  insertEarlyStartAuthorization(input: {
    organizationId: string;
    jobCardId: string;
    assigneeUserId: string;
    scheduleRevisionNo: number;
    scheduledAt: Date;
    scheduledEndsAt: Date | null;
    grantedBy: string;
    grantedAt: Date;
    clientActionId: string;
  }): Promise<{ id: string; grantedAt: Date }>;
  /** JOB-010 §1a: one-way void of every live authorization of one job. */
  voidEarlyStartAuthorizations(input: {
    organizationId: string;
    jobCardId: string;
    voidedAt: Date;
    voidReason: EarlyStartVoidReason;
  }): Promise<void>;
  /**
   * JOB-010 release 2a: the OPEN change/termination request of one job, or
   * null. Read under the caller's job lock; the partial unique index allows
   * at most one.
   */
  getOpenChangeRequest(
    organizationId: string,
    jobCardId: string,
  ): Promise<ChangeRequestRecord | null>;
  /** JOB-010 release 2a: one request row of the job, locked FOR UPDATE. */
  getChangeRequestForUpdate(
    organizationId: string,
    jobCardId: string,
    changeRequestId: string,
  ): Promise<ChangeRequestRecord | null>;
  /** JOB-010 release 2a: durable request row; caller holds the job lock. */
  insertChangeRequest(input: {
    organizationId: string;
    jobCardId: string;
    requestedBy: string;
    requestedAt: Date;
    jobStatusAtRequest: JobCardStatus;
    reasonCode: JobChangeRequestReasonCode;
    reasonText: string;
    clientActionId: string;
  }): Promise<{ id: string; requestedAt: Date }>;
  /**
   * JOB-010 release 2a: close the OPEN request of one job from a command that
   * owns the close fact (CANCEL, APPROVE, ADMIN invalidation). Returns the
   * closed request id, or null (a no-op) when no request is open.
   */
  closeOpenChangeRequest(input: {
    organizationId: string;
    jobCardId: string;
    resolution: Extract<JobChangeRequestResolution, 'CANCELLED' | 'SUPERSEDED'>;
    resolvedBy: string | null;
    resolvedAt: Date;
  }): Promise<{ id: string } | null>;
  /**
   * JOB-010 release 2a: management decision on one OPEN request. Returns
   * false when the row was no longer OPEN (caller reports the conflict).
   */
  resolveOpenChangeRequest(input: {
    organizationId: string;
    jobCardId: string;
    changeRequestId: string;
    resolution: JobChangeRequestResolution;
    resolvedBy: string | null;
    resolvedAt: Date;
    resolutionNote: string | null;
    linkedJobCardId: string | null;
    reportedMeetingAt?: Date | null;
  }): Promise<boolean>;
  /**
   * JOB-010 release 2b: the latest assignment offer of one job, or null when
   * the job was never offered (outside the acceptance window). Read under the
   * caller's job lock or from a read projection.
   */
  getLatestAssignmentOffer(
    organizationId: string,
    jobCardId: string,
  ): Promise<AssignmentOfferRecord | null>;
  /** JOB-010 §4: evaluate the raw deadline at the canonical reservation instant under the JobCard lock. */
  getLatestAssignmentOfferForResponse(
    organizationId: string,
    jobCardId: string,
    reservedAt: Date,
  ): Promise<AssignmentOfferResponseSnapshot | null>;
  /** JOB-010 release 2b: durable offer row; caller holds the job lock. */
  insertAssignmentOffer(input: {
    organizationId: string;
    jobCardId: string;
    assigneeUserId: string;
    openedAt: Date;
    openedReason: JobAssignmentOfferOpenedReason;
    openedBy: string;
    assignmentHistoryId: string | null;
    acceptanceDueAt: Date;
    urgentReason: JobAssignmentOfferUrgentReason | null;
    ackCode: JobAssignmentOfferAckCode | null;
    ackText: string | null;
    /**
     * Compound producers record an offer that can never be answered and close
     * it in the same statement (`WITHDRAWN` / `PLANNED_WINDOW_PASSED`).
     * JOB-012 records the confirmed proposal the same way, already `ACCEPTED`.
     */
    closeImmediately?: {
      state?: Extract<JobAssignmentOfferState, 'WITHDRAWN' | 'ACCEPTED'>;
      closedAt: Date;
      closedBy: string;
      closeReason: JobAssignmentOfferWithdrawReasonCode | null;
    } | null;
  }): Promise<AssignmentOfferRecord>;
  /**
   * JOB-010 release 2b: one-way close of an offer. The offer must currently be
   * in `expectedState` (OPEN for accept/decline/expire/withdraw, ACCEPTED for
   * release); a stale view returns false and the caller reports 409.
   */
  closeAssignmentOffer(input: {
    organizationId: string;
    jobCardId: string;
    offerId: string;
    expectedState: 'OPEN' | 'ACCEPTED';
    state: Exclude<JobAssignmentOfferState, 'OPEN'>;
    closedAt: Date;
    closedBy: string | null;
    closeReason: string | null;
    closeText: string | null;
    /** RESCUE-002: the typed solution carried by the answer. */
    suggestedSolution?: JobAssignmentOfferSuggestedSolution | null;
    /** JOB-012: the Staff proposal carried by the answer (RESCHEDULE_SELF or legacy schedule conflict). */
    proposedScheduledAt?: Date | null;
  }): Promise<boolean>;
  /**
   * JOB-012: record the management confirmation on the declined/released offer
   * that carried the proposal. One-way: an offer already confirmed is not
   * updated again, and the caller reports the stale view as 409.
   */
  markAssignmentOfferProposalAccepted(input: {
    organizationId: string;
    jobCardId: string;
    offerId: string;
    proposalAcceptedAt: Date;
    proposalAcceptedBy: string;
  }): Promise<boolean>;
  /**
   * JOB-010 release 2b: anchor the once-per-offer-and-kind automatic delivery
   * fact. The UNIQUE identity decides the race, so only the insert winner
   * proceeds to activity / realtime / notification side effects.
   */
  insertAssignmentOfferNotification(input: {
    organizationId: string;
    offerId: string;
    kind: AssignmentOfferNotificationKind;
    sentAt: Date;
  }): Promise<{ created: boolean }>;
  appendAccountabilityFact(input: AppendAccountabilityFactInput): Promise<{ id: string }>;
  /**
   * OVR-2: idempotent breach materialization. The UNIQUE incident identity
   * absorbs replays and competing request paths; no generic update path.
   */
  insertOverdueIncident(input: InsertOverdueIncidentInput): Promise<{ id: string; created: boolean }>;
  /**
   * OVR-2: recover every open revision-bound incident for one real delay
   * episode. A schedule revision may have created more than one immutable
   * LATE_START/LATE_SUBMISSION row; the lifecycle recovery closes the
   * episode, not just whichever revision is current.
   */
  recoverOverdueIncidentEpisode(input: {
    organizationId: string;
    jobCardId: string;
    delayType: OverdueIncidentDelayType;
    episodeNo: number;
    recoveredAt: Date;
    recoveryActorUserId: string;
  }): Promise<void>;
  /**
   * OVR-5b §4.1: every open LATE_START / LATE_SUBMISSION row of one job, in
   * identity order. The patch extension evaluator groups them by delay type
   * and episode and decides the new first-late boundary of each group.
   */
  listOpenDeadlineIncidents(input: {
    organizationId: string;
    jobCardId: string;
  }): Promise<readonly OpenDeadlineIncident[]>;
  /**
   * OVR-5b §4.1/§4.6: end every still-open row of one (job, delay type,
   * episode) with the authorized extension. Evidence columns never change.
   * Returns the ended rows so the activity can record the old boundary.
   */
  endOverdueIncidentEpisode(input: EndOverdueIncidentEpisodeInput): Promise<readonly EndedOverdueIncident[]>;
  /**
   * OVR-2 invalidation closure (2026-11-20): end every still-open incident of
   * the JobCard without touching recovery fields. INVALIDATE is administrative
   * closure, not completion and not recovery, so the recovery pair stays NULL
   * and the ending is written with the command's request time and actor. No
   * schedule revision is claimed (none proves a new boundary). Recovered,
   * already ended and other cards' rows are untouched; nothing is
   * materialized. Returns the number of closed rows.
   */
  invalidateOpenOverdueIncidents(input: {
    organizationId: string;
    jobCardId: string;
    endedAt: Date;
    endedByUserId: string;
  }): Promise<number>;
  /**
   * OVR-5b §5: does the job currently have an open (neither recovered nor
   * ended) LATE_START or LATE_SUBMISSION incident? Read under the JobCard
   * lock for the Staff deadline rule; the same predicate backs the DTO flag.
   */
  hasOpenDeadlineOverdueIncident(input: {
    organizationId: string;
    jobCardId: string;
  }): Promise<boolean>;
  /** OVR-2: latest immutable SUBMITTED fact, or null for legacy uncertainty. */
  getLatestSubmittedFact(
    organizationId: string,
    jobCardId: string,
  ): Promise<LatestSubmittedFact | null>;
  /**
   * OVR-2: durable submission-episode activation. Idempotent: replays and
   * competing paths converge on the UNIQUE (job, episode) identity and
   * report created=false instead of duplicating history.
   */
  insertSubmissionEpisodeActivation(input: {
    organizationId: string;
    jobCardId: string;
    episodeNo: number;
    activatedAt: Date;
    activatedByCommand: 'REQUEST_REVISION' | 'WITHDRAW_FROM_APPROVAL';
    /** OVR-5b §3: management correction deadline; NULL when unarmed. */
    correctionDueAt?: Date | null;
  }): Promise<{ id: string; created: boolean }>;
  /** OVR-2: activation row for a submission episode, or null when never armed. */
  getSubmissionEpisodeActivation(
    organizationId: string,
    jobCardId: string,
    episodeNo: number,
  ): Promise<{
    episodeNo: number;
    activatedAt: Date;
    activatedByCommand: string;
    /** OVR-5: management correction deadline of the episode; null when unarmed. */
    correctionDueAt: Date | null;
  } | null>;
  /**
   * OVR-2: staff assignee exactly at an instant from immutable assignment
   * history. Null when unprovable — never the current assignee.
   */
  getAssigneeAtInstant(
    organizationId: string,
    jobCardId: string,
    instant: Date,
  ): Promise<string | null>;
  /**
   * OVR-3: live lifecycle reservations for the job whose business time is
   * strictly before `reservedBefore` (the shared producer's eligible breach
   * instant) and whose reservation budget is unexpired at `atTime`. Read under
   * the JobCard lock; never falls back to the DB statement clock for the
   * boundary.
   */
  listLiveLifecycleIntents(
    organizationId: string,
    jobCardId: string,
    input: { reservedBefore: Date; atTime: Date },
  ): Promise<readonly LiveLifecycleIntent[]>;
  /**
   * OVR-4: currently open LATE_SUBMISSION incidents of one job, earliest
   * breach first. Callers hold the JobCard row lock; the first row is the
   * canonical operational signal for the episode.
   */
  listOpenLateSubmissionIncidents(
    organizationId: string,
    jobCardId: string,
  ): Promise<readonly PersistedOverdueIncident[]>;
  /**
   * OVR-4: idempotent automatic-delivery insert. The UNIQUE incident identity
   * absorbs replays and concurrent workers; losers report created=false.
   */
  insertOverdueNotificationDelivery(
    input: InsertOverdueNotificationDeliveryInput,
  ): Promise<{ id: string; created: boolean }>;
  /**
   * OVR-6 §7.7: anchor one automatic lateness alert. The
   * `job_card_lateness_alert_deliveries_identity_key` identity decides the
   * race, so only the insert winner proceeds to activity / realtime /
   * notification side effects. Callers hold the JobCard row lock.
   */
  insertLatenessAlertDelivery(
    input: InsertLatenessAlertDeliveryInput,
  ): Promise<{ id: string; created: boolean }>;
  /**
   * OVR-6 §4.1/§6.1: the job facts the alert conditions re-check, read after
   * the snapshot read and re-read under the JobCard row lock. `startedAt` is
   * deliberately not part of the public `JobCard` projection.
   */
  getLatenessAlertJobSnapshot(
    organizationId: string,
    jobCardId: string,
  ): Promise<LatenessAlertJobSnapshot | null>;
  /**
   * OVR-6 §5.1: the open `APPROVAL_WAIT` incident of one job (neither
   * recovered nor ended), earliest breach first, or null. Callers hold the
   * JobCard row lock.
   */
  getOpenApprovalWaitIncident(
    organizationId: string,
    jobCardId: string,
  ): Promise<PersistedOverdueIncident | null>;
  /**
   * OVR-6 §6.1: does this job currently satisfy the unaccepted past-start
   * list predicate? The list endpoint and the worker's under-lock re-check
   * share one SQL renderer, so what management sees and what the worker
   * alerts on can never drift.
   */
  matchesUnacceptedPastStart(input: {
    organizationId: string;
    jobCardId: string;
    requestTime: Date;
  }): Promise<boolean>;
  /**
   * RESCUE-005/C2 (`03-c2-transaction-contract.md` §2): one under-lock read of
   * the decision instant the new offer's recovery evidence is computed from.
   * Callers hold the JobCard row lock and must call this before the command's
   * first mutation, with the command's own `requestTime`.
   */
  getRecoverySnapshot(input: {
    organizationId: string;
    jobCardId: string;
    requestTime: Date;
  }): Promise<RecoverySnapshot>;

  /**
   * OVR-4: one automatic delivery of a kind anchored to a canonical incident,
   * or null. OVR-5 keys the identity on the incident, not the episode.
   */
  getOverdueNotificationDelivery(input: {
    organizationId: string;
    incidentId: string;
    kind: OverdueReminderKind;
  }): Promise<OverdueNotificationDelivery | null>;
  /**
   * OVR-5 (§4.9): a delivery kind is due for an episode only when no delivery
   * of that kind references an incident of the same (job, delay type, episode)
   * that is still open. Callers hold the JobCard row lock.
   */
  hasOpenIncidentDeliveryForEpisode(input: {
    organizationId: string;
    jobCardId: string;
    delayType: OverdueIncidentDelayType;
    episodeNo: number;
    kind: OverdueReminderKind;
  }): Promise<boolean>;
  /**
   * OVR-4: idempotent manual-reminder insert. The UNIQUE manager action
   * identity absorbs double-click replays; losers report created=false with
   * the winner id.
   */
  insertSubmissionReminder(
    input: InsertSubmissionReminderInput,
  ): Promise<{ id: string; created: boolean }>;
  /** OVR-4: manual reminder rows of one incident, latest first. */
  listSubmissionRemindersForIncident(
    organizationId: string,
    jobCardId: string,
    incidentId: string,
  ): Promise<readonly SubmissionReminderRecord[]>;
  /** OVR-4: per-incident manual-reminder rollup for one job. */
  listSubmissionReminderStats(
    organizationId: string,
    jobCardId: string,
  ): Promise<readonly SubmissionReminderIncidentStats[]>;
  createMeetingDetails(input: { organizationId: string; jobCardId: string }): Promise<void>;
  invalidateMeetingEffect(organizationId: string, jobCardId: string): Promise<void>;
  updateMeetingDetails(input: MeetingDetailsRecord): Promise<void>;
  updateFieldsWithVersion(input: UpdateJobCardInput): Promise<JobCard | null>;
  assertCalendarAvailability(input: CalendarAvailabilityInput): Promise<void>;
  synchronizeCalendarReminder(input: JobReminderSync): Promise<void>;
  getProduct(organizationId: string, productId: string): Promise<ProductReference | null>;
  getDeliveryItemForUpdate(organizationId: string, jobCardId: string, itemId: string): Promise<DeliveryItemRecord | null>;
  /**
   * `sortOrder` is the line's position in the request. When omitted (a later
   * single addition, made under the JobCard row lock) the line is appended
   * after the card's current highest `sort_order`.
   */
  createDeliveryItem(input: Omit<DeliveryItemRecord, 'id'>, sortOrder?: number): Promise<DeliveryItemRecord>;
  updateDeliveryItem(itemId: string, input: Omit<DeliveryItemRecord, 'id'>): Promise<DeliveryItemRecord>;
  deleteDeliveryItem(itemId: string): Promise<void>;
  /**
   * SALE-003.1A §2.1: write the one-way delivery evidence marker. Only a NULL
   * marker and a PRODUCT_DELIVERY card are updated, so a second call is a
   * no-op that keeps the first value. It never bumps the card version and never
   * appends activity. This is the ONLY statement in the code base that writes
   * the four `delivery_evidence*` columns.
   */
  markDeliveryEvidence(input: MarkDeliveryEvidenceInput): Promise<boolean>;
  bumpVersion(organizationId: string, jobCardId: string, expectedVersion: number): Promise<JobCard | null>;
}

export interface MeetingSnapshotReader extends SubmissionReader, Pick<JobCardTransaction, 'listAssigneeCalendarIntervals'> {
  findJobCardDetail(organizationId: string, jobCardId: string): Promise<PersistedJobCardDetail | null>;
  getFollowUpSource(organizationId: string, sourceJobCardId: string): Promise<FollowUpSourceReference | null>;
  getOrganizationTimezone(organizationId: string): Promise<string>;
  findJobCard(organizationId: string, jobCardId: string): Promise<JobCard | null>;
  findMeetingReadModel(organizationId: string, jobCardId: string): Promise<MeetingReadModel | null>;
  preferenceReceipt?(org: string, id: string, staff: string, action: string): ReturnType<typeof preferenceReceipt>;
  lastPreference?(org: string, id: string, staff: string): Promise<DraftTimePreference | null>;
  resolvedSubmission?(org: string, job: string, id: string): Promise<MeetingSubmissionRaw | null>;
  managerReview?(job: JobCard, submissionId: string): Promise<ManagerMeetingReview>;
  activeVisitCycle(job: JobCard): Promise<JobCardMutationReceipt['visitCycle']>;
}

export interface JobCardRepository extends SubmissionReader, WeeklyReportReadRepository {
  readonly draftWritesEnabled?: boolean;
  readonly saleReads?: SaleReadPort;
  /**
   * SALE-003.1B §5.2: the sale and all its linked delivery attempts in one
   * statement (a consistent view), or `null` when the actor cannot read the
   * sale. Optional so the in-memory test repositories stay minimal.
   */
  readSaleDeliveryContinuity?(
    actor: JobCardActor,
    saleId: string,
  ): Promise<SaleDeliveryContinuitySnapshot | null>;
  getCurrentScheduleRevision(
    organizationId: string,
    jobCardId: string,
  ): Promise<ScheduleRevisionRecord | null>;
  listScheduleRevisions(
    organizationId: string,
    jobCardId: string,
  ): Promise<readonly ScheduleRevisionRecord[]>;
  listAssignmentHistory(
    organizationId: string,
    jobCardId: string,
  ): Promise<readonly AssignmentHistoryRecord[]>;
  findCompletedCriticalAction<T>(
    claim: CriticalActionClaim,
  ): Promise<T | null>;
  executeCriticalAction<T>(
    claim: CriticalActionClaim,
    work: (
      transaction: JobCardTransaction,
    ) => Promise<CriticalActionWorkResult<T>>,
  ): Promise<CriticalActionResult<T>>;
  /**
   * 049: lock-free fast path for exact completed lifecycle-intent replays.
   * Optimization only; correctness comes from reserveLifecycleIntent.
   */
  findCompletedLifecycleIntent<T>(
    claim: LifecycleIntentClaim,
  ): Promise<T | null>;
  /**
   * 049: reserve a lifecycle intent under the authoritative JobCard lock.
   * Completed recheck first, version fence only for new attempts,
   * reserved_at sampled after the lock wait.
   */
  reserveLifecycleIntent<T>(
    claim: LifecycleIntentClaim,
    input: LifecycleIntentReservationInput,
  ): Promise<LifecycleIntentReservationResult<T>>;
  /**
   * 049: finalize a reserved intent. Business mutation and COMPLETED
   * marking commit atomically; definitive failures mark FAILED on the
   * same pooled connection and the original domain error wins.
   */
  finalizeLifecycleIntent<T>(
    claim: LifecycleIntentClaim,
    reservation: LifecycleIntentReservation,
    work: (
      transaction: JobCardTransaction,
    ) => Promise<CriticalActionWorkResult<T>>,
    options: {
      jobCardId: string;
      /** SALE-002 §4.6 participant cards finalized in the same transaction. */
      jobCardIds?: readonly string[];
      lockUsers?: (transaction: JobCardTransaction) => Promise<void>;
      /** Pre-JobCard customers -> contacts -> products locks. */
      lockReferences?: (transaction: JobCardTransaction) => Promise<void>;
    },
  ): Promise<CriticalActionResult<T>>;
  /** SALE-002 §4.1: unlocked pair-discovery read for command planning. */
  getActiveSaleForVisit(organizationId: string, visitId: string): Promise<JobCard | null>;
  /** SALE-002 §4.2: the source visit of a sale (null when standalone/non-sale). */
  getSaleSourceVisit(organizationId: string, saleId: string): Promise<JobCard | null>;
  /**
   * SALE-002 §4.1: the card plus its one pair partner (source visit of a sale,
   * or the active sale of a visit) for identity/redirect planning.
   */
  getLifecyclePair(
    organizationId: string,
    jobCardId: string,
  ): Promise<LifecyclePairSnapshot | null>;
  /** Read both operation namespaces from one PostgreSQL snapshot. */
  findLifecycleActionIdentities(
    identity: Pick<CriticalActionClaim, 'organizationId' | 'userId' | 'clientActionId'>,
    operationKey: string,
    pairOperationKey: string,
  ): Promise<LifecycleActionIdentity[]>;
  listJobCards(
    scope: JobCardReadScope,
    query: JobCardListQuery,
    requestTime: Date,
  ): Promise<Paginated<PersistedJobCardListItem>>;
  listBoard(
    scope: JobCardReadScope,
    query: JobCardBoardQuery,
  ): Promise<{
    columns: {
      NEW: { items: PersistedJobCardListItem[]; count: number };
      ACCEPTED: { items: PersistedJobCardListItem[]; count: number };
      IN_PROGRESS: { items: PersistedJobCardListItem[]; count: number };
      WAITING_APPROVAL: { items: PersistedJobCardListItem[]; count: number };
      REVISION_REQUESTED: { items: PersistedJobCardListItem[]; count: number };
    };
    closedCounts: JobCardBoard['closedCounts'];
  }>;
  findJobCard(organizationId: string, jobCardId: string): Promise<JobCard | null>;
  /**
   * RESCUE-004/B: one bounded, availability-ordered page of active assignable
   * same-organization Staff (current assignee excluded) at the stored interval.
   * Uses the canonical SCH-001 occupancy projection; `hasMore` comes from one
   * extra row, so no unbounded count or preload is needed.
   */
  listRecoveryStaffCandidates(input: {
    organizationId: string;
    excludeUserId: string;
    startsAt: string;
    endsAt: string;
    excludeJobCardId: string;
    includeCalendarEvents: boolean;
    limit: number;
    offset: number;
  }): Promise<{ items: RecoveryStaffCandidate[]; hasMore: boolean }>;
  findJobCardDetail(organizationId: string, jobCardId: string): Promise<PersistedJobCardDetail | null>;
  /** Advisory lock-free mirror of the transactional active child guard. */
  hasActiveFollowUpChildren(organizationId: string, sourceJobCardId: string): Promise<boolean>;
  getOrganizationTimezone(organizationId: string): Promise<string>;
  getSubmissionLifecycleInstants?(
    organizationId: string,
    jobCardId: string,
  ): Promise<JobLifecycleInstants>;
  listActiveOnSiteJobs(
    organizationId: string,
    customerId: string,
    from: Date,
    to: Date,
  ): Promise<ActiveOnSiteJobRecord[]>;
  listRecentOnSiteVisits(
    organizationId: string,
    customerId: string,
    from: Date,
    to: Date,
  ): Promise<RecentOnSiteVisitRecord[]>;
  getFollowUpSource(
    organizationId: string,
    sourceJobCardId: string,
  ): Promise<FollowUpSourceReference | null>;
  listFollowUps(
    organizationId: string,
    sourceJobCardId: string,
    page: PageQuery,
  ): Promise<Paginated<PersistedFollowUpListItem>>;
  findMeetingDetails(
    organizationId: string,
    jobCardId: string,
  ): Promise<MeetingDetailsView | null>;
  readonly withMeetingSnapshot?: <T>(read: (reader: MeetingSnapshotReader) => Promise<T>) => Promise<T>;
  readonly reviewRoutineStart?: RoutineReview;
  /** ENG-2a V2: card version, detail and open submission in one statement. */
  findMeetingReadModel(organizationId: string, jobCardId: string): Promise<MeetingReadModel | null>;
  listMeetingSubmissions(
    organizationId: string,
    jobCardId: string,
    beforeVersion: number | null,
    limit: number,
  ): Promise<{ hasAny: boolean; rows: MeetingSubmissionRaw[] }>;
  findMeetingSubmission(
    organizationId: string,
    jobCardId: string,
    submissionId: string,
  ): Promise<MeetingSubmissionRaw | null>;
  executeTransaction<T>(work: (transaction: JobCardTransaction) => Promise<T>, purpose?: 'card-patch'): Promise<T>;
  listDeliveryItems(organizationId: string, jobCardId: string): Promise<DeliveryItemRecord[]>;
  listActivity(
    organizationId: string,
    jobCardId: string,
    page: PageQuery,
  ): Promise<Paginated<ActivityRecord>>;
  /** OVR-2 management history read: deterministic breached_at DESC, id DESC. */
  listOverdueIncidents(
    organizationId: string,
    jobCardId: string,
    page: PageQuery,
  ): Promise<Paginated<PersistedOverdueIncident>>;
  /**
   * OVR-4 lock-free reads for the visibility path (job detail snapshots and
   * history metrics). Same SELECTs as the locked transaction variants, run
   * without a JobCard row lock so staff detail reads never contend with
   * lifecycle writes.
   */
  getOpenLateSubmissionIncidents(
    organizationId: string,
    jobCardId: string,
  ): Promise<readonly PersistedOverdueIncident[]>;
  getOverdueNotificationDelivery(input: {
    organizationId: string;
    incidentId: string;
    kind: OverdueReminderKind;
  }): Promise<OverdueNotificationDelivery | null>;
  listSubmissionRemindersForIncident(
    organizationId: string,
    jobCardId: string,
    incidentId: string,
  ): Promise<readonly SubmissionReminderRecord[]>;
  listSubmissionReminderStats(
    organizationId: string,
    jobCardId: string,
  ): Promise<readonly SubmissionReminderIncidentStats[]>;
  /**
   * OVR-3 bounded candidate discovery per delay type. Prefilter only: the
   * clock-only scanner re-evaluates eligibility transactionally through the
   * shared breach producer under the JobCard lock.
   */
  listOverdueBreachCandidates(input: {
    delayType: OverdueIncidentDelayType;
    scanTime: Date;
    limit: number;
  }): Promise<readonly OverdueScanCandidate[]>;
  /**
   * OVR-4 bounded candidate discovery: jobs with at least one open
   * LATE_SUBMISSION episode that is due for an automatic kind without durable
   * delivery state, oldest actionable breach first. Eligibility is a
   * scheduling prefilter only; due-ness per kind, recipient provability and
   * delivery existence are re-evaluated under the JobCard lock inside the
   * candidate transaction.
   */
  listDueOpenSubmissionLateEpisodes(input: {
    scanTime: Date;
    timing: ResolvedOverdueReminderTiming;
    limit: number;
    /**
     * OVR-6 §3.6 fairness: organizations outside their sending window are not
     * candidates and are not counted anywhere. The rendered predicate resolves
     * the instant and `organizations.timezone` itself.
     */
    notificationWindow?: NotificationWindowPolicy;
  }): Promise<readonly OverdueScanCandidate[]>;
  /**
   * OVR-6 §4/§7.2 bounded start-reminder discovery: an ACCEPTED, unstarted job
   * whose planned start plus the reminder delay has passed, with a provable
   * active STAFF assignee, no OPEN change request and no delivery of this
   * identity yet. Ordered by planned start; quiet organizations are excluded
   * from SQL and never consume a batch slot.
   */
  listDueStartReminderCandidates(input: {
    scanTime: Date;
    cutoff: Date;
    limit: number;
    notificationWindow: NotificationWindowPolicy;
  }): Promise<readonly StartReminderCandidate[]>;
  /**
   * OVR-6 §5/§7.2 bounded approval-wait alert discovery: an open APPROVAL_WAIT
   * incident on a job still WAITING_APPROVAL, without an OPEN change request
   * and without a delivery for this incident. Ordered by breach; quiet
   * organizations are excluded from SQL.
   */
  listOpenApprovalWaitAlertCandidates(input: {
    scanTime: Date;
    limit: number;
    notificationWindow: NotificationWindowPolicy;
  }): Promise<readonly ApprovalWaitAlertCandidate[]>;
  /**
   * OVR-6 §6/§7.2 bounded unaccepted past-start alert discovery: the same
   * predicate as the management list, plus "no OPEN change request" and "no
   * delivery for this planned start". Ordered by planned start; quiet
   * organizations are excluded from SQL.
   */
  listUnacceptedPastStartAlertCandidates(input: {
    scanTime: Date;
    limit: number;
    notificationWindow: NotificationWindowPolicy;
  }): Promise<readonly PendingAcceptanceAlertCandidate[]>;

  /**
   * OVR-4 manager operational list: one row per currently open
   * LATE_SUBMISSION episode, longest-waiting first. Bounded; tenant-scoped.
   */
  listOpenSubmissionLate(input: {
    organizationId: string;
    limit: number;
    offset: number;
  }): Promise<{ items: readonly OpenSubmissionLateRow[]; total: number }>;
  /**
   * JOB-010 release 2a: the OPEN change/termination request of one job, or
   * null. Also the OVR-4 exclusion fact and the lateness snapshot's
   * `changeRequestOpenSince`.
   */
  getOpenChangeRequest(
    organizationId: string,
    jobCardId: string,
  ): Promise<ChangeRequestRecord | null>;
  /**
   * JOB-010 release 2a management list: OPEN requests, oldest first, with the
   * navigation context a decision needs. Bounded and tenant-scoped.
   */
  listOpenChangeRequests(input: {
    organizationId: string;
    limit: number;
    offset: number;
  }): Promise<{ items: readonly OpenChangeRequestRow[]; total: number }>;
  /**
   * JOB-010 release 2b: bounded discovery for the offer expiry/reminder
   * worker. Prefilter only; the worker re-reads the offer and the in-flight
   * lifecycle reservations under the JobCard lock.
   */
  listDueAssignmentOfferCandidates(input: {
    scanTime: Date;
    limit: number;
  }): Promise<readonly OverdueScanCandidate[]>;
  /**
   * JOB-010 release 2b management needs-action list: jobs still NEW whose
   * latest offer needs a decision, oldest deadline first. Bounded and
   * tenant-scoped.
   */
  listAssignmentOffersNeedingAction(input: {
    organizationId: string;
    requestTime: Date;
    limit: number;
    offset: number;
  }): Promise<{ items: readonly NeedsActionAssignmentOfferRow[]; total: number }>;
  /**
   * OVR-6 §6.1 management list: `NEW` past-start jobs JOB-010 does not own,
   * oldest planned start first. Read-time clock; bounded; tenant-scoped.
   */
  listUnacceptedPastStart(input: {
    organizationId: string;
    requestTime: Date;
    limit: number;
    offset: number;
  }): Promise<{ items: readonly UnacceptedPastStartRow[]; total: number }>;
  listNotes(
    organizationId: string,
    jobCardId: string,
    page: NotePageQuery,
  ): Promise<PaginatedJobCardNotes>;
  listReferenceCustomers(organizationId: string): Promise<ReferenceCustomer[]>;
}

type JobCardRow = {
  id: string; organization_id: string; type: JobCard['type']; status: JobCardStatus;
  version: number; title: string; description: string | null; customer_id: string | null; contact_id: string | null;
  assigned_to: string; created_by: string; priority: JobCardPriority;
  due_date: string | Date | null;
  scheduled_at: Date | null;
  scheduled_ends_at: Date | null;
  engagement_kind: JobCard['engagementKind'];
  source_job_card_id: string | null;
  follow_up_instructions: string | null;
  follow_up_proposed_at: Date | null;
  follow_up_proposed_type: JobCard['type'] | null;
  follow_up_proposed_assignee: string | null;
  follow_up_proposal_instructions: string | null;
  follow_up_proposal_origin: JobCard['followUpProposalOrigin'];
  follow_up_proposed_by: string | null;
  invalidated_at: Date | null;
  invalidated_by: string | null;
  invalidation_reason_code: JobCardInvalidationReasonCode | null;
  retrospective_recorded_at?: Date | null;
};
type JobCardDetailRow = JobCardRow & {
  organization_timezone: string;
  assignee_id: string; assignee_name: string;
  assignee_avatar_version: string | null;
  customer_id_join: string | null; customer_name: string | null;
  contact_id_join: string | null; contact_name: string | null;
  created_at: Date;
  accepted_at: Date | null;
  accepter_id: string | null;
  accepter_name: string | null;
  started_at: Date | null;
  staff_completed_at: Date | null;
  staff_completion_note: string | null;
  submitter_id: string | null;
  submitter_name: string | null;
  manager_approved_at: Date | null;
  manager_approval_note: string | null;
  approver_id: string | null;
  approver_name: string | null;
  revision_requested_at: Date | null;
  revision_reason: string | null;
  revision_actor_id: string | null;
  revision_actor_name: string | null;
  cancelled_at: Date | null;
  cancel_reason: string | null;
  follow_up_cycle_end_reason: string | null;
  cancellation_actor_id: string | null;
  cancellation_actor_name: string | null;
  cancelled_from_status: string | null;
  invalidated_actor_id: string | null;
  invalidated_actor_name: string | null;
  invalidated_from_status: string | null;
  proposer_id: string | null;
  proposer_name: string | null;
  early_start_granted_at: Date | null;
  early_start_granted_by_id: string | null;
  early_start_granted_by_name: string | null;
  change_request_id: string | null;
  change_request_reason_code: JobChangeRequestReasonCode | null;
  change_request_reason_text: string | null;
  change_request_requested_at: Date | null;
  change_request_requested_by_id: string | null;
  change_request_requested_by_name: string | null;
  /** OVR-5b §5.3: an open LATE_START / LATE_SUBMISSION incident exists. */
  has_open_overdue_incident: boolean;
  /** OVR-5b §3.7: effective deadline of the current revision episode. */
  correction_due_at: Date | null;
  assignment_offer_id: string | null;
  assignment_offer_state: JobAssignmentOfferState | null;
  assignment_offer_opened_at: Date | null;
  assignment_offer_opened_reason: JobAssignmentOfferOpenedReason | null;
  assignment_offer_due_at: Date | null;
  assignment_offer_urgent_reason: JobAssignmentOfferUrgentReason | null;
  assignment_offer_closed_at: Date | null;
  assignment_offer_close_reason: string | null;
  assignment_offer_close_text: string | null;
  assignment_offer_assignee_user_id: string | null;
  assignment_offer_assignee_id: string | null;
  assignment_offer_assignee_name: string | null;
  /** JOB-012: the pending Staff proposal and its one-way confirmation. */
  assignment_offer_proposed_scheduled_at: Date | null;
  /** RESCUE-002: the typed solution the answer proposed. */
  assignment_offer_suggested_solution: JobAssignmentOfferSuggestedSolution | null;
  assignment_offer_proposal_accepted_at: Date | null;
};
type JobCardListRow = {
  id: string;
  type: JobCard['type'];
  status: JobCardStatus;
  version: number;
  title: string;
  priority: JobCardPriority;
  due_date: string | Date | null;
  scheduled_at: Date | null;
  scheduled_ends_at: Date | null;
  engagement_kind: JobCard['engagementKind'];
  created_at: Date;
  updated_at: Date;
  staff_completed_at: Date | null;
  customer_id: string | null;
  customer_name: string | null;
  contact_id: string | null;
  contact_name: string | null;
  assignee_id: string;
  assignee_name: string;
  assignee_avatar_version: string | null;
  delivery_item_count: number;
  past_meeting_result_pending?: boolean;
  source_job_card_id: string | null;
  /** Selected only by the overdue list projection (see `listJobCards`). */
  overdue_since?: Date | null;
  lateness_seconds?: number | null;
  /** JOB-010 §1a permission fact, selected by every job list projection. */
  has_early_start_authorization: boolean;
  /** JOB-010 release 2b permission fact, selected by every job list projection. */
  assignment_offer_state: JobAssignmentOfferState | null;
  assignment_offer_due_at: Date | null;
  assignment_offer_assignee_user_id: string | null;
};
type DeliveryRow = {
  id: string; organization_id: string; job_card_id: string; product_id: string;
  delivery_purpose: DeliveryItem['deliveryPurpose']; delivered_at: Date | null; quantity: string;
  unit: string | null; product_name_snapshot: string; product_sku_snapshot: string | null;
  product_model_snapshot: string | null; lot_no: string | null; serial_no: string | null;
  expiry_date: string | null; delivery_note: string | null;
};
type NoteRow = {
  id: string; job_card_id: string; note: string; author_id: string;
  invoice_number: string | null; author_name: string; author_name_snapshot: string | null;
  author_role_snapshot: JobCardAssignee['role'] | null;
  workflow_stage: JobCardStatus | null;
  context: JobCardOperationalNoteContext | null;
  related_activity_id: string | null;
  record_version: 0 | 1;
  created_at: Date;
};
type NoteListRow = NoteRow & { cursor_created_at: string };
type MeetingDetailsRow = {
  job_card_id: string;
  meeting_at: Date | null;
  outcome: MeetingOutcome | null;
  unsuccessful_reason_code: UnsuccessfulVisitReasonCode | null;
  meeting_summary: string | null;
  next_follow_up_at: Date | null;
  met_contact_id: string | null;
};

type MeetingDetailsJoinedRow = MeetingDetailsRow & {
  met_contact_name: string | null;
  met_contact_title: string | null;
} & Partial<MeetingTypedRow>;
type MeetingTypedRow = {
  detail_format: number | null;
  occurrence: string | null;
  typed_outcome: string | null;
  not_held_reason: string | null;
  other_explanation: string | null;
  follow_up_intent: string | null;
  requested_channel: string | null;
  end_request_reason: string | null;
  preferred_at: Date | null;
  customer_confirmed_at: Date | null;
  declaration_engagement_kind: string | null;
};
function mapMeetingTypedState(row: MeetingTypedRow): MeetingTypedState {
  return {
    detailFormat: row.detail_format,
    occurrence: row.occurrence,
    typedOutcome: row.typed_outcome,
    notHeldReason: row.not_held_reason,
    otherExplanation: row.other_explanation,
    followUpIntent: row.follow_up_intent,
    requestedChannel: row.requested_channel,
    endRequestReason: row.end_request_reason,
    preferredAt: row.preferred_at?.toISOString() ?? null,
    customerConfirmedAt: row.customer_confirmed_at?.toISOString() ?? null,
    declarationEngagementKind: row.declaration_engagement_kind,
  };
}
const MEETING_TYPED_COLUMNS = `m.detail_format, m.occurrence, m.typed_outcome, m.not_held_reason,
              m.other_explanation, m.follow_up_intent, m.requested_channel, m.end_request_reason,
              m.preferred_at, m.customer_confirmed_at, m.declaration_engagement_kind`;
type JobActionLocationRow = {
  id: string;
  organization_id: string;
  job_card_id: string;
  activity_id: string;
  actor_user_id: string;
  action: 'JOB_STARTED' | 'JOB_SUBMITTED_FOR_APPROVAL';
  capture_outcome: JobActionLocationRecord['capture']['outcome'];
  failure_reason: LocationFailureReason | null;
  latitude: string | null;
  longitude: string | null;
  accuracy_meters: string | null;
  captured_at: Date | null;
  geocoding_status: LocationGeocodingStatus;
  geocoding_provider: 'GOOGLE' | null;
  neighborhood: string | null;
  district: string | null;
  city: string | null;
  approximate_label: string | null;
  reference_activity_id: string | null;
  distance_meters: string | null;
  comparison_outcome: JobActionLocationComparisonOutcome | null;
  created_at: Date;
};

type SubmissionMeetingRow = MeetingDetailsRow & { timezone: string } & (
  | { detail_format?: never }
  | (MeetingTypedRow & {
    confirmed_effect_version: number | null;
    confirmed_effect_policy_version: number | null;
    confirmed_effect_signature: string | null;
  })
);

// Pre-087 schemas have no declaration columns. Select the installed row shape
// in one statement, including under FOR UPDATE. Only the explicit mappers below
// project values out of the repository.
const submissionMeetingSql = `SELECT m.*,
    (SELECT timezone FROM organizations WHERE id = $1) AS timezone
  FROM job_card_meeting_details m WHERE organization_id = $1 AND job_card_id = $2`;

function mapSubmissionMeeting(row?: SubmissionMeetingRow): StoredMeeting | null {
  if (!row) return null;
  const details = mapMeetingDetails(row);
  if (row.detail_format == null) return details;
  const { detailFormat, declarationEngagementKind, ...draft } = mapMeetingTypedState(row);
  return { ...details, draft, declarationEngagementKind, timezone: row.timezone, confirmation: row.confirmed_effect_signature
    ? { version: row.confirmed_effect_version!, policyVersion: row.confirmed_effect_policy_version!,
        signature: row.confirmed_effect_signature } : null };
}

function mapMeetingDetails(row: MeetingDetailsRow): MeetingDetailsCandidate {
  return {
    meetingAt: row.meeting_at?.toISOString() ?? null,
    outcome: row.outcome,
    unsuccessfulReason: row.unsuccessful_reason_code,
    meetingSummary: row.meeting_summary,
    nextFollowUpAt: row.next_follow_up_at?.toISOString() ?? null,
    metContactId: row.met_contact_id,
  };
}
function mapMeetingDetailsView(row: MeetingDetailsJoinedRow): MeetingDetailsView {
  return {
    ...mapMeetingDetails(row),
    metContact: row.met_contact_id === null ? null : {
      id: row.met_contact_id,
      name: row.met_contact_name ?? '',
      title: row.met_contact_title,
    },
    ...(row.detail_format === undefined ? {} : { typedState: mapMeetingTypedState(row as MeetingTypedRow) }),
  };
}
function mapJobActionLocation(row: JobActionLocationRow): JobActionLocationRecord {
  const capture: JobActionLocationRecord['capture'] = row.capture_outcome === 'UNAVAILABLE'
    ? {
        outcome: 'UNAVAILABLE',
        reason: row.failure_reason!,
      }
    : {
        outcome: 'CAPTURED',
        latitude: Number(row.latitude),
        longitude: Number(row.longitude),
        accuracyMeters: Number(row.accuracy_meters),
        capturedAt: row.captured_at!,
        geocodingStatus: row.geocoding_status,
        geocodingProvider: row.geocoding_provider,
        neighborhood: row.neighborhood,
        district: row.district,
        city: row.city,
        approximateLabel: row.approximate_label,
      };
  return {
    id: row.id,
    organizationId: row.organization_id,
    jobCardId: row.job_card_id,
    activityId: row.activity_id,
    actorUserId: row.actor_user_id,
    action: row.action,
    capture,
    comparison: row.comparison_outcome !== null
      && row.reference_activity_id !== null
      && row.distance_meters !== null
      ? {
          referenceActivityId: row.reference_activity_id,
          distanceMeters: Number(row.distance_meters),
          outcome: row.comparison_outcome,
        }
      : null,
    createdAt: row.created_at,
  };
}
function mapNote(row: NoteRow): JobCardNoteDto {
  if (row.record_version === 1) {
    return {
      id: row.id,
      jobCardId: row.job_card_id,
      note: row.note,
      invoiceNumber: row.invoice_number,
      author: {
        id: row.author_id,
        name: row.author_name_snapshot!,
        role: row.author_role_snapshot!,
        source: 'SNAPSHOT',
      },
      workflowStage: row.workflow_stage!,
      context: row.context!,
      relatedActivityId: row.related_activity_id!,
      recordVersion: 1,
      createdAt: row.created_at.toISOString(),
    };
  }
  return {
    id: row.id,
    jobCardId: row.job_card_id,
    note: row.note,
    invoiceNumber: row.invoice_number,
    author: {
      id: row.author_id,
      name: row.author_name,
      role: null,
      source: 'LEGACY_CURRENT',
    },
    workflowStage: null,
    context: null,
    relatedActivityId: null,
    recordVersion: 0,
    createdAt: row.created_at.toISOString(),
  };
}
const DELIVERY_COLUMNS = `id, organization_id, job_card_id, product_id, delivery_purpose,
  delivered_at, quantity, unit, product_name_snapshot, product_sku_snapshot,
  product_model_snapshot, lot_no, serial_no, expiry_date::text AS expiry_date, delivery_note`;

function mapDelivery(row: DeliveryRow): DeliveryItemRecord {
  return { id: row.id, organizationId: row.organization_id, jobCardId: row.job_card_id,
    productId: row.product_id, deliveryPurpose: row.delivery_purpose, deliveredAt: row.delivered_at,
    quantity: Number(row.quantity), unit: row.unit, productNameSnapshot: row.product_name_snapshot,
    productSkuSnapshot: row.product_sku_snapshot, productModelSnapshot: row.product_model_snapshot,
    lotNo: row.lot_no, serialNo: row.serial_no, expiryDate: row.expiry_date, deliveryNote: row.delivery_note };
}

function mapJobCard(row: JobCardRow): JobCard {
  return {
    id: row.id, organizationId: row.organization_id, type: row.type, status: row.status,
    version: row.version, title: row.title, description: row.description,
    customerId: row.customer_id, contactId: row.contact_id, assignedTo: row.assigned_to, createdBy: row.created_by,
    priority: row.priority, dueDate: mapCalendarDate(row.due_date),
    scheduledAt: mapInstant(row.scheduled_at),
    scheduledEndsAt: mapInstant(row.scheduled_ends_at),
    engagementKind: row.engagement_kind,
    sourceJobCardId: row.source_job_card_id,
    followUpInstructions: row.follow_up_instructions,
    followUpProposedAt: mapInstant(row.follow_up_proposed_at),
    followUpProposedType: row.follow_up_proposed_type,
    followUpProposedAssignee: row.follow_up_proposed_assignee,
    followUpProposalInstructions: row.follow_up_proposal_instructions,
    followUpProposalOrigin: row.follow_up_proposal_origin,
    followUpProposedBy: row.follow_up_proposed_by,
    invalidatedAt: mapInstant(row.invalidated_at),
    invalidatedBy: row.invalidated_by,
    invalidationReasonCode: row.invalidation_reason_code,
    ...(row.retrospective_recorded_at !== undefined
      ? { retrospectiveRecordedAt: mapInstant(row.retrospective_recorded_at) }
      : {}),
  };
}

const JOB_CARD_BASE_COLUMNS = `id, organization_id, type, status, version, title, description,
  customer_id, contact_id, assigned_to, created_by, priority, due_date, scheduled_at,
  scheduled_ends_at, engagement_kind, source_job_card_id, follow_up_instructions,
  follow_up_proposed_at, follow_up_proposed_type, follow_up_proposed_assignee,
  follow_up_proposal_instructions, follow_up_proposal_origin, follow_up_proposed_by,
  invalidated_at, invalidated_by, invalidation_reason_code, retrospective_recorded_at`;

/**
 * SALE-002 §4.1 pair discovery. The partial unique index
 * `job_cards_one_active_sale_per_visit_idx` guarantees at most one row, so no
 * ORDER BY/LIMIT is needed; `$3` is the canonical active status set.
 */
const ACTIVE_SALE_FOR_VISIT_QUERY = `SELECT ${JOB_CARD_BASE_COLUMNS}
  FROM job_cards
 WHERE organization_id = $1 AND sale_source_visit_id = $2 AND type = 'SALE'
   AND status = ANY($3::varchar[])`;

/** SALE-002 §4.2: the source visit of a sale, scoped to the same organization. */
const SALE_SOURCE_VISIT_QUERY = `SELECT ${JOB_CARD_BASE_COLUMNS}
  FROM job_cards
 WHERE organization_id = $1
   AND id = (SELECT sale_source_visit_id FROM job_cards
              WHERE organization_id = $1 AND id = $2)`;

const FOLLOW_UP_SOURCE_QUERY = `SELECT j.id, j.organization_id, j.type, j.status,
       j.customer_id, j.contact_id, j.assigned_to, j.source_job_card_id,
       j.scheduled_at, j.started_at, j.staff_completed_at, j.manager_approved_at,
       c.id AS customer_id_join, c.name AS customer_name, c.customer_type, c.status AS customer_status,
       ct.id AS contact_id_join, ct.name AS contact_name, ct.title AS contact_title,
       md.meeting_at, md.outcome
  FROM job_cards j
  LEFT JOIN customers c
    ON c.organization_id = j.organization_id AND c.id = j.customer_id
  LEFT JOIN contacts ct
    ON ct.organization_id = j.organization_id AND ct.id = j.contact_id
  LEFT JOIN job_card_meeting_details md
    ON md.organization_id = j.organization_id AND md.job_card_id = j.id
 WHERE j.organization_id = $1 AND j.id = $2`;

type FollowUpSourceRow = {
  id: string; organization_id: string; type: JobCard['type']; status: JobCardStatus;
  customer_id: string | null; contact_id: string | null; assigned_to: string;
  source_job_card_id: string | null;
  scheduled_at: Date | null; started_at: Date | null;
  staff_completed_at: Date | null; manager_approved_at: Date | null;
  customer_id_join: string | null; customer_name: string | null;
  customer_type: string | null; customer_status: string | null;
  contact_id_join: string | null; contact_name: string | null; contact_title: string | null;
  meeting_at: Date | null; outcome: MeetingOutcome | null;
};

function mapFollowUpSource(row: FollowUpSourceRow): FollowUpSourceReference {
  return {
    id: row.id,
    organizationId: row.organization_id,
    type: row.type,
    status: row.status,
    customerId: row.customer_id,
    contactId: row.contact_id,
    sourceJobCardId: row.source_job_card_id,
    assignedTo: row.assigned_to,
    scheduledAt: mapInstant(row.scheduled_at),
    startedAt: mapInstant(row.started_at),
    staffCompletedAt: mapInstant(row.staff_completed_at),
    managerApprovedAt: mapInstant(row.manager_approved_at),
    customer: row.customer_id_join === null
      ? null
      : {
          id: row.customer_id_join,
          name: row.customer_name ?? '',
          customerType: row.customer_type ?? '',
          status: row.customer_status ?? '',
        },
    contact: row.contact_id_join === null
      ? null
      : { id: row.contact_id_join, name: row.contact_name ?? '', title: row.contact_title },
    meetingAt: mapInstant(row.meeting_at),
    outcome: row.outcome,
  };
}

function mapCalendarDate(value: string | Date | null) {
  if (value === null || typeof value === 'string') return value;
  const year = value.getFullYear();
  const month = String(value.getMonth() + 1).padStart(2, '0');
  const day = String(value.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

type ScheduleRevisionRow = {
  id: string;
  organization_id: string;
  job_card_id: string;
  revision_no: number;
  scheduled_at: Date | null;
  scheduled_ends_at: Date | null;
  due_date: string | Date | null;
  organization_timezone: string;
  source: ScheduleRevisionRecord['source'];
  created_by: string | null;
  created_at: Date;
};

type AssignmentHistoryRow = {
  id: string;
  organization_id: string;
  job_card_id: string;
  from_user_id: string | null;
  to_user_id: string;
  changed_by: string | null;
  source: AssignmentHistoryRecord['source'];
  changed_at: Date;
  activity_id: string | null;
};

const SCHEDULE_REVISION_COLUMNS = `id, organization_id, job_card_id, revision_no,
  scheduled_at, scheduled_ends_at, due_date, organization_timezone, source,
  created_by, created_at`;

const ASSIGNMENT_HISTORY_COLUMNS = `id, organization_id, job_card_id,
  from_user_id, to_user_id, changed_by, source, changed_at, activity_id`;

type ChangeRequestRow = {
  id: string;
  job_card_id: string;
  requested_by: string;
  requested_at: Date;
  job_status_at_request: JobCardStatus;
  reason_code: JobChangeRequestReasonCode;
  reason_text: string;
  state: 'OPEN' | 'CLOSED';
  resolution: JobChangeRequestResolution | null;
  resolved_by: string | null;
  resolved_at: Date | null;
  resolution_note: string | null;
  linked_job_card_id: string | null;
  reported_meeting_at: Date | null;
};

const CHANGE_REQUEST_SELECT = `SELECT id, job_card_id, requested_by, requested_at,
       job_status_at_request, reason_code, reason_text, state, resolution,
       resolved_by, resolved_at, resolution_note, linked_job_card_id,
       reported_meeting_at
  FROM job_card_change_requests`;

function mapChangeRequest(row: ChangeRequestRow): ChangeRequestRecord {
  return {
    id: row.id,
    jobCardId: row.job_card_id,
    requestedBy: row.requested_by,
    requestedAt: row.requested_at,
    jobStatusAtRequest: row.job_status_at_request,
    reasonCode: row.reason_code,
    reasonText: row.reason_text,
    state: row.state,
    resolution: row.resolution,
    resolvedBy: row.resolved_by,
    resolvedAt: row.resolved_at,
    resolutionNote: row.resolution_note,
    linkedJobCardId: row.linked_job_card_id,
    reportedMeetingAt: row.reported_meeting_at,
  };
}

type AssignmentOfferRow = {
  id: string;
  organization_id: string;
  job_card_id: string;
  assignee_user_id: string;
  opened_at: Date;
  opened_reason: JobAssignmentOfferOpenedReason;
  opened_by: string;
  assignment_history_id: string | null;
  acceptance_due_at: Date;
  urgent_reason: JobAssignmentOfferUrgentReason | null;
  ack_code: JobAssignmentOfferAckCode | null;
  ack_text: string | null;
  state: JobAssignmentOfferState;
  closed_at: Date | null;
  closed_by: string | null;
  close_reason: string | null;
  close_text: string | null;
  proposed_scheduled_at: Date | null;
  suggested_solution: JobAssignmentOfferSuggestedSolution | null;
  proposal_accepted_at: Date | null;
  proposal_accepted_by: string | null;
};

const ASSIGNMENT_OFFER_COLUMNS = `id, organization_id, job_card_id, assignee_user_id,
  opened_at, opened_reason, opened_by, assignment_history_id, acceptance_due_at,
  urgent_reason, ack_code, ack_text, state, closed_at, closed_by, close_reason, close_text,
  proposed_scheduled_at, suggested_solution, proposal_accepted_at, proposal_accepted_by`;

const LATEST_ASSIGNMENT_OFFER_FROM = `FROM job_card_assignment_offers
  WHERE organization_id = $1 AND job_card_id = $2
  ORDER BY opened_at DESC, id DESC
  LIMIT 1`;

function mapAssignmentOffer(row: AssignmentOfferRow): AssignmentOfferRecord {
  return {
    id: row.id,
    organizationId: row.organization_id,
    jobCardId: row.job_card_id,
    assigneeUserId: row.assignee_user_id,
    openedAt: row.opened_at,
    openedReason: row.opened_reason,
    openedBy: row.opened_by,
    assignmentHistoryId: row.assignment_history_id,
    acceptanceDueAt: row.acceptance_due_at,
    urgentReason: row.urgent_reason,
    ackCode: row.ack_code,
    ackText: row.ack_text,
    state: row.state,
    closedAt: row.closed_at,
    closedBy: row.closed_by,
    closeReason: row.close_reason === 'OUTCOME_REVIEW' ? null : row.close_reason,
    closeText: row.close_text,
    proposedScheduledAt: row.proposed_scheduled_at,
    suggestedSolution: row.suggested_solution,
    proposalAcceptedAt: row.proposal_accepted_at,
    proposalAcceptedBy: row.proposal_accepted_by,
  };
}

/**
 * JOB-010 §1a validity predicate. A stored authorization is valid only while
 * it is not voided and the job still carries the same assignee and the same
 * planned interval it was granted for. Identity comparisons use
 * `IS NOT DISTINCT FROM` so a NULL planned end still matches itself.
 */
function validEarlyStartAuthorizationPredicate(
  authorization: string,
  job: string,
): string {
  return `${authorization}.organization_id = ${job}.organization_id
    AND ${authorization}.job_card_id = ${job}.id
    AND ${authorization}.voided_at IS NULL
    AND ${authorization}.assignee_user_id = ${job}.assigned_to
    AND ${authorization}.scheduled_at = ${job}.scheduled_at
    AND ${authorization}.scheduled_ends_at IS NOT DISTINCT FROM ${job}.scheduled_ends_at`;
}

/** Column projection of the same validity rule (single query, no N+1). */
function earlyStartAuthorizationExistsSql(job: string): string {
  return `EXISTS (
    SELECT 1
      FROM job_card_early_start_authorizations esa
     WHERE ${validEarlyStartAuthorizationPredicate('esa', job)}
  )`;
}

function mapScheduleRevision(row: ScheduleRevisionRow): ScheduleRevisionRecord {
  return {
    id: row.id,
    organizationId: row.organization_id,
    jobCardId: row.job_card_id,
    revisionNo: Number(row.revision_no),
    scheduledAt: row.scheduled_at,
    scheduledEndsAt: row.scheduled_ends_at,
    dueDate: mapCalendarDate(row.due_date),
    organizationTimezone: row.organization_timezone,
    source: row.source,
    createdBy: row.created_by,
    createdAt: row.created_at,
  };
}

function mapAssignmentHistory(row: AssignmentHistoryRow): AssignmentHistoryRecord {
  return {
    id: row.id,
    organizationId: row.organization_id,
    jobCardId: row.job_card_id,
    fromUserId: row.from_user_id,
    toUserId: row.to_user_id,
    changedBy: row.changed_by,
    source: row.source,
    changedAt: row.changed_at,
    activityId: row.activity_id,
  };
}

const JOB_CARD_DETAIL_QUERY = `SELECT j.id, j.organization_id, j.type, j.status, j.version,
       org.timezone AS organization_timezone,
       j.title, j.description, j.customer_id, j.contact_id, j.assigned_to, j.created_by,
       j.priority, j.due_date, j.scheduled_at, j.scheduled_ends_at, j.engagement_kind,
        j.source_job_card_id, j.follow_up_instructions,
        j.follow_up_proposed_at, j.follow_up_proposed_type,
        j.follow_up_proposed_assignee, j.follow_up_proposal_instructions,
        j.follow_up_proposal_origin, j.follow_up_proposed_by,
        j.created_at, j.accepted_at, j.started_at,
        j.staff_completed_at, j.staff_completion_note,
       j.manager_approved_at, j.manager_approval_note,
       j.revision_requested_at, j.revision_reason,
       j.cancelled_at, j.cancel_reason, j.follow_up_cycle_end_reason,
       j.invalidated_at, j.invalidated_by, j.invalidation_reason_code,
       j.retrospective_recorded_at,
       early_start.granted_at AS early_start_granted_at,
       early_start.granted_by_id AS early_start_granted_by_id,
       early_start.granted_by_name AS early_start_granted_by_name,
       change_request.id AS change_request_id,
       change_request.reason_code AS change_request_reason_code,
       change_request.reason_text AS change_request_reason_text,
       change_request.requested_at AS change_request_requested_at,
       change_request.requested_by_id AS change_request_requested_by_id,
       change_request.requested_by_name AS change_request_requested_by_name,
       (SELECT EXISTS (
          SELECT 1
            FROM job_card_overdue_incidents open_incident
           WHERE open_incident.organization_id = j.organization_id
             AND open_incident.job_card_id = j.id
             AND open_incident.delay_type IN ('LATE_START', 'LATE_SUBMISSION')
             AND open_incident.recovered_at IS NULL
             AND open_incident.ended_at IS NULL
        )) AS has_open_overdue_incident,
       correction_due.correction_due_at,
       assignment_offer.id AS assignment_offer_id,
       assignment_offer.state AS assignment_offer_state,
       assignment_offer.opened_at AS assignment_offer_opened_at,
       assignment_offer.opened_reason AS assignment_offer_opened_reason,
       assignment_offer.acceptance_due_at AS assignment_offer_due_at,
       assignment_offer.urgent_reason AS assignment_offer_urgent_reason,
       assignment_offer.closed_at AS assignment_offer_closed_at,
       assignment_offer.close_reason AS assignment_offer_close_reason,
       assignment_offer.close_text AS assignment_offer_close_text,
       assignment_offer.proposed_scheduled_at AS assignment_offer_proposed_scheduled_at,
       assignment_offer.suggested_solution AS assignment_offer_suggested_solution,
       assignment_offer.proposal_accepted_at AS assignment_offer_proposal_accepted_at,
       assignment_offer.assignee_user_id AS assignment_offer_assignee_user_id,
       assignment_offer.assignee_id AS assignment_offer_assignee_id,
       assignment_offer.assignee_name AS assignment_offer_assignee_name,
       assignee.id AS assignee_id, assignee.name AS assignee_name,
       ${avatarVersionSql('assignee')} AS assignee_avatar_version,
       customer.id AS customer_id_join, customer.name AS customer_name,
       contact.id AS contact_id_join, contact.name AS contact_name,
       accepter.id AS accepter_id, accepter.name AS accepter_name,
       submitter.id AS submitter_id, submitter.name AS submitter_name,
       approver.id AS approver_id, approver.name AS approver_name,
       revision_actor.id AS revision_actor_id, revision_actor.name AS revision_actor_name,
       cancellation_actor.id AS cancellation_actor_id,
       cancellation_actor.name AS cancellation_actor_name,
       invalidated_actor.id AS invalidated_actor_id,
       invalidated_actor.name AS invalidated_actor_name,
       proposer.id AS proposer_id, proposer.name AS proposer_name,
       cancellation.cancelled_from_status,
       invalidation.invalidated_from_status
FROM job_cards j
JOIN organizations org
  ON org.id = j.organization_id
JOIN users assignee
  ON assignee.organization_id = j.organization_id AND assignee.id = j.assigned_to
LEFT JOIN customers customer
  ON customer.organization_id = j.organization_id AND customer.id = j.customer_id
LEFT JOIN contacts contact
  ON contact.organization_id = j.organization_id AND contact.id = j.contact_id
LEFT JOIN users accepter
  ON accepter.organization_id = j.organization_id AND accepter.id = j.accepted_by
LEFT JOIN users submitter
  ON submitter.organization_id = j.organization_id AND submitter.id = j.staff_completed_by
LEFT JOIN users approver
  ON approver.organization_id = j.organization_id AND approver.id = j.manager_approved_by
LEFT JOIN users revision_actor
  ON revision_actor.organization_id = j.organization_id
  AND revision_actor.id = j.revision_requested_by
LEFT JOIN users cancellation_actor
  ON cancellation_actor.organization_id = j.organization_id
  AND cancellation_actor.id = j.cancelled_by
LEFT JOIN users invalidated_actor
  ON invalidated_actor.organization_id = j.organization_id
  AND invalidated_actor.id = j.invalidated_by
LEFT JOIN users proposer
  ON proposer.organization_id = j.organization_id
  AND proposer.id = j.follow_up_proposed_by
LEFT JOIN LATERAL (
  SELECT esa.granted_at,
         grantor.id AS granted_by_id,
         grantor.name AS granted_by_name
  FROM job_card_early_start_authorizations esa
  JOIN users grantor
    ON grantor.organization_id = esa.organization_id AND grantor.id = esa.granted_by
  WHERE ${validEarlyStartAuthorizationPredicate('esa', 'j')}
  ORDER BY esa.granted_at DESC, esa.id DESC
  LIMIT 1
) early_start ON TRUE
LEFT JOIN LATERAL (
  SELECT cr.id,
         cr.reason_code,
         cr.reason_text,
         cr.requested_at,
         requester.id AS requested_by_id,
         requester.name AS requested_by_name
  FROM job_card_change_requests cr
  JOIN users requester
    ON requester.organization_id = cr.organization_id AND requester.id = cr.requested_by
  WHERE cr.organization_id = j.organization_id
    AND cr.job_card_id = j.id
    AND cr.state = 'OPEN'
  ORDER BY cr.requested_at DESC, cr.id DESC
  LIMIT 1
) change_request ON TRUE
LEFT JOIN LATERAL (
  -- OVR-5b §3.7: the effective submission deadline of the current submission
  -- episode when it was armed by REQUEST_REVISION with a stored correction and
  -- the job is still in that episode's lifecycle states. The shared SQL
  -- renderer keeps the due-date fallback and the max(original, correction)
  -- rule single-owner with the TypeScript producer. The renderer's request
  -- time ref is part of its shape but is not rendered by this formula.
  SELECT ${effectiveSubmissionDeadlineSql({
    scheduledEndsAt: 'j.scheduled_ends_at',
    scheduledAt: 'j.scheduled_at',
    type: 'j.type',
    dueDate: 'j.due_date',
    timezone: 'org.timezone',
    requestTime: 'NOW()',
    correctionDueAt: 'episode.correction_due_at',
  })} AS correction_due_at
  FROM job_card_submission_episode_activations episode
  WHERE episode.organization_id = j.organization_id
    AND episode.job_card_id = j.id
    AND episode.activated_by_command = 'REQUEST_REVISION'
    AND episode.correction_due_at IS NOT NULL
    AND j.status IN ('REVISION_REQUESTED', 'IN_PROGRESS')
    AND episode.episode_no = (
      SELECT COALESCE(MAX(submitted_fact.seq_no), 0) + 1
        FROM job_card_accountability_facts submitted_fact
       WHERE submitted_fact.organization_id = j.organization_id
         AND submitted_fact.job_card_id = j.id
         AND submitted_fact.fact_type = 'SUBMITTED'
    )
) correction_due ON TRUE
LEFT JOIN LATERAL (
  SELECT o.id,
         o.state,
         o.opened_at,
         o.opened_reason,
         o.acceptance_due_at,
         o.urgent_reason,
         o.closed_at,
         o.close_reason,
         o.close_text,
         o.assignee_user_id,
         offer_assignee.id AS assignee_id,
         offer_assignee.name AS assignee_name,
         o.proposed_scheduled_at,
         o.suggested_solution,
         o.proposal_accepted_at
  FROM job_card_assignment_offers o
  JOIN users offer_assignee
    ON offer_assignee.organization_id = o.organization_id
   AND offer_assignee.id = o.assignee_user_id
  WHERE o.organization_id = j.organization_id
    AND o.job_card_id = j.id
  ORDER BY o.opened_at DESC, o.id DESC
  LIMIT 1
) assignment_offer ON TRUE
LEFT JOIN LATERAL (
  SELECT a.old_value->>'status' AS cancelled_from_status
  FROM job_card_activity_logs a
  WHERE a.organization_id = j.organization_id
    AND a.job_card_id = j.id
    AND a.event_type = 'JOB_CANCELLED'
  ORDER BY a.created_at DESC, a.id DESC
  LIMIT 1
) cancellation ON TRUE
LEFT JOIN LATERAL (
  SELECT a.old_value->>'status' AS invalidated_from_status
  FROM job_card_activity_logs a
  WHERE a.organization_id = j.organization_id
    AND a.job_card_id = j.id
    AND a.event_type = 'JOB_INVALIDATED'
  ORDER BY a.created_at DESC, a.id DESC
  LIMIT 1
) invalidation ON TRUE
WHERE j.organization_id = $1 AND j.id = $2`;

function mapInstant(value: Date | null): string | null {
  return value?.toISOString() ?? null;
}

function mapSubmittedFact(
  row: { seq_no: number; occurred_at: Date; schedule_revision_no: number } | null | undefined,
): LatestSubmittedFact | null {
  if (!row) return null;
  return {
    seqNo: Number(row.seq_no),
    occurredAt: row.occurred_at,
    scheduleRevisionNo: Number(row.schedule_revision_no),
  };
}

function mapRelatedIdentity(id: string | null | undefined, name: string | null | undefined): RelatedIdentity | null {
  if (id == null || name == null) return null;
  return { id, name };
}

function mapCancelledFromStatus(value: string | null): JobCardStatus | null {
  const status = mapActivityStatus(value);
  if (status === null) return null;
  if (status === 'COMPLETED' || status === 'CANCELLED') return null;
  return status;
}

function mapFollowUpCycleEndReason(value: string | null): FollowUpCycleEndReason | null {
  if (value === null || !(FOLLOW_UP_CYCLE_END_REASONS as readonly string[]).includes(value)) return null;
  return value as FollowUpCycleEndReason;
}

function mapActivityStatus(value: string | null): JobCardStatus | null {
  if (value === null || !(JOB_CARD_STATUSES as readonly string[]).includes(value)) return null;
  return value as JobCardStatus;
}

function mapLifecycleFacts(row: JobCardDetailRow): JobLifecycleFacts {
  return {
    createdAt: row.created_at.toISOString(),
    acceptedAt: mapInstant(row.accepted_at),
    acceptedBy: mapRelatedIdentity(row.accepter_id, row.accepter_name),
    startedAt: mapInstant(row.started_at),
    submittedAt: mapInstant(row.staff_completed_at),
    submittedBy: mapRelatedIdentity(row.submitter_id, row.submitter_name),
    submissionNote: row.staff_completion_note,
    approvedAt: mapInstant(row.manager_approved_at),
    approvedBy: mapRelatedIdentity(row.approver_id, row.approver_name),
    approvalNote: row.manager_approval_note,
    revisionRequestedAt: mapInstant(row.revision_requested_at),
    revisionRequestedBy: mapRelatedIdentity(row.revision_actor_id, row.revision_actor_name),
    revisionReason: row.revision_reason,
    cancelledAt: mapInstant(row.cancelled_at),
    cancelledBy: mapRelatedIdentity(row.cancellation_actor_id, row.cancellation_actor_name),
    cancelReason: row.cancel_reason,
    cancelledFromStatus: mapCancelledFromStatus(row.cancelled_from_status),
    followUpCycleEndReason: mapFollowUpCycleEndReason(row.follow_up_cycle_end_reason),
    invalidatedAt: mapInstant(row.invalidated_at),
    invalidatedBy: mapRelatedIdentity(row.invalidated_actor_id, row.invalidated_actor_name),
    invalidationReasonCode: row.invalidation_reason_code,
    invalidatedFromStatus: mapActivityStatus(row.invalidated_from_status),
  };
}

function mapJobCardDetail(row: JobCardDetailRow): PersistedJobCardDetail {
  return {
    ...mapJobCard(row),
    organizationTimezone: row.organization_timezone,
    assignee: {
      id: row.assignee_id, name: row.assignee_name,
      ...(row.assignee_avatar_version && { avatarVersion: row.assignee_avatar_version }),
    },
    customer: row.customer_id_join === null
      ? null
      : { id: row.customer_id_join, name: row.customer_name! },
    contact: row.contact_id_join === null
      ? null
      : { id: row.contact_id_join, name: row.contact_name! },
    lifecycle: mapLifecycleFacts(row),
    proposer: mapRelatedIdentity(row.proposer_id, row.proposer_name),
    earlyStartAuthorization: row.early_start_granted_at == null
      ? null
      : {
          grantedAt: row.early_start_granted_at.toISOString(),
          grantedBy: { id: row.early_start_granted_by_id!, name: row.early_start_granted_by_name },
        },
    changeRequest: row.change_request_id == null
      ? null
      : {
          id: row.change_request_id,
          reasonCode: row.change_request_reason_code!,
          reasonText: row.change_request_reason_text!,
          requestedAt: row.change_request_requested_at!.toISOString(),
          requestedBy: {
            id: row.change_request_requested_by_id!,
            name: row.change_request_requested_by_name,
          },
        },
    // OVR-5b: the server-computed open-lateness flag and the effective
    // correction deadline of the current revision episode.
    hasOpenOverdueIncident: row.has_open_overdue_incident === true,
    correctionDueAt: row.correction_due_at == null
      ? null
      : row.correction_due_at.toISOString(),
    assignmentOffer: row.assignment_offer_id == null
      ? null
      : {
          id: row.assignment_offer_id,
          state: row.assignment_offer_state!,
          openedAt: row.assignment_offer_opened_at!,
          openedReason: row.assignment_offer_opened_reason!,
          acceptanceDueAt: row.assignment_offer_due_at!,
          urgentReason: row.assignment_offer_urgent_reason,
          assigneeUserId: row.assignment_offer_assignee_user_id!,
          assigneeId: row.assignment_offer_assignee_id!,
          assigneeName: row.assignment_offer_assignee_name,
          closedAt: row.assignment_offer_closed_at,
          closeReason: row.assignment_offer_close_reason === 'OUTCOME_REVIEW' ? null : row.assignment_offer_close_reason,
          closeText: row.assignment_offer_close_text,
          proposedScheduledAt: row.assignment_offer_proposed_scheduled_at,
          suggestedSolution: row.assignment_offer_suggested_solution,
          proposalAcceptedAt: row.assignment_offer_proposal_accepted_at,
        },
  };
}

function mapJobCardListItem(row: JobCardListRow): PersistedJobCardListItem {
  return {
    id: row.id,
    type: row.type,
    engagementKind: row.engagement_kind,
    status: row.status,
    version: row.version,
    title: row.title,
    priority: row.priority,
    dueDate: mapCalendarDate(row.due_date),
    scheduledAt: mapInstant(row.scheduled_at),
    scheduledEndsAt: mapInstant(row.scheduled_ends_at),
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
    staffCompletedAt: row.staff_completed_at?.toISOString() ?? null,
    customer: row.customer_id === null
      ? null
      : { id: row.customer_id, name: row.customer_name! },
    contact: row.contact_id === null
      ? null
      : { id: row.contact_id, name: row.contact_name! },
    assignee: {
      id: row.assignee_id, name: row.assignee_name,
      ...(row.assignee_avatar_version && { avatarVersion: row.assignee_avatar_version }),
    },
    deliveryItemCount: Number(row.delivery_item_count),
  };
}

/**
 * The overdue list projection is the only surface that evaluates current
 * lateness, so the derived snapshot is attached here and nowhere else. Both
 * fields are absent (not null) on every other list surface.
 */
function mapOverdueJobCardListItem(row: JobCardListRow): PersistedJobCardListItem {
  return {
    ...mapJobCardListItem(row),
    overdueSince: row.overdue_since ? row.overdue_since.toISOString() : null,
    latenessSeconds: row.lateness_seconds === null || row.lateness_seconds === undefined
      ? null
      : Number(row.lateness_seconds),
  };
}

/**
 * JOB-010 §1a: the list/board/follow-up projections carry the early-start
 * permission fact so `allowedCommands` is computed without per-row queries.
 * The presenter strips it before serialization; approval-queue items keep
 * the plain projection because they never expose lifecycle commands.
 */
function mapJobCardListItemWithAuthorization(row: JobCardListRow): PersistedJobCardListItem {
  return {
    ...mapJobCardListItem(row),
    pastMeetingResultPending: row.past_meeting_result_pending === true,
    earlyStartAuthorized: row.has_early_start_authorization === true,
    assignmentOffer: row.assignment_offer_state == null
      || row.assignment_offer_due_at == null
      || row.assignment_offer_assignee_user_id == null
      ? null
      : {
          state: row.assignment_offer_state,
          acceptanceDueAt: row.assignment_offer_due_at.toISOString(),
          assigneeUserId: row.assignment_offer_assignee_user_id,
        },
  };
}

function mapOverdueJobCardListItemWithAuthorization(
  row: JobCardListRow,
): PersistedJobCardListItem {
  return {
    ...mapOverdueJobCardListItem(row),
    pastMeetingResultPending: row.past_meeting_result_pending === true,
    earlyStartAuthorized: row.has_early_start_authorization === true,
    assignmentOffer: row.assignment_offer_state == null
      || row.assignment_offer_due_at == null
      || row.assignment_offer_assignee_user_id == null
      ? null
      : {
          state: row.assignment_offer_state,
          acceptanceDueAt: row.assignment_offer_due_at.toISOString(),
          assigneeUserId: row.assignment_offer_assignee_user_id,
        },
  };
}

type SqlFilter = { clause: string; values: unknown[] };

const WORKSPACE_JOINS = `FROM job_cards j
  LEFT JOIN customers c
    ON c.organization_id = j.organization_id AND c.id = j.customer_id
  LEFT JOIN contacts ct
    ON ct.organization_id = j.organization_id AND ct.id = j.contact_id`;

function pastMeetingResultPendingSql(jobAlias: string): string {
  const statuses = PAST_MEETING_RESULT_PENDING_STATUSES.map((status) => `'${status}'`).join(', ');
  return `(${jobAlias}.retrospective_recorded_at IS NOT NULL AND ${jobAlias}.status IN (${statuses}))`;
}

const JOB_CARD_LIST_COLUMNS = `j.id, j.type, j.status, j.version, j.title, j.priority, j.due_date,
  j.scheduled_at, j.scheduled_ends_at, j.engagement_kind, j.created_at, j.updated_at, j.staff_completed_at,
  j.source_job_card_id,
  c.id AS customer_id, c.name AS customer_name,
  ct.id AS contact_id, ct.name AS contact_name,
  u.id AS assignee_id, u.name AS assignee_name,
  ${avatarVersionSql('u')} AS assignee_avatar_version,
  COALESCE(delivery.delivery_item_count, 0)::int AS delivery_item_count,
  ${pastMeetingResultPendingSql('j')} AS past_meeting_result_pending,
  ${earlyStartAuthorizationExistsSql('j')} AS has_early_start_authorization,
  latest_offer.state AS assignment_offer_state,
  latest_offer.acceptance_due_at AS assignment_offer_due_at,
  latest_offer.assignee_user_id AS assignment_offer_assignee_user_id`;

const WORKSPACE_ITEM_JOINS = `${WORKSPACE_JOINS}
  JOIN users u
    ON u.organization_id = j.organization_id AND u.id = j.assigned_to
  LEFT JOIN LATERAL (
    SELECT COUNT(*)::int AS delivery_item_count
    FROM job_card_delivery_items di
    WHERE di.organization_id = j.organization_id AND di.job_card_id = j.id
  ) delivery ON TRUE
  LEFT JOIN LATERAL (
    SELECT o.state, o.acceptance_due_at, o.assignee_user_id
    FROM job_card_assignment_offers o
    WHERE o.organization_id = j.organization_id AND o.job_card_id = j.id
    ORDER BY o.opened_at DESC, o.id DESC
    LIMIT 1
  ) latest_offer ON TRUE`;

function statusValues(status: JobCardStatusFilter) {
  if (status === 'all') return null;
  if (status === 'active') {
    return [...ACTIVE_JOB_CARD_STATUSES];
  }
  if (status === 'openWork') return [...OPEN_WORK_STATUSES];
  if (status === 'completedThisMonth') return ['COMPLETED'];
  if (status === 'closed') return ['COMPLETED', 'CANCELLED'];
  return [status];
}

function workspaceWhere(
  scope: JobCardReadScope,
  filters: JobCardBaseFilters & { status?: JobCardStatusFilter },
): SqlFilter {
  const predicates = ['j.organization_id = $1'];
  if (filters.includeSaleCapability === false) predicates.push("j.type <> 'SALE'");
  const values: unknown[] = [scope.organizationId];
  const add = (sql: (position: number) => string, value: unknown) => {
    values.push(value);
    predicates.push(sql(values.length));
  };
  if (scope.assignedTo) add((position) => `j.assigned_to = $${position}`, scope.assignedTo);
  if (filters.assignedTo) add((position) => `j.assigned_to = $${position}`, filters.assignedTo);
  if (filters.type) add((position) => `j.type = $${position}`, filters.type);
  if (filters.customerId) add((position) => `j.customer_id = $${position}`, filters.customerId);
  if (filters.priority) add((position) => `j.priority = $${position}`, filters.priority);
  if (filters.followUp === 'only') predicates.push('j.source_job_card_id IS NOT NULL');
  if (filters.dueAfter) add((position) => `j.due_date >= $${position}::date`, filters.dueAfter);
  if (filters.dueBefore) add((position) => `j.due_date <= $${position}::date`, filters.dueBefore);
  const statuses = statusValues(filters.status ?? 'all');
  if (statuses) add((position) => `j.status = ANY($${position}::varchar[])`, statuses);
  if (filters.q) {
    const escaped = filters.q.replace(/[\\%_]/g, '\\$&');
    add(
      (position) => `(j.title ILIKE $${position} ESCAPE '\\' OR c.name ILIKE $${position} ESCAPE '\\' OR ct.name ILIKE $${position} ESCAPE '\\')`,
      `%${escaped}%`,
    );
  }
  return { clause: predicates.join(' AND '), values };
}

type HistoryRow = {
  id: string;
  title: string;
  type: JobCardType;
  status: JobCardStatus;
  priority: JobCardPriority;
  scheduled_at: Date | null;
  due_date: string | Date | null;
  created_at: Date;
  updated_at: Date;
  manager_approved_at: Date | null;
  source_job_card_id: string | null;
  customer_id: string | null;
  customer_name: string | null;
  contact_id: string | null;
  contact_name: string | null;
  assignee_id: string;
  assignee_name: string;
  child_count: number | null;
};

const HISTORY_ITEM_COLUMNS = `j.id, j.title, j.type, j.status, j.priority,
  j.scheduled_at, j.due_date, j.created_at, j.updated_at, j.manager_approved_at,
  j.source_job_card_id,
  c.id AS customer_id, c.name AS customer_name,
  ct.id AS contact_id, ct.name AS contact_name,
  u.id AS assignee_id, u.name AS assignee_name`;

const HISTORY_JOINS = `
  LEFT JOIN customers c
    ON c.organization_id = j.organization_id AND c.id = j.customer_id
  LEFT JOIN contacts ct
    ON ct.organization_id = j.organization_id AND ct.id = j.contact_id
  JOIN users u
    ON u.organization_id = j.organization_id AND u.id = j.assigned_to`;

const HISTORY_OPEN_STATUSES = [
  'NEW', 'ACCEPTED', 'IN_PROGRESS', 'WAITING_APPROVAL', 'REVISION_REQUESTED',
] as const;

const OPERATIONAL_SUMMARY_ACTIVE_STATUSES = [
  'NEW', 'ACCEPTED', 'IN_PROGRESS', 'REVISION_REQUESTED',
] as const satisfies readonly JobCardStatus[];

type OperationalSummaryRow = {
  latest_interaction: {
    jobCardId: string; title: string; type: JobCardType; completedAt: string;
    assigneeId: string; assigneeName: string;
  } | null;
  next_planned_work: {
    jobCardId: string; title: string; type: JobCardType; status: JobCardStatus;
    scheduledAt: string; assigneeId: string; assigneeName: string;
  } | null;
  waiting_approval_count: number;
  revision_requested_count: number;
  latest_meeting_outcome: {
    jobCardId: string; meetingAt: string | null; outcome: MeetingOutcome;
    unsuccessfulReason: UnsuccessfulVisitReasonCode | null;
    meetingSummary: string | null; nextFollowUpAt: string | null;
  } | null;
  follow_up_child: { jobCardId: string } | null;
  source_follow_up: { jobCardId: string } | null;
};

function normalizeSummaryInstant(value: string | null): string | null {
  if (value === null) return null;
  return new Date(value).toISOString();
}

function mapOperationalSummary(row: OperationalSummaryRow | undefined): CustomerOperationalSummary {
  const latest = row?.latest_interaction ?? null;
  const next = row?.next_planned_work ?? null;
  const meeting = row?.latest_meeting_outcome ?? null;
  const child = row?.follow_up_child ?? null;
  const source = row?.source_follow_up ?? null;
  return {
    latestInteraction: latest === null ? null : {
      jobCardId: latest.jobCardId, title: latest.title, type: latest.type,
      completedAt: new Date(latest.completedAt).toISOString(),
      assignee: { id: latest.assigneeId, name: latest.assigneeName },
    },
    nextPlannedWork: next === null ? null : {
      jobCardId: next.jobCardId, title: next.title, type: next.type, status: next.status,
      scheduledAt: new Date(next.scheduledAt).toISOString(),
      assignee: { id: next.assigneeId, name: next.assigneeName },
    },
    pendingReview: {
      waitingApprovalCount: row?.waiting_approval_count ?? 0,
      revisionRequestedCount: row?.revision_requested_count ?? 0,
    },
    latestMeetingOutcome: meeting === null ? null : {
      jobCardId: meeting.jobCardId,
      meetingAt: normalizeSummaryInstant(meeting.meetingAt),
      outcome: meeting.outcome,
      unsuccessfulReason: meeting.unsuccessfulReason,
      meetingSummary: meeting.meetingSummary,
      nextFollowUpAt: normalizeSummaryInstant(meeting.nextFollowUpAt),
    },
    followUp: child !== null
      ? { jobCardId: child.jobCardId, kind: 'FOLLOW_UP_JOB' }
      : source !== null
        ? { jobCardId: source.jobCardId, kind: 'SOURCE_JOB' }
        : null,
  };
}

type HistoryQuery = CustomerJobHistoryQuery | StaffJobHistoryQuery;

function historyWhere(input: HistoryQuery): SqlFilter {
  const predicates = ['j.organization_id = $1'];
  if (input.includeSaleCapability === false) predicates.push("j.type <> 'SALE'");
  const values: unknown[] = [input.actor.organizationId];
  const add = (sql: (position: number) => string, value: unknown) => {
    values.push(value);
    predicates.push(sql(values.length));
  };

  if ('customerId' in input) {
    add((position) => `j.customer_id = $${position}`, input.customerId);
  }
  if ('targetUserId' in input) {
    const targetUserId = input.actor.role === 'STAFF' ? input.actor.id : input.targetUserId;
    add((position) => `j.assigned_to = $${position}`, targetUserId);
  } else if (input.actor.role === 'STAFF') {
    add((position) => `j.assigned_to = $${position}`, input.actor.id);
  }

  if (input.status === 'open') {
    add((position) => `j.status = ANY($${position}::varchar[])`, [...HISTORY_OPEN_STATUSES]);
  } else if (input.status === 'completed') {
    predicates.push("j.status = 'COMPLETED'");
  } else if (input.status && input.status !== 'all') {
    const statuses: readonly JobCardStatus[] = Array.isArray(input.status)
      ? input.status
      : [input.status as JobCardStatus];
    add((position) => statuses.length === 1
      ? `j.status = $${position}`
      : `j.status = ANY($${position}::varchar[])`, statuses.length === 1 ? statuses[0] : [...statuses]);
  }
  if (input.type) add((position) => `j.type = $${position}`, input.type);
  return { clause: predicates.join(' AND '), values };
}

function mapHistoryItem(row: HistoryRow): JobHistoryItem {
  return {
    id: row.id,
    title: row.title,
    type: row.type,
    status: row.status,
    priority: row.priority,
    scheduledAt: mapInstant(row.scheduled_at),
    dueDate: mapCalendarDate(row.due_date),
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
    completedAt: row.manager_approved_at?.toISOString() ?? null,
    assignee: { id: row.assignee_id, name: row.assignee_name },
    customer: row.customer_id === null ? null : { id: row.customer_id, name: row.customer_name ?? '' },
    contact: row.contact_id === null ? null : { id: row.contact_id, name: row.contact_name ?? '' },
    followUp: row.source_job_card_id === null ? null : { sourceJobCardId: row.source_job_card_id },
    childCount: row.child_count === null ? null : Number(row.child_count),
  };
}

// The caller already holds the job row. Do not let an older tab replace a
// pending decision, including after flag shutdown. JOB-010 expiry stays live.
async function assertNoOpenOutcome(client: PoolClient, organizationId: string, jobCardId: string) {
  const open = await client.query(`SELECT 1 FROM job_outcome_reviews
    WHERE organization_id=$1 AND job_card_id=$2 AND closed_at IS NULL`, [organizationId, jobCardId]);
  if (open.rowCount) throw new AppError('VERSION_CONFLICT', 409,
    'Sonuçlandırma incelemesi açık. Önce incelemeyi tamamlayın veya gerekçeyle geri çekin.',
    { reason: 'OUTCOME_REVIEW_OPEN' });
}

export class PostgresJobCardTransaction implements JobCardTransaction {
  submissionPreference?: (job: JobCard, signature: string) => Promise<DraftTimePreference | null>;
  pendingMeetingSubmission?: PendingSubmission;
  pendingResolution?: PendingResolution;

  get nonRoutinePlan() {
    const decision = this.pendingResolution?.request.decision;
    if (decision === 'NON_ROUTINE_NO_FOLLOW_UP') return false;
    if (decision === 'NON_ROUTINE_FOLLOW_UP') return true;
    return undefined;
  }

  get routineDecision() { return this.pendingResolution?.routineDecision; }

  get resolutionReceipt() {
    const evidence = this.pendingResolution?.evidence;
    const plan = this.pendingResolution?.plan;
    return (evidence || plan) && {
      ...(evidence && { meetingSubmissionId: evidence.submissionId, meetingResolutionId: evidence.resolutionId }),
      ...(plan && { visitCycle: { id: plan.id, version: plan.to } }) };
  }

  async stageMeetingResolution(request: ResolutionRequest) {
    if (!this.meetingSource && request.kind === 'CANCEL' && request.job.type === 'SALES_MEETING'
      && request.job.engagementKind === 'FOLLOW_UP') {
      // A writer rolled back before ledger support cannot cancel a marked
      // root as legacy, even before the first membership exists.
      const marked = await this.client.query(`SELECT 1 FROM job_card_activity_logs
        WHERE organization_id=$1 AND job_card_id=$2 AND event_type='JOB_CREATED'
          AND metadata ? 'engSource'`, [request.actor.organizationId, request.job.id]);
      if (marked.rowCount) throw new AppError('VERSION_CONFLICT', 409, 'Takip döngüsü doğrulanamadı.');
    }
    if (!this.meetingSource && request.job.type === 'SALES_MEETING' && request.job.status === 'WAITING_APPROVAL') {
      // A caller without the verified writer must never bypass a marked cycle
      // by dropping the target. Pre-087 rows have no slot.
      const marked = await this.client.query(`SELECT 1 FROM job_card_meeting_details d
        WHERE organization_id=$1 AND job_card_id=$2 AND to_jsonb(d)->>'open_submission_id' IS NOT NULL`,
      [request.actor.organizationId, request.job.id]);
      if (marked.rowCount) throw new AppError('INVALID_TRANSITION', 409, 'Açık gönderim kararı gerekli.');
    }
    if (!this.meetingSource || request.job.type !== 'SALES_MEETING') {
      if (request.target || request.decision || request.expectedVisitCycle) throw new AppError('VERSION_CONFLICT', 409, 'Görüşme hedefi geçersiz.');
      return;
    }
    const sender = await this.getAssignee(request.actor.organizationId, request.actor.id);
    if (!sender?.isActive || sender.role !== request.actor.role) throw new AppError('FORBIDDEN', 403, 'Yetki değişti.');
    this.pendingResolution = await prepareResolution(this.client, request, this.meetingSource, this.startCycle);
  }

  async lockUserForShare(organizationId: string, userId: string) {
    await this.client.query(
      'SELECT id FROM users WHERE organization_id = $1 AND id = $2 FOR SHARE',
      [organizationId, userId],
    );
  }

  readFieldVerification(actor: JobCardActor, id: string) {
    return readFieldVerification(this.client, actor, id);
  }

  recordFieldVerification(actor: JobCardActor, id: string, input: FieldVerificationInput | undefined, clientActionId: string, callbackBaseHash?: string) {
    return recordFieldVerification(this.client, actor, id, input, clientActionId, callbackBaseHash);
  }

  readonly sale: SaleTransaction;
  private readonly realtime: PostgresRealtimeEventTransaction;
  private readonly notifications: PostgresNotificationTransaction;
  private readonly webPush: PostgresWebPushTransaction;

  preference?: JobCardTransaction['preference'];
  readonly lockVisitForMove?: JobCardTransaction['lockVisitForMove'];
  reviewRoutineStart?: RoutineReview;

  constructor(private readonly client: PoolClient, private readonly preventReviewConflict = false,
    readonly meetingSource?: MeetingLookup, private readonly startCycle?: CycleWriter, allowMove = false) {
    if (allowMove) this.lockVisitForMove = job => readVisitSource(client, job, true);
    this.sale = new PostgresSaleTransaction(client);
    this.realtime = new PostgresRealtimeEventTransaction(client);
    this.notifications = new PostgresNotificationTransaction(client);
    this.webPush = new PostgresWebPushTransaction(client);
  }

  getSubmissionSale(organizationId: string, jobCardId: string) {
    return selectSaleSubmission(this.client, organizationId, jobCardId);
  }

  async getJob(organizationId: string, jobCardId: string) {
    const result = await this.client.query<JobCardRow>(
      `SELECT ${JOB_CARD_BASE_COLUMNS}
       FROM job_cards WHERE organization_id = $1 AND id = $2`, [organizationId, jobCardId],
    );
    return result.rows[0] ? mapJobCard(result.rows[0]) : null;
  }

  updateWeeklyReportDraftRow(input: WeeklyDraftRowUpdate) {
    return updateWeeklyReportDraftRow(this.client, input);
  }

  async getJobForUpdate(organizationId: string, jobCardId: string) {
    const result = await this.client.query<JobCardRow & { early_start_authorized: boolean }>(
      `SELECT ${JOB_CARD_BASE_COLUMNS},
              ${earlyStartAuthorizationExistsSql('j')} AS early_start_authorized
       FROM job_cards j
       WHERE j.organization_id = $1 AND j.id = $2 FOR UPDATE`,
      [organizationId, jobCardId],
    );
    const row = result.rows[0];
    if (this.preventReviewConflict && row?.status === 'NEW') {
      await assertNoOpenOutcome(this.client, organizationId, jobCardId);
    }
    return row ? { ...mapJobCard(row), earlyStartAuthorized: row.early_start_authorized === true } : null;
  }

  async getActiveSaleForVisit(
    organizationId: string,
    visitId: string,
    forUpdate = false,
  ) {
    const result = await this.client.query<JobCardRow>(
      `${ACTIVE_SALE_FOR_VISIT_QUERY}${forUpdate ? ' FOR UPDATE' : ''}`,
      [organizationId, visitId, [...ACTIVE_JOB_CARD_STATUSES]],
    );
    return result.rows[0] ? mapJobCard(result.rows[0]) : null;
  }

  async hasDeliveryForSale(organizationId: string, saleId: string) {
    const result = await this.client.query<{ present: boolean }>(
      `SELECT EXISTS (
         SELECT 1 FROM job_cards
          WHERE organization_id = $1 AND delivery_source_sale_id = $2
       ) AS present`,
      [organizationId, saleId],
    );
    return result.rows[0]?.present === true;
  }

  async getSaleSourceVisit(organizationId: string, saleId: string) {
    const result = await this.client.query<JobCardRow>(
      SALE_SOURCE_VISIT_QUERY,
      [organizationId, saleId],
    );
    return result.rows[0] ? mapJobCard(result.rows[0]) : null;
  }

  async getLifecyclePair(
    organizationId: string,
    jobCardId: string,
  ): Promise<LifecyclePairSnapshot | null> {
    return selectLifecyclePair(this.client, organizationId, jobCardId);
  }

  async getJobDetail(organizationId: string, jobCardId: string) {
    const result = await this.client.query<JobCardDetailRow>(
      JOB_CARD_DETAIL_QUERY,
      [organizationId, jobCardId],
    );
    if (!result.rows[0]) return null;
    return hydrateJobCardDetail(this.client, result.rows[0]);
  }

  async getFollowUpSource(
    organizationId: string,
    sourceJobCardId: string,
    forUpdate = true,
  ) {
    const result = await this.client.query<FollowUpSourceRow>(
      `${FOLLOW_UP_SOURCE_QUERY}${forUpdate ? ' FOR UPDATE OF j' : ''}`,
      [organizationId, sourceJobCardId],
    );
    return result.rows[0] ? mapFollowUpSource(result.rows[0]) : null;
  }

  async listActiveFollowUpChildrenForUpdate(
    organizationId: string,
    sourceJobCardId: string,
  ) {
    const result = await this.client.query<{ id: string; status: JobCardStatus }>(
      `SELECT id, status
         FROM job_cards
        WHERE organization_id = $1
          AND source_job_card_id = $2
          AND status = ANY($3::varchar[])
        ORDER BY id ASC
        FOR UPDATE`,
      [organizationId, sourceJobCardId, [...ACTIVE_JOB_CARD_STATUSES]],
    );
    return result.rows;
  }

  async transitionWithVersion(input: TransitionInput) {
    const result = await this.client.query<JobCardRow>(
      `UPDATE job_cards
       SET status = $4::varchar(30),
           version = version + 1,
           accepted_at = CASE WHEN $10 = 'RELEASE_ASSIGNMENT' THEN NULL
                              WHEN $10 = 'ACCEPT_ASSIGNMENT' THEN $5
                              ELSE accepted_at END,
           accepted_by = CASE WHEN $10 = 'RELEASE_ASSIGNMENT' THEN NULL
                              WHEN $10 = 'ACCEPT_ASSIGNMENT' THEN COALESCE($18::uuid, $6)
                              ELSE accepted_by END,
           -- JOB-012: the confirmed proposal moves the planned interval in the
           -- same statement as the acceptance it justifies.
           scheduled_at = CASE WHEN $19::boolean THEN $20::timestamptz
                               ELSE scheduled_at END,
           scheduled_ends_at = CASE WHEN $19::boolean THEN $21::timestamptz
                                    ELSE scheduled_ends_at END,
           started_at = CASE WHEN $10 = 'START' THEN COALESCE(started_at, $5) ELSE started_at END,
           retrospective_recorded_at = CASE WHEN $10 = 'RECORD_PAST_MEETING' THEN COALESCE(retrospective_recorded_at, $5) ELSE retrospective_recorded_at END,
           staff_completed_at = CASE WHEN $10 = 'SUBMIT_FOR_APPROVAL' THEN $5 ELSE staff_completed_at END,
           staff_completed_by = CASE WHEN $10 = 'SUBMIT_FOR_APPROVAL' THEN $6 ELSE staff_completed_by END,
           staff_completion_note = CASE WHEN $10 = 'SUBMIT_FOR_APPROVAL' THEN $7 ELSE staff_completion_note END,
           manager_approved_at = CASE WHEN $10 = 'APPROVE' THEN $5 ELSE manager_approved_at END,
           manager_approved_by = CASE WHEN $10 = 'APPROVE' THEN $6 ELSE manager_approved_by END,
           manager_approval_note = CASE WHEN $10 = 'APPROVE' THEN $7 ELSE manager_approval_note END,
           revision_requested_at = CASE WHEN $10 = 'REQUEST_REVISION' THEN $5 ELSE revision_requested_at END,
           revision_requested_by = CASE WHEN $10 = 'REQUEST_REVISION' THEN $6 ELSE revision_requested_by END,
           revision_reason = CASE WHEN $10 = 'REQUEST_REVISION' THEN $8 ELSE revision_reason END,
            cancelled_at = CASE WHEN $10 = 'CANCEL' THEN $5 ELSE cancelled_at END,
            cancelled_by = CASE WHEN $10 = 'CANCEL' THEN $6 ELSE cancelled_by END,
            cancel_reason = CASE WHEN $10 = 'CANCEL' THEN $9 ELSE cancel_reason END,
            follow_up_cycle_end_reason = CASE WHEN $10 = 'CANCEL' THEN $17::varchar(40) ELSE follow_up_cycle_end_reason END,
            follow_up_proposed_at = CASE WHEN $10 = 'SUBMIT_FOR_APPROVAL' THEN $11::timestamptz ELSE follow_up_proposed_at END,
            follow_up_proposed_type = CASE WHEN $10 = 'SUBMIT_FOR_APPROVAL' THEN $12::varchar(40) ELSE follow_up_proposed_type END,
            follow_up_proposed_assignee = CASE WHEN $10 = 'SUBMIT_FOR_APPROVAL' THEN $13::uuid ELSE follow_up_proposed_assignee END,
            follow_up_proposal_instructions = CASE WHEN $10 = 'SUBMIT_FOR_APPROVAL' THEN $14 ELSE follow_up_proposal_instructions END,
            follow_up_proposal_origin = CASE WHEN $10 = 'SUBMIT_FOR_APPROVAL' THEN $15::varchar(20) ELSE follow_up_proposal_origin END,
            follow_up_proposed_by = CASE WHEN $10 = 'SUBMIT_FOR_APPROVAL' THEN $16::uuid ELSE follow_up_proposed_by END,
            updated_at = $5
       WHERE organization_id = $1 AND id = $2 AND version = $3
       RETURNING ${JOB_CARD_BASE_COLUMNS}`,
      [input.organizationId, input.jobCardId, input.expectedVersion, input.status, input.occurredAt,
        input.actorId ?? null, input.note ?? null, input.revisionReason ?? null,
        input.cancelReason ?? null, input.command,
        input.followUpProposal?.scheduledAt ?? null,
        input.followUpProposal?.type ?? null,
        input.followUpProposal?.assignedTo ?? null,
        input.followUpProposal?.instructions ?? null,
        input.followUpProposal?.origin ?? null,
        input.followUpProposal?.proposedBy ?? null,
        input.followUpCycleEndReason ?? null,
        input.acceptedBy ?? null,
        input.schedule !== undefined && input.schedule !== null,
        input.schedule?.scheduledAt ?? null,
        input.schedule?.scheduledEndsAt ?? null],
    );
    return result.rows[0] ? mapJobCard(result.rows[0]) : null;
  }

  async invalidateWithVersion(input: JobCardInvalidationUpdateInput) {
    const result = await this.client.query<JobCardRow>(
      `UPDATE job_cards
          SET status = 'INVALIDATED',
              version = version + 1,
              invalidated_at = $4,
              invalidated_by = $5,
              invalidation_reason_code = $6,
              updated_at = $4
        WHERE organization_id = $1
          AND id = $2
          AND version = $3
          AND status <> 'INVALIDATED'
       RETURNING ${JOB_CARD_BASE_COLUMNS}`,
      [
        input.organizationId,
        input.jobCardId,
        input.expectedVersion,
        input.invalidatedAt,
        input.invalidatedBy,
        input.reasonCode,
      ],
    );
    return result.rows[0] ? mapJobCard(result.rows[0]) : null;
  }

  async appendActivity(input: ActivityInput): Promise<AppendedActivity> {
    const change = input.correctedTime;
    let correction;
    if (change && change.prior !== change.actual) {
      const {rows:[row]} = await this.client.query(`SELECT j.version,j.outcome_origin_id AS origin,
          j.status IN ('REVISION_REQUESTED','IN_PROGRESS') AND j.assigned_to=$3
          AND $4::timestamptz BETWEEN o.lower_at AND o.upper_at
          AND (e.payload#>>'{window,reset}' IS NULL OR $4::timestamptz<(e.payload#>>'{window,reset}')::timestamptz) AS valid,
          (SELECT id FROM job_card_activity_logs WHERE organization_id=$1 AND job_card_id=$2
             AND event_type='JOB_REVISION_REQUESTED' AND created_at>=o.applied_at
             ORDER BY created_at DESC,id DESC LIMIT 1) AS revision
        FROM job_cards j JOIN job_outcome_origins o ON o.organization_id=$1 AND o.job_card_id=j.id
        JOIN job_outcome_events e ON e.organization_id=$1 AND e.job_card_id=j.id
          AND e.review_id=o.review_id AND e.event_no=o.event_no
        WHERE j.organization_id=$1 AND j.id=$2`,[input.organizationId,input.jobCardId,input.actorId,change.actual]);
      if (row && (!row.valid || !row.revision)) {
        throw new AppError(
          'VERSION_CONFLICT',
          409,
          'Gerçekleşme zamanını yalnız beyan sahibi, revizyonda ve ilk kanıt aralığında düzeltebilir.',
          { reason: 'OUTCOME_CORRECTION_NOT_ALLOWED' },
        );
      }
      correction=row;
    }
    const pending = this.pendingResolution;
    const resolution = pending && pending.request.job.id === input.jobCardId
      && input.event === RESOLUTION_EVENT[pending.request.kind] ? pending : undefined;
    if (resolution) input = { ...input, metadata: { ...input.metadata as object, ...(resolution.evidence && { engHistory: resolution.evidence }),
      ...(resolution.oneOffCancel && { engOneOff: true }),
      ...(resolution.plan && { engCycle: resolution.plan }) } };
    const once = pending?.request.decision === 'NON_ROUTINE_FOLLOW_UP' || pending?.oneOffCancel;
    if (pending && (pending.plan || once) && input.event === 'JOB_CREATED') {
      const metadata = input.metadata as { sourceJobCardId?: string; replacesJobCardId?: string } | undefined;
      const parent = pending.cancellation || pending.oneOffCancel ? metadata?.replacesJobCardId : metadata?.sourceJobCardId;
      if (parent === pending.request.job.id) {
        input = { ...input, metadata: { ...metadata,
          ...visitOrigin(once ? 'NON_ROUTINE' : pending.cancellation ? 'REPLACEMENT' : 'APPROVAL_CHILD', pending.request.job.customerId, 'FOLLOW_UP') } };
      }
    }
    const result = await this.client.query<{ id: string; created_at: Date }>(
      `INSERT INTO job_card_activity_logs
         (organization_id, job_card_id, actor_id, event_type, old_value, new_value, metadata, client_action_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING id, created_at`,
      [input.organizationId, input.jobCardId, input.actorId, input.event,
        input.oldValue ?? null, input.newValue ?? null,
        correction && change && !change.itemId ? { ...input.metadata as object, priorMeetingAt:change.prior,meetingAt:change.actual } : input.metadata ?? null,
        input.clientActionId ?? null],
    );
    if (resolution) resolution.activityId = result.rows[0]!.id;
    if (correction && change) {
      await this.client.query(`INSERT INTO job_outcome_corrections
        (organization_id,job_card_id,review_id,job_version,activity_id,revision_id,actor_id,item_id,prior_at,actual_at)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,[input.organizationId,input.jobCardId,correction.origin,
          correction.version,result.rows[0]!.id,correction.revision,input.actorId,change.itemId??null,change.prior,change.actual]);
    }
    return { id: result.rows[0]!.id, createdAt: result.rows[0]!.created_at };
  }

  async appendAudit(input: JobCardAuditInput): Promise<void> {
    await this.client.query(
      `INSERT INTO audit_events
         (organization_id, actor_user_id, subject_type, subject_id,
          event_type, old_value, new_value, metadata)
       VALUES ($1, $2, 'JOB_CARD', $3, $7, $4, $5, $6)`,
      [
        input.organizationId,
        input.actorUserId,
        input.subjectId,
        input.oldValue,
        input.newValue,
        input.metadata ?? {},
        input.eventType ?? 'JOB_CARD_INVALIDATED',
      ],
    );
  }

  async appendJobActionLocation(
    input: AppendJobActionLocationInput,
  ): Promise<JobActionLocationRecord> {
    const capture = input.capture;
    const captured = capture.outcome === 'CAPTURED' ? capture : null;
    const result = await this.client.query<JobActionLocationRow>(
      `INSERT INTO job_action_locations
         (organization_id, job_card_id, activity_id, actor_user_id, action,
          capture_outcome, failure_reason, latitude, longitude, accuracy_meters,
          captured_at, geocoding_status, geocoding_provider, neighborhood,
          district, city, approximate_label, reference_activity_id,
          distance_meters, comparison_outcome)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14,
               $15, $16, $17, $18, $19, $20)
       RETURNING id, organization_id, job_card_id, activity_id, actor_user_id,
                 action, capture_outcome, failure_reason, latitude, longitude,
                 accuracy_meters, captured_at, geocoding_status,
                 geocoding_provider, neighborhood, district, city,
                 approximate_label, reference_activity_id, distance_meters,
                 comparison_outcome, created_at`,
      [
        input.organizationId,
        input.jobCardId,
        input.activityId,
        input.actorUserId,
        input.action,
        capture.outcome,
        capture.outcome === 'UNAVAILABLE' ? capture.reason : null,
        captured?.latitude ?? null,
        captured?.longitude ?? null,
        captured?.accuracyMeters ?? null,
        captured?.capturedAt ?? null,
        captured?.geocodingStatus ?? 'NOT_REQUESTED',
        captured?.geocodingProvider ?? null,
        captured?.neighborhood ?? null,
        captured?.district ?? null,
        captured?.city ?? null,
        captured?.approximateLabel ?? null,
        input.comparison?.referenceActivityId ?? null,
        input.comparison?.distanceMeters ?? null,
        input.comparison?.outcome ?? null,
      ],
    );
    return mapJobActionLocation(result.rows[0]!);
  }

  /**
   * Canonical START evidence for a SUBMIT comparison: same organization and
   * JobCard, JOB_STARTED action, captured coordinates only. The lifecycle
   * admits a single START per job; the earliest row wins with a deterministic
   * id tiebreak so legacy duplicates can never silently reselect.
   */
  async findStartActionLocationForComparison(
    organizationId: string,
    jobCardId: string,
  ): Promise<StartActionLocationReference | null> {
    const result = await this.client.query<{
      activity_id: string;
      latitude: string;
      longitude: string;
      accuracy_meters: string;
    }>(
      `SELECT activity_id, latitude, longitude, accuracy_meters
       FROM job_action_locations
       WHERE organization_id = $1 AND job_card_id = $2
         AND action = 'JOB_STARTED'
         AND capture_outcome = 'CAPTURED'
         AND latitude IS NOT NULL AND longitude IS NOT NULL
         AND accuracy_meters IS NOT NULL
       ORDER BY created_at ASC, id ASC
       LIMIT 1`,
      [organizationId, jobCardId],
    );
    const row = result.rows[0];
    if (!row) return null;
    return {
      activityId: row.activity_id,
      latitude: Number(row.latitude),
      longitude: Number(row.longitude),
      accuracyMeters: Number(row.accuracy_meters),
    };
  }

  appendRealtimeEvent(input: RealtimeEventInput) {
    return this.realtime.append(input);
  }

  async listActiveManagementRecipients(organizationId: string) {
    const result = await this.client.query<ActiveManagementRecipient>(
      `SELECT id, role, is_active AS "isActive"
         FROM users
        WHERE organization_id = $1
          AND is_active = TRUE
          AND role IN ('ADMIN', 'MANAGER')
        ORDER BY id ASC`,
      [organizationId],
    );
    return result.rows;
  }

  appendNotifications(input: NotificationAppendInput) {
    return this.notifications.append(input);
  }

  appendWebPushDeliveries(input: AppendWebPushDeliveriesInput) {
    return this.webPush.appendDeliveries(input);
  }

  async getNoteAuthorSnapshot(organizationId: string, authorId: string) {
    // Deliberately FOR SHARE, not FOR NO KEY UPDATE: the snapshot must fence
    // role/deactivation changes and stay compatible with the NO KEY UPDATE
    // holders. Every caller acquires the author's users row BEFORE the JobCard
    // row (users -> JobCard, assignee-lock.ts); called under a JobCard lock it
    // is only a re-read of a row that transaction already holds.
    const result = await this.client.query<{
      id: string;
      name: string;
      role: JobCardAssignee['role'];
      is_active: boolean;
    }>(
      `SELECT id, name, role, is_active
         FROM users
        WHERE organization_id = $1 AND id = $2
        FOR SHARE`,
      [organizationId, authorId],
    );
    const row = result.rows[0];
    return row
      ? { id: row.id, name: row.name, role: row.role, isActive: row.is_active }
      : null;
  }

  async createNote(input: CreateNoteRecord) {
    const result = await this.client.query<NoteRow>(
      `WITH inserted AS (
         INSERT INTO job_card_notes (
           id, organization_id, job_card_id, author_id, note, invoice_number,
           author_name_snapshot, author_role_snapshot, workflow_stage,
           context, related_activity_id, record_version
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 1)
         RETURNING id, organization_id, job_card_id, author_id, note, invoice_number,
           author_name_snapshot, author_role_snapshot, workflow_stage,
           context, related_activity_id, record_version, created_at
       )
       SELECT n.id, n.job_card_id, n.note, n.author_id, n.invoice_number,
         u.name AS author_name,
         n.author_name_snapshot, n.author_role_snapshot, n.workflow_stage,
         n.context, n.related_activity_id, n.record_version, n.created_at
       FROM inserted n
       JOIN users u ON u.organization_id = n.organization_id AND u.id = n.author_id`,
      [
        input.id,
        input.organizationId,
        input.jobCardId,
        input.authorId,
        input.note,
        input.invoiceNumber,
        input.authorNameSnapshot,
        input.authorRoleSnapshot,
        input.workflowStage,
        input.context,
        input.relatedActivityId,
      ],
    );
    return mapNote(result.rows[0]!);
  }

  async getAssigneeForUpdate(organizationId: string, userId: string) {
    // Critical-action foreign keys hold KEY SHARE on the actor. NO KEY UPDATE
    // still serializes scheduling and blocks role/deactivation changes without
    // deadlocking two self-assigned Staff action claims.
    const result = await this.client.query<{
      id: string; organization_id: string; role: JobCardAssignee['role']; is_active: boolean;
    }>(
      `SELECT id, organization_id, role, is_active FROM users
       WHERE organization_id = $1 AND id = $2 FOR NO KEY UPDATE`, [organizationId, userId],
    );
    const row = result.rows[0];
    return row ? { id: row.id, organizationId: row.organization_id, role: row.role, isActive: row.is_active } : null;
  }

  async getAssignee(organizationId: string, userId: string) {
    const result = await this.client.query<{
      id: string; organization_id: string; role: JobCardAssignee['role']; is_active: boolean;
    }>(`SELECT id, organization_id, role, is_active FROM users
        WHERE organization_id = $1 AND id = $2`, [organizationId, userId]);
    const row = result.rows[0];
    return row ? { id: row.id, organizationId: row.organization_id, role: row.role, isActive: row.is_active } : null;
  }

  hasOpenRoutinePurpose(actor: JobCardActor, customerId: string, title: string) {
    return hasOpenRoutinePurpose(this.client, actor, customerId, title);
  }

  async findCustomerVisitDuplicate(input: CustomerVisitDuplicateInput): Promise<CustomerVisitDuplicate | null> {
    // Caller holds the Customer lock. READ COMMITTED sees the preceding
    // writer's commit; no extra JobCard locks (and no inverted lock order).
    // Legacy rows may lack scheduled_ends_at: their effective end is derived
    // from the single canonical duration owner (job-card-duration.ts), passed
    // as a bind value so SQL carries no independent duration semantics.
    const legacyFallbackMs = canonicalScheduledDurationMs('SALES_MEETING');
    const result = await this.client.query<{ id: string }>(
      `SELECT id FROM job_cards
       WHERE organization_id = $1 AND customer_id = $2
         AND assigned_to = $3 AND engagement_kind = $4 AND type = 'SALES_MEETING'
         AND status NOT IN ('CANCELLED', 'INVALIDATED')
         -- E1 keeps its nominal future schedule for audit only. During APPROVE
         -- the source is already COMPLETED in this transaction. The exact
         -- replacement is checked before the hold can be linked and committed.
         AND NOT EXISTS (SELECT FROM job_outcome_plans op
           WHERE op.organization_id=job_cards.organization_id AND op.job_card_id=job_cards.id
             AND op.review_id=job_cards.outcome_origin_id
             AND (op.state IN ('RELEASED','LINKED') OR job_cards.status='COMPLETED'))
         AND scheduled_at < $6
         AND $5 < COALESCE(scheduled_ends_at, scheduled_at + ($8 * INTERVAL '1 millisecond'))
         AND ($7::uuid IS NULL OR id <> $7)
       ORDER BY scheduled_at, id LIMIT 1`,
      [input.organizationId, input.customerId, input.assignedTo, input.engagementKind,
        input.startsAt, input.endsAt, input.excludeJobId ?? null, legacyFallbackMs],
    );
    const row = result.rows[0];
    return row ? { jobCardId: row.id, jobPath: `/jobs/${row.id}` } : null;
  }

  async getCustomerForUpdate(organizationId: string, customerId: string) {
    const result = await this.client.query<{ id: string; status: JobCustomerReference['status'] }>(
      `SELECT id, status FROM customers WHERE organization_id = $1 AND id = $2 FOR UPDATE`,
      [organizationId, customerId],
    );
    return result.rows[0] ?? null;
  }

  async getOrganizationTimezone(organizationId: string) {
    const result = await this.client.query<{ timezone: string }>(
      `SELECT timezone FROM organizations WHERE id = $1`,
      [organizationId],
    );
    return result.rows[0]?.timezone ?? 'Europe/Istanbul';
  }

  async listActiveOnSiteJobs(
    organizationId: string,
    customerId: string,
    from: Date,
    to: Date,
  ): Promise<ActiveOnSiteJobRecord[]> {
    const result = await this.client.query<{
      id: string; title: string; scheduled_at: Date; type: JobCardType;
      status: JobCardStatus; assigned_to: string; assignee_name: string;
    }>(
      `SELECT j.id, j.title, j.scheduled_at, j.type, j.status,
              j.assigned_to, u.name AS assignee_name
         FROM job_cards j
         JOIN users u ON u.organization_id = j.organization_id AND u.id = j.assigned_to
        WHERE j.organization_id = $1 AND j.customer_id = $2
          AND j.type = 'SALES_MEETING' AND j.engagement_kind = ANY($5::text[])
          AND j.status IN ('NEW', 'ACCEPTED', 'IN_PROGRESS', 'WAITING_APPROVAL', 'REVISION_REQUESTED')
          AND j.scheduled_at IS NOT NULL
          AND j.scheduled_at >= $3 AND j.scheduled_at <= $4
        ORDER BY j.scheduled_at ASC, j.id ASC`,
      [organizationId, customerId, from, to, FREQUENCY_ENGAGEMENT_KINDS],
    );
    return result.rows.map((row) => ({
      id: row.id,
      title: row.title,
      scheduledAt: row.scheduled_at.toISOString(),
      type: row.type,
      status: row.status,
      assignedTo: row.assigned_to,
      assigneeName: row.assignee_name,
    }));
  }

  async listRecentOnSiteVisits(
    organizationId: string,
    customerId: string,
    from: Date,
    to: Date,
  ): Promise<RecentOnSiteVisitRecord[]> {
    const result = await this.client.query<{
      id: string; type: JobCardType; title: string;
      meeting_at: Date | null; latest_delivered_at: Date | null;
      staff_completed_at: Date | null; scheduled_at: Date | null;
      staff_completion_note: string | null; staff_name: string;
    }>(
      `SELECT j.id, j.type, j.title, j.staff_completion_note,
              md.meeting_at, di.latest_delivered_at,
              j.staff_completed_at, j.scheduled_at, u.name AS staff_name
         FROM job_cards j
         JOIN users u ON u.organization_id = j.organization_id AND u.id = j.assigned_to
         LEFT JOIN job_card_meeting_details md
           ON md.organization_id = j.organization_id AND md.job_card_id = j.id
         LEFT JOIN LATERAL (
           SELECT MAX(delivered_at) AS latest_delivered_at
             FROM job_card_delivery_items d
            WHERE d.organization_id = j.organization_id AND d.job_card_id = j.id
         ) di ON TRUE
        WHERE j.organization_id = $1 AND j.customer_id = $2
          AND j.type = 'SALES_MEETING' AND j.engagement_kind = ANY($5::text[])
          AND j.status = 'COMPLETED'
          AND COALESCE(md.meeting_at, di.latest_delivered_at, j.staff_completed_at, j.scheduled_at) >= $3
          AND COALESCE(md.meeting_at, di.latest_delivered_at, j.staff_completed_at, j.scheduled_at) <= $4
        ORDER BY 5 ASC`,
      [organizationId, customerId, from, to, FREQUENCY_ENGAGEMENT_KINDS],
    );
    return result.rows.map((row) => ({
      id: row.id,
      type: row.type,
      title: row.title,
      occurredAt: (
        row.meeting_at ?? row.latest_delivered_at ?? row.staff_completed_at ?? row.scheduled_at
      )!.toISOString(),
      staffName: row.staff_name,
      resultSummary: row.staff_completion_note,
    }));
  }

  async listAssigneeCalendarIntervals(
    organizationId: string,
    assignedUserId: string,
    from: Date,
    to: Date,
    excludeJobId: string | null,
    includeCalendarEvents: boolean,
  ): Promise<AssigneeCalendarInterval[]> {
    return listStaffOccupiedIntervals(this.client, {
      organizationId,
      assignedUserId,
      startsAt: from,
      endsAt: to,
      excludeJobCardId: excludeJobId,
      includeCalendarEvents,
    });
  }

  async customerExists(organizationId: string, customerId: string) {
    const result = await this.client.query(
      `SELECT 1 FROM customers WHERE organization_id=$1 AND id=$2 LIMIT 1`, [organizationId, customerId],
    );
    return (result.rowCount ?? 0) > 0;
  }

  async getSubmissionCustomer(organizationId: string, customerId: string) {
    const result = await this.client.query<{
      id: string;
      organization_id: string;
      status: SubmissionCustomer['status'];
    }>(
      `SELECT id, organization_id, status
         FROM customers
        WHERE organization_id = $1 AND id = $2`,
      [organizationId, customerId],
    );
    const row = result.rows[0];
    return row
      ? { id: row.id, organizationId: row.organization_id, status: row.status }
      : null;
  }

  // PATCH and 049 finalize must both lock customer -> ordered contacts -> cards.
  // The unlocked read is only a lock plan. Callers recheck the version and
  // permissions on the locked card before using any of these references.
  async lockMeetingReferences(input: MeetingReferenceRequest): Promise<LockedMeetingReferences | null> {
    const { organizationId, jobCardId, expectedVersion, staffId } = input;
    const { rows: [ref] } = await this.client.query<{
      customer_id: string | null; contact_id: string | null; met_contact_id: string | null;
    }>(`SELECT j.customer_id, j.contact_id, to_jsonb(d)->>'met_contact_id' AS met_contact_id
         FROM job_cards j JOIN job_card_meeting_details d
           ON d.organization_id=j.organization_id AND d.job_card_id=j.id
        WHERE j.organization_id=$1 AND j.id=$2 AND j.type='SALES_MEETING'
          AND j.version=$3 AND ($4::uuid IS NULL OR j.assigned_to=$4)`,
    [organizationId, jobCardId, expectedVersion, staffId ?? null]);
    if (!ref) return null;
    if (ref.customer_id) await this.getCustomerForUpdate(organizationId, ref.customer_id);
    const next = input.metContactId === undefined ? ref.met_contact_id : input.metContactId;
    const ids = [ref.contact_id, ref.met_contact_id, next].filter((id): id is string => id !== null);
    const contacts = ids.length ? (await this.client.query<{
      id: string; customer_id: string; is_active: boolean; name: string; title: string | null;
    }>(`SELECT id, customer_id, is_active, name, title FROM contacts
        WHERE organization_id=$1 AND id=ANY($2::uuid[]) ORDER BY id FOR SHARE`,
    [organizationId, ids])).rows : [];
    const contact = contacts.find(row => row.id === next?.toLowerCase());
    return {
      customerId: ref.customer_id, plannedContactId: ref.contact_id, previousMetContactId: ref.met_contact_id,
      metContact: contact ? { id: contact.id, customerId: contact.customer_id, isActive: contact.is_active,
        name: contact.name, title: contact.title } : null,
    };
  }

  async getContactForUpdate(organizationId: string, contactId: string) {
    const result = await this.client.query<{
      id: string; customer_id: string; is_active: boolean; name: string; title: string | null;
    }>(
      `SELECT id, customer_id, is_active, name, title FROM contacts
       WHERE organization_id = $1 AND id = $2 FOR UPDATE`, [organizationId, contactId],
    );
    const row = result.rows[0];
    return row ? {
      id: row.id, customerId: row.customer_id, isActive: row.is_active,
      name: row.name, title: row.title,
    } : null;
  }

  async createJobCard(input: CreateJobCardRecord) {
    const jobCard = await this.insertJobCardRow(input);
    // FOUNDATION-1 invariant: every newly created JobCard commits with
    // schedule revision #1 and its initial assignment history row in the
    // same transaction. A history failure rolls back the whole creation.
    await this.appendCreationHistory(input, jobCard);
    return jobCard;
  }

  private async insertJobCardRow(input: CreateJobCardRecord): Promise<JobCard> {
    // SALE-002 §5.3 / SALE-003.1C: the delivery link columns (migrations 071
    // and 078) are named only when a sale-linked delivery is created, so every
    // other insert keeps its exact statement and the schema it ran against.
    const deliverySourceSaleId = input.deliverySourceSaleId ?? null;
    const deliveryPredecessorId = input.deliveryPredecessorId ?? null;
    const columns = [
      'organization_id', 'type', 'status', 'title', 'description', 'customer_id', 'contact_id',
      'assigned_to', 'created_by', 'priority', 'due_date', 'scheduled_at', 'scheduled_ends_at',
      'engagement_kind', 'accepted_at', 'accepted_by', 'source_job_card_id', 'follow_up_instructions',
      'sale_source_visit_id',
    ];
    const values: unknown[] = [
      input.organizationId, input.type, input.status, input.title, input.description,
      input.customerId, input.contactId, input.assignedTo, input.createdBy, input.priority,
      input.dueDate, input.scheduledAt, input.scheduledEndsAt, input.engagementKind,
      input.acceptedAt, input.acceptedBy, input.sourceJobCardId, input.followUpInstructions,
      input.saleSourceVisitId ?? null,
    ];
    if (deliverySourceSaleId !== null) {
      columns.push('delivery_source_sale_id');
      values.push(deliverySourceSaleId);
    }
    if (deliveryPredecessorId !== null) {
      columns.push('delivery_predecessor_id');
      values.push(deliveryPredecessorId);
    }
    const result = await this.client.query<JobCardRow>(
      `INSERT INTO job_cards (${columns.join(', ')})
       VALUES (${values.map((_, index) => `$${index + 1}`).join(', ')})
       RETURNING ${JOB_CARD_BASE_COLUMNS}`,
      values,
    );
    return mapJobCard(result.rows[0]!);
  }

  private async appendCreationHistory(input: CreateJobCardRecord, job: JobCard) {
    const timezone = await this.getOrganizationTimezone(input.organizationId);
    await this.client.query(
      `INSERT INTO job_card_schedule_revisions
         (organization_id, job_card_id, revision_no, scheduled_at, scheduled_ends_at,
          due_date, organization_timezone, source, created_by, created_at)
       VALUES ($1, $2, 1, $3, $4, $5, $6, $7, $8, $9)`,
      [input.organizationId, job.id, input.scheduledAt, input.scheduledEndsAt,
        input.dueDate, timezone, input.historySource, input.createdBy, input.historyRecordedAt],
    );
    await this.client.query(
      `INSERT INTO job_card_assignment_history
         (organization_id, job_card_id, from_user_id, to_user_id, changed_by, source, changed_at)
       VALUES ($1, $2, NULL, $3, $4, $5, $6)`,
      [input.organizationId, job.id, input.assignedTo, input.createdBy,
        input.historySource, input.historyRecordedAt],
    );
  }

  async appendScheduleRevision(input: AppendScheduleRevisionInput) {
    const timezone = await this.getOrganizationTimezone(input.organizationId);
    // Callers hold the JobCard row lock (FOR UPDATE) or create the JobCard in
    // the same transaction, so MAX+1 is concurrency-safe per JobCard.
    const result = await this.client.query<{ id: string; revision_no: number }>(
      `INSERT INTO job_card_schedule_revisions
         (organization_id, job_card_id, revision_no, scheduled_at, scheduled_ends_at,
          due_date, organization_timezone, source, created_by, created_at)
       SELECT $1, $2, COALESCE(MAX(revision_no), 0) + 1, $3, $4, $5, $6, $7, $8, $9
       FROM job_card_schedule_revisions
       WHERE organization_id = $1 AND job_card_id = $2
       RETURNING id, revision_no`,
      [input.organizationId, input.jobCardId, input.scheduledAt, input.scheduledEndsAt,
        input.dueDate, timezone, input.source, input.createdBy, input.createdAt],
    );
    const row = result.rows[0]!;
    return { id: row.id, revisionNo: Number(row.revision_no) };
  }

  async getScheduleRevision(organizationId: string, jobCardId: string, revisionNo: number) {
    return selectScheduleRevision(this.client, organizationId, jobCardId, revisionNo);
  }

  async getJobLifecycleInstants(organizationId: string, jobCardId: string) {
    return selectJobLifecycleInstants(this.client, organizationId, jobCardId);
  }

  async getSubmissionLifecycleInstants(organizationId: string, jobCardId: string) {
    return selectJobLifecycleInstants(this.client, organizationId, jobCardId);
  }

  async listPastMeetingEligibilityChangeRequests(organizationId: string, jobCardId: string) {
    return selectPastMeetingEligibilityChangeRequests(this.client, organizationId, jobCardId);
  }

  async appendAssignmentHistory(input: AppendAssignmentHistoryInput) {
    await this.client.query(
      `INSERT INTO job_card_assignment_history
         (organization_id, job_card_id, from_user_id, to_user_id, changed_by, source, changed_at, activity_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [input.organizationId, input.jobCardId, input.fromUserId, input.toUserId,
        input.changedBy, input.source, input.changedAt, input.activityId],
    );
  }

  async getCurrentScheduleRevisionNo(organizationId: string, jobCardId: string) {
    // Callers hold the JobCard row lock (FOR UPDATE), so the returned MAX is
    // the stable governing revision for the enclosing mutation.
    return selectCurrentScheduleRevisionNo(this.client, organizationId, jobCardId);
  }

  async getNextSubmittedSeqNo(organizationId: string, jobCardId: string) {
    // Same job-lock discipline as schedule revision MAX+1: no sequence table.
    const result = await this.client.query<{ seq_no: number | null }>(
      `SELECT COALESCE(MAX(seq_no), 0) + 1 AS seq_no FROM job_card_accountability_facts
        WHERE organization_id = $1 AND job_card_id = $2 AND fact_type = 'SUBMITTED'`,
      [organizationId, jobCardId],
    );
    return Number(result.rows[0]?.seq_no ?? 1);
  }

  /**
   * JOB-010 §1a: the live (non-voided) early-start authorization of one job.
   * Callers hold the JobCard row lock and compare the returned assignee and
   * planned interval against the locked job; the partial unique index allows
   * at most one such row.
   */
  async getLiveEarlyStartAuthorization(organizationId: string, jobCardId: string) {
    const result = await this.client.query<{
      id: string;
      assignee_user_id: string;
      scheduled_at: Date;
      scheduled_ends_at: Date | null;
      granted_at: Date;
      granted_by: string;
    }>(
      `SELECT id, assignee_user_id, scheduled_at, scheduled_ends_at, granted_at, granted_by
         FROM job_card_early_start_authorizations
        WHERE organization_id = $1 AND job_card_id = $2 AND voided_at IS NULL
        ORDER BY granted_at DESC, id DESC
        LIMIT 1`,
      [organizationId, jobCardId],
    );
    const row = result.rows[0];
    if (!row) return null;
    return {
      id: row.id,
      assigneeUserId: row.assignee_user_id,
      scheduledAt: row.scheduled_at,
      scheduledEndsAt: row.scheduled_ends_at,
      grantedAt: row.granted_at,
      grantedBy: row.granted_by,
    } satisfies EarlyStartAuthorizationRecord;
  }

  async insertEarlyStartAuthorization(input: {
    organizationId: string;
    jobCardId: string;
    assigneeUserId: string;
    scheduleRevisionNo: number;
    scheduledAt: Date;
    scheduledEndsAt: Date | null;
    grantedBy: string;
    grantedAt: Date;
    clientActionId: string;
  }) {
    const result = await this.client.query<{ id: string; granted_at: Date }>(
      `INSERT INTO job_card_early_start_authorizations
          (organization_id, job_card_id, assignee_user_id, schedule_revision_no,
           scheduled_at, scheduled_ends_at, granted_by, granted_at, client_action_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       RETURNING id, granted_at`,
      [input.organizationId, input.jobCardId, input.assigneeUserId, input.scheduleRevisionNo,
        input.scheduledAt, input.scheduledEndsAt, input.grantedBy, input.grantedAt,
        input.clientActionId],
    );
    const row = result.rows[0]!;
    return { id: row.id, grantedAt: row.granted_at };
  }

  /**
   * JOB-010 §1a: one-way void of every live authorization of one job. Called
   * in the same transaction as a reassignment or a planned-interval change
   * (and the offboarding transfer), so the durable record never outlives the
   * facts it was granted for.
   */
  async voidEarlyStartAuthorizations(input: {
    organizationId: string;
    jobCardId: string;
    voidedAt: Date;
    voidReason: EarlyStartVoidReason;
  }) {
    await this.client.query(
      `UPDATE job_card_early_start_authorizations
          SET voided_at = $3, void_reason = $4
        WHERE organization_id = $1 AND job_card_id = $2 AND voided_at IS NULL`,
      [input.organizationId, input.jobCardId, input.voidedAt, input.voidReason],
    );
  }

  async getOpenChangeRequest(
    organizationId: string,
    jobCardId: string,
  ): Promise<ChangeRequestRecord | null> {
    const result = await this.client.query<ChangeRequestRow>(
      `${CHANGE_REQUEST_SELECT}
        WHERE organization_id = $1 AND job_card_id = $2 AND state = 'OPEN'
        LIMIT 1`,
      [organizationId, jobCardId],
    );
    return result.rows[0] ? mapChangeRequest(result.rows[0]) : null;
  }

  async getChangeRequestForUpdate(
    organizationId: string,
    jobCardId: string,
    changeRequestId: string,
  ): Promise<ChangeRequestRecord | null> {
    const result = await this.client.query<ChangeRequestRow>(
      `${CHANGE_REQUEST_SELECT}
        WHERE organization_id = $1 AND job_card_id = $2 AND id = $3
        FOR UPDATE`,
      [organizationId, jobCardId, changeRequestId],
    );
    return result.rows[0] ? mapChangeRequest(result.rows[0]) : null;
  }

  async insertChangeRequest(input: {
    organizationId: string;
    jobCardId: string;
    requestedBy: string;
    requestedAt: Date;
    jobStatusAtRequest: JobCardStatus;
    reasonCode: JobChangeRequestReasonCode;
    reasonText: string;
    clientActionId: string;
  }) {
    // Callers hold the JobCard row lock; the partial unique index on OPEN rows
    // additionally absorbs any competing create path.
    const result = await this.client.query<{ id: string; requested_at: Date }>(
      `INSERT INTO job_card_change_requests
          (organization_id, job_card_id, requested_by, requested_at,
           job_status_at_request, reason_code, reason_text, client_action_id, state)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'OPEN')
       RETURNING id, requested_at`,
      [input.organizationId, input.jobCardId, input.requestedBy, input.requestedAt,
        input.jobStatusAtRequest, input.reasonCode, input.reasonText, input.clientActionId],
    );
    const row = result.rows[0]!;
    return { id: row.id, requestedAt: row.requested_at };
  }

  async closeOpenChangeRequest(input: {
    organizationId: string;
    jobCardId: string;
    resolution: Extract<JobChangeRequestResolution, 'CANCELLED' | 'SUPERSEDED'>;
    resolvedBy: string | null;
    resolvedAt: Date;
  }) {
    const result = await this.client.query<{ id: string }>(
      `UPDATE job_card_change_requests
          SET state = 'CLOSED', resolution = $3, resolved_by = $4, resolved_at = $5
        WHERE organization_id = $1 AND job_card_id = $2 AND state = 'OPEN'
        RETURNING id`,
      [input.organizationId, input.jobCardId, input.resolution, input.resolvedBy,
        input.resolvedAt],
    );
    return result.rows[0] ? { id: result.rows[0].id } : null;
  }

  async resolveOpenChangeRequest(input: {
    organizationId: string;
    jobCardId: string;
    changeRequestId: string;
    resolution: JobChangeRequestResolution;
    resolvedBy: string | null;
    resolvedAt: Date;
    resolutionNote: string | null;
    linkedJobCardId: string | null;
    reportedMeetingAt?: Date | null;
  }) {
    // Callers already hold this row FOR UPDATE; the state predicate is the
    // one-way guard for every non-locked path.
    const result = await this.client.query(
      `UPDATE job_card_change_requests
          SET state = 'CLOSED', resolution = $4, resolved_by = $5, resolved_at = $6,
              resolution_note = $7, linked_job_card_id = $8, reported_meeting_at = $9
        WHERE organization_id = $1 AND job_card_id = $2 AND id = $3 AND state = 'OPEN'`,
      [input.organizationId, input.jobCardId, input.changeRequestId, input.resolution,
        input.resolvedBy, input.resolvedAt, input.resolutionNote, input.linkedJobCardId,
        input.reportedMeetingAt ?? null],
    );
    return (result.rowCount ?? 0) === 1;
  }

  async getLatestAssignmentOffer(
    organizationId: string,
    jobCardId: string,
  ): Promise<AssignmentOfferRecord | null> {
    const result = await this.client.query<AssignmentOfferRow>(
      `SELECT ${ASSIGNMENT_OFFER_COLUMNS} ${LATEST_ASSIGNMENT_OFFER_FROM}`,
      [organizationId, jobCardId],
    );
    return result.rows[0] ? mapAssignmentOffer(result.rows[0]) : null;
  }

  async getLatestAssignmentOfferForResponse(
    organizationId: string,
    jobCardId: string,
    reservedAt: Date,
  ): Promise<AssignmentOfferResponseSnapshot | null> {
    const { rows: [offer] } = await this.client.query<AssignmentOfferRow & { acceptance_on_time: boolean }>(
      `SELECT ${ASSIGNMENT_OFFER_COLUMNS}, $3::timestamptz < acceptance_due_at AS acceptance_on_time
       ${LATEST_ASSIGNMENT_OFFER_FROM}`,
      [organizationId, jobCardId, reservedAt],
    );
    return offer ? { ...mapAssignmentOffer(offer), acceptanceOnTime: offer.acceptance_on_time } : null;
  }

  async insertAssignmentOffer(input: {
    organizationId: string;
    jobCardId: string;
    assigneeUserId: string;
    openedAt: Date;
    openedReason: JobAssignmentOfferOpenedReason;
    openedBy: string;
    assignmentHistoryId: string | null;
    acceptanceDueAt: Date;
    urgentReason: JobAssignmentOfferUrgentReason | null;
    ackCode: JobAssignmentOfferAckCode | null;
    ackText: string | null;
    closeImmediately?: {
      state?: Extract<JobAssignmentOfferState, 'WITHDRAWN' | 'ACCEPTED'>;
      closedAt: Date;
      closedBy: string;
      closeReason: JobAssignmentOfferWithdrawReasonCode | null;
    } | null;
  }): Promise<AssignmentOfferRecord> {
    // Callers hold the JobCard row lock; the partial unique index on OPEN rows
    // additionally absorbs any competing producer.
    const closed = input.closeImmediately ?? null;
    const result = await this.client.query<AssignmentOfferRow>(
      `INSERT INTO job_card_assignment_offers
          (organization_id, job_card_id, assignee_user_id, opened_at, opened_reason,
           opened_by, assignment_history_id, acceptance_due_at, urgent_reason,
           ack_code, ack_text, state, closed_at, closed_by, close_reason, close_text)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11,
         $12::varchar(10), $13, $14, $15, NULL)
       RETURNING ${ASSIGNMENT_OFFER_COLUMNS}`,
      [input.organizationId, input.jobCardId, input.assigneeUserId, input.openedAt,
        input.openedReason, input.openedBy, input.assignmentHistoryId,
        input.acceptanceDueAt, input.urgentReason, input.ackCode, input.ackText,
        closed === null ? 'OPEN' : closed.state ?? 'WITHDRAWN',
        closed?.closedAt ?? null, closed?.closedBy ?? null, closed?.closeReason ?? null],
    );
    return mapAssignmentOffer(result.rows[0]!);
  }

  async closeAssignmentOffer(input: {
    organizationId: string;
    jobCardId: string;
    offerId: string;
    expectedState: 'OPEN' | 'ACCEPTED';
    state: Exclude<JobAssignmentOfferState, 'OPEN'>;
    closedAt: Date;
    closedBy: string | null;
    closeReason: string | null;
    closeText: string | null;
    suggestedSolution?: JobAssignmentOfferSuggestedSolution | null;
    proposedScheduledAt?: Date | null;
  }): Promise<boolean> {
    // One-way close: the state predicate makes a stale view a no-op that the
    // caller reports as 409 instead of silently overwriting history.
    const result = await this.client.query(
      `UPDATE job_card_assignment_offers
          SET state = $4, closed_at = $5, closed_by = $6,
              close_reason = $7, close_text = $8,
              suggested_solution = $11, proposed_scheduled_at = $10
        WHERE organization_id = $1 AND job_card_id = $2 AND id = $3 AND state = $9`,
      [input.organizationId, input.jobCardId, input.offerId, input.state,
        input.closedAt, input.closedBy, input.closeReason, input.closeText,
        input.expectedState, input.proposedScheduledAt ?? null,
        input.suggestedSolution ?? null],
    );
    return (result.rowCount ?? 0) === 1;
  }

  async markAssignmentOfferProposalAccepted(input: {
    organizationId: string;
    jobCardId: string;
    offerId: string;
    proposalAcceptedAt: Date;
    proposalAcceptedBy: string;
  }): Promise<boolean> {
    // One-way, like every other offer fact: only an unconfirmed proposal of an
    // answered offer can be confirmed, so a stale view is a 409 for the caller
    // instead of a silent overwrite.
    const result = await this.client.query(
      `UPDATE job_card_assignment_offers
          SET proposal_accepted_at = $4, proposal_accepted_by = $5
        WHERE organization_id = $1 AND job_card_id = $2 AND id = $3
          AND state IN ('DECLINED', 'RELEASED')
          AND proposed_scheduled_at IS NOT NULL
          AND proposal_accepted_at IS NULL`,
      [input.organizationId, input.jobCardId, input.offerId,
        input.proposalAcceptedAt, input.proposalAcceptedBy],
    );
    return (result.rowCount ?? 0) === 1;
  }

  async insertAssignmentOfferNotification(input: {
    organizationId: string;
    offerId: string;
    kind: AssignmentOfferNotificationKind;
    sentAt: Date;
  }): Promise<{ created: boolean }> {
    const result = await this.client.query(
      `INSERT INTO job_card_assignment_offer_notifications
          (organization_id, offer_id, kind, sent_at)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (offer_id, kind) DO NOTHING`,
      [input.organizationId, input.offerId, input.kind, input.sentAt],
    );
    return { created: (result.rowCount ?? 0) === 1 };
  }

  async appendAccountabilityFact(input: AppendAccountabilityFactInput) {
    const result = await this.client.query<{ id: string }>(
      `INSERT INTO job_card_accountability_facts
         (organization_id, job_card_id, fact_type, seq_no, occurred_at,
          schedule_revision_no, responsible_user_id, actor_user_id, source_activity_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       RETURNING id`,
      [input.organizationId, input.jobCardId, input.factType, input.seqNo,
        input.occurredAt, input.scheduleRevisionNo, input.responsibleUserId,
        input.actorUserId, input.sourceActivityId],
    );
    return { id: result.rows[0]!.id };
  }

  async insertOverdueIncident(input: InsertOverdueIncidentInput) {
    // Callers hold the JobCard row lock (FOR UPDATE); the UNIQUE incident
    // identity additionally absorbs replays and competing request paths, so
    // the same semantic breach can never produce duplicate history.
    const inserted = await this.client.query<{ id: string }>(
      `INSERT INTO job_card_overdue_incidents
         (organization_id, job_card_id, delay_type, episode_no, schedule_revision_no,
          deadline_at, breached_at, accountable_user_id, accountable_role,
          accountable_source, source)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
       ON CONFLICT (organization_id, job_card_id, delay_type, schedule_revision_no, episode_no)
       DO NOTHING
       RETURNING id`,
      [input.organizationId, input.jobCardId, input.delayType, input.episodeNo,
        input.scheduleRevisionNo, input.deadlineAt, input.breachedAt,
        input.accountableUserId, input.accountableRole, input.accountableSource,
        input.source],
    );
    if (inserted.rows[0]) return { id: inserted.rows[0].id, created: true };
    const existing = await this.client.query<{ id: string }>(
      `SELECT id FROM job_card_overdue_incidents
        WHERE organization_id = $1 AND job_card_id = $2 AND delay_type = $3
          AND schedule_revision_no = $4 AND episode_no = $5`,
      [input.organizationId, input.jobCardId, input.delayType,
        input.scheduleRevisionNo, input.episodeNo],
    );
    return { id: existing.rows[0]!.id, created: false };
  }

  async recoverOverdueIncidentEpisode(input: {
    organizationId: string;
    jobCardId: string;
    delayType: OverdueIncidentDelayType;
    episodeNo: number;
    recoveredAt: Date;
    recoveryActorUserId: string;
  }) {
    // OVR-5 (§6): recovery closes only obligations that are still open. An
    // ended row is evidence that stays ended; recovering it would also violate
    // the recovery/ending exclusivity CHECK and fail the lifecycle transaction.
    await this.client.query(
      `UPDATE job_card_overdue_incidents
          SET recovered_at = $5, recovery_actor_user_id = $6
        WHERE organization_id = $1 AND job_card_id = $2 AND delay_type = $3
          AND episode_no = $4 AND recovered_at IS NULL AND ended_at IS NULL`,
      [input.organizationId, input.jobCardId, input.delayType, input.episodeNo,
        input.recoveredAt, input.recoveryActorUserId],
    );
  }

  async listOpenDeadlineIncidents(input: {
    organizationId: string;
    jobCardId: string;
  }): Promise<readonly OpenDeadlineIncident[]> {
    // Callers hold the JobCard row lock. Ended and recovered rows are closed
    // obligations and never take part in an extension decision (§6).
    const result = await this.client.query<{
      id: string; delay_type: OpenDeadlineIncident['delayType'];
      episode_no: number; deadline_at: Date; breached_at: Date;
    }>(
      `SELECT id, delay_type, episode_no, deadline_at, breached_at
         FROM job_card_overdue_incidents
        WHERE organization_id = $1 AND job_card_id = $2
          AND delay_type IN ('LATE_START', 'LATE_SUBMISSION')
          AND recovered_at IS NULL AND ended_at IS NULL
        ORDER BY delay_type ASC, episode_no ASC, breached_at ASC, id ASC`,
      [input.organizationId, input.jobCardId],
    );
    return result.rows.map((row) => ({
      id: row.id,
      delayType: row.delay_type,
      episodeNo: Number(row.episode_no),
      deadlineAt: row.deadline_at,
      breachedAt: row.breached_at,
    }));
  }

  async endOverdueIncidentEpisode(
    input: EndOverdueIncidentEpisodeInput,
  ): Promise<readonly EndedOverdueIncident[]> {
    // OVR-5b §4.6: ending is separate from recovery, one-way, and never
    // rewrites evidence (deadline_at, breached_at, accountability, revision,
    // source stay untouched). The WHERE is the same "open" predicate the
    // readers use, so an already recovered or ended row is never re-closed.
    const result = await this.client.query<{
      id: string; deadline_at: Date; breached_at: Date;
    }>(
      `UPDATE job_card_overdue_incidents
          SET ended_at = $5,
              ended_by_user_id = $6,
              end_reason = $7,
              end_note = $8,
              ended_by_schedule_revision_no = $9
        WHERE organization_id = $1 AND job_card_id = $2 AND delay_type = $3
          AND episode_no = $4 AND recovered_at IS NULL AND ended_at IS NULL
        RETURNING id, deadline_at, breached_at`,
      [input.organizationId, input.jobCardId, input.delayType, input.episodeNo,
        input.endedAt, input.endedByUserId, input.endReason, input.endNote,
        input.endedByScheduleRevisionNo],
    );
    return result.rows.map((row) => ({
      id: row.id,
      deadlineAt: row.deadline_at,
      breachedAt: row.breached_at,
    }));
  }

  async invalidateOpenOverdueIncidents(input: {
    organizationId: string;
    jobCardId: string;
    endedAt: Date;
    endedByUserId: string;
  }): Promise<number> {
    // Callers hold the JobCard row lock. One statement ends every open delay
    // type, episode and revision of the card; the recovery pair stays NULL and
    // a previous ending or recovery is never rewritten.
    const result = await this.client.query<{ id: string }>(
      `UPDATE job_card_overdue_incidents
          SET ended_at = $3,
              ended_by_user_id = $4,
              end_reason = 'CARD_INVALIDATED',
              end_note = NULL,
              ended_by_schedule_revision_no = NULL
        WHERE organization_id = $1 AND job_card_id = $2
          AND recovered_at IS NULL AND ended_at IS NULL
        RETURNING id`,
      [input.organizationId, input.jobCardId, input.endedAt, input.endedByUserId],
    );
    return result.rowCount ?? 0;
  }

  async hasOpenDeadlineOverdueIncident(input: {
    organizationId: string;
    jobCardId: string;
  }): Promise<boolean> {
    // OVR-5b §5.3 / §6: the same predicate the DTO flag and the Staff deadline
    // rule expose; APPROVAL_WAIT is deliberately not a deadline incident.
    const result = await this.client.query<{ present: boolean }>(
      `SELECT EXISTS (
         SELECT 1
           FROM job_card_overdue_incidents
          WHERE organization_id = $1 AND job_card_id = $2
            AND delay_type IN ('LATE_START', 'LATE_SUBMISSION')
            AND recovered_at IS NULL AND ended_at IS NULL
       ) AS present`,
      [input.organizationId, input.jobCardId],
    );
    return result.rows[0]?.present === true;
  }

  async getLatestSubmittedFact(organizationId: string, jobCardId: string) {
    const result = await this.client.query<{
      seq_no: number; occurred_at: Date; schedule_revision_no: number;
    }>(
      `SELECT seq_no, occurred_at, schedule_revision_no
         FROM job_card_accountability_facts
        WHERE organization_id = $1 AND job_card_id = $2 AND fact_type = 'SUBMITTED'
        ORDER BY seq_no DESC
        LIMIT 1`,
      [organizationId, jobCardId],
    );
    return mapSubmittedFact(result.rows[0] ?? null);
  }

  async insertSubmissionEpisodeActivation(input: {
    organizationId: string;
    jobCardId: string;
    episodeNo: number;
    activatedAt: Date;
    activatedByCommand: 'REQUEST_REVISION' | 'WITHDRAW_FROM_APPROVAL';
    correctionDueAt?: Date | null;
  }) {
    // Callers hold the JobCard row lock (FOR UPDATE); the UNIQUE identity
    // additionally absorbs replays, so the same arming can never duplicate.
    const inserted = await this.client.query<{ id: string }>(
      `INSERT INTO job_card_submission_episode_activations
         (organization_id, job_card_id, episode_no, activated_at, activated_by_command,
          correction_due_at)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (organization_id, job_card_id, episode_no) DO NOTHING
       RETURNING id`,
      [input.organizationId, input.jobCardId, input.episodeNo,
        input.activatedAt, input.activatedByCommand, input.correctionDueAt ?? null],
    );
    if (inserted.rows[0]) return { id: inserted.rows[0].id, created: true };
    const existing = await this.client.query<{ id: string }>(
      `SELECT id FROM job_card_submission_episode_activations
        WHERE organization_id = $1 AND job_card_id = $2 AND episode_no = $3`,
      [input.organizationId, input.jobCardId, input.episodeNo],
    );
    return { id: existing.rows[0]!.id, created: false };
  }

  async getSubmissionEpisodeActivation(
    organizationId: string,
    jobCardId: string,
    episodeNo: number,
  ) {
    const result = await this.client.query<{
      episode_no: number; activated_at: Date; activated_by_command: string;
      correction_due_at: Date | null;
    }>(
      `SELECT episode_no, activated_at, activated_by_command, correction_due_at
         FROM job_card_submission_episode_activations
        WHERE organization_id = $1 AND job_card_id = $2 AND episode_no = $3`,
      [organizationId, jobCardId, episodeNo],
    );
    const row = result.rows[0];
    if (!row) return null;
    return {
      episodeNo: Number(row.episode_no),
      activatedAt: row.activated_at,
      activatedByCommand: row.activated_by_command,
      correctionDueAt: row.correction_due_at,
    };
  }

  async getAssigneeAtInstant(organizationId: string, jobCardId: string, instant: Date) {
    // Immutable assignment history is the only source of historical
    // accountability. The current assignee is never consulted: whoever owns
    // the job when the incident is read (or recovered) must not leak into
    // who was accountable at the breach instant.
    const result = await this.client.query<{ to_user_id: string | null }>(
      `SELECT ${assigneeAtInstantSql({
        organizationId: '$1',
        jobCardId: '$2',
        instant: '$3',
      })} AS to_user_id`,
      [organizationId, jobCardId, instant],
    );
    return result.rows[0]?.to_user_id ?? null;
  }

  async listLiveLifecycleIntents(
    organizationId: string,
    jobCardId: string,
    input: { reservedBefore: Date; atTime: Date },
  ): Promise<readonly LiveLifecycleIntent[]> {
    // Callers already hold the JobCard row lock. The identity contract is
    // 049's: business time is `reserved_at` (sampled under the lock) and the
    // reservation is live while `expires_at` has not been reached, because
    // finalize can never commit once the budget expired.
    const result = await this.client.query<{
      id: string; command: LifecycleCommand; reserved_at: Date;
    }>(
      `SELECT id, command, reserved_at
         FROM job_card_lifecycle_intents
        WHERE organization_id = $1 AND job_card_id = $2
          AND state = 'PENDING'
          AND reserved_at < $3
          AND expires_at > $4
        ORDER BY reserved_at ASC, id ASC`,
      [organizationId, jobCardId, input.reservedBefore, input.atTime],
    );
    return result.rows.map((row) => ({
      intentId: row.id,
      command: row.command,
      reservedAt: row.reserved_at,
    }));
  }

  async listOpenLateSubmissionIncidents(
    organizationId: string,
    jobCardId: string,
  ): Promise<readonly PersistedOverdueIncident[]> {
    // Callers hold the JobCard row lock. Open LATE_SUBMISSION rows of every
    // revision share one episode; earliest breach first so the first row is
    // the canonical operational signal. OVR-5 (§6): an ended row is closed.
    const result = await this.client.query<{
      id: string; organization_id: string; job_card_id: string;
      delay_type: OverdueIncidentDelayType; episode_no: number; schedule_revision_no: number;
      deadline_at: Date; breached_at: Date;
      accountable_user_id: string | null; accountable_user_name: string | null;
      accountable_role: OverdueAccountableRole; accountable_source: OverdueAccountableSource;
      source: OverdueIncidentSource; recorded_at: Date;
      recovered_at: Date | null; recovery_actor_user_id: string | null;
      recovery_actor_user_name: string | null;
      ended_at: Date | null; ended_by_user_id: string | null;
      ended_by_user_name: string | null; end_reason: OverdueIncidentEndReason | null;
      end_note: string | null; ended_by_schedule_revision_no: number | null;
    }>(
      `SELECT ${OVERDUE_INCIDENT_COLUMNS}
         FROM job_card_overdue_incidents i
         LEFT JOIN users au
           ON au.organization_id = i.organization_id AND au.id = i.accountable_user_id
         LEFT JOIN users ru
           ON ru.organization_id = i.organization_id AND ru.id = i.recovery_actor_user_id
         LEFT JOIN users eu
           ON eu.organization_id = i.organization_id AND eu.id = i.ended_by_user_id
        WHERE i.organization_id = $1 AND i.job_card_id = $2
          AND i.delay_type = 'LATE_SUBMISSION'
          AND i.recovered_at IS NULL AND i.ended_at IS NULL
        ORDER BY i.breached_at ASC, i.id ASC`,
      [organizationId, jobCardId],
    );
    return result.rows.map(mapPersistedOverdueIncident);
  }

  async insertOverdueNotificationDelivery(
    input: InsertOverdueNotificationDeliveryInput,
  ): Promise<{ id: string; created: boolean }> {
    // Callers hold the JobCard row lock (FOR UPDATE); the UNIQUE incident
    // identity additionally absorbs replays and concurrent workers. OVR-5
    // (§4.9) keys delivery state on the canonical open incident so a later
    // breach of the same episode can start its own reminder cycle.
    const inserted = await this.client.query<{ id: string }>(
      `INSERT INTO job_card_overdue_notification_deliveries
         (organization_id, job_card_id, delay_type, episode_no, kind,
          incident_id, sent_at, recipient_user_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       ON CONFLICT (organization_id, incident_id, kind)
       DO NOTHING
       RETURNING id`,
      [input.organizationId, input.jobCardId, input.delayType, input.episodeNo,
        input.kind, input.incidentId, input.sentAt, input.recipientUserId],
    );
    if (inserted.rows[0]) return { id: inserted.rows[0].id, created: true };
    const existing = await this.client.query<{ id: string }>(
      `SELECT id FROM job_card_overdue_notification_deliveries
        WHERE organization_id = $1 AND incident_id = $2 AND kind = $3`,
      [input.organizationId, input.incidentId, input.kind],
    );
    return { id: existing.rows[0]!.id, created: false };
  }

  /**
   * OVR-6 §7.6/§7.7: anchor one lateness alert. The row is written FIRST in
   * the candidate's transaction, so only the identity winner proceeds to
   * activity / realtime / notifications; a loser reports created=false and
   * writes nothing. The identity contains nullable columns, so the loser's
   * follow-up read compares with `IS NOT DISTINCT FROM` (the constraint is
   * `NULLS NOT DISTINCT`).
   */
  async insertLatenessAlertDelivery(
    input: InsertLatenessAlertDeliveryInput,
  ): Promise<{ id: string; created: boolean }> {
    const inserted = await this.client.query<{ id: string }>(
      `INSERT INTO job_card_lateness_alert_deliveries
         (organization_id, job_card_id, kind, planned_start_at,
          recipient_user_id, incident_id, sent_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT ON CONSTRAINT job_card_lateness_alert_deliveries_identity_key
       DO NOTHING
       RETURNING id`,
      [input.organizationId, input.jobCardId, input.kind, input.plannedStartAt,
        input.recipientUserId, input.incidentId, input.sentAt],
    );
    if (inserted.rows[0]) return { id: inserted.rows[0].id, created: true };
    const existing = await this.client.query<{ id: string }>(
      `SELECT id FROM job_card_lateness_alert_deliveries
        WHERE organization_id = $1 AND job_card_id = $2 AND kind = $3
          AND planned_start_at IS NOT DISTINCT FROM $4::timestamptz
          AND recipient_user_id IS NOT DISTINCT FROM $5::uuid
          AND incident_id IS NOT DISTINCT FROM $6::uuid`,
      [input.organizationId, input.jobCardId, input.kind, input.plannedStartAt,
        input.recipientUserId, input.incidentId],
    );
    // The identity constraint guarantees the row exists; a missing one is a
    // programming error, never a silent double send.
    return { id: existing.rows[0]!.id, created: false };
  }

  async getLatenessAlertJobSnapshot(
    organizationId: string,
    jobCardId: string,
  ): Promise<LatenessAlertJobSnapshot | null> {
    const result = await this.client.query<{
      status: JobCardStatus; type: JobCardType; assigned_to: string;
      scheduled_at: Date | null; started_at: Date | null;
    }>(
      `SELECT status, type, assigned_to, scheduled_at, started_at
         FROM job_cards
        WHERE organization_id = $1 AND id = $2`,
      [organizationId, jobCardId],
    );
    const row = result.rows[0];
    if (!row) return null;
    return {
      status: row.status,
      type: row.type,
      assignedTo: row.assigned_to,
      scheduledAt: row.scheduled_at,
      startedAt: row.started_at,
    };
  }

  async getOpenApprovalWaitIncident(
    organizationId: string,
    jobCardId: string,
  ): Promise<PersistedOverdueIncident | null> {
    // Callers hold the JobCard row lock. An ended obligation (OVR-5) and a
    // recovered one are both closed; only a truly open APPROVAL_WAIT row can
    // still owe the management alert.
    const result = await this.client.query<OverdueIncidentRow>(
      `SELECT ${OVERDUE_INCIDENT_COLUMNS}
         FROM job_card_overdue_incidents i
         LEFT JOIN users au
           ON au.organization_id = i.organization_id AND au.id = i.accountable_user_id
         LEFT JOIN users ru
           ON ru.organization_id = i.organization_id AND ru.id = i.recovery_actor_user_id
         LEFT JOIN users eu
           ON eu.organization_id = i.organization_id AND eu.id = i.ended_by_user_id
        WHERE i.organization_id = $1 AND i.job_card_id = $2
          AND i.delay_type = 'APPROVAL_WAIT'
          AND i.recovered_at IS NULL AND i.ended_at IS NULL
        ORDER BY i.breached_at ASC, i.id ASC
        LIMIT 1`,
      [organizationId, jobCardId],
    );
    return result.rows[0] ? mapPersistedOverdueIncident(result.rows[0]) : null;
  }

  async matchesUnacceptedPastStart(input: {
    organizationId: string;
    jobCardId: string;
    requestTime: Date;
  }): Promise<boolean> {
    // The SAME shared predicate the management list endpoint uses, evaluated
    // against the caller's read-time clock while the JobCard row is locked.
    const predicate = unacceptedPastStartSql({
      organizationId: '$1',
      requestTime: '$2::timestamptz',
      job: 'j',
      latest: 'latest',
    });
    const result = await this.client.query<{ present: boolean }>(
      `SELECT EXISTS (
         SELECT 1
           FROM job_cards j
           LEFT JOIN ${latestAssignmentOfferLateralSql({ job: 'j', latest: 'latest' })} ON TRUE
          WHERE j.organization_id = $1 AND j.id = $3
            AND ${predicate}
       ) AS present`,
      [input.organizationId, input.requestTime, input.jobCardId],
    );
    return result.rows[0]?.present === true;
  }

  async getRecoverySnapshot(input: {
    organizationId: string;
    jobCardId: string;
    requestTime: Date;
  }): Promise<RecoverySnapshot> {
    // RESCUE-005/C2 §2: one read, under the caller's JobCard lock, evaluated
    // with the caller's own clock. The three queue facts reuse the exact
    // predicates the management list renders, so write-time membership can
    // never drift from what a manager saw. `predecessorRecovery` is only
    // offered while the latest offer is still answerable, and only when its
    // own OPENED activity passes the same full v1 validation the read side
    // applies (`validRecoveryEvidenceSql`).
    const ownership = {
      organizationId: '$1',
      requestTime: '$3::timestamptz',
      job: 'rce_job',
      latest: 'rce_latest',
    };
    const predecessor = `rce_latest.state = 'OPEN'
          AND rce_latest.urgent_reason IS NULL
          AND rce_latest.acceptance_due_at > $3::timestamptz
          AND ${validRecoveryEvidenceSql({ offer: 'rce_latest' })}`;
    const result = await this.client.query<{
      job_version: number;
      previous_scheduled_at: Date | null;
      offer_id: string | null;
      offer_state: JobAssignmentOfferState | null;
      offer_close_reason: string | null;
      offer_urgent_reason: JobAssignmentOfferUrgentReason | null;
      offer_acceptance_due_at: Date | null;
      // 11 §2: both are computed by the snapshot SQL with the same
      // microsecond `$3::timestamptz` comparison the queue predicate uses.
      offer_source_state: RecoveryOfferSourceState | null;
      offer_answerable: boolean;
      offer_case: boolean;
      past_start_case: boolean;
      open_request_id: string | null;
      predecessor_recovery: unknown;
    }>(
      `WITH rce_job AS (
         SELECT j.id, j.organization_id, j.status, j.type, j.assigned_to,
                j.version, j.scheduled_at
           FROM job_cards j
          WHERE j.organization_id = $1::uuid AND j.id = $2::uuid
       )
       SELECT rce_job.version AS job_version,
              rce_job.scheduled_at AS previous_scheduled_at,
              rce_latest.id AS offer_id,
              rce_latest.state AS offer_state,
              rce_latest.close_reason AS offer_close_reason,
              rce_latest.urgent_reason AS offer_urgent_reason,
              rce_latest.acceptance_due_at AS offer_acceptance_due_at,
              CASE
                WHEN rce_latest.id IS NULL THEN NULL
                WHEN rce_latest.state = 'OPEN' THEN
                  CASE
                    WHEN rce_latest.acceptance_due_at <= $3::timestamptz THEN 'EXPIRED'
                    WHEN rce_latest.urgent_reason IS NOT NULL THEN 'OPEN_URGENT'
                  END
                WHEN rce_latest.state IN ('DECLINED', 'RELEASED', 'EXPIRED')
                  THEN rce_latest.state
                WHEN rce_latest.state = 'WITHDRAWN'
                  AND rce_latest.close_reason = 'PLANNED_WINDOW_PASSED'
                  THEN 'WITHDRAWN_PLANNED_WINDOW_PASSED'
              END AS offer_source_state,
              COALESCE(
                rce_latest.state = 'OPEN'
                AND rce_latest.acceptance_due_at > $3::timestamptz,
                FALSE
              ) AS offer_answerable,
              COALESCE(${assignmentOfferNeedsActionSql(ownership)}, FALSE) AS offer_case,
              COALESCE(${unacceptedPastStartSql(ownership)}, FALSE) AS past_start_case,
              rce_open_request.id AS open_request_id,
              CASE WHEN ${predecessor} THEN (
                SELECT rce_opened.metadata -> 'recovery'
                  FROM job_card_activity_logs rce_opened
                 WHERE rce_opened.organization_id = rce_job.organization_id
                   AND rce_opened.job_card_id = rce_job.id
                   AND rce_opened.event_type = 'JOB_ASSIGNMENT_OFFER_OPENED'
                   AND jsonb_typeof(rce_opened.metadata) = 'object'
                   AND lower(rce_opened.metadata ->> 'offerId') = rce_latest.id::text
              ) END AS predecessor_recovery
         FROM rce_job
         LEFT JOIN ${latestAssignmentOfferLateralSql({
           job: 'rce_job',
           latest: 'rce_latest',
           columns: `o.id, o.organization_id, o.job_card_id, o.state, o.close_reason,
             o.urgent_reason, o.acceptance_due_at, o.opened_at, o.opened_by, o.opened_reason`,
         })} ON TRUE
         LEFT JOIN LATERAL (
           SELECT cr.id
             FROM job_card_change_requests cr
            WHERE cr.organization_id = rce_job.organization_id
              AND cr.job_card_id = rce_job.id
              AND ${openChangeRequestStateSql('cr')}
            LIMIT 1
         ) rce_open_request ON TRUE`,
      [input.organizationId, input.jobCardId, input.requestTime],
    );
    const row = result.rows[0];
    if (!row) throw new AppError('JOB_CARD_NOT_FOUND', 404, 'JobCard bulunamadı.');
    return {
      requestTime: input.requestTime,
      latestOffer: row.offer_id === null
        || row.offer_state === null || row.offer_acceptance_due_at === null
        ? null
        : {
          id: row.offer_id,
          state: row.offer_state,
          closeReason: row.offer_close_reason === 'OUTCOME_REVIEW' ? null : row.offer_close_reason,
          urgentReason: row.offer_urgent_reason,
          acceptanceDueAt: row.offer_acceptance_due_at,
          sourceState: row.offer_source_state,
          answerable: row.offer_answerable === true,
        },
      offerCase: row.offer_case === true,
      pastStartCase: row.past_start_case === true,
      jobVersion: Number(row.job_version),
      previousScheduledAt: row.previous_scheduled_at === null
        ? null
        : row.previous_scheduled_at.toISOString(),
      openRequestId: row.open_request_id,
      predecessorRecovery: parseRecoveryEvidence(row.predecessor_recovery),
    };
  }

  async getOverdueNotificationDelivery(input: {
    organizationId: string;
    incidentId: string;
    kind: OverdueReminderKind;
  }): Promise<OverdueNotificationDelivery | null> {
    const result = await this.client.query<{
      id: string; organization_id: string; job_card_id: string;
      delay_type: OverdueIncidentDelayType; episode_no: number;
      kind: OverdueReminderKind; incident_id: string;
      sent_at: Date; recipient_user_id: string | null;
    }>(
      `SELECT id, organization_id, job_card_id, delay_type, episode_no, kind,
              incident_id, sent_at, recipient_user_id
         FROM job_card_overdue_notification_deliveries
        WHERE organization_id = $1 AND incident_id = $2 AND kind = $3`,
      [input.organizationId, input.incidentId, input.kind],
    );
    const row = result.rows[0];
    if (!row) return null;
    return {
      id: row.id,
      organizationId: row.organization_id,
      jobCardId: row.job_card_id,
      delayType: row.delay_type,
      episodeNo: Number(row.episode_no),
      kind: row.kind,
      incidentId: row.incident_id,
      sentAt: row.sent_at,
      recipientUserId: row.recipient_user_id,
    };
  }

  async hasOpenIncidentDeliveryForEpisode(input: {
    organizationId: string;
    jobCardId: string;
    delayType: OverdueIncidentDelayType;
    episodeNo: number;
    kind: OverdueReminderKind;
  }): Promise<boolean> {
    // OVR-5 (§4.9): a delivery of a kind is due for an episode only when no
    // delivery of that kind references an incident of the same (job, delay
    // type, episode) that is still open. A shift of the canonical row alone
    // can therefore never start a second reminder cycle.
    const result = await this.client.query<{ present: boolean }>(
      `SELECT EXISTS (
         SELECT 1
           FROM job_card_overdue_notification_deliveries d
           JOIN job_card_overdue_incidents di
             ON di.organization_id = d.organization_id
            AND di.id = d.incident_id
          WHERE d.organization_id = $1 AND d.job_card_id = $2
            AND d.delay_type = $3 AND d.episode_no = $4 AND d.kind = $5
            AND di.recovered_at IS NULL AND di.ended_at IS NULL
       ) AS present`,
      [input.organizationId, input.jobCardId, input.delayType,
        input.episodeNo, input.kind],
    );
    return result.rows[0]?.present === true;
  }

  async insertSubmissionReminder(
    input: InsertSubmissionReminderInput,
  ): Promise<{ id: string; created: boolean }> {
    // Callers hold the JobCard row lock (FOR UPDATE); the UNIQUE manager
    // action identity additionally absorbs double-click replays, so the same
    // client action can never duplicate facts, activities or notifications.
    const inserted = await this.client.query<{ id: string }>(
      `INSERT INTO job_card_submission_reminders
         (organization_id, job_card_id, incident_id, episode_no,
          schedule_revision_no, manager_user_id, target_staff_user_id,
          sent_at, client_action_id, operation_key)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       ON CONFLICT (organization_id, manager_user_id, client_action_id, operation_key)
       DO NOTHING
       RETURNING id`,
      [input.organizationId, input.jobCardId, input.incidentId, input.episodeNo,
        input.scheduleRevisionNo, input.managerUserId, input.targetStaffUserId,
        input.sentAt, input.clientActionId, input.operationKey],
    );
    if (inserted.rows[0]) return { id: inserted.rows[0].id, created: true };
    const existing = await this.client.query<{ id: string }>(
      `SELECT id FROM job_card_submission_reminders
        WHERE organization_id = $1 AND manager_user_id = $2
          AND client_action_id = $3 AND operation_key = $4`,
      [input.organizationId, input.managerUserId,
        input.clientActionId, input.operationKey],
    );
    return { id: existing.rows[0]!.id, created: false };
  }

  async listSubmissionRemindersForIncident(
    organizationId: string,
    jobCardId: string,
    incidentId: string,
  ): Promise<readonly SubmissionReminderRecord[]> {
    const result = await this.client.query<{
      id: string; organization_id: string; job_card_id: string;
      incident_id: string; episode_no: number; schedule_revision_no: number;
      manager_user_id: string; target_staff_user_id: string;
      sent_at: Date; client_action_id: string; operation_key: string;
    }>(
      `SELECT id, organization_id, job_card_id, incident_id, episode_no,
              schedule_revision_no, manager_user_id, target_staff_user_id,
              sent_at, client_action_id, operation_key
         FROM job_card_submission_reminders
        WHERE organization_id = $1 AND job_card_id = $2 AND incident_id = $3
        ORDER BY sent_at DESC, id DESC`,
      [organizationId, jobCardId, incidentId],
    );
    return result.rows.map((row) => ({
      id: row.id,
      organizationId: row.organization_id,
      jobCardId: row.job_card_id,
      incidentId: row.incident_id,
      episodeNo: Number(row.episode_no),
      scheduleRevisionNo: Number(row.schedule_revision_no),
      managerUserId: row.manager_user_id,
      targetStaffUserId: row.target_staff_user_id,
      sentAt: row.sent_at,
      clientActionId: row.client_action_id,
      operationKey: row.operation_key,
    }));
  }

  async listSubmissionReminderStats(
    organizationId: string,
    jobCardId: string,
  ): Promise<readonly SubmissionReminderIncidentStats[]> {
    const result = await this.client.query<{
      incident_id: string; episode_no: number; count: string; latest_sent_at: Date;
    }>(
      // NEW-1: group by incident, not episode. OVR-5 lets one episode carry a
      // second incident after an ending, and a previous cycle's reminders must
      // never be inherited by the later obligation.
      `SELECT incident_id, episode_no, COUNT(*)::text AS count, MAX(sent_at) AS latest_sent_at
         FROM job_card_submission_reminders
        WHERE organization_id = $1 AND job_card_id = $2
        GROUP BY incident_id, episode_no`,
      [organizationId, jobCardId],
    );
    return result.rows.map((row) => ({
      incidentId: row.incident_id,
      episodeNo: Number(row.episode_no),
      count: Number(row.count),
      latestSentAt: row.latest_sent_at,
    }));
  }

  async createMeetingDetails(input: { organizationId: string; jobCardId: string }) {
    await this.client.query(
      `INSERT INTO job_card_meeting_details (organization_id, job_card_id)
       VALUES ($1, $2)`,
      [input.organizationId, input.jobCardId],
    );
  }

  async getSubmissionMeetingDetails(organizationId: string, jobCardId: string) {
    const result = await this.client.query<SubmissionMeetingRow>(
      submissionMeetingSql + ' FOR UPDATE', [organizationId, jobCardId],
    );
    return mapSubmissionMeeting(result.rows[0]);
  }

  async invalidateMeetingEffect(organizationId: string, jobCardId: string) {
    await this.client.query(`UPDATE job_card_meeting_details SET confirmed_effect_version=NULL,
      confirmed_effect_policy_version=NULL, confirmed_effect_signature=NULL,
      outcome=NULL, unsuccessful_reason_code=NULL, updated_at=NOW()
      WHERE organization_id=$1 AND job_card_id=$2 AND detail_format=1`, [organizationId, jobCardId]);
  }

  async updateMeetingDetails(input: MeetingDetailsRecord) {
    const declaration = input.declaration;
    const extra: unknown[] = [];
    let assignments = '';
    if (declaration) {
      const { draft, confirmation } = declaration;
      assignments = `detail_format=1, occurrence=$9, typed_outcome=$10, not_held_reason=$11,
        other_explanation=$12, follow_up_intent=$13, requested_channel=$14, end_request_reason=$15,
        preferred_at=$16, customer_confirmed_at=$17,
        declaration_actor_id=COALESCE(declaration_actor_id,$18),
        declaration_customer_id=COALESCE(declaration_customer_id,$19),
        declaration_contact_id=CASE WHEN detail_format IS NULL THEN $20::uuid ELSE declaration_contact_id END,
        declaration_engagement_kind=COALESCE(declaration_engagement_kind,$21),
        declaration_at=COALESCE(declaration_at,NOW()),
        confirmed_effect_version=$22, confirmed_effect_policy_version=$23, confirmed_effect_signature=$24,`;
      extra.push(draft.occurrence, draft.typedOutcome, draft.notHeldReason, draft.otherExplanation,
        draft.followUpIntent, draft.requestedChannel, draft.endRequestReason, draft.preferredAt,
        draft.customerConfirmedAt, declaration.actorId, declaration.customerId, declaration.contactId,
        declaration.engagementKind, confirmation?.version ?? null, confirmation?.policyVersion ?? null,
        confirmation?.signature ?? null);
    }
    await this.client.query(
      `UPDATE job_card_meeting_details
          SET ${assignments} meeting_at = $3, outcome = $4, unsuccessful_reason_code = $5,
              meeting_summary = $6, next_follow_up_at = $7, met_contact_id = $8,
              updated_at = NOW()
        WHERE organization_id = $1 AND job_card_id = $2`,
      [input.organizationId, input.jobCardId, input.meetingAt, input.outcome,
        input.unsuccessfulReason ?? null, input.meetingSummary, input.nextFollowUpAt,
        input.metContactId ?? null, ...extra],
    );
  }

  async updateFieldsWithVersion(input: UpdateJobCardInput) {
    const columns: Record<string, string> = {
      title: 'title', description: 'description', customerId: 'customer_id', contactId: 'contact_id',
      assignedTo: 'assigned_to', priority: 'priority', dueDate: 'due_date',
      scheduledAt: 'scheduled_at', scheduledEndsAt: 'scheduled_ends_at',
      status: 'status', engagementKind: 'engagement_kind',
    };
    const values: unknown[] = [input.organizationId, input.jobCardId, input.expectedVersion];
    const assignments: string[] = [];
    for (const [key, value] of Object.entries(input.fields)) {
      if (key === 'clearAcceptance') continue;
      const column = columns[key];
      if (!column) continue;
      values.push(value);
      assignments.push(`${column} = $${values.length}`);
    }
    if (input.fields.clearAcceptance) {
      assignments.push('accepted_at = NULL', 'accepted_by = NULL');
    }
    if (assignments.length === 0) return null;
    // PATCH already locked and version-checked this card. An open review
    // pins that version, even for a schedule change from an older tab.
    await assertNoOpenOutcome(this.client, input.organizationId, input.jobCardId);
    const result = await this.client.query<JobCardRow>(
      `UPDATE job_cards SET ${assignments.join(', ')}, version = version + 1, updated_at = NOW()
       WHERE organization_id = $1 AND id = $2 AND version = $3
       RETURNING ${JOB_CARD_BASE_COLUMNS}`, values,
    ).catch((error: unknown) => {
      if (error instanceof Error && 'code' in error && error.code === '23514'
        && 'constraint' in error && error.constraint === 'independent_routine_identity') {
        throw new AppError('VALIDATION_ERROR', 400, 'Bağımsız rutinin müşterisi veya görüşme türü değiştirilemez.');
      }
      throw error;
    });
    return result.rows[0] ? mapJobCard(result.rows[0]) : null;
  }

  async assertCalendarAvailability(input: CalendarAvailabilityInput) {
    if (!input.startsAt || !input.endsAt) return;
    const conflicts = await findStaffOccupancyConflicts(this.client, {
      organizationId: input.organizationId,
      assignedUserId: input.assignedUserId,
      startsAt: input.startsAt,
      endsAt: input.endsAt,
      excludeJobCardId: input.jobCardId,
      includeCalendarEvents: input.includeCalendarEvents,
    });
    if (conflicts.length === 0) return;
    throw new AppError(
      'CALENDAR_CONFLICT',
      409,
      'Seçilen personelin bu zaman aralığında başka bir planı bulunuyor.',
      {
        conflicts: conflicts.map((row) => ({
          source: row.source,
          id: row.id,
          title: row.title,
          startsAt: row.startsAt.toISOString(),
          endsAt: row.endsAt.toISOString(),
          assignedUser: {
            id: input.assignedUserId,
            name: row.assignedUserName,
          },
          relatedJobPath: row.relatedJobPath,
        })),
      },
    );
  }

  async synchronizeCalendarReminder(input: JobReminderSync) {
    await this.client.query(
      `UPDATE calendar_reminders
       SET state = 'CANCELLED', cancelled_at = $3, lease_token = NULL,
         lease_until = NULL, updated_at = $3
       WHERE organization_id = $1 AND job_card_id = $2
         AND state IN ('PENDING', 'CLAIMED')`,
      [input.organizationId, input.jobCardId, input.now],
    );
    // Projection may have already committed. Fence its outstanding pushes
    // in this transaction: the final provider guard locks the delivery and
    // rechecks CLAIMED + lease_token. A send that won first stays DELIVERED.
    // Keep the projected reminder and in-app event as historical evidence.
    await this.client.query(
      `UPDATE web_push_deliveries d
          SET state = 'ABANDONED', abandoned_at = $3, updated_at = $3,
              lease_token = NULL, lease_until = NULL, last_error_code = $4
         FROM in_app_notifications n
        WHERE n.organization_id = $1 AND n.entity_type = 'job-card'
          AND n.entity_id = $2 AND n.kind = 'calendar.reminder'
          AND d.organization_id = n.organization_id AND d.notification_id = n.id
          AND d.state IN ('PENDING', 'CLAIMED')`,
      [input.organizationId, input.jobCardId, input.now, input.pushCancellationReason ?? 'REMINDER_CANCELLED'],
    );
    if (!input.active || !input.startsAt || Date.parse(input.startsAt) <= input.now.valueOf()) {
      return;
    }
    const remindAt = new Date(Math.max(
      input.now.valueOf(),
      Date.parse(input.startsAt) - input.reminderLeadMinutes * 60_000,
    ));
    await this.client.query(
      `INSERT INTO calendar_reminders
        (organization_id, job_card_id, recipient_user_id, remind_at,
         next_attempt_at, dedupe_key)
       VALUES ($1,$2,$3,$4,$4,$5)
       ON CONFLICT (dedupe_key) DO NOTHING`,
      [
        input.organizationId,
        input.jobCardId,
        input.assignedUserId,
        remindAt,
        `JOB:${input.jobCardId}:${input.assignedUserId}:${input.startsAt}:v${input.version}:lead${input.reminderLeadMinutes}`,
      ],
    );
  }

  async getProduct(organizationId: string, productId: string) {
    const result = await this.client.query<{
      id: string; organization_id: string; name: string; sku: string | null;
      model: string | null; unit: string | null; is_active: boolean;
    }>(
      `SELECT id, organization_id, name, sku, model, unit, is_active
       FROM products
       WHERE organization_id = $1 AND id = $2 FOR SHARE`, [organizationId, productId]);
    const row = result.rows[0];
    return row ? { id: row.id, organizationId: row.organization_id, name: row.name, sku: row.sku,
      model: row.model, unit: row.unit, isActive: row.is_active } : null;
  }

  async listSaleDeliveryAttemptIds(organizationId: string, saleId: string) {
    const result = await this.client.query<{ id: string }>(
      `SELECT id FROM job_cards
        WHERE organization_id = $1 AND delivery_source_sale_id = $2 AND type = 'PRODUCT_DELIVERY'
        ORDER BY created_at, id`,
      [organizationId, saleId]);
    return result.rows.map((row) => row.id);
  }

  async lockSaleDeliveryAttempts(
    organizationId: string,
    saleId: string,
    attemptIds: readonly string[],
  ): Promise<SaleDeliveryAttemptRecord[]> {
    if (attemptIds.length === 0) return [];
    // FOR UPDATE by id (never by created_at): the set was resolved before the
    // lock and is re-read afterwards, so a concurrent insert cannot be missed
    // silently. A writer of a sale-linked delivery holds the sale row first,
    // which is why this set is stable once the sale is locked.
    const cards = await this.client.query<{
      id: string; organization_id: string; delivery_source_sale_id: string;
      delivery_predecessor_id: string | null; status: JobCardStatus; version: number;
      assigned_to: string; scheduled_at: Date | null; cancel_reason: string | null;
      started_at: Date | null; staff_completed_at: Date | null;
      delivery_evidence: DeliveryEvidence | null;
    }>(
      `SELECT j.id, j.organization_id, j.delivery_source_sale_id, j.delivery_predecessor_id,
              j.status, j.version, j.assigned_to, j.scheduled_at, j.cancel_reason,
              j.started_at, j.staff_completed_at, j.delivery_evidence
         FROM job_cards j
        WHERE j.organization_id = $1 AND j.delivery_source_sale_id = $2
          AND j.type = 'PRODUCT_DELIVERY' AND j.id = ANY($3::uuid[])
        ORDER BY j.id
          FOR UPDATE`,
      [organizationId, saleId, attemptIds]);
    const ids = cards.rows.map((row) => row.id);
    if (ids.length === 0) return [];

    // Use a new statement after acquiring the card locks, as for item history.
    const risks = await this.client.query<{ id: string; risk: DeliveryRetryRisk }>(
      `SELECT j.id, ${retryRiskSql('j')} AS risk FROM job_cards j
       WHERE j.organization_id=$1 AND j.id=ANY($2::uuid[])`, [organizationId, ids]);
    const riskById = new Map(risks.rows.map(row => [row.id, row.risk]));

    const items = await this.client.query<{ job_card_id: string; id: string; delivered_at: Date | null }>(
      `SELECT job_card_id, id, delivered_at FROM job_card_delivery_items
        WHERE organization_id = $1 AND job_card_id = ANY($2::uuid[])
        ORDER BY job_card_id, sort_order, created_at, id`,
      [organizationId, ids]);
    const activities = await this.client.query<{
      job_card_id: string; event_type: string; old_value: unknown;
      new_value: unknown; created_at: Date;
    }>(
      `SELECT job_card_id, event_type, old_value, new_value, created_at
         FROM job_card_activity_logs
        WHERE organization_id = $1 AND job_card_id = ANY($2::uuid[])
          AND event_type IN ('DELIVERY_ITEM_ADDED', 'DELIVERY_ITEM_UPDATED',
                             'DELIVERY_ITEM_REMOVED', 'JOB_SUBMITTED_FOR_APPROVAL')
        ORDER BY job_card_id, created_at, id`,
      [organizationId, ids]);

    const itemsByCard = new Map<string, DeliveryEvidenceHistoryItem[]>();
    for (const row of items.rows) {
      const list = itemsByCard.get(row.job_card_id) ?? [];
      list.push({ id: row.id, deliveredAt: row.delivered_at });
      itemsByCard.set(row.job_card_id, list);
    }
    const activitiesByCard = new Map<string, DeliveryEvidenceHistoryActivity[]>();
    for (const row of activities.rows) {
      const list = activitiesByCard.get(row.job_card_id) ?? [];
      list.push({
        eventType: row.event_type, createdAt: row.created_at,
        oldValue: row.old_value, newValue: row.new_value,
      });
      activitiesByCard.set(row.job_card_id, list);
    }

    return cards.rows.map((row) => ({
      id: row.id,
      organizationId: row.organization_id,
      deliverySourceSaleId: row.delivery_source_sale_id,
      deliveryPredecessorId: row.delivery_predecessor_id,
      status: row.status,
      version: Number(row.version),
      assignedTo: row.assigned_to,
      scheduledAt: row.scheduled_at,
      cancelReason: row.cancel_reason,
      startedAt: row.started_at,
      staffCompletedAt: row.staff_completed_at,
      deliveryEvidence: row.delivery_evidence,
      retryRisk: riskById.get(row.id),
      items: itemsByCard.get(row.id) ?? [],
      activities: activitiesByCard.get(row.id) ?? [],
    }));
  }

  async getDeliveryItemForUpdate(organizationId: string, jobCardId: string, itemId: string) {
    const result = await this.client.query<DeliveryRow>(
      `SELECT ${DELIVERY_COLUMNS} FROM job_card_delivery_items
       WHERE organization_id = $1 AND job_card_id = $2 AND id = $3 FOR UPDATE`,
      [organizationId, jobCardId, itemId]);
    return result.rows[0] ? mapDelivery(result.rows[0]) : null;
  }

  async createDeliveryItem(input: Omit<DeliveryItemRecord, 'id'>, sortOrder?: number) {
    const result = await this.client.query<DeliveryRow>(
      `INSERT INTO job_card_delivery_items
       (organization_id, job_card_id, product_id, delivery_purpose, delivered_at, quantity, unit,
        product_name_snapshot, product_sku_snapshot, product_model_snapshot, lot_no, serial_no, expiry_date, delivery_note,
        sort_order)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,
        COALESCE($15::int, (SELECT COALESCE(MAX(sort_order), -1) + 1 FROM job_card_delivery_items
                            WHERE organization_id = $1 AND job_card_id = $2)))
       RETURNING ${DELIVERY_COLUMNS}`,
      [input.organizationId, input.jobCardId, input.productId, input.deliveryPurpose, input.deliveredAt,
        input.quantity, input.unit, input.productNameSnapshot, input.productSkuSnapshot,
        input.productModelSnapshot, input.lotNo, input.serialNo, input.expiryDate, input.deliveryNote,
        sortOrder ?? null]);
    return mapDelivery(result.rows[0]!);
  }

  async updateDeliveryItem(itemId: string, input: Omit<DeliveryItemRecord, 'id'>) {
    const result = await this.client.query<DeliveryRow>(
      `UPDATE job_card_delivery_items SET product_id=$2, delivery_purpose=$3, delivered_at=$4,
       quantity=$5, unit=$6, product_name_snapshot=$7, product_sku_snapshot=$8,
       product_model_snapshot=$9, lot_no=$10, serial_no=$11, expiry_date=$12,
       delivery_note=$13, updated_at=NOW() WHERE id=$1 RETURNING ${DELIVERY_COLUMNS}`,
      [itemId, input.productId, input.deliveryPurpose, input.deliveredAt, input.quantity, input.unit,
        input.productNameSnapshot, input.productSkuSnapshot, input.productModelSnapshot, input.lotNo,
        input.serialNo, input.expiryDate, input.deliveryNote]);
    return mapDelivery(result.rows[0]!);
  }

  async deleteDeliveryItem(itemId: string) { await this.client.query('DELETE FROM job_card_delivery_items WHERE id = $1', [itemId]); }

  /**
   * SALE-003.1A §2.1: the single write point of the delivery evidence marker.
   * `delivery_evidence IS NULL` makes the fact one-way and a duplicate a
   * no-op; `type = 'PRODUCT_DELIVERY'` keeps the DB CHECK from ever rejecting a
   * non-delivery write. No version bump and no activity: the marker is a
   * derived read fact, not a lifecycle command.
   */
  async markDeliveryEvidence(input: MarkDeliveryEvidenceInput): Promise<boolean> {
    const result = await this.client.query(
      `UPDATE job_cards
          SET delivery_evidence = $3,
              delivery_evidence_source = $4,
              delivery_evidence_occurred_at = $5,
              delivery_evidence_recorded_at = $6
        WHERE organization_id = $1 AND id = $2 AND type = 'PRODUCT_DELIVERY'
          AND delivery_evidence IS NULL`,
      [input.organizationId, input.jobCardId, input.evidence, input.source,
        input.occurredAt, input.recordedAt]);
    return result.rowCount === 1;
  }

  async bumpVersion(organizationId: string, jobCardId: string, expectedVersion: number) {
    const result = await this.client.query<JobCardRow>(
      `UPDATE job_cards SET version=version+1, updated_at=NOW()
       WHERE organization_id=$1 AND id=$2 AND version=$3
       RETURNING ${JOB_CARD_BASE_COLUMNS}`, [organizationId, jobCardId, expectedVersion]);
    return result.rows[0] ? mapJobCard(result.rows[0]) : null;
  }

  async getSubmissionDeliveryItems(organizationId: string, jobCardId: string) {
    const result = await this.client.query<DeliveryRow>(
      `SELECT ${DELIVERY_COLUMNS} FROM job_card_delivery_items
       WHERE organization_id=$1 AND job_card_id=$2
       ORDER BY sort_order, created_at, id FOR UPDATE`, [organizationId, jobCardId]);
    return result.rows.map(mapDelivery);
  }

  async getWeeklyReportByJobId(organizationId: string, jobCardId: string) {
    return selectWeeklyReportByJob(this.client, organizationId, jobCardId, false);
  }

  async listWeeklySourceWorkSnapshot(input: {
    organizationId: string;
    staffUserId: string;
    weekStart: Date;
    weekEnd: Date;
  }) {
    return selectWeeklySourceWork(this.client, input);
  }

  async getWeeklyReportByJobForUpdate(organizationId: string, jobCardId: string) {
    return selectWeeklyReportByJob(this.client, organizationId, jobCardId, true);
  }

  removeWeeklyReportRow(input: WeeklyReportRemovalUpdate) {
    return removeWeeklyReportRow(this.client, input);
  }

  getWeeklyReportByStaffWeek(organizationId: string, staffUserId: string, periodStart: string) {
    return findWeeklyReportByStaffWeek(this.client, organizationId, staffUserId, periodStart);
  }

  getNextWeeklyReportSubmissionSeqNo(organizationId: string, weeklyReportId: string) {
    return getNextWeeklyReportSubmissionSeqNo(this.client, organizationId, weeklyReportId);
  }

  insertWeeklyReportRow(input: WeeklyReportInsert) {
    return insertWeeklyReportRow(this.client, input);
  }

  insertWeeklyReportSubmissionRow(input: WeeklyReportSubmissionInsert) {
    return insertWeeklyReportSubmissionRow(this.client, input);
  }
}

/**
 * The tenant term shared by the two ownership predicates. A worker discovery
 * query scans every organization, so it omits the term instead of comparing the
 * row's organization with itself.
 */
function organizationTermSql(refs: { organizationId?: string; job: string }): string {
  return refs.organizationId === undefined
    ? ''
    : `${refs.job}.organization_id = ${refs.organizationId}\n          AND `;
}

/** Current management-request membership. Alias is a trusted SQL identifier. */
export function openChangeRequestStateSql(alias: string): string {
  return `${alias}.state = 'OPEN'`;
}

/**
 * JOB-010 release 2b / OVR-6 §6.1: the single owner of "which list owns a
 * `NEW` job", shared by the needs-action list and the unaccepted past-start
 * list so a job can never be on both (or silently on neither).
 *
 * `latest` must be the {@link latestAssignmentOfferLateralSql} join of the
 * job's newest offer (`ORDER BY opened_at DESC, id DESC`). With a LEFT join and
 * no offer every comparison below is NULL, so callers that must treat "no
 * offer" as a positive fact wrap the result in `COALESCE(..., FALSE)`.
 *
 * The matrix is evaluated by offer state only and is independent of
 * `JOB_ASSIGNMENT_WINDOW_ENABLED`: offers written while the window was enabled
 * keep their owner after a rollback.
 */
export function assignmentOfferNeedsActionSql(refs: {
  /** Omit for a cross-organization scan (the worker's discovery query). */
  organizationId?: string;
  requestTime: string;
  job: string;
  latest: string;
}): string {
  return `${organizationTermSql(refs)}${refs.job}.status = 'NEW'
          AND (
            ${refs.latest}.state IN ('DECLINED', 'RELEASED', 'EXPIRED')
            OR (${refs.latest}.state = 'WITHDRAWN' AND ${refs.latest}.close_reason = 'PLANNED_WINDOW_PASSED')
            OR (${refs.latest}.state = 'OPEN' AND (
              ${refs.latest}.urgent_reason IS NOT NULL
              OR ${refs.latest}.acceptance_due_at <= ${refs.requestTime}
            ))
          )`;
}

/**
 * The newest assignment offer of one job, as a `LATERAL` join source. Ordering
 * lives here so both lists (and the read projections) can never disagree about
 * which offer is "latest".
 */
export function latestAssignmentOfferLateralSql(refs: {
  job: string;
  latest: string;
  /** Columns the caller selects; `id` must be included for identity checks. */
  columns?: string;
}): string {
  return `LATERAL (
    SELECT ${refs.columns ?? 'o.id, o.state, o.close_reason, o.close_text, o.urgent_reason, o.acceptance_due_at, o.proposed_scheduled_at'}
      FROM job_card_assignment_offers o
     WHERE o.organization_id = ${refs.job}.organization_id
       AND o.job_card_id = ${refs.job}.id
     ORDER BY o.opened_at DESC, o.id DESC
     LIMIT 1
  ) ${refs.latest}`;
}

/**
 * OVR-6 §6.1: the unaccepted past-start list predicate. Composition, not a
 * second copy of the ownership matrix: a job is here exactly when it is a
 * planned field-work `NEW` job past its planned start that the needs-action
 * predicate does *not* claim and whose offer is not still answerable.
 */
export function unacceptedPastStartSql(refs: {
  /** Omit for a cross-organization scan (the worker's discovery query). */
  organizationId?: string;
  requestTime: string;
  job: string;
  latest: string;
}): string {
  return `${organizationTermSql(refs)}${refs.job}.status = 'NEW'
          AND ${refs.job}.assigned_to IS NOT NULL
          AND ${refs.job}.scheduled_at IS NOT NULL
          AND ${refs.job}.scheduled_at <= ${refs.requestTime}
          -- Policy: a weekly report or a sale is not planned field work.
          AND ${refs.job}.type NOT IN ('WEEKLY_REPORT', 'SALE')
          -- A still answerable OPEN offer belongs to the offer flow: no list.
          AND ${refs.latest}.state IS DISTINCT FROM 'OPEN'
          -- The shared ownership matrix. A job without any offer makes the
          -- matrix NULL, and "no offer" is a positive fact for this list.
          AND NOT COALESCE(${assignmentOfferNeedsActionSql(refs)}, FALSE)`;
}

export async function withJobCardReadSnapshot<T>(pool: Pool, read: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  let discard = false;
  try {
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const result = await read(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch { discard = true; }
    throw error;
  } finally { client.release(discard); }
}

export class PostgresJobCardRepository
implements JobCardRepository, ApprovalQueueItemPort, JobHistoryReadPort {
  readonly meetingSource?: MeetingLookup;
  readonly withMeetingSnapshot?: JobCardRepository['withMeetingSnapshot'];
  readonly reviewRoutineStart?: RoutineReview;
  readonly saleReads: SaleReadPort;
  constructor(private readonly pool: Pool, readSource?: MeetingSourceReader | 'ledger', private readonly startCycle?: CycleWriter,
    private readonly preferenceSchema: PreferenceSchema = 'preview', private readonly admission?: EngAdmission) {
    this.saleReads = new PostgresSaleReader(pool);
    this.ledger = readSource === 'ledger';
    if (readSource === 'ledger') {
      this.meetingSource = Object.assign(async (job: JobCard) => (await readVisitSource(pool, job, false)).source,
        { routineReview: () => supportsRoutineReview(pool), oneOff: () => supportsOneOff(pool) });
      this.withMeetingSnapshot = read => this.readMeetingSnapshot(read);
      this.reviewRoutineStart = (actor, customerId) => withJobCardReadSnapshot(pool,
        client => reviewRoutineStart(client, actor, customerId, false));
      this.startCycle = visitCycleWriter;
    } else if (readSource) this.meetingSource = meetingSourceFrom(readSource);
  }

  // Card and V2 meeting GETs can straddle a decision. Keep authorization,
  // details, the active tip and readiness on the same non-blocking snapshot.
  private async readMeetingSnapshot<T>(read: (reader: MeetingSnapshotReader) => Promise<T>): Promise<T> {
    return withJobCardReadSnapshot(this.pool, async client => {
      // Reuse the validated chain for the projection and readiness, scoped
      // to this transaction and the exact card object read in it.
      const sources = new WeakMap<JobCard, ReturnType<typeof readVisitSource>>();
      function sourceFor(job: JobCard) {
        const cached = sources.get(job);
        if (cached) return cached;
        const source = readVisitSource(client, job, false);
        sources.set(job, source);
        return source;
      }
      const repo = this;
      class SnapshotReader extends PostgresJobCardTransaction implements MeetingSnapshotReader {
        findJobCard = (org: string, id: string) => repo.findJobCard(org, id, client);
        findMeetingReadModel = (org: string, id: string) => repo.findMeetingReadModel(org, id, client);
        findJobCardDetail = (org: string, id: string) => this.getJobDetail(org, id);
        // The command variants of these reads take FOR UPDATE by default.
        override getFollowUpSource = (org: string, id: string) => super.getFollowUpSource(org, id, false);
        override getSubmissionDeliveryItems = (org: string, id: string) =>
          repo.getSubmissionDeliveryItems(org, id, client);
        override getSubmissionMeetingDetails = (org: string, id: string) =>
          repo.getSubmissionMeetingDetails(org, id, client);
        lastPreference = lastPreference.bind(null, client);
        preferenceReceipt = preferenceReceipt.bind(null, client);
        resolvedSubmission = (org: string, job: string, id: string) => repo.findMeetingSubmission(org, job, id, client);
        async managerReview(job: JobCard, submissionId: string): Promise<ManagerMeetingReview> {
          // Stay on the same authorized, read-only snapshot as the declaration,
          // membership and readiness. Never expose raw activities or receipts.
          const open = await reviewOpenCycle(client, job.organizationId, job.id);
          if (!open || open.row.id !== submissionId || open.row.source !== 'TYPED') throw meetingHistoryIntegrityViolation();
          const submission = projectSubmissionDetail({
            submission: open.row, submitMetadata: open.row.submit_metadata, resolution: null, resolutionMetadata: null,
          }, { canReadSale: () => false, canReadDelivery: () => false, canReadPreference: true });
          return { source: (await sourceFor(job)).source, submission,
            targetDays: routineTargetDays(open.row.follow_up_intent, open.row.typed_outcome),
            currentProposal: open.proposal, proposalChanges: open.chain.length };
        }
        async activeVisitCycle(job: JobCard) {
          return (await sourceFor(job)).target;
        }
      }
      const reader = new SnapshotReader(client, false, Object.assign(
        async (job: JobCard) => (await sourceFor(job)).source, {
          paused: this.draftWritesEnabled === false,
          routineReview: () => supportsRoutineReview(client), oneOff: () => supportsOneOff(client) }));
      return read(reader);
    });
  }

  get draftWritesEnabled() { return this.admission?.writing; }
  private readonly ledger: boolean;

  private lockedSource(client: PoolClient): MeetingLookup | undefined {
    return this.ledger ? Object.assign(async (job: JobCard) => (await readVisitSource(client, job, true)).source,
      { paused: this.draftWritesEnabled === false,
        routineReview: () => supportsRoutineReview(client), oneOff: () => supportsOneOff(client) }) : this.meetingSource;
  }

  /**
   * SALE-003.1B §5.2 (P2-06): the sale row, every linked attempt and each
   * attempt's delivered item times are read by ONE statement, so the version,
   * the chain and the evidence class can never come from different snapshots.
   * The sale access rule is enforced in the same WHERE clause: management read
   * any sale of the organization, STAFF only their own assignment, otherwise
   * the read is indistinguishable from a missing sale (`null` → 404).
   *
   * P3-01: the technical read bound is applied in SQL. The attempt subquery
   * orders by creation and takes `DELIVERY_CHAIN_READ_LIMIT + 1` rows, so at
   * most one row over the bound — and only its items — is ever read; the
   * service turns that extra row into `DELIVERY_CHAIN_LIMIT`.
   */
  async readSaleDeliveryContinuity(
    actor: JobCardActor,
    saleId: string,
  ): Promise<SaleDeliveryContinuitySnapshot | null> {
    type AttemptRow = Omit<DeliveryContinuityAttempt, 'scheduledAt' | 'startedAt' | 'items'> & {
      scheduledAt: string | null;
      startedAt: string | null;
      items: { deliveredAt: string | null }[];
    };
    const result = await this.pool.query<{
      id: string; organizationId: string; status: JobCardStatus; version: number;
      customerActive: boolean | null;
      attempts: AttemptRow[];
    }>(
      `SELECT sale.id, sale.organization_id AS "organizationId", sale.status, sale.version,
        (SELECT c.status = 'active'
           FROM customers c
          WHERE c.organization_id = sale.organization_id AND c.id = sale.customer_id)
          AS "customerActive",
        COALESCE((
          SELECT jsonb_agg(jsonb_build_object(
            'id', d.id,
            'organizationId', d.organization_id,
            'deliverySourceSaleId', d.delivery_source_sale_id,
            'deliveryPredecessorId', d.delivery_predecessor_id,
            'status', d.status,
            'version', d.version,
            'assignedTo', d.assigned_to,
            'scheduledAt', d.scheduled_at,
            'cancelReason', d.cancel_reason,
            'startedAt', d.started_at,
            'deliveryEvidence', d.delivery_evidence,
            'retryRisk', ${retryRiskSql('d')},
            'items', COALESCE((
              SELECT jsonb_agg(jsonb_build_object('deliveredAt', i.delivered_at) ORDER BY i.sort_order, i.id)
                FROM job_card_delivery_items i
               WHERE i.organization_id = d.organization_id AND i.job_card_id = d.id), '[]'::jsonb)
          ) ORDER BY d.created_at, d.id)
          FROM (
            SELECT d.id, d.organization_id, d.delivery_source_sale_id, d.delivery_predecessor_id,
                   d.status, d.version, d.assigned_to, d.scheduled_at, d.cancel_reason, d.started_at,
                   d.delivery_evidence, d.created_at
              FROM job_cards d
             WHERE d.organization_id = sale.organization_id
               AND d.delivery_source_sale_id = sale.id
               AND d.type = 'PRODUCT_DELIVERY'
             ORDER BY d.created_at, d.id
             LIMIT $4
          ) d
        ), '[]'::jsonb) AS attempts
       FROM job_cards sale
       WHERE sale.organization_id = $1 AND sale.id = $2 AND sale.type = 'SALE'
         AND ($3::uuid IS NULL OR sale.assigned_to = $3)`,
      [actor.organizationId, saleId, actor.role === 'STAFF' ? actor.id : null,
        DELIVERY_CHAIN_READ_LIMIT + 1],
    );
    const row = result.rows[0];
    if (!row) return null;
    return {
      sale: {
        id: row.id,
        organizationId: row.organizationId,
        status: row.status,
        version: Number(row.version),
        // SALE-003.1C §5.2: the action table reads the customer's active
        // state from this same statement.
        customerActive: row.customerActive,
      },
      attempts: row.attempts.map((attempt) => ({
        ...attempt,
        version: Number(attempt.version),
        scheduledAt: attempt.scheduledAt === null ? null : new Date(attempt.scheduledAt),
        startedAt: attempt.startedAt === null ? null : new Date(attempt.startedAt),
        items: attempt.items.map((item) => ({
          deliveredAt: item.deliveredAt === null ? null : new Date(item.deliveredAt),
        })),
      })),
    };
  }

  getSubmissionSale(organizationId: string, jobCardId: string) {
    return selectSaleSubmission(this.pool, organizationId, jobCardId);
  }

  async getActiveSaleForVisit(organizationId: string, visitId: string) {
    const result = await this.pool.query<JobCardRow>(
      ACTIVE_SALE_FOR_VISIT_QUERY,
      [organizationId, visitId, [...ACTIVE_JOB_CARD_STATUSES]],
    );
    return result.rows[0] ? mapJobCard(result.rows[0]) : null;
  }

  async getSaleSourceVisit(organizationId: string, saleId: string) {
    const result = await this.pool.query<JobCardRow>(
      SALE_SOURCE_VISIT_QUERY,
      [organizationId, saleId],
    );
    return result.rows[0] ? mapJobCard(result.rows[0]) : null;
  }

  async getLifecyclePair(
    organizationId: string,
    jobCardId: string,
  ): Promise<LifecyclePairSnapshot | null> {
    return selectLifecyclePair(this.pool, organizationId, jobCardId);
  }

  async findLifecycleActionIdentities(
    identity: Pick<CriticalActionClaim, 'organizationId' | 'userId' | 'clientActionId'>,
    operationKey: string,
    pairOperationKey: string,
  ): Promise<LifecycleActionIdentity[]> {
    const result = await this.pool.query<LifecycleActionIdentity>(
      `SELECT keys.operation_key AS "operationKey",
              CASE WHEN receipt.id IS NOT NULL THEN receipt.request_hash
                   ELSE intent.request_hash END AS "requestHash",
              CASE WHEN receipt.status = 'completed' THEN receipt.response_body END AS receipt,
              participant.job_card_id AS "participantId"
         FROM unnest(ARRAY[$4, $5]::varchar[]) AS keys(operation_key)
         LEFT JOIN processed_actions receipt
           ON receipt.organization_id = $1 AND receipt.user_id = $2 AND receipt.client_action_id = $3
          AND receipt.operation_key = keys.operation_key
         LEFT JOIN job_card_lifecycle_intents intent
           ON intent.organization_id = $1 AND intent.user_id = $2 AND intent.client_action_id = $3
          AND intent.operation_key = keys.operation_key
         LEFT JOIN job_card_lifecycle_intents participant
           ON participant.organization_id = $1 AND participant.user_id = $2 AND participant.client_action_id = $3
          AND keys.operation_key = $5 AND participant.operation_key = $6
          AND participant.state = intent.state AND participant.request_hash = intent.request_hash
          AND participant.reserved_at = intent.reserved_at
        WHERE receipt.id IS NOT NULL OR intent.id IS NOT NULL`,
      [identity.organizationId, identity.userId, identity.clientActionId, operationKey,
        pairOperationKey, lifecycleParticipantIntentKey(pairOperationKey, 0)],
    );
    // Discovery only. The actual claim is serialized by the original card
    // and intent locks in reserveLifecycleIntent.
    const pending = result.rows[0];
    if (this.ledger && pending && pending.receipt === null && await hasRetryTable(this.pool)) {
      const permit = await this.pool.query(`SELECT 1 FROM submission_schema_retries r
        JOIN job_card_lifecycle_intents i ON i.id=r.intent_id
        WHERE i.organization_id=$1 AND i.user_id=$2 AND i.client_action_id=$3 AND i.operation_key=$4
          AND i.command='SUBMIT_FOR_APPROVAL' AND i.state='PENDING' AND i.expires_at>clock_timestamp()`,
      [identity.organizationId, identity.userId, identity.clientActionId, pending.operationKey]);
      pending.schemaRetry = permit.rowCount === 1;
    }
    return result.rows;
  }

  async findCompletedCriticalAction<T>(claim: CriticalActionClaim): Promise<T | null> {
    const result = await this.pool.query<{ response_body: T; request_hash: string | null }>(
      `SELECT response_body, request_hash
       FROM processed_actions
       WHERE organization_id = $1 AND user_id = $2
         AND client_action_id = $3 AND operation_key = $4
         AND status = 'completed' AND response_body IS NOT NULL`,
      [claim.organizationId, claim.userId, claim.clientActionId, claim.operationKey],
    );
    if (result.rows[0]) {
      assertCriticalActionRequestHash(claim.requestHash, result.rows[0].request_hash);
    }
    return result.rows[0]?.response_body ?? null;
  }

  async executeCriticalAction<T>(
    claim: CriticalActionClaim,
    work: (
      transaction: JobCardTransaction,
    ) => Promise<CriticalActionWorkResult<T>>,
  ): Promise<CriticalActionResult<T>> {
    const preventReviewConflict = /^(JOB_ASSIGNMENT_REOFFER|JOB_CHANGE_REQUEST_RESOLVE|JOB_CHANGE_REQUEST_CREATE|DELIVERY_ITEM_CREATE)(:|$)/.test(claim.operationKey);
    return runCriticalAction(this.pool, claim, async (client) => {
      await this.admission?.check(client);
      const move = this.ledger && claim.operationKey === BRING_FORWARD_OPERATION;
      const tx = new PostgresJobCardTransaction(client, preventReviewConflict || move, this.lockedSource(client), undefined, move);
      if (this.ledger && claim.operationKey === ROUTINE_START_OPERATION) {
        tx.reviewRoutineStart = (actor, customerId) => reviewRoutineStart(client, actor, customerId, true);
      }
      if (this.ledger && claim.operationKey === 'DRAFT_TIME_PREFERENCE') {
        tx.preference = {
          lockVisit: job => readVisitSource(client, job, true),
          append: recordPreference.bind(null, client),
        };
      }
      const result = await work(tx);
      const pending = tx.pendingResolution;
      return pending ? { ...result, afterReceipt: (id: string) =>
        finishResolution(client, pending, id, [], result.response as JobCardMutationReceipt) } : result;
    });
  }

  /** Completed receipts retain the existing processed_actions authority. */
  async findCompletedLifecycleIntent<T>(claim: LifecycleIntentClaim): Promise<T | null> {
    return this.findCompletedCriticalAction<T>(claim);
  }

  private async lifecycleReceipt<T>(client: PoolClient, claim: LifecycleIntentClaim) {
    const result = await client.query<{
      status: string; request_hash: string | null; response_body: T | null; reserved_at: Date;
    }>(
      `SELECT p.status, p.request_hash, p.response_body,
              COALESCE(i.reserved_at, p.created_at) AS reserved_at
         FROM processed_actions p
         LEFT JOIN job_card_lifecycle_intents i
           ON i.organization_id=p.organization_id AND i.user_id=p.user_id
          AND i.client_action_id=p.client_action_id AND i.operation_key=p.operation_key
        WHERE p.organization_id=$1 AND p.user_id=$2
          AND p.client_action_id=$3 AND p.operation_key=$4`,
      [claim.organizationId, claim.userId, claim.clientActionId, claim.operationKey],
    );
    const row = result.rows[0];
    if (!row) return null;
    assertCriticalActionRequestHash(claim.requestHash, row.request_hash);
    if (row.status !== 'completed' || row.response_body === null) {
      throw new AppError('ACTION_IN_PROGRESS', 409, 'Aynı işlem halen devam ediyor.');
    }
    return { kind: 'replay' as const, response: row.response_body, reservedAt: row.reserved_at };
  }

  // Install the same schema fence on both sides of the 049 reservation.
  // A bad deployment must not consume the client's retry key.
  private bindSubmissionPreference(client: PoolClient, tx: PostgresJobCardTransaction, claim: LifecycleIntentClaim) {
    if (!this.ledger || claim.command !== 'SUBMIT_FOR_APPROVAL') return;
    tx.submissionPreference = async (job, signature) => {
      await assertPreferenceSchema(client, this.preferenceSchema);
      if (this.preferenceSchema === 'snapshot-v1') return submissionPreference(client, job, signature);
      if (this.preferenceSchema === 'draft-v1'
        && await lastPreference(client, job.organizationId, job.id, job.assignedTo, true)) {
        throw preferenceSchemaRequired();
      }
      return null;
    };
  }

  /** Short transaction: sorted JobCard lock set -> receipt recheck -> intent -> preflight -> reservation. */
  async reserveLifecycleIntent<T>(
    claim: LifecycleIntentClaim,
    input: LifecycleIntentReservationInput,
  ): Promise<LifecycleIntentReservationResult<T>> {
    if (!Number.isInteger(input.ttlMs) || input.ttlMs <= 0) {
      throw new AppError('LIFECYCLE_INTENT_TTL_INVALID', 500, 'Lifecycle intent TTL geçersiz.');
    }
    const participantJobCardIds = [...new Set(input.additionalJobCardIds ?? [])].sort();
    const lockJobCardIds = [...new Set([input.jobCardId, ...participantJobCardIds])].sort();
    const client = await this.pool.connect();
    let active = false;
    let released = false;
    try {
      await client.query('BEGIN ISOLATION LEVEL READ COMMITTED');
      active = true;
      await this.admission?.check(client);
      const tx = new PostgresJobCardTransaction(client, false, this.lockedSource(client));
      // SALE-002 §4.6 (R19): the whole lock set is taken FOR UPDATE in sorted
      // id order BEFORE the receipt recheck and the reservedAt sample. Locking
      // the anchor alone would invert the order finalization uses (and
      // deadlock two pair commands anchored on opposite members); reading a
      // participant unlocked would leave a TOCTOU window between reservation
      // and finalization.
      const locked = new Map<string, JobCard>();
      for (const id of lockJobCardIds) {
        const job = await tx.getJobForUpdate(claim.organizationId, id);
        if (!job) throw new AppError('JOB_CARD_NOT_FOUND', 404, 'JobCard bulunamadı.');
        locked.set(id, job);
      }
      const job = locked.get(input.jobCardId)!;
      // Both routes lock the anchor. An identity that appeared since planning
      // cannot acquire a second reservation under the other operation key.
      const alternateOperationKey = alternateLifecycleOperationKey(claim, input.jobCardId);
      if (alternateOperationKey !== undefined) {
        const other = await client.query(
          `SELECT 1 FROM job_card_lifecycle_intents
            WHERE organization_id=$1 AND user_id=$2 AND client_action_id=$3 AND operation_key=$4
           UNION ALL
           SELECT 1 FROM processed_actions
            WHERE organization_id=$1 AND user_id=$2 AND client_action_id=$3 AND operation_key=$4
           LIMIT 1`,
          [claim.organizationId, claim.userId, claim.clientActionId, alternateOperationKey],
        );
        if (other.rows.length > 0) throw clientActionReused();
      }
      // Recheck after the lock wait, before the NEW-attempt version fence.
      const replay = await this.lifecycleReceipt<T>(client, claim);
      if (replay) {
        await client.query('COMMIT'); active = false;
        return replay;
      }
      const existing = await client.query<LifecycleIntentRow>(
        `SELECT id, request_hash, expected_version, state, reserved_at, expires_at,
                expires_at > clock_timestamp() AS live, failure_code
           FROM job_card_lifecycle_intents
          WHERE organization_id=$1 AND user_id=$2 AND client_action_id=$3 AND operation_key=$4
          FOR UPDATE`,
        [claim.organizationId, claim.userId, claim.clientActionId, claim.operationKey],
      );
      const row = existing.rows[0];
      if (row) {
        assertCriticalActionRequestHash(claim.requestHash, row.request_hash);
        if (row.state === 'COMPLETED') throw new AppError('INVARIANT_VIOLATION', 500, 'Lifecycle receipt eksik.');
        if (row.state === 'FAILED') throw lifecycleIntentError(row.failure_code ?? 'LIFECYCLE_INTENT_FAILED');
        if (!row.live) {
          // SALE-002 §4.6: an expired pair has no half-failed half-live
          // intent. The anchor and every participant of this identity expire
          // together, in one statement, with one instant (statement_timestamp
          // is evaluated once per statement; clock_timestamp once per row).
          await client.query(`UPDATE job_card_lifecycle_intents SET state='FAILED',
            failed_at=date_trunc('milliseconds',statement_timestamp()), failure_code='LIFECYCLE_INTENT_EXPIRED'
            WHERE organization_id=$1 AND user_id=$2 AND client_action_id=$3
              AND operation_key = ANY($4::varchar[])`,
            [claim.organizationId, claim.userId, claim.clientActionId, [
              claim.operationKey,
              ...participantJobCardIds.map((_id, index) => lifecycleParticipantIntentKey(claim.operationKey, index)),
            ]]);
          await client.query('COMMIT'); active = false;
          throw lifecycleIntentError('LIFECYCLE_INTENT_EXPIRED');
        }
        const permit = this.ledger && !input.replayOnly && claim.command === 'SUBMIT_FOR_APPROVAL'
          && await hasRetryTable(client)
          && await client.query('DELETE FROM submission_schema_retries WHERE intent_id=$1', [row.id]);
        if (!permit || permit.rowCount !== 1) {
          throw new AppError('ACTION_IN_PROGRESS', 409, 'Aynı işlem halen devam ediyor.');
        }
        // The delete rolls back if eligibility or schema validation fails.
        // The participant set is rechecked by the normal pair finalizer.
      }
      if (job.version !== claim.expectedVersion) throw new AppError('VERSION_CONFLICT', 409, 'JobCard başka bir işlem tarafından güncellendi.');
      if (job.status === 'NEW' && (job.type === 'SALES_MEETING' || job.type === 'PRODUCT_DELIVERY')) {
        await assertNoOpenOutcome(client, claim.organizationId, input.jobCardId);
      }
      for (const participantId of participantJobCardIds) {
        const expected = input.expectedVersions?.[participantId];
        if (!Number.isInteger(expected) || (expected as number) < 1) {
          throw new AppError(
            'INVARIANT_VIOLATION',
            500,
            'Katılımcı lifecycle niyeti sürüm bilgisi eksik.',
          );
        }
        if (locked.get(participantId)!.version !== expected) {
          throw new AppError('VERSION_CONFLICT', 409, 'JobCard başka bir işlem tarafından güncellendi.');
        }
      }
      const reservedAt = row?.reserved_at ?? (await client.query<{ reserved_at: Date }>(
        "SELECT date_trunc('milliseconds', clock_timestamp()) AS reserved_at",
      )).rows[0]!.reserved_at;
      this.bindSubmissionPreference(client, tx, claim);
      if (input.preflight) await input.preflight(tx, locked, reservedAt);
      if (row) {
        await client.query('COMMIT'); active = false;
        return { kind: 'reserved', reservation: { intentId: row.id, reservedAt } };
      }
      const expiresAt = new Date(reservedAt.valueOf() + input.ttlMs);
      const inserted = await client.query<{ id: string }>(
        `INSERT INTO job_card_lifecycle_intents
          (organization_id,job_card_id,user_id,client_action_id,operation_key,command,
           request_hash,expected_version,state,reserved_at,expires_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'PENDING',$9,$10) RETURNING id`,
        [claim.organizationId,input.jobCardId,claim.userId,claim.clientActionId,claim.operationKey,
          claim.command,claim.requestHash ?? null,claim.expectedVersion,reservedAt,expiresAt],
      );
      // SALE-002 §4.6: participants own their own PENDING row with the same
      // reserved_at/expires_at/request_hash and their own expected version, so
      // 049's per-card readers (live-intent lists, expiry workers, demo purge)
      // see the in-flight command for both cards. Only the anchor owns a
      // processed_actions row, so only the anchor is a replay surface.
      for (const [index, participantId] of participantJobCardIds.entries()) {
        await client.query(
          `INSERT INTO job_card_lifecycle_intents
            (organization_id,job_card_id,user_id,client_action_id,operation_key,command,
             request_hash,expected_version,state,reserved_at,expires_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'PENDING',$9,$10)`,
          [claim.organizationId,participantId,claim.userId,claim.clientActionId,
            lifecycleParticipantIntentKey(claim.operationKey, index),claim.command,
            claim.requestHash ?? null,input.expectedVersions![participantId],reservedAt,expiresAt],
        );
      }
      await client.query('COMMIT'); active = false;
      return { kind: 'reserved', reservation: { intentId: inserted.rows[0]!.id, reservedAt } };
    } catch (error) {
      if (active) {
        try { await client.query('ROLLBACK'); }
        catch { client.release(true); released = true; throw error; }
      }
      throw retryableTransactionConflict(error) ?? error;
    } finally {
      if (!released) client.release();
    }
  }

  /**
   * Claim -> User -> references -> JobCard set -> intents; business, receipt
   * and completion are atomic. SALE-002 §4.6 adds the sorted participant lock
   * set (anchored first in the intent read) and the `lockReferences` hook that
   * runs customers/contacts/products BEFORE the JobCard rows.
   */
  async finalizeLifecycleIntent<T>(
    claim: LifecycleIntentClaim,
    reservation: LifecycleIntentReservation,
    work: (transaction: JobCardTransaction) => Promise<CriticalActionWorkResult<T>>,
    options: {
      jobCardId: string;
      /** Participant cards of this command (SALE-002 pair); anchor included by the caller or not. */
      jobCardIds?: readonly string[];
      lockUsers?: (transaction: JobCardTransaction) => Promise<void>;
      /**
       * Pre-JobCard reference locks (customers -> contacts -> products). Runs
       * after lockUsers and before the JobCard locks, so no
       * `job_cards -> customers` inversion can form.
       */
      lockReferences?: (transaction: JobCardTransaction) => Promise<void>;
    },
  ): Promise<CriticalActionResult<T>> {
    const lockJobCardIds = [...new Set([options.jobCardId, ...(options.jobCardIds ?? [])])].sort();
    const participantJobCardIds = lockJobCardIds.filter((id) => id !== options.jobCardId);
    const participantKeys = participantJobCardIds.map(
      (_id, index) => lifecycleParticipantIntentKey(claim.operationKey, index),
    );
    const client = await this.pool.connect();
    let active = false;
    let released = false;
    let committing = false;
    try {
      await client.query('BEGIN ISOLATION LEVEL READ COMMITTED'); active = true;
      const claimed = await client.query<{ id: string }>(
        `INSERT INTO processed_actions (organization_id,user_id,client_action_id,operation_key,request_hash,status)
         VALUES ($1,$2,$3,$4,$5,'processing')
         ON CONFLICT (organization_id,user_id,client_action_id,operation_key) DO NOTHING RETURNING id`,
        [claim.organizationId,claim.userId,claim.clientActionId,claim.operationKey,claim.requestHash ?? null],
      );
      if (claimed.rowCount === 0) {
        const replay = await this.lifecycleReceipt<T>(client, claim);
        if (!replay) throw new AppError('INVARIANT_VIOLATION',500,'Critical-action receipt eksik.');
        await client.query('COMMIT'); active = false;
        return { kind:'replay', response:replay.response, realtimeEvents:[] };
      }
      await this.admission?.check(client);
      const tx = new PostgresJobCardTransaction(client, false, this.lockedSource(client), this.startCycle);
      this.bindSubmissionPreference(client, tx, claim);
      if (options.lockUsers) await options.lockUsers(tx);
      if (options.lockReferences) await options.lockReferences(tx);
      if (this.meetingSource && claim.command === 'SUBMIT_FOR_APPROVAL') {
        const refs = await tx.lockMeetingReferences({
          organizationId: claim.organizationId, jobCardId: options.jobCardId, expectedVersion: claim.expectedVersion,
        });
        if (refs && participantJobCardIds.length) {
          await client.query(`SELECT p.id FROM products p JOIN job_card_sale_items i
            ON i.product_id=p.id AND i.organization_id=p.organization_id
            WHERE p.organization_id=$1 AND i.job_card_id=ANY($2::uuid[]) ORDER BY p.id FOR SHARE OF p`,
          [claim.organizationId, participantJobCardIds]);
        }
      }
      const locked = new Map<string, JobCard>();
      for (const id of lockJobCardIds) {
        const row = await tx.getJobForUpdate(claim.organizationId, id);
        if (!row) throw new AppError('JOB_CARD_NOT_FOUND',404,'JobCard bulunamadı.');
        locked.set(id, row);
      }
      const job = locked.get(options.jobCardId)!;
      const lockedIntent = await client.query<LifecycleIntentRow>(
        `SELECT id,request_hash,expected_version,state,reserved_at,expires_at,failure_code
           FROM job_card_lifecycle_intents
          WHERE id = $1 AND organization_id=$2 AND user_id=$3
            AND client_action_id=$4 AND operation_key=$5 AND job_card_id=$6 FOR UPDATE`,
        [reservation.intentId,claim.organizationId,claim.userId,claim.clientActionId,claim.operationKey,options.jobCardId],
      );
      const row = lockedIntent.rows[0];
      if (!row) throw new AppError('INVARIANT_VIOLATION',500,'Lifecycle intent bulunamadı.');
      assertCriticalActionRequestHash(claim.requestHash,row.request_hash);
      if (row.state === 'FAILED') throw lifecycleIntentError(row.failure_code ?? 'LIFECYCLE_INTENT_FAILED');
      if (row.state !== 'PENDING' || row.reserved_at.valueOf() !== reservation.reservedAt.valueOf()) {
        throw new AppError('ACTION_IN_PROGRESS',409,'Aynı işlem halen devam ediyor.');
      }
      if (job.version !== claim.expectedVersion) throw new AppError('VERSION_CONFLICT',409,'JobCard başka bir işlem tarafından güncellendi.');
      if (row.expected_version !== claim.expectedVersion) throw lifecycleIntentError('VERSION_CONFLICT');
      const intentIds = [reservation.intentId];
      // SALE-002 §4.6: the participant intents are read FOR UPDATE after the
      // anchor, hashed, state-checked and reserved_at-checked exactly like the
      // single-card path. A half-live pair can never finalize.
      if (participantKeys.length > 0) {
        const participants = await client.query<LifecycleIntentRow & {
          job_card_id: string; operation_key: string;
        }>(
          `SELECT id,request_hash,expected_version,state,reserved_at,expires_at,failure_code,
                  job_card_id,operation_key
             FROM job_card_lifecycle_intents
            WHERE organization_id=$1 AND user_id=$2 AND client_action_id=$3
              AND operation_key = ANY($4::varchar[]) AND job_card_id = ANY($5::uuid[])
            ORDER BY operation_key ASC, id ASC
            FOR UPDATE`,
          [claim.organizationId,claim.userId,claim.clientActionId,participantKeys,participantJobCardIds],
        );
        for (const participant of participants.rows) {
          assertCriticalActionRequestHash(claim.requestHash,participant.request_hash);
          if (participant.state === 'FAILED') {
            throw lifecycleIntentError(participant.failure_code ?? 'LIFECYCLE_INTENT_FAILED');
          }
          if (participant.expected_version !== locked.get(participant.job_card_id)?.version) {
            throw new AppError('VERSION_CONFLICT', 409, 'Bağlı kart sürümü değişti.');
          }
          if (participant.state !== 'PENDING'
            || participant.expires_at.valueOf() !== row.expires_at.valueOf()
            || participant.reserved_at.valueOf() !== reservation.reservedAt.valueOf()) {
            throw new AppError('ACTION_IN_PROGRESS',409,'Aynı işlem halen devam ediyor.');
          }
        }
        if (participants.rows.length !== participantJobCardIds.length) {
          throw new AppError('INVARIANT_VIOLATION',500,'Katılımcı lifecycle niyeti bulunamadı.');
        }
        intentIds.push(...participants.rows.map((participant) => participant.id));
      }
      const assertUnexpired = async () => {
        const fence = await client.query<{ expired:boolean }>('SELECT clock_timestamp() >= $1::timestamptz AS expired',[row.expires_at]);
        if (fence.rows[0]!.expired) throw lifecycleIntentError('LIFECYCLE_INTENT_EXPIRED');
      };
      await assertUnexpired();
      const result = await work(tx);
      // JOB-008 remains the only creator. Bind the exact approval-created child
      // to its hold under the already locked lifecycle participant set.
      if (claim.command==='APPROVE') {
        const {rows:held}=await client.query(`SELECT p.job_card_id, p.review_id, i.id AS intent,p.state,
            p.starts_at<clock_timestamp()+interval '15 minutes' AS elapsed
          FROM job_outcome_plans p JOIN job_card_lifecycle_intents i ON i.organization_id=p.organization_id
            AND i.job_card_id=p.job_card_id AND i.id=ANY($2::uuid[])
          WHERE p.organization_id=$1 AND p.state IN ('HELD','EXPIRED') FOR UPDATE OF p`,[claim.organizationId,intentIds]);
        if (claim.releaseHeldSlot && held.length!==1) {
          throw new AppError('VERSION_CONFLICT',409,'Ayrılan takip zamanı değişmiş. Kartı yenileyin.',
            { reason: 'HELD_SLOT_CHANGED' });
        }
        for (const plan of held) {
          if (plan.state==='HELD' && plan.elapsed) {
            throw new AppError('VERSION_CONFLICT',409,'Önce süresi dolan takip rezervasyonunu kaydedin.',
              { reason: 'HELD_SLOT_ELAPSED' });
          }
          if (plan.state==='EXPIRED') {
            if (!claim.releaseHeldSlot) {
              throw new AppError('VERSION_CONFLICT',409,'Yeni randevu kararını ve gerekçeyi doğrulayın.',
                { reason: 'HELD_SLOT_EXPIRED_DECISION_REQUIRED' });
            }
            // A replacement is the exact child already created by JOB-008 in this APPROVE.
            // If no follow-up is required this records an explicit release instead.
            const renewed=await client.query(`INSERT INTO job_outcome_plans
                (organization_id,job_card_id,review_id,generation,version,staff_id,starts_at,ends_at,decision_no,
                 kind,state,target_job_id,approval_intent_id,release_reason)
              SELECT p.organization_id,p.job_card_id,p.review_id,p.generation+1,2,
                coalesce(c.assigned_to,p.staff_id),coalesce(c.scheduled_at,p.starts_at),coalesce(c.scheduled_ends_at,p.ends_at),
                p.decision_no,'FOLLOW_UP_HOLD',CASE WHEN c.id IS NULL THEN 'RELEASED' ELSE 'LINKED' END,c.id,$4,$5
              FROM job_outcome_plans p LEFT JOIN job_cards c ON c.organization_id=$1 AND c.source_job_card_id=p.job_card_id
                AND EXISTS(SELECT FROM job_card_activity_logs l WHERE l.organization_id=$1 AND l.job_card_id=c.id
                  AND l.event_type='JOB_CREATED' AND l.actor_id=$6 AND l.client_action_id=$7)
              WHERE p.organization_id=$1 AND p.job_card_id=$2 AND p.review_id=$3 AND p.state='EXPIRED'
                AND (c.id IS NULL OR (c.type='SALES_MEETING' AND c.engagement_kind='FOLLOW_UP'
                  AND c.scheduled_at>=clock_timestamp()+interval '15 minutes' AND c.scheduled_at<>p.starts_at))`,
              [claim.organizationId,plan.job_card_id,plan.review_id,plan.intent,claim.releaseHeldSlot,claim.userId,claim.clientActionId]);
            if (renewed.rowCount!==1) {
              throw new AppError('VERSION_CONFLICT',409,'Yeni takip zamanı geçerli değil.',
                { reason: 'HELD_SLOT_REPLACEMENT_INVALID' });
            }
            continue;
          }
          // Only the already validated APPROVE may release a slot. JOB-008
          // must have created any required replacement in this transaction.
          if (claim.releaseHeldSlot) {
            const released=await client.query(`UPDATE job_outcome_plans p SET state='RELEASED',version=p.version+1,
              approval_intent_id=$4,release_reason=$5
              WHERE p.organization_id=$1 AND p.job_card_id=$2 AND p.review_id=$3 AND p.state='HELD'
                AND NOT EXISTS(SELECT FROM job_cards c WHERE c.organization_id=$1 AND c.source_job_card_id=$2
                  AND c.assigned_to=p.staff_id AND c.scheduled_at=p.starts_at AND c.scheduled_ends_at=p.ends_at)`,
              [claim.organizationId,plan.job_card_id,plan.review_id,plan.intent,claim.releaseHeldSlot]);
            if (released.rowCount!==1) throw new AppError('VERSION_CONFLICT',409,
              'Takip için aynı saati seçtiniz. Saatin serbest bırakılması seçimini kaldırın.',
              { reason: 'HELD_SLOT_RELEASE_MATCHES_HELD_TIME' });
            continue;
          }
          const linked=await client.query(`UPDATE job_outcome_plans p SET state='LINKED',version=p.version+1,
            target_job_id=child.id,approval_intent_id=$4 FROM job_cards child
            JOIN job_card_activity_logs a ON a.organization_id=child.organization_id AND a.job_card_id=child.id
            WHERE p.organization_id=$1 AND p.job_card_id=$2 AND p.review_id=$3 AND p.state='HELD'
              AND child.organization_id=$1 AND child.source_job_card_id=$2 AND child.type='SALES_MEETING'
              AND child.assigned_to=p.staff_id AND child.scheduled_at=p.starts_at AND child.scheduled_ends_at=p.ends_at
              AND child.engagement_kind='FOLLOW_UP' AND p.starts_at>=clock_timestamp()+interval '15 minutes'
              AND a.event_type='JOB_CREATED' AND a.actor_id=$5 AND a.client_action_id=$6`,
            [claim.organizationId,plan.job_card_id,plan.review_id,plan.intent,claim.userId,claim.clientActionId]);
          if (linked.rowCount!==1) throw new AppError('VERSION_CONFLICT',409,
            'Ayrılan takip zamanı ve personeli doğrulayın. Geçmiş veya değişen randevu için yeni bir plan kararı gerekir.',
            { reason: 'HELD_SLOT_MISMATCH' });
        }
      }
      await assertUnexpired();
      // SALE-002 §4.6: anchor and participants complete with one instant.
      await client.query(`UPDATE job_card_lifecycle_intents SET state='COMPLETED',
        completed_at=date_trunc('milliseconds',statement_timestamp()) WHERE id = ANY($1::uuid[])`, [intentIds]);
      await client.query(`UPDATE processed_actions SET status='completed',status_code=200,
        response_body=$2,completed_at=NOW() WHERE id=$1`,[claimed.rows[0]!.id,result.response]);
      if (tx.pendingMeetingSubmission) {
        await insertMeetingSubmission(client, tx.pendingMeetingSubmission, options.jobCardId,
          claimed.rows[0]!.id, intentIds);
        await assertUnexpired();
      }
      if (tx.pendingResolution) {
        await finishResolution(client, tx.pendingResolution, claimed.rows[0]!.id, intentIds,
          result.response as JobCardMutationReceipt);
        await assertUnexpired();
      }
      committing = true;
      await client.query('COMMIT'); active = false;
      return { kind:'completed',response:result.response,realtimeEvents:result.realtimeEvents };
    } catch (error) {
      if (committing) {
        client.release(true); released=true; active=false;
        // An uncertain COMMIT may already have persisted both the mutation and receipt.
        try {
          const completed = await this.findCompletedCriticalAction<T>(claim);
          if (completed !== null) return { kind:'replay',response:completed,realtimeEvents:[] };
        } catch { /* Preserve the original uncertain outcome for exact retry. */ }
        throw error;
      }
      if (active) {
        try { await client.query('ROLLBACK'); active=false; }
        catch { client.release(true); released=true; throw error; }
        if (this.ledger && claim.command === 'SUBMIT_FOR_APPROVAL'
          && error instanceof AppError && error.code === 'TIME_PREFERENCE_SCHEMA_REQUIRED') {
          // Only the confirmed ROLLBACK path can authorize another finalization.
          // The uncertain COMMIT branch above must never issue this permit.
          try {
            await client.query(`INSERT INTO submission_schema_retries(intent_id)
              SELECT id FROM job_card_lifecycle_intents WHERE id=$1 AND state='PENDING'
                AND reserved_at=$2 AND expires_at>clock_timestamp() ON CONFLICT DO NOTHING`,
            [reservation.intentId, reservation.reservedAt]);
          } catch { /* Fail closed and preserve the original 503. */ }
        }
      }
      // Unlike reservation, finalization already has durable 049 rows.
      // A definite transaction abort must close every participant before
      // reporting a terminal conflict. Never do this for an uncertain COMMIT.
      const conflict = retryableTransactionConflict(error);
      const failure = conflict
        ? lifecycleIntentError('LIFECYCLE_INTENT_FAILED') : error;
      if (failure instanceof AppError && failure.statusCode >= 400 && failure.statusCode < 500
          && !['CLIENT_ACTION_REUSED','ACTION_IN_PROGRESS'].includes(failure.code)) {
        try {
          await client.query('BEGIN'); active=true;
          // SALE-002 §4.6: the recovery re-locks the same sorted card set, so
          // the FAILED marking never blocks on an unlocked participant.
          const recovery = new PostgresJobCardTransaction(client);
          for (const id of lockJobCardIds) {
            await recovery.getJobForUpdate(claim.organizationId, id);
          }
          // One instant for the anchor and every participant (§4.6).
          const marked = await client.query(`UPDATE job_card_lifecycle_intents SET state='FAILED',
            failed_at=date_trunc('milliseconds',statement_timestamp()),failure_code=$3
            WHERE organization_id=$1 AND user_id=$2 AND client_action_id=$4 AND reserved_at=$5
              AND state='PENDING'
              AND operation_key = ANY($6::varchar[])`,
            [claim.organizationId, claim.userId, failure.code, claim.clientActionId,
              reservation.reservedAt, [claim.operationKey, ...participantKeys]]);
          if (conflict && marked.rowCount !== participantKeys.length + 1) throw conflict;
          await client.query('COMMIT'); active=false;
        } catch {
          try { await client.query('ROLLBACK'); active=false; }
          catch { client.release(true); released=true; }
          // Without a confirmed cleanup commit the reservation may still be
          // pending. Keep the original key and do not claim a terminal result.
          if (conflict) throw conflict;
        }
      }
      throw failure;
    } finally {
      if (!released) client.release();
    }
  }

  async getApprovalItems(input: {
    organizationId: string;
    includeSaleCapability?: boolean;
    requestTime: Date;
    limit: number;
    offset: number;
  }, executor: SqlExecutor = this.pool): Promise<ApprovalItem[]> {
    const rows = await executor.query<JobCardListRow & { waiting_minutes: number }>(
      `SELECT ${JOB_CARD_LIST_COLUMNS},
       FLOOR(EXTRACT(EPOCH FROM GREATEST(
         $2::timestamptz - j.staff_completed_at,
         interval '0 seconds')) / 60)::int AS waiting_minutes
       ${WORKSPACE_ITEM_JOINS}
       WHERE j.organization_id = $1 AND j.status = 'WAITING_APPROVAL'${input.includeSaleCapability === false ? " AND j.type <> 'SALE'" : ''}
       ORDER BY j.staff_completed_at ASC, j.id ASC
       LIMIT $3 OFFSET $4`,
      [input.organizationId, input.requestTime, input.limit, input.offset],
    );
    return rows.rows.map((row) => ({
      ...mapJobCardListItem(row),
      waitingMinutes: Number(row.waiting_minutes),
    }));
  }

  bindTo(executor: SqlExecutor): ApprovalQueueItemPort {
    return {
      getApprovalItems: (input) => this.getApprovalItems(input, executor),
      bindTo: (next) => this.bindTo(next),
    };
  }

  async listJobCards(scope: JobCardReadScope, query: JobCardListQuery, requestTime: Date) {
    const filter = workspaceWhere(scope, query);
    let countJoins = WORKSPACE_JOINS;
    let itemJoins = WORKSPACE_ITEM_JOINS;
    let clause = filter.clause;
    let values = filter.values;
    let itemColumns = JOB_CARD_LIST_COLUMNS;
    let order = query.status === 'WAITING_APPROVAL'
      ? 'j.staff_completed_at ASC, j.id ASC'
      : 'j.updated_at DESC, j.id DESC';
    if (query.overdue || query.status === 'completedThisMonth') {
      countJoins = `${WORKSPACE_JOINS}
  JOIN organizations o ON o.id = j.organization_id`;
      itemJoins = `${WORKSPACE_ITEM_JOINS}
  JOIN organizations o ON o.id = j.organization_id`;
      values = [...values, requestTime];
    }
    if (query.status === 'completedThisMonth') {
      // Resolve both midnights in local time, including months with a DST transition.
      const month = `date_trunc('month', $${values.length}::timestamptz AT TIME ZONE o.timezone)`;
      clause += `
    AND ${productiveWorkOnly('j')}
    AND j.manager_approved_at >= (${month} AT TIME ZONE o.timezone)
    AND j.manager_approved_at < ((${month} + interval '1 month') AT TIME ZONE o.timezone)`;
    } else if (query.overdue) {
      const datePosition = values.length;
      const refs = {
        dueDate: 'j.due_date',
        timezone: 'o.timezone',
        requestTime: `$${datePosition}::timestamptz`,
        status: 'j.status',
        jobType: 'j.type',
      };
      // Parse guarantees status is omitted or 'active'; workspaceWhere already
      // restricts to the five actionable statuses in that case.
      clause = `${filter.clause}
    AND ${currentOverduePredicateSql(refs)}`;
      // The overdue view is the only list surface that evaluates current
      // lateness, so the derived columns are selected here and nowhere else.
      itemColumns = `${JOB_CARD_LIST_COLUMNS},
  ${overdueSinceSql(refs)} AS overdue_since,
  ${latenessSecondsSql(refs)} AS lateness_seconds`;
      // Every row in the view is late and shares one request instant, so the
      // earliest `overdue_since` is also the largest lateness.
      order = 'overdue_since ASC, j.id ASC';
    }
    const count = await this.pool.query<{ total: number }>(
      `SELECT COUNT(*)::int AS total
       ${countJoins}
       WHERE ${clause}`,
      values,
    );
    const limitPosition = values.length + 1;
    const offsetPosition = values.length + 2;
    const items = await this.pool.query<JobCardListRow>(
      `SELECT ${itemColumns}
       ${itemJoins}
       WHERE ${clause}
       ORDER BY ${order}
       LIMIT $${limitPosition} OFFSET $${offsetPosition}`,
      [...values, query.limit, query.offset],
    );
    return {
      items: query.overdue
        ? items.rows.map(mapOverdueJobCardListItemWithAuthorization)
        : items.rows.map(mapJobCardListItemWithAuthorization),
      total: Number(count.rows[0]?.total ?? 0),
      limit: query.limit,
      offset: query.offset,
    };
  }

  async listBoard(scope: JobCardReadScope, query: JobCardBoardQuery) {
    const countFilter = workspaceWhere(scope, query);
    const counts = await this.pool.query<{ status: JobCardStatus; count: number }>(
      `SELECT j.status, COUNT(*)::int AS count
       ${WORKSPACE_JOINS}
       WHERE ${countFilter.clause}
       GROUP BY j.status`,
      countFilter.values,
    );
    const itemFilter = workspaceWhere(scope, { ...query, status: 'active' });
    const limitPosition = itemFilter.values.length + 1;
    const items = await this.pool.query<JobCardListRow>(
      `WITH ranked AS (
         SELECT ${JOB_CARD_LIST_COLUMNS},
                ROW_NUMBER() OVER (PARTITION BY j.status ORDER BY j.updated_at DESC, j.id DESC) AS row_number
         ${WORKSPACE_ITEM_JOINS}
         WHERE ${itemFilter.clause}
       )
       SELECT * FROM ranked
       WHERE row_number <= $${limitPosition}
       ORDER BY status, updated_at DESC, id DESC`,
      [...itemFilter.values, query.limit],
    );

    const columns: {
      NEW: { items: PersistedJobCardListItem[]; count: number };
      ACCEPTED: { items: PersistedJobCardListItem[]; count: number };
      IN_PROGRESS: { items: PersistedJobCardListItem[]; count: number };
      WAITING_APPROVAL: { items: PersistedJobCardListItem[]; count: number };
      REVISION_REQUESTED: { items: PersistedJobCardListItem[]; count: number };
    } = {
      NEW: { items: [], count: 0 },
      ACCEPTED: { items: [], count: 0 },
      IN_PROGRESS: { items: [], count: 0 },
      WAITING_APPROVAL: { items: [], count: 0 },
      REVISION_REQUESTED: { items: [], count: 0 },
    };
    const closedCounts = { COMPLETED: 0, CANCELLED: 0 };
    for (const row of counts.rows) {
      if (row.status === 'COMPLETED' || row.status === 'CANCELLED') {
        closedCounts[row.status] = Number(row.count);
      } else if (row.status in columns) {
        columns[row.status as keyof typeof columns].count = Number(row.count);
      }
    }
    for (const row of items.rows) {
      if (row.status in columns) {
        columns[row.status as keyof typeof columns].items.push(mapJobCardListItemWithAuthorization(row));
      }
    }
    return { columns, closedCounts };
  }

  async findJobCard(organizationId: string, jobCardId: string, db: SqlExecutor = this.pool) {
    const result = await db.query<JobCardRow>(
      `SELECT ${JOB_CARD_BASE_COLUMNS}
       FROM job_cards WHERE organization_id = $1 AND id = $2`, [organizationId, jobCardId],
    );
    return result.rows[0] ? mapJobCard(result.rows[0]) : null;
  }

  async listRecoveryStaffCandidates(input: {
    organizationId: string;
    excludeUserId: string;
    startsAt: string;
    endsAt: string;
    excludeJobCardId: string;
    includeCalendarEvents: boolean;
    limit: number;
    offset: number;
  }) {
    const result = await this.pool.query<{ id: string; name: string; busy: boolean }>(
      `SELECT u.id, u.name,
         ${staffOccupancyConflictExistsSql({
           organizationParam: '$1',
           userExpression: 'u.id',
           startsAtParam: '$3',
           endsAtParam: '$4',
           excludeJobCardParam: '$5',
           excludeCalendarEventParam: null,
           includeCalendarEventsParam: '$6',
         })} AS busy
       FROM users u
       WHERE u.organization_id = $1
         AND u.role = 'STAFF'
         AND u.is_active = TRUE
         AND u.id <> $2
       /* Boolean ASC sorts AVAILABLE (false) before CALENDAR_CONFLICT (true). */
       ORDER BY busy ASC, u.name ASC, u.id ASC
       /* The shared page() accepts any safe integer; OFFSET must be bigint so a
          validated offset above 2147483647 stays an empty page, not SQL 22003. */
       LIMIT $7::int OFFSET $8::bigint`,
      [
        input.organizationId,
        input.excludeUserId,
        input.startsAt,
        input.endsAt,
        input.excludeJobCardId,
        input.includeCalendarEvents,
        input.limit + 1,
        input.offset,
      ],
    );
    return {
      items: result.rows.slice(0, input.limit).map((row): RecoveryStaffCandidate => ({
        id: row.id,
        name: row.name,
        availability: row.busy ? 'CALENDAR_CONFLICT' : 'AVAILABLE',
      })),
      hasMore: result.rows.length > input.limit,
    };
  }

  async findJobCardDetail(organizationId: string, jobCardId: string) {
    const result = await this.pool.query<JobCardDetailRow>(
      JOB_CARD_DETAIL_QUERY,
      [organizationId, jobCardId],
    );
    if (!result.rows[0]) return null;
    return hydrateJobCardDetail(this.pool, result.rows[0]);
  }

  async hasActiveFollowUpChildren(organizationId: string, sourceJobCardId: string) {
    const result = await this.pool.query<{ present: boolean }>(
      `SELECT EXISTS (
        SELECT 1 FROM job_cards
        WHERE organization_id = $1 AND source_job_card_id = $2
          AND status = ANY($3::varchar[])
      ) AS present`,
      [organizationId, sourceJobCardId, [...ACTIVE_JOB_CARD_STATUSES]],
    );
    return result.rows[0]?.present === true;
  }

  async getOrganizationTimezone(organizationId: string) {
    const result = await this.pool.query<{ timezone: string }>(
      `SELECT timezone FROM organizations WHERE id = $1`,
      [organizationId],
    );
    return result.rows[0]?.timezone ?? 'Europe/Istanbul';
  }

  async getJobLifecycleInstants(organizationId: string, jobCardId: string) {
    return selectJobLifecycleInstants(this.pool, organizationId, jobCardId);
  }

  async getSubmissionLifecycleInstants(organizationId: string, jobCardId: string) {
    return selectJobLifecycleInstants(this.pool, organizationId, jobCardId);
  }

  async getCurrentScheduleRevision(organizationId: string, jobCardId: string) {
    const result = await this.pool.query<ScheduleRevisionRow>(
      `SELECT ${SCHEDULE_REVISION_COLUMNS}
         FROM job_card_schedule_revisions
        WHERE organization_id = $1 AND job_card_id = $2
        ORDER BY revision_no DESC
        LIMIT 1`,
      [organizationId, jobCardId],
    );
    return result.rows[0] ? mapScheduleRevision(result.rows[0]) : null;
  }

  async listScheduleRevisions(organizationId: string, jobCardId: string) {
    const result = await this.pool.query<ScheduleRevisionRow>(
      `SELECT ${SCHEDULE_REVISION_COLUMNS}
         FROM job_card_schedule_revisions
        WHERE organization_id = $1 AND job_card_id = $2
        ORDER BY revision_no ASC`,
      [organizationId, jobCardId],
    );
    return result.rows.map(mapScheduleRevision);
  }

  async listAssignmentHistory(organizationId: string, jobCardId: string) {
    const result = await this.pool.query<AssignmentHistoryRow>(
      `SELECT ${ASSIGNMENT_HISTORY_COLUMNS}
         FROM job_card_assignment_history
        WHERE organization_id = $1 AND job_card_id = $2
        ORDER BY changed_at DESC, id DESC`,
      [organizationId, jobCardId],
    );
    return result.rows.map(mapAssignmentHistory);
  }

  async listActiveOnSiteJobs(
    organizationId: string,
    customerId: string,
    from: Date,
    to: Date,
  ): Promise<ActiveOnSiteJobRecord[]> {
    const result = await this.pool.query<{
      id: string; title: string; scheduled_at: Date; type: JobCardType;
      status: JobCardStatus; assigned_to: string; assignee_name: string;
    }>(
      `SELECT j.id, j.title, j.scheduled_at, j.type, j.status,
              j.assigned_to, u.name AS assignee_name
         FROM job_cards j
         JOIN users u ON u.organization_id = j.organization_id AND u.id = j.assigned_to
        WHERE j.organization_id = $1 AND j.customer_id = $2
          AND j.type = 'SALES_MEETING' AND j.engagement_kind = ANY($5::text[])
          AND j.status IN ('NEW', 'ACCEPTED', 'IN_PROGRESS', 'WAITING_APPROVAL', 'REVISION_REQUESTED')
          AND j.scheduled_at IS NOT NULL
          AND j.scheduled_at >= $3 AND j.scheduled_at <= $4
        ORDER BY j.scheduled_at ASC, j.id ASC`,
      [organizationId, customerId, from, to, FREQUENCY_ENGAGEMENT_KINDS],
    );
    return result.rows.map((row) => ({
      id: row.id,
      title: row.title,
      scheduledAt: row.scheduled_at.toISOString(),
      type: row.type,
      status: row.status,
      assignedTo: row.assigned_to,
      assigneeName: row.assignee_name,
    }));
  }

  async listRecentOnSiteVisits(
    organizationId: string,
    customerId: string,
    from: Date,
    to: Date,
  ): Promise<RecentOnSiteVisitRecord[]> {
    const result = await this.pool.query<{
      id: string; type: JobCardType; title: string;
      meeting_at: Date | null; latest_delivered_at: Date | null;
      staff_completed_at: Date | null; scheduled_at: Date | null;
      staff_completion_note: string | null; staff_name: string;
    }>(
      `SELECT j.id, j.type, j.title, j.staff_completion_note,
              md.meeting_at, di.latest_delivered_at,
              j.staff_completed_at, j.scheduled_at, u.name AS staff_name
         FROM job_cards j
         JOIN users u ON u.organization_id = j.organization_id AND u.id = j.assigned_to
         LEFT JOIN job_card_meeting_details md
           ON md.organization_id = j.organization_id AND md.job_card_id = j.id
         LEFT JOIN LATERAL (
           SELECT MAX(delivered_at) AS latest_delivered_at
             FROM job_card_delivery_items d
            WHERE d.organization_id = j.organization_id AND d.job_card_id = j.id
         ) di ON TRUE
        WHERE j.organization_id = $1 AND j.customer_id = $2
          AND j.type = 'SALES_MEETING' AND j.engagement_kind = ANY($5::text[])
          AND j.status = 'COMPLETED'
          AND COALESCE(md.meeting_at, di.latest_delivered_at, j.staff_completed_at, j.scheduled_at) >= $3
          AND COALESCE(md.meeting_at, di.latest_delivered_at, j.staff_completed_at, j.scheduled_at) <= $4
        ORDER BY 5 ASC`,
      [organizationId, customerId, from, to, FREQUENCY_ENGAGEMENT_KINDS],
    );
    return result.rows.map((row) => ({
      id: row.id,
      type: row.type,
      title: row.title,
      occurredAt: (
        row.meeting_at ?? row.latest_delivered_at ?? row.staff_completed_at ?? row.scheduled_at
      )!.toISOString(),
      staffName: row.staff_name,
      resultSummary: row.staff_completion_note,
    }));
  }

  async getFollowUpSource(organizationId: string, sourceJobCardId: string) {
    const result = await this.pool.query<FollowUpSourceRow>(
      FOLLOW_UP_SOURCE_QUERY,
      [organizationId, sourceJobCardId],
    );
    return result.rows[0] ? mapFollowUpSource(result.rows[0]) : null;
  }

  async listFollowUps(
    organizationId: string,
    sourceJobCardId: string,
    page: PageQuery,
  ): Promise<Paginated<PersistedFollowUpListItem>> {
    const count = await this.pool.query<{ total: number }>(
      `SELECT COUNT(*)::int AS total
       FROM job_cards
       WHERE organization_id = $1 AND source_job_card_id = $2`,
      [organizationId, sourceJobCardId],
    );
    const items = await this.pool.query<JobCardListRow>(
      `SELECT ${JOB_CARD_LIST_COLUMNS}
       ${WORKSPACE_ITEM_JOINS}
       WHERE j.organization_id = $1 AND j.source_job_card_id = $2
       ORDER BY j.created_at DESC, j.id
       LIMIT $3 OFFSET $4`,
      [organizationId, sourceJobCardId, page.limit, page.offset],
    );
    return {
      items: items.rows.map((row) => ({
        ...mapJobCardListItemWithAuthorization(row),
        sourceJobCardId: row.source_job_card_id!,
      })),
      total: Number(count.rows[0]?.total ?? 0),
      limit: page.limit,
      offset: page.offset,
    };
  }

  async listCustomerJobHistory(input: CustomerJobHistoryQuery): Promise<PaginatedJobHistory> {
    return this.listJobHistory({ ...input, customerId: input.customerId });
  }

  async listStaffJobHistory(input: StaffJobHistoryQuery): Promise<PaginatedJobHistory> {
    return this.listJobHistory({ ...input, targetUserId: input.targetUserId });
  }

  async getCustomerOperationalSummary(
    input: CustomerOperationalSummaryQuery,
  ): Promise<CustomerOperationalSummary> {
    const values: unknown[] = [input.actor.organizationId, input.customerId];
    const scope = ['j.organization_id = $1', 'j.customer_id = $2'];
    if (input.includeSaleCapability === false) scope.push("j.type <> 'SALE'");
    if (input.actor.role === 'STAFF') {
      values.push(input.actor.id);
      scope.push(`j.assigned_to = $${values.length}`);
    }
    values.push(input.now);
    const nowPosition = values.length;
    values.push([...OPERATIONAL_SUMMARY_ACTIVE_STATUSES]);
    const activePosition = values.length;
    // STAFF must never observe hidden follow-up children through the
    // source fallback: child_count is already suppressed for STAFF in
    // listJobHistory, and the summary follows the same rule here.
    const sourceFallback = input.actor.role === 'STAFF'
      ? 'NULL::json AS source_follow_up'
      : `(SELECT row_to_json(source) FROM (
            SELECT j2.id AS "jobCardId"
            FROM job_cards j2
            WHERE j2.organization_id = $1 AND j2.customer_id = $2
              AND j2.status = 'COMPLETED'
              AND EXISTS (
                SELECT 1 FROM job_cards child
                WHERE child.organization_id = j2.organization_id
                  AND child.source_job_card_id = j2.id)
            ORDER BY j2.manager_approved_at DESC NULLS LAST, j2.id DESC
            LIMIT 1) source) AS source_follow_up`;
    const result = await this.pool.query<OperationalSummaryRow>(
      `WITH visible AS (
         SELECT j.id, j.title, j.type, j.status,
                j.scheduled_at, j.created_at, j.manager_approved_at, j.source_job_card_id,
                j.assigned_to, u.name AS assignee_name,
                md.meeting_at, md.outcome, md.unsuccessful_reason_code,
                md.meeting_summary, md.next_follow_up_at
         FROM job_cards j
         JOIN users u ON u.organization_id = j.organization_id AND u.id = j.assigned_to
         LEFT JOIN job_card_meeting_details md
           ON md.organization_id = j.organization_id AND md.job_card_id = j.id
         WHERE ${scope.join(' AND ')}
       )
       SELECT
         (SELECT row_to_json(latest) FROM (
           SELECT id AS "jobCardId", title, type,
                  manager_approved_at AS "completedAt",
                  assigned_to AS "assigneeId", assignee_name AS "assigneeName"
           FROM visible
           WHERE status = 'COMPLETED' AND manager_approved_at IS NOT NULL
           ORDER BY manager_approved_at DESC, id DESC
           LIMIT 1) latest) AS latest_interaction,
         (SELECT row_to_json(next) FROM (
           SELECT id AS "jobCardId", title, type, status,
                  scheduled_at AS "scheduledAt",
                  assigned_to AS "assigneeId", assignee_name AS "assigneeName"
           FROM visible
           WHERE status = ANY($${activePosition}::varchar[])
             AND scheduled_at IS NOT NULL AND scheduled_at >= $${nowPosition}
           ORDER BY scheduled_at ASC, created_at ASC, id ASC
           LIMIT 1) next) AS next_planned_work,
         (SELECT COUNT(*)::int FROM visible WHERE status = 'WAITING_APPROVAL') AS waiting_approval_count,
         (SELECT COUNT(*)::int FROM visible WHERE status = 'REVISION_REQUESTED') AS revision_requested_count,
         (SELECT row_to_json(meeting) FROM (
           SELECT id AS "jobCardId", meeting_at AS "meetingAt", outcome,
                  unsuccessful_reason_code AS "unsuccessfulReason",
                  meeting_summary AS "meetingSummary", next_follow_up_at AS "nextFollowUpAt"
           FROM visible
           WHERE type = 'SALES_MEETING' AND status = 'COMPLETED' AND outcome IS NOT NULL
           ORDER BY meeting_at DESC NULLS LAST,
                    manager_approved_at DESC NULLS LAST, id DESC
           LIMIT 1) meeting) AS latest_meeting_outcome,
         (SELECT row_to_json(child) FROM (
           SELECT id AS "jobCardId" FROM visible
           WHERE source_job_card_id IS NOT NULL
           ORDER BY created_at DESC, id DESC
           LIMIT 1) child) AS follow_up_child,
         ${sourceFallback}`,
      values,
    );
    return mapOperationalSummary(result.rows[0]);
  }

  private async listJobHistory(
    input: (CustomerJobHistoryQuery & { customerId: string })
      | (StaffJobHistoryQuery & { targetUserId: string }),
  ): Promise<PaginatedJobHistory> {
    const filter = historyWhere(input);
    const count = await this.pool.query<{ total: string }>(
      `SELECT COUNT(*)::text AS total FROM job_cards j ${HISTORY_JOINS}
       WHERE ${filter.clause}`,
      filter.values,
    );

    const limitPosition = filter.values.length + 1;
    const offsetPosition = filter.values.length + 2;
    const childCount = input.actor.role === 'STAFF'
      ? 'NULL::int AS child_count'
      : `(SELECT COUNT(*)::int FROM job_cards child
           WHERE child.organization_id = j.organization_id
             AND child.source_job_card_id = j.id) AS child_count`;
    const result = await this.pool.query<HistoryRow>(
      `SELECT ${HISTORY_ITEM_COLUMNS}, ${childCount}
       FROM job_cards j ${HISTORY_JOINS}
       WHERE ${filter.clause}
       ORDER BY j.created_at DESC, j.id DESC
       LIMIT $${limitPosition} OFFSET $${offsetPosition}`,
      [...filter.values, input.limit, input.offset],
    );
    return {
      items: result.rows.map(mapHistoryItem),
      total: Number(count.rows[0]?.total ?? 0),
      limit: input.limit,
      offset: input.offset,
    };
  }

  async findMeetingDetails(organizationId: string, jobCardId: string) {
    const result = await this.pool.query<MeetingDetailsJoinedRow>(
      `SELECT m.job_card_id, m.meeting_at, m.outcome, m.unsuccessful_reason_code,
              m.meeting_summary, m.next_follow_up_at, m.met_contact_id,
              ct.name AS met_contact_name, ct.title AS met_contact_title,
              ${MEETING_TYPED_COLUMNS}
         FROM job_card_meeting_details m
         LEFT JOIN contacts ct
           ON ct.organization_id = m.organization_id AND ct.id = m.met_contact_id
        WHERE m.organization_id = $1 AND m.job_card_id = $2`,
      [organizationId, jobCardId],
    );
    return result.rows[0] ? mapMeetingDetailsView(result.rows[0]) : null;
  }

  async findMeetingReadModel(organizationId: string, jobCardId: string, db: SqlExecutor = this.pool): Promise<MeetingReadModel | null> {
    const result = await db.query<MeetingTypedRow & {
      version: number; assigned_to: string | null; engagement_kind: string | null;
      meeting_at: Date | null; outcome: string | null; unsuccessful_reason_code: string | null;
      meeting_summary: string | null; next_follow_up_at: Date | null; met_contact_id: string | null;
      met_contact_name: string | null; met_contact_title: string | null;
      declaration_actor_id: string | null; declaration_customer_id: string | null;
      declaration_contact_id: string | null; declaration_at: Date | null;
      confirmed_effect_version: number | null; confirmed_effect_policy_version: number | null;
      confirmed_effect_signature: string | null; open_submission_id: string | null;
      last_submit_at: Date | null; approved_after_last_submit: boolean; has_submissions: boolean;
      status: string; last_submit_metadata: unknown; last_submit_submission_id: string | null;
      last_submit_submission_resolved: boolean;
    }>(
      `SELECT j.version, j.assigned_to, j.engagement_kind, j.status,
              lsa.metadata AS last_submit_metadata,
              lss.id AS last_submit_submission_id,
              (lss.id IS NOT NULL AND EXISTS (
                SELECT 1 FROM job_card_meeting_submission_resolutions rr
                 WHERE rr.organization_id = lss.organization_id AND rr.job_card_id = lss.job_card_id
                   AND rr.submission_id = lss.id
              )) AS last_submit_submission_resolved,
              m.meeting_at, m.outcome, m.unsuccessful_reason_code, m.meeting_summary,
              m.next_follow_up_at, m.met_contact_id,
              ct.name AS met_contact_name, ct.title AS met_contact_title,
              ${MEETING_TYPED_COLUMNS},
              m.declaration_actor_id, m.declaration_customer_id, m.declaration_contact_id,
              m.declaration_at, m.confirmed_effect_version, m.confirmed_effect_policy_version,
              m.confirmed_effect_signature, m.open_submission_id,
              ls.last_submit_at,
              (ls.last_submit_at IS NOT NULL AND EXISTS (
                SELECT 1 FROM job_card_activity_logs ap
                 WHERE ap.organization_id = j.organization_id AND ap.job_card_id = j.id
                   AND ap.event_type = 'JOB_APPROVED' AND ap.created_at > ls.last_submit_at
              )) AS approved_after_last_submit,
              EXISTS (
                SELECT 1 FROM job_card_meeting_submissions s
                 WHERE s.organization_id = j.organization_id AND s.job_card_id = j.id
              ) AS has_submissions
         FROM job_cards j
         JOIN job_card_meeting_details m
           ON m.organization_id = j.organization_id AND m.job_card_id = j.id
         LEFT JOIN contacts ct
           ON ct.organization_id = m.organization_id AND ct.id = m.met_contact_id
         LEFT JOIN LATERAL (
           SELECT max(a.created_at) AS last_submit_at
             FROM job_card_activity_logs a
            WHERE a.organization_id = j.organization_id AND a.job_card_id = j.id
              AND a.event_type = 'JOB_SUBMITTED_FOR_APPROVAL'
         ) ls ON true
         LEFT JOIN LATERAL (
           SELECT a.id, a.metadata
             FROM job_card_activity_logs a
            WHERE a.organization_id = j.organization_id AND a.job_card_id = j.id
              AND a.event_type = 'JOB_SUBMITTED_FOR_APPROVAL'
            ORDER BY a.created_at DESC, a.id DESC
            LIMIT 1
         ) lsa ON true
         LEFT JOIN job_card_meeting_submissions lss
           ON lss.organization_id = j.organization_id AND lss.job_card_id = j.id
          AND lss.submit_activity_id = lsa.id
        WHERE j.organization_id = $1 AND j.id = $2`,
      [organizationId, jobCardId],
    );
    const row = result.rows[0];
    if (!row) return null;
    return {
      jobCardVersion: row.version,
      assignedTo: row.assigned_to,
      engagementKind: row.engagement_kind,
      meetingAt: row.meeting_at?.toISOString() ?? null,
      outcome: row.outcome,
      unsuccessfulReason: row.unsuccessful_reason_code,
      meetingSummary: row.meeting_summary,
      nextFollowUpAt: row.next_follow_up_at?.toISOString() ?? null,
      metContactId: row.met_contact_id,
      metContactName: row.met_contact_name,
      metContactTitle: row.met_contact_title,
      typed: mapMeetingTypedState(row),
      declarationActorId: row.declaration_actor_id,
      declarationCustomerId: row.declaration_customer_id,
      declarationContactId: row.declaration_contact_id,
      declarationAt: row.declaration_at?.toISOString() ?? null,
      confirmedEffectVersion: row.confirmed_effect_version,
      confirmedEffectPolicyVersion: row.confirmed_effect_policy_version,
      confirmedEffectSignature: row.confirmed_effect_signature,
      openSubmissionId: row.open_submission_id,
      hasSubmitActivity: row.last_submit_at !== null,
      lastSubmitAt: row.last_submit_at?.toISOString() ?? null,
      approvedAfterLastSubmit: row.approved_after_last_submit,
      hasSubmissions: row.has_submissions,
      status: row.status,
      lastSubmitMetadata: row.last_submit_metadata,
      lastSubmitSubmissionId: row.last_submit_submission_id,
      lastSubmitSubmissionResolved: row.last_submit_submission_resolved,
    };
  }

  async listMeetingSubmissions(
    organizationId: string,
    jobCardId: string,
    beforeVersion: number | null,
    limit: number,
  ): Promise<{ hasAny: boolean; rows: MeetingSubmissionRaw[] }> {
    const result = await this.pool.query<{
      has_any: boolean; submission: Record<string, unknown> | null; submit_metadata: unknown;
      resolution: Record<string, unknown> | null; resolution_metadata: unknown;
    }>(
      `WITH page AS (
         SELECT to_jsonb(s) AS submission, a.metadata AS submit_metadata,
                to_jsonb(r) AS resolution, ra.metadata AS resolution_metadata,
                s.submitted_version
           FROM job_card_meeting_submissions s
           LEFT JOIN job_card_activity_logs a
             ON a.organization_id = s.organization_id AND a.job_card_id = s.job_card_id
            AND a.id = s.submit_activity_id
           LEFT JOIN job_card_meeting_submission_resolutions r
             ON r.organization_id = s.organization_id AND r.job_card_id = s.job_card_id
            AND r.submission_id = s.id
           LEFT JOIN job_card_activity_logs ra
             ON ra.organization_id = r.organization_id AND ra.job_card_id = r.job_card_id
            AND ra.id = r.resolution_activity_id
          WHERE s.organization_id = $1 AND s.job_card_id = $2
            AND ($3::integer IS NULL OR s.submitted_version < $3::integer)
          ORDER BY s.submitted_version DESC
          LIMIT $4
       )
       SELECT EXISTS (
                SELECT 1 FROM job_card_meeting_submissions x
                 WHERE x.organization_id = $1 AND x.job_card_id = $2
              ) AS has_any,
              page.submission, page.submit_metadata, page.resolution, page.resolution_metadata
         FROM (SELECT 1) one
         LEFT JOIN page ON true
        ORDER BY page.submitted_version DESC NULLS LAST`,
      [organizationId, jobCardId, beforeVersion, limit],
    );
    return {
      hasAny: result.rows[0]?.has_any ?? false,
      rows: result.rows.filter((row) => row.submission !== null).map((row) => ({
        submission: row.submission!,
        submitMetadata: row.submit_metadata,
        resolution: row.resolution,
        resolutionMetadata: row.resolution_metadata,
      })),
    };
  }

  async findMeetingSubmission(
    organizationId: string,
    jobCardId: string,
    submissionId: string,
    db: SqlExecutor = this.pool,
  ): Promise<MeetingSubmissionRaw | null> {
    const result = await db.query<{
      submission: Record<string, unknown>; submit_metadata: unknown;
      resolution: Record<string, unknown> | null; resolution_metadata: unknown;
    }>(
      `SELECT to_jsonb(s) AS submission, a.metadata AS submit_metadata,
              to_jsonb(r) AS resolution, ra.metadata AS resolution_metadata
         FROM job_card_meeting_submissions s
         LEFT JOIN job_card_activity_logs a
           ON a.organization_id = s.organization_id AND a.job_card_id = s.job_card_id
          AND a.id = s.submit_activity_id
         LEFT JOIN job_card_meeting_submission_resolutions r
           ON r.organization_id = s.organization_id AND r.job_card_id = s.job_card_id
          AND r.submission_id = s.id
         LEFT JOIN job_card_activity_logs ra
           ON ra.organization_id = r.organization_id AND ra.job_card_id = r.job_card_id
          AND ra.id = r.resolution_activity_id
        WHERE s.organization_id = $1 AND s.job_card_id = $2 AND s.id = $3`,
      [organizationId, jobCardId, submissionId],
    );
    const row = result.rows[0];
    return row ? {
      submission: row.submission,
      submitMetadata: row.submit_metadata,
      resolution: row.resolution,
      resolutionMetadata: row.resolution_metadata,
    } : null;
  }

  async getAssignee(organizationId: string, userId: string) {
    const result = await this.pool.query<{
      id: string; organization_id: string; role: JobCardAssignee['role']; is_active: boolean;
    }>(`SELECT id, organization_id, role, is_active FROM users
        WHERE organization_id = $1 AND id = $2`, [organizationId, userId]);
    const row = result.rows[0];
    return row ? { id: row.id, organizationId: row.organization_id, role: row.role, isActive: row.is_active } : null;
  }

  async getSubmissionCustomer(organizationId: string, customerId: string) {
    const result = await this.pool.query<{
      id: string;
      organization_id: string;
      status: SubmissionCustomer['status'];
    }>(
      `SELECT id, organization_id, status
         FROM customers
        WHERE organization_id = $1 AND id = $2`,
      [organizationId, customerId],
    );
    const row = result.rows[0];
    return row
      ? { id: row.id, organizationId: row.organization_id, status: row.status }
      : null;
  }

  async getSubmissionMeetingDetails(organizationId: string, jobCardId: string, db: SqlExecutor = this.pool) {
    const result = await db.query<SubmissionMeetingRow>(
      submissionMeetingSql, [organizationId, jobCardId],
    );
    return mapSubmissionMeeting(result.rows[0]);
  }

  async getSubmissionDeliveryItems(organizationId: string, jobCardId: string, db: SqlExecutor = this.pool) {
    const result = await db.query<DeliveryRow>(
      `SELECT ${DELIVERY_COLUMNS} FROM job_card_delivery_items
       WHERE organization_id=$1 AND job_card_id=$2 ORDER BY sort_order, created_at, id`,
      [organizationId, jobCardId]);
    return result.rows.map(mapDelivery);
  }

  async getWeeklyReportByJobId(organizationId: string, jobCardId: string) {
    return selectWeeklyReportByJob(this.pool, organizationId, jobCardId, false);
  }

  async listWeeklySourceWorkSnapshot(input: {
    organizationId: string;
    staffUserId: string;
    weekStart: Date;
    weekEnd: Date;
  }) {
    return selectWeeklySourceWork(this.pool, input);
  }

  async listWeeklyReportSubmissionRows(organizationId: string, reportId: string) {
    return selectWeeklySubmissions(this.pool, organizationId, reportId);
  }

  getWeeklyReportSubmissionBySeq(organizationId: string, reportId: string, seqNo: number) {
    return selectWeeklyReportSubmissionBySeq(this.pool, organizationId, reportId, seqNo);
  }

  async getUserDisplayName(organizationId: string, userId: string): Promise<string | null> {
    const result = await this.pool.query<{ name: string }>(
      `SELECT name FROM users WHERE organization_id = $1 AND id = $2`,
      [organizationId, userId],
    );
    return result.rows[0]?.name ?? null;
  }

  async executeTransaction<T>(work: (transaction: JobCardTransaction) => Promise<T>, purpose?: 'card-patch') {
    const client = await this.pool.connect();
    let rollbackFailed = false;
    try {
      await client.query('BEGIN');
      // Generic PATCH has no critical-action claim. Fence it before its
      // first card read without requiring HTTP context for readers or workers.
      if (purpose === 'card-patch') await this.admission?.check(client);
      const result = await work(new PostgresJobCardTransaction(client, false, this.lockedSource(client)));
      await client.query('COMMIT');
      return result;
    } catch (error) {
      // Keep the original failure authoritative and never return a connection
      // whose ROLLBACK failed to the pool.
      try {
        await client.query('ROLLBACK');
      } catch {
        rollbackFailed = true;
      }
      if (error instanceof Error && /^OUTCOME_/.test(error.message)) {
        throw new AppError('VERSION_CONFLICT', 409, 'Sonuç incelemesiyle çelişen işlem. Kartı yenileyin.', {
          reason: 'OUTCOME_REVIEW_CONFLICT',
        });
      }
      throw error;
    } finally { client.release(rollbackFailed); }
  }

  async listDeliveryItems(organizationId: string, jobCardId: string) {
    const result = await this.pool.query<DeliveryRow>(
      `SELECT ${DELIVERY_COLUMNS} FROM job_card_delivery_items
       WHERE organization_id=$1 AND job_card_id=$2 ORDER BY sort_order, created_at, id`,
      [organizationId, jobCardId]);
    return result.rows.map(mapDelivery);
  }

  async listActivity(organizationId: string, jobCardId: string, page: PageQuery) {
    const legacyFilter = page.includeSaleCapability === false ? " AND event_type NOT LIKE 'SALE_%'" : '';
    const count = await this.pool.query<{ total: number }>(
      `SELECT COUNT(*)::int AS total FROM job_card_activity_logs
       WHERE organization_id=$1 AND job_card_id=$2${legacyFilter}`,
      [organizationId, jobCardId],
    );
    const result = await this.pool.query<{
      id: string; job_card_id: string; actor_id: string | null; actor_name: string | null;
      event_type: JobCardActivityEvent; old_value: unknown; new_value: unknown; metadata: unknown;
      client_action_id: string | null; created_at: Date;
      location_outcome: 'CAPTURED' | 'UNAVAILABLE' | null;
      location_failure_reason: LocationFailureReason | null;
      location_accuracy_meters: string | null;
      location_captured_at: Date | null;
      location_approximate_label: string | null;
      location_geocoding_provider: 'GOOGLE' | null;
      location_reference_activity_id: string | null;
      location_distance_meters: string | null;
      location_comparison_outcome: JobActionLocationComparisonOutcome | null;
    }>(`SELECT a.id, a.job_card_id, a.actor_id, u.name AS actor_name, a.event_type,
              a.old_value, a.new_value, a.metadata, a.client_action_id, a.created_at,
              l.capture_outcome AS location_outcome,
              l.failure_reason AS location_failure_reason,
              l.accuracy_meters AS location_accuracy_meters,
              l.captured_at AS location_captured_at,
              l.approximate_label AS location_approximate_label,
              l.geocoding_provider AS location_geocoding_provider,
              l.reference_activity_id AS location_reference_activity_id,
              l.distance_meters AS location_distance_meters,
              l.comparison_outcome AS location_comparison_outcome
       FROM job_card_activity_logs a
       LEFT JOIN users u
         ON u.organization_id = a.organization_id AND u.id = a.actor_id
       LEFT JOIN job_action_locations l
         ON l.organization_id = a.organization_id AND l.activity_id = a.id
       WHERE a.organization_id=$1 AND a.job_card_id=$2${legacyFilter}
       ORDER BY a.created_at DESC, a.id DESC
       LIMIT $3 OFFSET $4`, [organizationId, jobCardId, page.limit, page.offset]);
    return {
      items: result.rows.map((row) => ({
        id: row.id, jobCardId: row.job_card_id, actorId: row.actor_id, actorName: row.actor_name,
        eventType: row.event_type, oldValue: row.old_value, newValue: row.new_value,
        metadata: row.metadata, clientActionId: row.client_action_id, createdAt: row.created_at,
        startLocation: row.location_outcome === 'CAPTURED'
          && row.location_accuracy_meters !== null && row.location_captured_at !== null
          ? {
              outcome: 'CAPTURED' as const,
              approximateLabel: row.location_approximate_label,
              accuracyMeters: Number(row.location_accuracy_meters),
              capturedAt: row.location_captured_at,
              geocodingProvider: row.location_geocoding_provider === 'GOOGLE'
                ? 'GOOGLE' as const
                : null,
              comparison: row.location_comparison_outcome !== null
                && row.location_reference_activity_id !== null
                && row.location_distance_meters !== null
                ? {
                    referenceActivityId: row.location_reference_activity_id,
                    distanceMeters: Number(row.location_distance_meters),
                    outcome: row.location_comparison_outcome,
                  }
                : null,
            }
          : row.location_outcome === 'UNAVAILABLE' && row.location_failure_reason !== null
            ? { outcome: 'UNAVAILABLE' as const, reason: row.location_failure_reason }
            : null,
      })),
      total: Number(count.rows[0]?.total ?? 0),
      limit: page.limit,
      offset: page.offset,
    };
  }

  async listOverdueIncidents(
    organizationId: string,
    jobCardId: string,
    page: PageQuery,
  ): Promise<Paginated<PersistedOverdueIncident>> {
    const count = await this.pool.query<{ total: number }>(
      `SELECT COUNT(*)::int AS total FROM job_card_overdue_incidents
       WHERE organization_id=$1 AND job_card_id=$2`,
      [organizationId, jobCardId],
    );
    const result = await this.pool.query<OverdueIncidentRow>(
      `SELECT i.id, i.organization_id, i.job_card_id, i.delay_type, i.episode_no,
              i.schedule_revision_no, i.deadline_at, i.breached_at,
              i.accountable_user_id, au.name AS accountable_user_name,
              i.accountable_role, i.accountable_source, i.source, i.recorded_at,
              i.recovered_at, i.recovery_actor_user_id, ru.name AS recovery_actor_user_name,
              i.ended_at, i.ended_by_user_id, eu.name AS ended_by_user_name,
              i.end_reason, i.end_note, i.ended_by_schedule_revision_no
         FROM job_card_overdue_incidents i
         LEFT JOIN users au
           ON au.organization_id = i.organization_id AND au.id = i.accountable_user_id
         LEFT JOIN users ru
           ON ru.organization_id = i.organization_id AND ru.id = i.recovery_actor_user_id
         LEFT JOIN users eu
           ON eu.organization_id = i.organization_id AND eu.id = i.ended_by_user_id
        WHERE i.organization_id=$1 AND i.job_card_id=$2
        ORDER BY i.breached_at DESC, i.id DESC
        LIMIT $3 OFFSET $4`, [organizationId, jobCardId, page.limit, page.offset]);
    return {
      items: result.rows.map(mapPersistedOverdueIncident),
      total: Number(count.rows[0]?.total ?? 0),
      limit: page.limit,
      offset: page.offset,
    };
  }

  /**
   * OVR-4 lock-free reads delegate to the same SELECTs as the locked
   * transaction variants (short-lived pooled connection, no row lock), so
   * staff detail reads never contend with lifecycle writes and the two paths
   * cannot drift apart.
   */
  private async withTransactionRead<T>(
    read: (transaction: PostgresJobCardTransaction) => Promise<T>,
  ): Promise<T> {
    const client = await this.pool.connect();
    try {
      return await read(new PostgresJobCardTransaction(client, false, this.meetingSource));
    } finally {
      client.release();
    }
  }

  async getOpenLateSubmissionIncidents(
    organizationId: string,
    jobCardId: string,
  ): Promise<readonly PersistedOverdueIncident[]> {
    return this.withTransactionRead((tx) =>
      tx.listOpenLateSubmissionIncidents(organizationId, jobCardId));
  }

  async getOverdueNotificationDelivery(input: {
    organizationId: string;
    incidentId: string;
    kind: OverdueReminderKind;
  }): Promise<OverdueNotificationDelivery | null> {
    return this.withTransactionRead((tx) => tx.getOverdueNotificationDelivery(input));
  }

  async listSubmissionRemindersForIncident(
    organizationId: string,
    jobCardId: string,
    incidentId: string,
  ): Promise<readonly SubmissionReminderRecord[]> {
    return this.withTransactionRead((tx) =>
      tx.listSubmissionRemindersForIncident(organizationId, jobCardId, incidentId));
  }

  async listSubmissionReminderStats(
    organizationId: string,
    jobCardId: string,
  ): Promise<readonly SubmissionReminderIncidentStats[]> {
    return this.withTransactionRead((tx) =>
      tx.listSubmissionReminderStats(organizationId, jobCardId));
  }

  // OVR-4: the locked transaction already implements the write-side
  // variants; the pool-level write entry point is executeTransaction, so no
  // pool-level insert methods are needed here.

  /**
   * OVR-3 candidate discovery prefilter for one delay type.
   *
   * This is deliberately *only* a prefilter. It returns bounded,
   * deterministically ordered rows that could carry a clock-only breach and
   * excludes rows whose incident — for the revision/episode identity the
   * shared producer would resolve — already exists. Final eligibility is
   * always re-evaluated under the JobCard lock through that producer.
   *
   * The boundary expressions come from the domain renderers so the +1ms
   * submission step, the due-date local-midnight fallback and the 24h approval
   * threshold keep exactly one owner (see `overdue-incidents.ts`).
   *
   * Evidence prefilters (acceptance present and a revision exists, activation
   * provable, SUBMITTED fact present) keep the candidate set productive: a row
   * whose required evidence can never be proven is never returned, so it
   * cannot starve later candidates out of the bounded batch.
   */
  async listOverdueBreachCandidates(input: {
    delayType: OverdueIncidentDelayType;
    scanTime: Date;
    limit: number;
  }): Promise<readonly OverdueScanCandidate[]> {
    const currentRevisionSql = `(
      SELECT MAX(r2.revision_no) FROM job_card_schedule_revisions r2
       WHERE r2.organization_id = j.organization_id AND r2.job_card_id = j.id)`;
    const nextEpisodeSql = `(
      SELECT COALESCE(MAX(f.seq_no), 0) + 1 FROM job_card_accountability_facts f
       WHERE f.organization_id = j.organization_id AND f.job_card_id = j.id
         AND f.fact_type = 'SUBMITTED')`;
    let sql: string;
    let values: unknown[];
    switch (input.delayType) {
      case 'LATE_START': {
        sql = `SELECT j.organization_id, j.id AS job_card_id
          FROM job_cards j
         WHERE j.status = 'ACCEPTED'
           AND j.accepted_at IS NOT NULL
           AND j.scheduled_ends_at IS NOT NULL
           AND ${lateStartBoundarySql({ scheduledEndsAt: 'j.scheduled_ends_at' })} <= $2
           AND EXISTS (
             SELECT 1 FROM job_card_schedule_revisions r
              WHERE r.organization_id = j.organization_id AND r.job_card_id = j.id)
           AND NOT EXISTS (
             SELECT 1 FROM job_card_overdue_incidents i
              WHERE i.organization_id = j.organization_id AND i.job_card_id = j.id
                AND i.delay_type = 'LATE_START' AND i.episode_no = 1
                AND i.schedule_revision_no = ${currentRevisionSql}
                AND i.recovered_at IS NULL AND i.ended_at IS NULL)
         ORDER BY j.scheduled_ends_at ASC, j.id ASC
         LIMIT $1`;
        values = [input.limit, input.scanTime];
        break;
      }
      case 'LATE_SUBMISSION': {
        // OVR-5 (§3.6): the evaluated (next) episode's correction deadline is
        // read from its activation row and rendered by the single SQL owner,
        // so the prefilter cannot drift from the TypeScript evaluator. The
        // activation row is unique per (job, episode), so the join cannot
        // duplicate candidates.
        const firstLateSql = submissionBreachInstantSql(effectiveSubmissionDeadlineSql({
          scheduledEndsAt: 'j.scheduled_ends_at',
          scheduledAt: 'j.scheduled_at',
          type: 'j.type',
          dueDate: 'j.due_date',
          timezone: 'o.timezone',
          requestTime: '$2',
          correctionDueAt: 'a.correction_due_at',
        }));
        sql = `SELECT j.organization_id, j.id AS job_card_id
          FROM job_cards j
          JOIN organizations o ON o.id = j.organization_id
          LEFT JOIN job_card_submission_episode_activations a
            ON a.organization_id = j.organization_id AND a.job_card_id = j.id
           AND a.episode_no = ${nextEpisodeSql}
         WHERE j.status IN ('IN_PROGRESS', 'REVISION_REQUESTED')
           AND ${firstLateSql} <= $2
           AND EXISTS (
             SELECT 1 FROM job_card_schedule_revisions r
              WHERE r.organization_id = j.organization_id AND r.job_card_id = j.id)
           AND (
             (a.activated_at IS NOT NULL AND a.activated_at <= $2)
             -- Parity with the scanner's allowStartedAtFallback: the mutable
             -- started_at proves only a modern initial episode, i.e. while the
             -- job is still IN_PROGRESS. A REVISION_REQUESTED legacy row has
             -- no provable activation and is permanently unprovable, so it
             -- must never occupy a bounded batch and starve later breaches.
             OR (${nextEpisodeSql} = 1 AND j.status = 'IN_PROGRESS'
                 AND j.started_at IS NOT NULL AND j.started_at <= $2))
           AND NOT EXISTS (
             SELECT 1 FROM job_card_overdue_incidents i
              WHERE i.organization_id = j.organization_id AND i.job_card_id = j.id
                AND i.delay_type = 'LATE_SUBMISSION'
                AND i.episode_no = ${nextEpisodeSql}
                AND i.schedule_revision_no = ${currentRevisionSql}
                AND i.recovered_at IS NULL AND i.ended_at IS NULL)
         ORDER BY ${firstLateSql} ASC, j.id ASC
         LIMIT $1`;
        values = [input.limit, input.scanTime];
        break;
      }
      case 'APPROVAL_WAIT': {
        sql = `SELECT j.organization_id, j.id AS job_card_id
          FROM job_cards j
         CROSS JOIN LATERAL (
           SELECT f.seq_no, f.occurred_at, f.schedule_revision_no
             FROM job_card_accountability_facts f
            WHERE f.organization_id = j.organization_id AND f.job_card_id = j.id
              AND f.fact_type = 'SUBMITTED'
            ORDER BY f.seq_no DESC
            LIMIT 1) fact
         WHERE j.status = 'WAITING_APPROVAL'
           AND ${approvalWaitBoundarySql({
             submittedAt: 'fact.occurred_at',
             hoursParameter: '$3',
           })} <= $2
           AND EXISTS (
             SELECT 1 FROM job_card_schedule_revisions r
              WHERE r.organization_id = j.organization_id AND r.job_card_id = j.id
                AND r.revision_no = fact.schedule_revision_no)
           AND NOT EXISTS (
             SELECT 1 FROM job_card_overdue_incidents i
              WHERE i.organization_id = j.organization_id AND i.job_card_id = j.id
                AND i.delay_type = 'APPROVAL_WAIT'
                AND i.schedule_revision_no = fact.schedule_revision_no
                AND i.episode_no = fact.seq_no
                AND i.recovered_at IS NULL AND i.ended_at IS NULL)
         ORDER BY fact.occurred_at ASC, j.id ASC
         LIMIT $1`;
        values = [input.limit, input.scanTime, APPROVAL_WAIT_BREACH_HOURS];
        break;
      }
    }
    const result = await this.pool.query<{ organization_id: string; job_card_id: string }>(
      sql, values,
    );
    return result.rows.map((row) => ({
      organizationId: row.organization_id,
      jobCardId: row.job_card_id,
    }));
  }

  /**
   * OVR-4 bounded candidate discovery: jobs with at least one open
   * LATE_SUBMISSION episode that is due for an automatic kind without durable
   * delivery state. A staff-only episode also needs a currently provable STAFF
   * recipient, so a permanently unprovable assignee cannot occupy every
   * bounded batch while other jobs wait. Completed, not-yet-due and recovered
   * episodes never consume a batch slot, and a job with an OPEN
   * change/termination request is excluded entirely (JOB-010 release 2a).
   * This is a scheduling prefilter only: the worker rechecks due-ness, the
   * open request, recipient provability and delivery state under the JobCard
   * lock before sending anything.
   */
  async listDueOpenSubmissionLateEpisodes(input: {
    scanTime: Date;
    timing: ResolvedOverdueReminderTiming;
    limit: number;
    notificationWindow?: NotificationWindowPolicy;
  }): Promise<readonly OverdueScanCandidate[]> {
    // Cutoffs are derived from the resolved domain timing by the policy-owned
    // helper. SQL receives instants, not another copy of the delays.
    const staffDueAt = overdueReminderDueCutoff(input.scanTime, input.timing.staffReminderDelayMs);
    const escalationDueAt = overdueReminderDueCutoff(input.scanTime, input.timing.escalationDelayMs);
    // OVR-6 §3.6: the sending window is a discovery prefilter. A quiet
    // organization contributes no candidates at all, so it can never occupy a
    // bounded batch slot; the worker re-checks the window under the lock.
    const window = (input.notificationWindow ?? DEFAULT_NOTIFICATION_WINDOW).sql({
      instant: '$2::timestamptz',
      timezone: 'org.timezone',
    });
    const ordered = await this.pool.query<{ organization_id: string; job_card_id: string }>(
      `WITH actionable_episodes AS (
         SELECT i.organization_id, i.job_card_id, i.breached_at
           FROM job_card_overdue_incidents i
           JOIN job_cards j
             ON j.organization_id = i.organization_id
            AND j.id = i.job_card_id
           JOIN organizations org
             ON org.id = j.organization_id
          WHERE i.delay_type = 'LATE_SUBMISSION'
            AND i.recovered_at IS NULL
            AND i.ended_at IS NULL
            AND j.status IN ('IN_PROGRESS', 'REVISION_REQUESTED')
            -- OVR-6 §3: a due notification waits while the organization is
            -- outside its sending window. Not a candidate, not counted.
            -- The explicit $2 bound also keeps the scan instant a typed,
            -- always-referenced parameter when a test injects the always-open
            -- policy.
            AND i.breached_at <= $2::timestamptz
            AND ${window}
            -- JOB-010 release 2a (D1 §5): while a change/termination request
            -- is OPEN, automatic OVR-4 reminders stop for that job. The
            -- incident is never closed or rewritten; only the automatic
            -- senders pause, and the manual manager reminder stays allowed.
            AND NOT EXISTS (
              SELECT 1
                FROM job_card_change_requests change_request
               WHERE change_request.organization_id = j.organization_id
                 AND change_request.job_card_id = j.id
                 AND change_request.state = 'OPEN'
            )
            AND (
              (
                i.breached_at <= $3
                AND EXISTS (
                  SELECT 1
                    FROM users assignee
                   WHERE assignee.organization_id = j.organization_id
                     AND assignee.id = j.assigned_to
                     AND assignee.is_active
                     AND assignee.role = 'STAFF'
                )
                -- OVR-5 (§4.9): a delivery kind is due only while no delivery
                -- of that kind references an incident of this episode that is
                -- still open. An ended obligation therefore frees the kind
                -- for a later breach of the same episode, while a shift of
                -- the canonical open row alone cannot start a second cycle.
                AND NOT EXISTS (
                  SELECT 1
                    FROM job_card_overdue_notification_deliveries staff_delivery
                    JOIN job_card_overdue_incidents staff_incident
                      ON staff_incident.organization_id = staff_delivery.organization_id
                     AND staff_incident.id = staff_delivery.incident_id
                   WHERE staff_delivery.organization_id = i.organization_id
                     AND staff_delivery.job_card_id = i.job_card_id
                     AND staff_delivery.delay_type = i.delay_type
                     AND staff_delivery.episode_no = i.episode_no
                     AND staff_delivery.kind = 'STAFF_REMINDER'
                     AND staff_incident.recovered_at IS NULL
                     AND staff_incident.ended_at IS NULL
                )
              ) OR (
                i.breached_at <= $4
                AND NOT EXISTS (
                  SELECT 1
                    FROM job_card_overdue_notification_deliveries escalation_delivery
                    JOIN job_card_overdue_incidents escalation_incident
                      ON escalation_incident.organization_id = escalation_delivery.organization_id
                     AND escalation_incident.id = escalation_delivery.incident_id
                   WHERE escalation_delivery.organization_id = i.organization_id
                     AND escalation_delivery.job_card_id = i.job_card_id
                     AND escalation_delivery.delay_type = i.delay_type
                     AND escalation_delivery.episode_no = i.episode_no
                     AND escalation_delivery.kind = 'MANAGEMENT_ESCALATION'
                     AND escalation_incident.recovered_at IS NULL
                     AND escalation_incident.ended_at IS NULL
                )
              )
            )
       )
       SELECT organization_id, job_card_id
         FROM actionable_episodes
        GROUP BY organization_id, job_card_id
        ORDER BY MIN(breached_at) ASC, organization_id ASC, job_card_id ASC
        LIMIT $1`,
      [input.limit, input.scanTime, staffDueAt, escalationDueAt],
    );
    return ordered.rows.map((row) => ({
      organizationId: row.organization_id,
      jobCardId: row.job_card_id,
    }));
  }

  /**
   * OVR-6 §4/§7.2 start-reminder discovery. Prefilter only: the worker
   * re-checks status, planned start, `started_at`, the assignee's activity and
   * the OPEN change request under the users -> JobCard lock order before
   * writing anything. Quiet organizations are excluded here and never counted.
   */
  async listDueStartReminderCandidates(input: {
    scanTime: Date;
    cutoff: Date;
    limit: number;
    notificationWindow: NotificationWindowPolicy;
  }): Promise<readonly StartReminderCandidate[]> {
    const window = input.notificationWindow.sql({
      instant: '$2::timestamptz',
      timezone: 'org.timezone',
    });
    const result = await this.pool.query<{
      organization_id: string; job_card_id: string; scheduled_at: Date; assigned_to: string;
    }>(
      `SELECT j.organization_id, j.id AS job_card_id, j.scheduled_at, j.assigned_to
         FROM job_cards j
         JOIN organizations org ON org.id = j.organization_id
        WHERE j.status = 'ACCEPTED'
          AND j.scheduled_at IS NOT NULL
          AND j.started_at IS NULL
          AND j.scheduled_at <= $3
          -- The explicit $2 bound keeps the scan instant a typed,
          -- always-referenced parameter under the always-open test policy.
          AND j.scheduled_at <= $2::timestamptz
          AND ${window}
          AND EXISTS (
            SELECT 1
              FROM users assignee
             WHERE assignee.organization_id = j.organization_id
               AND assignee.id = j.assigned_to
               AND assignee.is_active
               AND assignee.role = 'STAFF'
          )
          AND NOT EXISTS (
            SELECT 1
              FROM job_card_change_requests change_request
             WHERE change_request.organization_id = j.organization_id
               AND change_request.job_card_id = j.id
               AND change_request.state = 'OPEN'
          )
          AND NOT EXISTS (
            SELECT 1
              FROM job_card_lateness_alert_deliveries delivery
             WHERE delivery.organization_id = j.organization_id
               AND delivery.job_card_id = j.id
               AND delivery.kind = 'START_REMINDER'
               AND delivery.planned_start_at = j.scheduled_at
               AND delivery.recipient_user_id = j.assigned_to
          )
        ORDER BY j.scheduled_at ASC, j.organization_id ASC, j.id ASC
        LIMIT $1`,
      [input.limit, input.scanTime, input.cutoff],
    );
    return result.rows.map((row) => ({
      organizationId: row.organization_id,
      jobCardId: row.job_card_id,
      plannedStartAt: row.scheduled_at,
      assignedTo: row.assigned_to,
    }));
  }

  /**
   * OVR-6 §5/§7.2 approval-wait alert discovery. Prefilter only: the worker
   * re-reads the incident and the job state under the lock.
   */
  async listOpenApprovalWaitAlertCandidates(input: {
    scanTime: Date;
    limit: number;
    notificationWindow: NotificationWindowPolicy;
  }): Promise<readonly ApprovalWaitAlertCandidate[]> {
    const window = input.notificationWindow.sql({
      instant: '$2::timestamptz',
      timezone: 'org.timezone',
    });
    const result = await this.pool.query<{
      organization_id: string; job_card_id: string; incident_id: string; breached_at: Date;
    }>(
      `SELECT i.organization_id, i.job_card_id, i.id AS incident_id, i.breached_at
         FROM job_card_overdue_incidents i
         JOIN job_cards j
           ON j.organization_id = i.organization_id
          AND j.id = i.job_card_id
         JOIN organizations org ON org.id = j.organization_id
        WHERE i.delay_type = 'APPROVAL_WAIT'
          AND i.recovered_at IS NULL
          AND i.ended_at IS NULL
          AND j.status = 'WAITING_APPROVAL'
          -- Typed, always-referenced scan instant (see the start reminder).
          AND i.breached_at <= $2::timestamptz
          AND ${window}
          AND NOT EXISTS (
            SELECT 1
              FROM job_card_change_requests change_request
             WHERE change_request.organization_id = j.organization_id
               AND change_request.job_card_id = j.id
               AND change_request.state = 'OPEN'
          )
          AND NOT EXISTS (
            SELECT 1
              FROM job_card_lateness_alert_deliveries delivery
             WHERE delivery.organization_id = i.organization_id
               AND delivery.job_card_id = i.job_card_id
               AND delivery.kind = 'APPROVAL_WAIT_ALERT'
               AND delivery.incident_id = i.id
          )
        ORDER BY i.breached_at ASC, i.organization_id ASC, i.job_card_id ASC, i.id ASC
        LIMIT $1`,
      [input.limit, input.scanTime],
    );
    return result.rows.map((row) => ({
      organizationId: row.organization_id,
      jobCardId: row.job_card_id,
      incidentId: row.incident_id,
      breachedAt: row.breached_at,
    }));
  }

  /**
   * OVR-6 §6/§7.2 unaccepted past-start alert discovery. The list predicate is
   * the shared renderer, so the worker alerts on exactly what management sees.
   */
  async listUnacceptedPastStartAlertCandidates(input: {
    scanTime: Date;
    limit: number;
    notificationWindow: NotificationWindowPolicy;
  }): Promise<readonly PendingAcceptanceAlertCandidate[]> {
    const window = input.notificationWindow.sql({
      instant: '$2::timestamptz',
      timezone: 'org.timezone',
    });
    // Cross-organization discovery: no tenant term, exactly like the OVR-4
    // discovery query. The read endpoint adds it ($1).
    const predicate = unacceptedPastStartSql({
      requestTime: '$2::timestamptz',
      job: 'j',
      latest: 'latest',
    });
    const result = await this.pool.query<{
      organization_id: string; job_card_id: string; scheduled_at: Date;
    }>(
      `SELECT j.organization_id, j.id AS job_card_id, j.scheduled_at
         FROM job_cards j
         LEFT JOIN ${latestAssignmentOfferLateralSql({ job: 'j', latest: 'latest' })} ON TRUE
         JOIN organizations org ON org.id = j.organization_id
        WHERE ${predicate}
          AND ${window}
          AND NOT EXISTS (
            SELECT 1
              FROM job_card_change_requests change_request
             WHERE change_request.organization_id = j.organization_id
               AND change_request.job_card_id = j.id
               AND change_request.state = 'OPEN'
          )
          AND NOT EXISTS (
            SELECT 1
              FROM job_card_lateness_alert_deliveries delivery
             WHERE delivery.organization_id = j.organization_id
               AND delivery.job_card_id = j.id
               AND delivery.kind = 'PENDING_ACCEPTANCE_ALERT'
               AND delivery.planned_start_at = j.scheduled_at
          )
        ORDER BY j.scheduled_at ASC, j.organization_id ASC, j.id ASC
        LIMIT $1`,
      [input.limit, input.scanTime],
    );
    return result.rows.map((row) => ({
      organizationId: row.organization_id,
      jobCardId: row.job_card_id,
      plannedStartAt: row.scheduled_at,
    }));
  }

  /**
   * OVR-4 manager operational list: one row per open LATE_SUBMISSION
   * episode with navigation context. The incident columns describe the
   * canonical (earliest open) breach; job/customer/staff columns are read at
   * the query instant and never rewrite history.
   */
  async listOpenSubmissionLate(input: {
    organizationId: string;
    limit: number;
    offset: number;
  }): Promise<{ items: readonly OpenSubmissionLateRow[]; total: number }> {
    const count = await this.pool.query<{ total: number }>(
      `SELECT COUNT(*)::int AS total FROM (
         SELECT DISTINCT j.id
           FROM job_cards j
           JOIN job_card_overdue_incidents i
             ON i.organization_id = j.organization_id
            AND i.job_card_id = j.id
            AND i.delay_type = 'LATE_SUBMISSION'
            AND i.recovered_at IS NULL
            AND i.ended_at IS NULL
          WHERE j.organization_id = $1
            AND j.status IN ('IN_PROGRESS', 'REVISION_REQUESTED')
       ) open_jobs`,
      [input.organizationId],
    );
    const result = await this.pool.query<{
      organization_id: string; job_card_id: string; job_title: string;
      episode_no: number; schedule_revision_no: number; incident_id: string;
      deadline_at: Date; breached_at: Date;
      staff_id: string; staff_name: string | null;
      customer_id: string | null; customer_name: string | null;
    }>(
      `SELECT j.organization_id, j.id AS job_card_id, j.title AS job_title,
              open_ep.episode_no, open_ep.schedule_revision_no,
              open_ep.incident_id, open_ep.deadline_at, open_ep.breached_at,
              j.assigned_to AS staff_id, u.name AS staff_name,
              j.customer_id AS customer_id, c.name AS customer_name
         FROM job_cards j
         JOIN LATERAL (
           SELECT i.episode_no, i.schedule_revision_no, i.id AS incident_id,
                  i.deadline_at, i.breached_at
             FROM job_card_overdue_incidents i
            WHERE i.organization_id = j.organization_id
              AND i.job_card_id = j.id
              AND i.delay_type = 'LATE_SUBMISSION'
              AND i.recovered_at IS NULL
              AND i.ended_at IS NULL
            ORDER BY i.breached_at ASC, i.id ASC
            LIMIT 1
         ) open_ep ON TRUE
         LEFT JOIN users u
           ON u.organization_id = j.organization_id AND u.id = j.assigned_to
         LEFT JOIN customers c
           ON c.organization_id = j.organization_id AND c.id = j.customer_id
        WHERE j.organization_id = $1
          AND j.status IN ('IN_PROGRESS', 'REVISION_REQUESTED')
        ORDER BY open_ep.breached_at ASC, j.id ASC
        LIMIT $2 OFFSET $3`,
      [input.organizationId, input.limit, input.offset],
    );
    return {
      items: result.rows.map((row) => ({
        organizationId: row.organization_id,
        jobCardId: row.job_card_id,
        jobTitle: row.job_title,
        episodeNo: Number(row.episode_no),
        scheduleRevisionNo: Number(row.schedule_revision_no),
        incidentId: row.incident_id,
        deadlineAt: row.deadline_at,
        breachedAt: row.breached_at,
        staffId: row.staff_id,
        staffName: row.staff_name,
        customerId: row.customer_id,
        customerName: row.customer_name,
      })),
      total: Number(count.rows[0]?.total ?? 0),
    };
  }

  /**
   * JOB-010 release 2a: the OPEN change/termination request of one job. It
   * never changes the JobCard, so this read is the whole decision surface and
   * the OVR-4 exclusion fact.
   */
  async getOpenChangeRequest(
    organizationId: string,
    jobCardId: string,
  ): Promise<ChangeRequestRecord | null> {
    const result = await this.pool.query<ChangeRequestRow>(
      `${CHANGE_REQUEST_SELECT}
        WHERE organization_id = $1 AND job_card_id = $2 AND state = 'OPEN'
        LIMIT 1`,
      [organizationId, jobCardId],
    );
    return result.rows[0] ? mapChangeRequest(result.rows[0]) : null;
  }

  /**
   * JOB-010 release 2a management decision list: one row per OPEN request,
   * oldest first, with the navigation context a decision needs. Job, user and
   * customer columns are read at the query instant; request history is never
   * rewritten by this projection.
   */
  async listOpenChangeRequests(input: {
    organizationId: string;
    limit: number;
    offset: number;
  }): Promise<{ items: readonly OpenChangeRequestRow[]; total: number }> {
    const count = await this.pool.query<{ total: number }>(
      `SELECT COUNT(*)::int AS total
         FROM job_card_change_requests cr
        WHERE cr.organization_id = $1 AND ${openChangeRequestStateSql('cr')}`,
      [input.organizationId],
    );
    const result = await this.pool.query<{
      change_request_id: string; job_card_id: string; job_title: string;
      job_type: JobCardType; job_status: JobCardStatus;
      reason_code: JobChangeRequestReasonCode; reason_text: string;
      requested_at: Date; requested_by_id: string; requested_by_name: string | null;
      customer_id: string | null; customer_name: string | null;
    }>(
      `SELECT cr.id AS change_request_id, cr.job_card_id,
              j.title AS job_title, j.type AS job_type, j.status AS job_status,
              cr.reason_code, cr.reason_text, cr.requested_at,
              u.id AS requested_by_id, u.name AS requested_by_name,
              c.id AS customer_id, c.name AS customer_name
         FROM job_card_change_requests cr
         JOIN job_cards j
           ON j.organization_id = cr.organization_id
          AND j.id = cr.job_card_id
         JOIN users u
           ON u.organization_id = cr.organization_id
          AND u.id = cr.requested_by
         LEFT JOIN customers c
           ON c.organization_id = j.organization_id
          AND c.id = j.customer_id
        WHERE cr.organization_id = $1
          AND ${openChangeRequestStateSql('cr')}
        ORDER BY cr.requested_at ASC, cr.id ASC
        LIMIT $2 OFFSET $3`,
      [input.organizationId, input.limit, input.offset],
    );
    return {
      items: result.rows.map((row) => ({
        organizationId: input.organizationId,
        changeRequestId: row.change_request_id,
        jobCardId: row.job_card_id,
        jobTitle: row.job_title,
        jobType: row.job_type,
        jobStatus: row.job_status,
        reasonCode: row.reason_code,
        reasonText: row.reason_text,
        requestedAt: row.requested_at,
        requestedById: row.requested_by_id,
        requestedByName: row.requested_by_name,
        customerId: row.customer_id,
        customerName: row.customer_name,
      })),
      total: Number(count.rows[0]?.total ?? 0),
    };
  }

  /**
   * JOB-010 release 2b expiry/reminder discovery. A prefilter only: the
   * worker re-reads the offer and the in-flight lifecycle reservations under
   * the JobCard row lock before writing anything. Candidates are OPEN offers
   * whose reminder half-point or acceptance deadline has been reached.
   */
  async listDueAssignmentOfferCandidates(input: {
    scanTime: Date;
    limit: number;
  }): Promise<readonly OverdueScanCandidate[]> {
    const result = await this.pool.query<{ organization_id: string; job_card_id: string }>(
      `SELECT o.organization_id, o.job_card_id
         FROM job_card_assignment_offers o
         JOIN job_cards j
           ON j.organization_id = o.organization_id AND j.id = o.job_card_id
        WHERE o.state = 'OPEN'
          AND j.status = 'NEW'
          AND (
            $1::timestamptz >= o.acceptance_due_at
            OR $1::timestamptz >= o.opened_at
               + (o.acceptance_due_at - o.opened_at) / 2
          )
        ORDER BY o.acceptance_due_at ASC, o.id ASC
        LIMIT $2`,
      [input.scanTime, input.limit],
    );
    return result.rows.map((row) => ({
      organizationId: row.organization_id,
      jobCardId: row.job_card_id,
    }));
  }

  /**
   * JOB-010 release 2b management needs-action list: jobs still NEW whose
   * latest offer is unanswered, was declined/released/expired, was withdrawn
   * because the planned window no longer fit, or is OPEN with urgency or a
   * passed deadline (computed at read time, so the list stays correct while
   * the expiry worker is off). Oldest deadline first.
   */
  async listAssignmentOffersNeedingAction(input: {
    organizationId: string;
    requestTime: Date;
    limit: number;
    offset: number;
  }): Promise<{ items: readonly NeedsActionAssignmentOfferRow[]; total: number }> {
    const predicate = assignmentOfferNeedsActionSql({
      organizationId: '$1',
      requestTime: '$2::timestamptz',
      job: 'j',
      latest: 'latest',
    });
    const latest = latestAssignmentOfferLateralSql({ job: 'j', latest: 'latest' });
    const count = await this.pool.query<{ total: number }>(
      `SELECT COUNT(*)::int AS total
         FROM job_cards j
         JOIN ${latest} ON TRUE
        WHERE ${predicate}`,
      [input.organizationId, input.requestTime],
    );
    const result = await this.pool.query<{
      job_card_id: string; job_title: string; job_type: JobCardType;
      offer_id: string; state: JobAssignmentOfferState;
      close_reason: string | null; close_text: string | null;
      acceptance_due_at: Date; urgent_reason: JobAssignmentOfferUrgentReason | null;
      scheduled_at: Date | null;
      proposed_scheduled_at: Date | null;
      assignee_id: string; assignee_name: string | null;
      customer_id: string | null; customer_name: string | null;
    }>(
      `SELECT j.id AS job_card_id, j.title AS job_title, j.type AS job_type,
              latest.id AS offer_id, latest.state, latest.close_reason, latest.close_text,
              latest.acceptance_due_at, latest.urgent_reason, j.scheduled_at,
              latest.proposed_scheduled_at,
              u.id AS assignee_id, u.name AS assignee_name,
              c.id AS customer_id, c.name AS customer_name
         FROM job_cards j
         JOIN ${latest} ON TRUE
         JOIN users u
           ON u.organization_id = j.organization_id AND u.id = j.assigned_to
         LEFT JOIN customers c
           ON c.organization_id = j.organization_id AND c.id = j.customer_id
        WHERE ${predicate}
        ORDER BY latest.acceptance_due_at ASC, j.id ASC
        LIMIT $3 OFFSET $4`,
      [input.organizationId, input.requestTime, input.limit, input.offset],
    );
    return {
      items: result.rows.map((row) => ({
        organizationId: input.organizationId,
        jobCardId: row.job_card_id,
        jobTitle: row.job_title,
        jobType: row.job_type,
        offerId: row.offer_id,
        state: row.state,
        closeReason: row.close_reason === 'OUTCOME_REVIEW' ? null : row.close_reason,
        closeText: row.close_text,
        acceptanceDueAt: row.acceptance_due_at,
        urgentReason: row.urgent_reason,
        scheduledAt: row.scheduled_at,
        proposedScheduledAt: row.proposed_scheduled_at,
        assigneeId: row.assignee_id,
        assigneeName: row.assignee_name,
        customerId: row.customer_id,
        customerName: row.customer_name,
      })),
      total: Number(count.rows[0]?.total ?? 0),
    };
  }

  /**
   * OVR-6 §6.1 management list: `NEW` jobs with an assignee whose planned start
   * has passed and that JOB-010 does not own (no offer, stale `ACCEPTED`, or
   * `WITHDRAWN` for a reason other than `PLANNED_WINDOW_PASSED`). A still
   * answerable `OPEN` offer keeps the job in the offer flow and off both
   * lists; every other offer state belongs to the needs-action list. The
   * ownership predicate is the shared
   * {@link assignmentOfferNeedsActionSql}, never a copy, so the two lists stay
   * disjoint. Oldest planned start first.
   */
  async listUnacceptedPastStart(input: {
    organizationId: string;
    requestTime: Date;
    limit: number;
    offset: number;
  }): Promise<{ items: readonly UnacceptedPastStartRow[]; total: number }> {
    const predicate = unacceptedPastStartSql({
      organizationId: '$1',
      requestTime: '$2::timestamptz',
      job: 'j',
      latest: 'latest',
    });
    const latest = latestAssignmentOfferLateralSql({ job: 'j', latest: 'latest' });
    const count = await this.pool.query<{ total: number }>(
      `SELECT COUNT(*)::int AS total
         FROM job_cards j
         LEFT JOIN ${latest} ON TRUE
        WHERE ${predicate}`,
      [input.organizationId, input.requestTime],
    );
    const result = await this.pool.query<{
      job_card_id: string; job_title: string; job_type: JobCardType;
      scheduled_at: Date;
      assignee_id: string; assignee_name: string; assignee_active: boolean;
      has_open_change_request: boolean;
    }>(
      `SELECT j.id AS job_card_id, j.title AS job_title, j.type AS job_type,
              j.scheduled_at,
              u.id AS assignee_id, u.name AS assignee_name, u.is_active AS assignee_active,
              EXISTS (
                SELECT 1
                  FROM job_card_change_requests change_request
                 WHERE change_request.organization_id = j.organization_id
                   AND change_request.job_card_id = j.id
                   AND change_request.state = 'OPEN'
              ) AS has_open_change_request
         FROM job_cards j
         LEFT JOIN ${latest} ON TRUE
         JOIN users u
           ON u.organization_id = j.organization_id AND u.id = j.assigned_to
        WHERE ${predicate}
        ORDER BY j.scheduled_at ASC, j.id ASC
        LIMIT $3 OFFSET $4`,
      [input.organizationId, input.requestTime, input.limit, input.offset],
    );
    return {
      items: result.rows.map((row) => ({
        organizationId: input.organizationId,
        jobCardId: row.job_card_id,
        jobTitle: row.job_title,
        jobType: row.job_type,
        scheduledAt: row.scheduled_at,
        assigneeId: row.assignee_id,
        assigneeName: row.assignee_name,
        assigneeActive: row.assignee_active,
        hasOpenChangeRequest: row.has_open_change_request,
      })),
      total: Number(count.rows[0]?.total ?? 0),
    };
  }

  async listNotes(organizationId: string, jobCardId: string, page: NotePageQuery) {
    const cursorPredicate = page.before
      ? 'AND (n.created_at, n.id) < ($3::timestamptz, $4::uuid)'
      : '';
    const limitPosition = page.before ? '$5' : '$3';
    const values = page.before
      ? [
          organizationId,
          jobCardId,
          page.before.createdAt,
          page.before.id,
          page.limit + 1,
        ]
      : [organizationId, jobCardId, page.limit + 1];
    const result = await this.pool.query<NoteListRow>(
      `SELECT n.id, n.job_card_id, n.note, n.author_id, n.invoice_number,
         u.name AS author_name,
         n.author_name_snapshot, n.author_role_snapshot, n.workflow_stage,
         n.context, n.related_activity_id, n.record_version, n.created_at,
         to_char(
           n.created_at AT TIME ZONE 'UTC',
           'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'
         ) AS cursor_created_at
       FROM job_card_notes n
       JOIN users u
         ON u.organization_id = n.organization_id AND u.id = n.author_id
       WHERE n.organization_id=$1 AND n.job_card_id=$2
       ${cursorPredicate}
       ORDER BY n.created_at DESC, n.id DESC
       LIMIT ${limitPosition}`,
      values,
    );
    const hasMore = result.rows.length > page.limit;
    const pageRows = result.rows.slice(0, page.limit);
    const oldest = pageRows.at(-1);
    return {
      items: pageRows.map(mapNote).reverse(),
      limit: page.limit,
      nextCursor: hasMore && oldest
        ? { createdAt: oldest.cursor_created_at, id: oldest.id }
        : null,
    };
  }

  async listReferenceCustomers(organizationId: string) {
    const result = await this.pool.query<{
      id: string;
      name: string;
      customer_type: string;
      status: string;
      assigned_staff_user_id: string | null;
    }>(
      `SELECT id, name, customer_type, status, assigned_staff_user_id FROM customers
       WHERE organization_id=$1 AND status <> 'inactive' ORDER BY name, id`, [organizationId]);
    return result.rows.map((row) => ({
      id: row.id,
      name: row.name,
      customerType: row.customer_type,
      status: row.status,
      assignedStaffUserId: row.assigned_staff_user_id,
    }));
  }

}

/**
 * SALE-003.1A §2.3: the read model the legacy verification job derives from.
 * One row per sale-linked `PRODUCT_DELIVERY`, with its current items and the
 * item/submission activity rows the derivation reads. Read-only.
 */
export type LinkedDeliveryEvidenceRow = {
  readonly id: string;
  readonly organizationId: string;
  readonly deliverySourceSaleId: string;
  readonly status: JobCardStatus;
  readonly startedAt: Date | null;
  readonly staffCompletedAt: Date | null;
  readonly deliveryPredecessorId: string | null;
  readonly deliveryEvidence: DeliveryEvidence | null;
  readonly deliveryEvidenceSource: DeliveryEvidenceSource | null;
  readonly items: readonly DeliveryEvidenceHistoryItem[];
  readonly activities: readonly DeliveryEvidenceHistoryActivity[];
};

/**
 * SALE-003.1C §4.2: one linked delivery attempt of a sale as the command sees
 * it under the sale lock, including the history the evidence class is
 * re-derived from (the stored marker is only the fast path).
 */
export type SaleDeliveryAttemptRecord = {
  readonly retryRisk?: DeliveryRetryRisk;
  readonly id: string;
  readonly organizationId: string;
  readonly deliverySourceSaleId: string;
  readonly deliveryPredecessorId: string | null;
  readonly status: JobCardStatus;
  readonly version: number;
  readonly assignedTo: string;
  readonly scheduledAt: Date | null;
  readonly cancelReason: string | null;
  readonly startedAt: Date | null;
  readonly staffCompletedAt: Date | null;
  readonly deliveryEvidence: DeliveryEvidence | null;
  readonly items: readonly DeliveryEvidenceHistoryItem[];
  readonly activities: readonly DeliveryEvidenceHistoryActivity[];
};

// Both the continuity view and the locked command read the same tenant/card
// history. An old text-only response is unknown. Never infer a quantity from
// it or create a permanent physical evidence marker from a review.
function retryRiskSql(card: 'd' | 'j'): string {
  return `(SELECT CASE
    WHEN bool_or(e.payload->>'deliveryResult'='PARTIAL') THEN 'PARTIAL'
    WHEN bool_or((e.payload->>'deliveryResult') IS DISTINCT FROM 'ZERO'
      OR EXISTS (SELECT FROM job_outcome_events w
        WHERE (w.organization_id,w.job_card_id,w.review_id)=(e.organization_id,e.job_card_id,e.review_id)
          AND w.event_no>e.event_no AND w.action='WITHDRAW')) THEN 'UNKNOWN'
    END
    FROM job_outcome_events e
    WHERE e.organization_id=${card}.organization_id AND e.job_card_id=${card}.id
      AND e.action='REPORT_NOT_DELIVERED')`;
}

/** The query surface shared by the pool and a checked-out transaction client. */
type LinkedDeliveryEvidenceQueryable = Pick<Pool, 'query'> | Pick<PoolClient, 'query'>;

/**
 * Every linked delivery's own history, marked or not: a marked card is
 * compared against the derivation, so it needs the same history as a null one.
 *
 * The caller owns the transaction. Passing one client gives every statement the
 * same snapshot (dry run) or the same locks (apply).
 */
export async function loadLinkedDeliveryEvidence(
  db: LinkedDeliveryEvidenceQueryable,
): Promise<LinkedDeliveryEvidenceRow[]> {
  const cards = await db.query<{
    id: string; organization_id: string; delivery_source_sale_id: string;
    status: JobCardStatus; started_at: Date | null; staff_completed_at: Date | null;
    delivery_predecessor_id: string | null; delivery_evidence: DeliveryEvidence | null;
    delivery_evidence_source: DeliveryEvidenceSource | null;
  }>(
    `SELECT j.id, j.organization_id, j.delivery_source_sale_id, j.status,
            j.started_at, j.staff_completed_at, j.delivery_predecessor_id,
            j.delivery_evidence, j.delivery_evidence_source
       FROM job_cards j
      WHERE j.type = 'PRODUCT_DELIVERY' AND j.delivery_source_sale_id IS NOT NULL
      ORDER BY j.organization_id, j.delivery_source_sale_id, j.created_at, j.id`,
  );
  if (cards.rows.length === 0) return [];

  const items = await db.query<{ job_card_id: string; id: string; delivered_at: Date | null }>(
    `SELECT i.job_card_id, i.id, i.delivered_at
       FROM job_card_delivery_items i
       JOIN job_cards j
         ON j.organization_id = i.organization_id AND j.id = i.job_card_id
      WHERE j.type = 'PRODUCT_DELIVERY' AND j.delivery_source_sale_id IS NOT NULL
      ORDER BY i.job_card_id, i.sort_order, i.created_at, i.id`,
  );
  const activities = await db.query<{
    job_card_id: string; event_type: string; old_value: unknown;
    new_value: unknown; created_at: Date;
  }>(
    `SELECT a.job_card_id, a.event_type, a.old_value, a.new_value, a.created_at
       FROM job_card_activity_logs a
       JOIN job_cards j
         ON j.organization_id = a.organization_id AND j.id = a.job_card_id
      WHERE j.type = 'PRODUCT_DELIVERY' AND j.delivery_source_sale_id IS NOT NULL
        AND a.event_type IN ('DELIVERY_ITEM_ADDED', 'DELIVERY_ITEM_UPDATED',
                             'DELIVERY_ITEM_REMOVED', 'JOB_SUBMITTED_FOR_APPROVAL')
      ORDER BY a.job_card_id, a.created_at, a.id`,
  );

  const itemsByCard = new Map<string, DeliveryEvidenceHistoryItem[]>();
  for (const row of items.rows) {
    const list = itemsByCard.get(row.job_card_id) ?? [];
    list.push({ id: row.id, deliveredAt: row.delivered_at });
    itemsByCard.set(row.job_card_id, list);
  }
  const activitiesByCard = new Map<string, DeliveryEvidenceHistoryActivity[]>();
  for (const row of activities.rows) {
    const list = activitiesByCard.get(row.job_card_id) ?? [];
    list.push({
      eventType: row.event_type, createdAt: row.created_at,
      oldValue: row.old_value, newValue: row.new_value,
    });
    activitiesByCard.set(row.job_card_id, list);
  }

  return cards.rows.map((row) => ({
    id: row.id,
    organizationId: row.organization_id,
    deliverySourceSaleId: row.delivery_source_sale_id,
    status: row.status,
    startedAt: row.started_at,
    staffCompletedAt: row.staff_completed_at,
    deliveryPredecessorId: row.delivery_predecessor_id,
    deliveryEvidence: row.delivery_evidence,
    deliveryEvidenceSource: row.delivery_evidence_source,
    items: itemsByCard.get(row.id) ?? [],
    activities: activitiesByCard.get(row.id) ?? [],
  }));
}

export async function hasDeliveryMarker(client:PoolClient,organizationId:string,jobId:string) {
  const {rowCount}=await client.query(`SELECT 1 FROM job_cards WHERE organization_id=$1 AND id=$2
    AND delivery_evidence IS NOT NULL`,[organizationId,jobId]);
  return rowCount!==0;
}

export async function assertRestoredDeliveryMarkers(client:PoolClient) {
  const result=await client.query(`SELECT 1 FROM public.job_outcome_origins o
    JOIN public.job_cards j ON (j.organization_id,j.id)=(o.organization_id,o.job_card_id)
    WHERE j.type='PRODUCT_DELIVERY' AND (j.delivery_evidence IS DISTINCT FROM 'DECLARED'
      OR j.delivery_evidence_source IS DISTINCT FROM 'SUBMITTED') LIMIT 1`);
  if (result.rowCount!==0) throw new Error('OUTCOME_MARKER_MISMATCH');
}
