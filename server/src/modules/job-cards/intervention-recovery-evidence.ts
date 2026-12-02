/**
 * RESCUE-005/C2: causal evidence of a management intervention.
 *
 * When a PATCH (reassign/reschedule) or a REOFFER opens a new assignment offer
 * while the job sat in the active intervention queue, the new offer's existing
 * `JOB_ASSIGNMENT_OFFER_OPENED` activity records *why* it replaced work under
 * the evidence key `recovery`. No new table, column, endpoint or migration:
 * the activity row is append-only and commits with the offer it describes.
 *
 * This module owns the three things the contract makes single-owner:
 * 1. the JSON shape (`RecoveryEvidenceV1`) and the pure write-time computation
 *    (`buildRecoveryEvidence`, `03-c2-transaction-contract.md` §3),
 * 2. the SQL shape validator (`validRecoveryEvidenceSql`,
 *    `02-c2-storage-architecture.md` §4), reused by the write path here and by
 *    the C3 tracking read,
 * 3. the snapshot contract the repository fills under the caller's JobCard lock.
 *
 * Every value is server-derived under the lock; nothing comes from the client.
 */

import type {
  JobAssignmentOfferState,
  JobAssignmentOfferUrgentReason,
} from './types.js';

/** The effective offer states a decision may cite (02 §2, `OFFER`). */
export type RecoveryOfferSourceState =
  | 'DECLINED'
  | 'RELEASED'
  | 'EXPIRED'
  | 'WITHDRAWN_PLANNED_WINDOW_PASSED'
  | 'OPEN_URGENT';

/** `03 §3`: `INTERVENED`/`RESOLVED` are causal, `CONTEXT` never is. */
export type RecoverySourceRole = 'INTERVENED' | 'RESOLVED' | 'CONTEXT';

export type RecoveryOfferSource = {
  kind: 'OFFER';
  role: 'INTERVENED';
  id: string;
  state: RecoveryOfferSourceState;
};

export type RecoveryChangeRequestSource =
  | {
    kind: 'CHANGE_REQUEST';
    role: 'RESOLVED';
    id: string;
    resolution: 'RESCHEDULED' | 'CORRECTED';
  }
  | {
    kind: 'CHANGE_REQUEST';
    role: 'CONTEXT';
    id: string;
    resolution: null;
  };

export type RecoveryPastStartSource = {
  kind: 'UNACCEPTED_PAST_START';
  role: 'INTERVENED';
  jobVersion: number;
  previousScheduledAt: string;
};

export type RecoverySource =
  | RecoveryOfferSource
  | RecoveryChangeRequestSource
  | RecoveryPastStartSource;

/** The complete `recovery` value (02 §1–§2). */
export type RecoveryEvidenceV1 = {
  v: 1;
  observedAt: string;
  continuesOfferId?: string;
  sources: RecoverySource[];
};

/** The latest offer facts the snapshot read projects for the computation. */
export type RecoverySnapshotOffer = {
  id: string;
  state: JobAssignmentOfferState;
  closeReason: string | null;
  urgentReason: JobAssignmentOfferUrgentReason | null;
  acceptanceDueAt: Date;
  /**
   * 11 §2: the effective state computed by the snapshot SQL with the same
   * microsecond comparison as `assignmentOfferNeedsActionSql`. Null for a
   * combination the queue predicate can never present.
   */
  sourceState: RecoveryOfferSourceState | null;
  /** 11 §2: `state = 'OPEN' AND acceptance_due_at > requestTime`, in SQL. */
  answerable: boolean;
};

/**
 * One under-lock read of the decision instant (`03 §2`). `offerCase` and
 * `pastStartCase` come from the same shared queue predicates the management
 * list evaluates, so write-time membership cannot drift from read-time
 * membership.
 */
export type RecoverySnapshot = {
  requestTime: Date;
  latestOffer: RecoverySnapshotOffer | null;
  offerCase: boolean;
  pastStartCase: boolean;
  /** The locked, pre-mutation job facts (past-start evidence). */
  jobVersion: number;
  previousScheduledAt: string | null;
  openRequestId: string | null;
  /**
   * The latest offer's already-validated v1 recovery, only while that offer is
   * OPEN, not urgent and still answerable (`03 §2`). Null otherwise.
   */
  predecessorRecovery: RecoveryEvidenceV1 | null;
};

/**
 * `03 §3`: the evidence a command writes, or null for a routine edit.
 *
 * Rule 1 — the job was in the active queue at the decision instant: every
 * source present is recorded with its server-derived role. Only `CONTEXT`
 * sources never prove an intervention, so such a set falls through to rule 2.
 * Rule 2 — the latest offer is still answerable and carries valid evidence:
 * the new offer continues that chain, copying `observedAt`/`sources` exactly.
 * The open request is deliberately not added (CTX-2).
 * Rule 3 — null.
 */
export function buildRecoveryEvidence(
  snapshot: RecoverySnapshot,
  resolvedRequest: { id: string; resolution: 'RESCHEDULED' | 'CORRECTED' } | null,
): RecoveryEvidenceV1 | null {
  if (snapshot.offerCase || snapshot.pastStartCase || snapshot.openRequestId !== null) {
    const sources: RecoverySource[] = [];
    if (snapshot.offerCase) {
      // The queue predicate guarantees a latest offer for an offer case.
      if (snapshot.latestOffer === null) return null;
      // 11 §2: the effective state is a snapshot fact, never recomputed here.
      const state = snapshot.latestOffer.sourceState;
      if (state === null) return null;
      sources.push({
        kind: 'OFFER', role: 'INTERVENED', id: snapshot.latestOffer.id, state,
      });
    }
    if (snapshot.pastStartCase) {
      // The past-start predicate requires a persisted start.
      if (snapshot.previousScheduledAt === null) return null;
      sources.push({
        kind: 'UNACCEPTED_PAST_START',
        role: 'INTERVENED',
        jobVersion: snapshot.jobVersion,
        previousScheduledAt: snapshot.previousScheduledAt,
      });
    }
    if (snapshot.openRequestId !== null) {
      const resolved = resolvedRequest !== null
        && resolvedRequest.id === snapshot.openRequestId;
      sources.push(resolved
        ? {
          kind: 'CHANGE_REQUEST',
          role: 'RESOLVED',
          id: snapshot.openRequestId,
          resolution: resolvedRequest.resolution,
        }
        : {
          kind: 'CHANGE_REQUEST',
          role: 'CONTEXT',
          id: snapshot.openRequestId,
          resolution: null,
        });
    }
    if (sources.some((source) => source.role !== 'CONTEXT')) {
      return { v: 1, observedAt: snapshot.requestTime.toISOString(), sources };
    }
  }
  if (snapshot.predecessorRecovery !== null) {
    // A predecessor only exists while a latest offer is answerable (11 §2).
    if (snapshot.latestOffer === null || !snapshot.latestOffer.answerable) return null;
    return {
      v: 1,
      continuesOfferId: snapshot.latestOffer.id,
      observedAt: snapshot.predecessorRecovery.observedAt,
      sources: snapshot.predecessorRecovery.sources,
    };
  }
  return null;
}

/**
 * Narrows a JSONB read to the evidence type. The snapshot query only returns
 * values that already passed {@link validRecoveryEvidenceSql}, so this is the
 * shape gate, not a second copy of the validation rules: anything outside the
 * top-level v1 shape is UNKNOWN (null) and the write path stays evidence-free.
 */
export function parseRecoveryEvidence(value: unknown): RecoveryEvidenceV1 | null {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  if (record.v !== 1) return null;
  if (typeof record.observedAt !== 'string') return null;
  if (record.continuesOfferId !== undefined && typeof record.continuesOfferId !== 'string') {
    return null;
  }
  if (!Array.isArray(record.sources) || record.sources.length < 1
    || record.sources.length > 2) {
    return null;
  }
  return record as unknown as RecoveryEvidenceV1;
}

/** Lowercase canonical UUID text; every id in the evidence is a JSON string. */
const UUID_TEXT_REGEX = '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';

/**
 * The exact instant shape `Date.prototype.toISOString()` writes. `observedAt`
 * and `previousScheduledAt` are always server `Date`s at write time, so a value
 * outside this shape was not produced by this server.
 */
const ISO_INSTANT_TEXT_REGEX =
  '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}[.][0-9]{3}Z$';

/** Bounded so the int cast can never overflow before the comparison runs. */
const POSITIVE_INT_TEXT_REGEX = '^[0-9]{1,9}$';

/**
 * JSON string member as text, or NULL for any other JSON type. `#>> '{}'`
 * unquotes without a second parse.
 */
function jsonStringValue(expression: string): string {
  return `CASE WHEN jsonb_typeof(${expression}) = 'string' THEN (${expression} #>> '{}') END`;
}

/** UUID text as `uuid`, or NULL. The cast only runs after the regex matches. */
function uuidTextValue(expression: string): string {
  return `CASE WHEN lower(${expression}) ~ '${UUID_TEXT_REGEX}'
    THEN lower(${expression})::uuid END`;
}

/**
 * Instant text as `timestamptz`, or NULL. Never casts an unvalidated string:
 * the shape regex also matches impossible calendar values (`2026-02-30`), so
 * PostgreSQL's own input check gates the cast (PG 16+; PG 17 is required).
 */
function instantTextValue(expression: string): string {
  return `CASE WHEN ${expression} ~ '${ISO_INSTANT_TEXT_REGEX}'
      AND pg_input_is_valid(${expression}, 'timestamptz')
    THEN (${expression})::timestamptz END`;
}

/** Positive int text as `int`, or NULL. Bounded by the regex. */
function positiveIntTextValue(expression: string): string {
  return `CASE WHEN ${expression} ~ '${POSITIVE_INT_TEXT_REGEX}'
    THEN (${expression})::int END`;
}

export type RecoveryEvidenceSqlRefs = {
  /**
   * Trusted SQL alias of one `job_card_assignment_offers` row. It must expose
   * `id, organization_id, job_card_id, opened_at, opened_by, opened_reason`.
   */
  offer: string;
};

/** `02 §4`: whether this offer's unique OPENED activity carries valid recovery. */
export function validRecoveryEvidenceSql(refs: RecoveryEvidenceSqlRefs): string {
  return `(${verifiedRecoveryEvidenceSql(refs)}) IS NOT NULL`;
}

/**
 * The unique OPENED activity's validated v1 recovery JSONB, or NULL for UNKNOWN.
 *
 * Uniqueness is counted, never joined: a second OPENED row for the same offer
 * yields NULL instead of duplicating the caller's rows. Every
 * JSON member is type-checked before any `uuid`/`timestamptz`/`int` cast and
 * the casts are written as `CASE` branches, so a malformed payload yields NULL
 * and can never raise a SQL error. Reference checks (same organization, same
 * job, strictly earlier `opened_at`, the source offer's own state and canonical
 * `(opened_at, id)` predecessor agreement, the request row's own resolution
 * facts) are part of the same expression. `continuesOfferId` is verified one
 * hop deep only; a chain is never walked recursively.
 *
 * The C2 writer and C3 reader share this expression, correlated to the offer.
 */
export function verifiedRecoveryEvidenceSql(refs: RecoveryEvidenceSqlRefs): string {
  const offer = refs.offer;
  const sourceValidity = `CASE rce_source.kind
    WHEN 'OFFER' THEN
      rce_source.offer_keys_ok
      AND rce_source.role = 'INTERVENED'
      AND rce_source.state IN ('DECLINED', 'RELEASED', 'EXPIRED',
        'WITHDRAWN_PLANNED_WINDOW_PASSED', 'OPEN_URGENT')
      AND EXISTS (
        SELECT 1
          FROM job_card_assignment_offers rce_source_offer
         WHERE rce_source_offer.organization_id = ${offer}.organization_id
           AND rce_source_offer.job_card_id = ${offer}.job_card_id
           AND rce_source_offer.id = ${uuidTextValue('rce_source.id_text')}
           AND rce_source_offer.id <> ${offer}.id
           AND rce_source_offer.opened_at < ${offer}.opened_at
           -- 11 §1a: canonical predecessor by (opened_at, id). Unchained, the
           -- cited source is the new offer's immediate predecessor; chained,
           -- the source is the predecessor of the copied first link.
           AND (
             CASE WHEN rce_evidence.value ? 'continuesOfferId' THEN EXISTS (
               SELECT 1
                 FROM job_card_assignment_offers rce_source_predecessor
                WHERE rce_source_predecessor.organization_id = ${offer}.organization_id
                  AND rce_source_predecessor.job_card_id = ${offer}.job_card_id
                  AND rce_source_predecessor.id
                    = ${uuidTextValue('rce_fields.continues_text')}
                  AND rce_source_offer.opened_at
                    < rce_source_predecessor.opened_at
             ) ELSE NOT EXISTS (
               SELECT 1
                 FROM job_card_assignment_offers rce_between
                WHERE rce_between.organization_id = ${offer}.organization_id
                  AND rce_between.job_card_id = ${offer}.job_card_id
                  AND (rce_between.opened_at, rce_between.id)
                    > (rce_source_offer.opened_at, rce_source_offer.id)
                  AND (rce_between.opened_at, rce_between.id)
                    < (${offer}.opened_at, ${offer}.id)
             ) END
           )
           -- 11 §1b: the metadata state matches the row's own state. A
           -- clock-only EXPIRED may close at any time; a withdrawal may not
           -- stand in for an expiry/urgency it did not perform.
           AND (
             (rce_source.state = 'DECLINED'
               AND rce_source_offer.state = 'DECLINED')
             OR (rce_source.state = 'RELEASED'
               AND rce_source_offer.state = 'RELEASED')
             OR (
               rce_source.state = 'EXPIRED'
               AND (
                 rce_source_offer.state = 'EXPIRED'
                 OR (
                   rce_source_offer.state = 'WITHDRAWN'
                   AND rce_source_offer.close_reason IN ('REASSIGNED', 'RESCHEDULED')
                   AND rce_source_offer.closed_at = rce_instant.observed_at
                   AND rce_source_offer.acceptance_due_at <= rce_instant.observed_at
                 )
               )
             )
             OR (
               rce_source.state = 'OPEN_URGENT'
               AND rce_source_offer.state = 'WITHDRAWN'
               AND rce_source_offer.close_reason IN ('REASSIGNED', 'RESCHEDULED')
               AND rce_source_offer.closed_at = rce_instant.observed_at
               AND rce_source_offer.urgent_reason IS NOT NULL
               AND rce_source_offer.acceptance_due_at > rce_instant.observed_at
             )
             OR (
               rce_source.state = 'WITHDRAWN_PLANNED_WINDOW_PASSED'
               AND rce_source_offer.state = 'WITHDRAWN'
               AND rce_source_offer.close_reason = 'PLANNED_WINDOW_PASSED'
             )
           )
      )
    WHEN 'CHANGE_REQUEST' THEN
      rce_source.request_keys_ok
      AND EXISTS (
        SELECT 1
          FROM job_card_change_requests rce_request
         WHERE rce_request.organization_id = ${offer}.organization_id
           AND rce_request.job_card_id = ${offer}.job_card_id
           AND rce_request.id = ${uuidTextValue('rce_source.id_text')}
           AND rce_request.requested_at <= rce_instant.observed_at
           AND (
             (
               rce_source.resolution_type = 'null'
               AND rce_source.role = 'CONTEXT'
               AND (
                 rce_request.state = 'OPEN'
                 OR (rce_request.state = 'CLOSED'
                   AND rce_request.resolved_at >= rce_instant.observed_at)
               )
             )
             OR (
               rce_source.resolution_type = 'string'
               AND rce_source.resolution_text IN ('RESCHEDULED', 'CORRECTED')
               AND rce_source.role = 'RESOLVED'
               AND rce_request.state = 'CLOSED'
               AND rce_request.resolution = rce_source.resolution_text
               AND rce_request.resolved_at = rce_instant.observed_at
               AND (
                 rce_evidence.value ? 'continuesOfferId'
                 OR rce_request.resolved_by = ${offer}.opened_by
               )
             )
           )
      )
    WHEN 'UNACCEPTED_PAST_START' THEN
      rce_source.past_start_keys_ok
      AND rce_source.role = 'INTERVENED'
      AND rce_source.job_version > 0
      AND rce_source.job_version < (
        SELECT j.version
          FROM job_cards j
         WHERE j.organization_id = ${offer}.organization_id
           AND j.id = ${offer}.job_card_id
      )
      AND ${instantTextValue('rce_source.previous_text')} IS NOT NULL
      AND ${instantTextValue('rce_source.previous_text')} <= rce_instant.observed_at
    ELSE FALSE
  END`;
  const continuesValidity = `EXISTS (
    SELECT 1
      FROM job_card_assignment_offers rce_predecessor
     WHERE rce_predecessor.organization_id = ${offer}.organization_id
       AND rce_predecessor.job_card_id = ${offer}.job_card_id
       AND rce_predecessor.id = ${uuidTextValue('rce_fields.continues_text')}
       AND rce_predecessor.id <> ${offer}.id
       AND rce_predecessor.opened_at < ${offer}.opened_at
       -- 11 §1a: the chain predecessor is the new offer's direct predecessor.
       AND NOT EXISTS (
         SELECT 1
           FROM job_card_assignment_offers rce_between
          WHERE rce_between.organization_id = ${offer}.organization_id
            AND rce_between.job_card_id = ${offer}.job_card_id
            AND (rce_between.opened_at, rce_between.id)
              > (rce_predecessor.opened_at, rce_predecessor.id)
            AND (rce_between.opened_at, rce_between.id)
              < (${offer}.opened_at, ${offer}.id)
       )
       AND rce_predecessor.state = 'WITHDRAWN'
       AND rce_predecessor.close_reason IN ('REASSIGNED', 'RESCHEDULED')
       AND (
         SELECT count(*)
           FROM job_card_activity_logs rce_predecessor_opened
          WHERE rce_predecessor_opened.organization_id = rce_predecessor.organization_id
            AND rce_predecessor_opened.job_card_id = rce_predecessor.job_card_id
            AND rce_predecessor_opened.event_type = 'JOB_ASSIGNMENT_OFFER_OPENED'
            AND jsonb_typeof(rce_predecessor_opened.metadata) = 'object'
            AND lower(rce_predecessor_opened.metadata ->> 'offerId')
              = rce_predecessor.id::text
       ) = 1
       AND EXISTS (
         SELECT 1
           FROM job_card_activity_logs rce_predecessor_opened
          WHERE rce_predecessor_opened.organization_id = rce_predecessor.organization_id
            AND rce_predecessor_opened.job_card_id = rce_predecessor.job_card_id
            AND rce_predecessor_opened.event_type = 'JOB_ASSIGNMENT_OFFER_OPENED'
            AND jsonb_typeof(rce_predecessor_opened.metadata) = 'object'
            AND lower(rce_predecessor_opened.metadata ->> 'offerId')
              = rce_predecessor.id::text
            AND jsonb_typeof(rce_predecessor_opened.metadata -> 'recovery') = 'object'
            AND jsonb_typeof(rce_predecessor_opened.metadata -> 'recovery' -> 'v') = 'number'
            AND (rce_predecessor_opened.metadata -> 'recovery' ->> 'v') = '1'
            AND (rce_predecessor_opened.metadata -> 'recovery' -> 'observedAt')
              = (rce_evidence.value -> 'observedAt')
            AND (rce_predecessor_opened.metadata -> 'recovery' -> 'sources')
              = (rce_evidence.value -> 'sources')
       )
  )`;
  return `CASE WHEN ${offer}.opened_reason IN ('REASSIGN', 'RESCHEDULE', 'REOFFER') THEN (
    SELECT CASE WHEN count(*) = 1 THEN
      (array_agg(rce_evidence.value) FILTER (WHERE (
         rce_evidence.value IS NOT NULL
         AND rce_fields.version_text = '1'
         AND rce_instant.observed_at IS NOT NULL
         AND rce_instant.observed_at <= ${offer}.opened_at
         AND rce_fields.sources_is_array
         AND rce_agg.total BETWEEN 1 AND 2
         AND rce_agg.invalid = 0
         AND rce_agg.kinds = rce_agg.total
         AND NOT (rce_agg.offer_sources > 0 AND rce_agg.past_start_sources > 0)
         AND rce_agg.causal > 0
         AND (
           NOT (rce_evidence.value ? 'continuesOfferId')
           OR ${continuesValidity}
         )
       )))[1] END
      FROM job_card_activity_logs rce_opened
      CROSS JOIN LATERAL (
        SELECT CASE WHEN jsonb_typeof(rce_opened.metadata) = 'object'
                    THEN rce_opened.metadata -> 'recovery' END AS candidate
      ) rce_raw
      CROSS JOIN LATERAL (
        SELECT CASE WHEN jsonb_typeof(rce_raw.candidate) = 'object' THEN
                 CASE WHEN NOT EXISTS (
                   SELECT 1
                     FROM jsonb_object_keys(rce_raw.candidate) AS rce_key(name)
                    WHERE rce_key.name NOT IN ('v', 'observedAt', 'continuesOfferId', 'sources')
                 ) THEN rce_raw.candidate END
               END AS value
      ) rce_evidence
      CROSS JOIN LATERAL (
        SELECT
          CASE WHEN jsonb_typeof(rce_evidence.value -> 'v') = 'number'
               THEN rce_evidence.value ->> 'v' END AS version_text,
          ${jsonStringValue("rce_evidence.value -> 'observedAt'")} AS observed_text,
          ${jsonStringValue("rce_evidence.value -> 'continuesOfferId'")} AS continues_text,
          CASE WHEN jsonb_typeof(rce_evidence.value -> 'sources') = 'array'
               THEN rce_evidence.value -> 'sources' ELSE '[]'::jsonb END AS sources_json,
          jsonb_typeof(rce_evidence.value -> 'sources') = 'array' AS sources_is_array
      ) rce_fields
      CROSS JOIN LATERAL (
        SELECT ${instantTextValue('rce_fields.observed_text')} AS observed_at
      ) rce_instant
      CROSS JOIN LATERAL (
        SELECT
          count(*) AS total,
          count(*) FILTER (WHERE NOT COALESCE(${sourceValidity}, FALSE)) AS invalid,
          count(DISTINCT rce_source.kind) AS kinds,
          count(*) FILTER (WHERE rce_source.kind = 'OFFER') AS offer_sources,
          count(*) FILTER (WHERE rce_source.kind = 'UNACCEPTED_PAST_START')
            AS past_start_sources,
          count(*) FILTER (WHERE rce_source.role IN ('INTERVENED', 'RESOLVED')) AS causal
          FROM jsonb_array_elements(rce_fields.sources_json) AS rce_src(value)
          CROSS JOIN LATERAL (
            SELECT CASE WHEN jsonb_typeof(rce_src.value) = 'object'
                        THEN rce_src.value ELSE '{}'::jsonb END AS obj
          ) rce_item
          CROSS JOIN LATERAL (
            SELECT
              ${jsonStringValue("rce_item.obj -> 'kind'")} AS kind,
              ${jsonStringValue("rce_item.obj -> 'role'")} AS role,
              ${jsonStringValue("rce_item.obj -> 'state'")} AS state,
              ${jsonStringValue("rce_item.obj -> 'id'")} AS id_text,
              ${jsonStringValue("rce_item.obj -> 'resolution'")} AS resolution_text,
              CASE WHEN rce_item.obj ? 'resolution'
                   THEN jsonb_typeof(rce_item.obj -> 'resolution') END AS resolution_type,
              CASE WHEN jsonb_typeof(rce_item.obj -> 'jobVersion') = 'number'
                   THEN ${positiveIntTextValue("rce_item.obj ->> 'jobVersion'")} END
                AS job_version,
              ${jsonStringValue("rce_item.obj -> 'previousScheduledAt'")} AS previous_text,
              NOT EXISTS (
                SELECT 1 FROM jsonb_object_keys(rce_item.obj) AS rce_key(name)
                 WHERE rce_key.name NOT IN ('kind', 'role', 'id', 'state')
              ) AS offer_keys_ok,
              NOT EXISTS (
                SELECT 1 FROM jsonb_object_keys(rce_item.obj) AS rce_key(name)
                 WHERE rce_key.name NOT IN ('kind', 'role', 'id', 'resolution')
              ) AS request_keys_ok,
              NOT EXISTS (
                SELECT 1 FROM jsonb_object_keys(rce_item.obj) AS rce_key(name)
                 WHERE rce_key.name NOT IN (
                   'kind', 'role', 'jobVersion', 'previousScheduledAt'
                 )
              ) AS past_start_keys_ok
          ) rce_source
      ) rce_agg
     WHERE rce_opened.organization_id = ${offer}.organization_id
       AND rce_opened.job_card_id = ${offer}.job_card_id
       AND rce_opened.event_type = 'JOB_ASSIGNMENT_OFFER_OPENED'
       AND jsonb_typeof(rce_opened.metadata) = 'object'
       AND lower(rce_opened.metadata ->> 'offerId') = ${offer}.id::text
  ) END`;
}
