import { createHash } from 'node:crypto';

import {
  parseEngHistoryEvidence,
  type EngHistoryProposalChangeEvidence,
  type EngHistoryProposalFields,
} from './meeting-history-evidence.js';

/**
 * ENG-2b BR7 restore semantic checks for the 087 meeting history.
 * Owning contract: docs/backlog/2026-12-01-flow-001a-eng-a/ENG-2-uygulama-baslangic-plani.md §5.
 * pg_restore loads rows before the 087 triggers exist, so every write-time
 * invariant the reader relies on is re-read here. Errors carry only a category.
 */

export type MeetingHistoryRestoreCategory =
  | 'SUBMIT_EVIDENCE'
  | 'ORPHAN_MARKER'
  | 'RESOLUTION_EVIDENCE'
  | 'CHAIN_SET'
  | 'ABC'
  | 'CONFIRMATION'
  | 'CURRENT_CYCLE'
  | 'SALE_LINKS';

export class MeetingHistoryRestoreError extends Error {
  constructor(readonly category: MeetingHistoryRestoreCategory) {
    super(`ENG_RESTORE_SEMANTICS:${category}`);
    this.name = 'MeetingHistoryRestoreError';
  }
}

type Queryable = {
  query<R extends Record<string, unknown> = Record<string, unknown>>(
    text: string,
    values?: unknown[],
  ): Promise<{ rows: R[] }>;
};

const fail = (category: MeetingHistoryRestoreCategory): never => {
  throw new MeetingHistoryRestoreError(category);
};

/* ------------------------------------------------------------------ */
/* Confirmation (§5 CONFIRMATION, physical model §6.1–6.2)             */
/* ------------------------------------------------------------------ */

export const CONFIRMATION_LABEL = 'opnex.eng-a2.1.routine-effect';
const CONFIRMATION_POLICY_VERSION = 1;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const INSTANT_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const SIGNATURE_PATTERN = /^[0-9a-f]{64}$/;
const IANA_PATTERN = /^[A-Za-z_]+(?:\/[A-Za-z0-9_+-]+)+$|^UTC$/;
const PLAN_TYPES = new Set(['PRODUCT_DELIVERY', 'GENERAL_TASK', 'SALES_MEETING']);

export type ConfirmationSnapshot = {
  confirmedEffectVersion: number | null;
  confirmedEffectPolicyVersion: number | null;
  confirmedEffectSignature: string | null;
  confirmedEffectCanonicalInput: string | null;
  occurrence: string | null;
  meetingAt: string | null;
  typedOutcome: string | null;
  notHeldReason: string | null;
  engagementKind: string | null;
  customerId: string | null;
  followUpIntent: string | null;
  requestedChannel: string | null;
  preferredAt: string | null;
  customerConfirmedAt: string | null;
};

export function confirmationDigest(canonicalInput: string): string {
  return createHash('sha256').update(Buffer.from(canonicalInput, 'utf8')).digest('hex');
}

const isInstantOrNull = (value: unknown) => value === null
  || (typeof value === 'string' && INSTANT_PATTERN.test(value) && !Number.isNaN(Date.parse(value)));
const isUuidOrNull = (value: unknown) => value === null || (typeof value === 'string' && UUID_PATTERN.test(value));
const isIntOrNull = (value: unknown) => value === null || (typeof value === 'number' && Number.isSafeInteger(value));

/** Returns true when the quartet is empty, throws CONFIRMATION when it is inconsistent. */
export function verifyConfirmation(snapshot: ConfirmationSnapshot): boolean {
  const quartet = [
    snapshot.confirmedEffectVersion,
    snapshot.confirmedEffectPolicyVersion,
    snapshot.confirmedEffectSignature,
    snapshot.confirmedEffectCanonicalInput,
  ];
  if (quartet.every((value) => value === null)) return false;
  if (quartet.some((value) => value === null)) fail('CONFIRMATION');
  const text = snapshot.confirmedEffectCanonicalInput!;
  const signature = snapshot.confirmedEffectSignature!;
  if (!SIGNATURE_PATTERN.test(signature)) fail('CONFIRMATION');
  if (snapshot.confirmedEffectPolicyVersion !== CONFIRMATION_POLICY_VERSION) fail('CONFIRMATION');
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return fail('CONFIRMATION');
  }
  // Format check only: the digest below is taken from the stored bytes.
  if (!Array.isArray(parsed) || parsed.length !== 19 || JSON.stringify(parsed) !== text) fail('CONFIRMATION');
  const v = parsed as unknown[];
  const expected: unknown[] = [
    CONFIRMATION_LABEL,
    CONFIRMATION_POLICY_VERSION,
    snapshot.occurrence,
    snapshot.meetingAt,
    snapshot.typedOutcome,
    snapshot.notHeldReason,
    snapshot.engagementKind,
    snapshot.customerId,
    snapshot.followUpIntent,
    snapshot.requestedChannel,
    snapshot.preferredAt,
    snapshot.customerConfirmedAt,
  ];
  for (let index = 0; index < expected.length; index += 1) {
    if (v[index] !== expected[index]) fail('CONFIRMATION');
  }
  const [assignee, planType, targetForm, flexibleDays, fixedAt, timezone, duration] = v.slice(12);
  if (!isUuidOrNull(assignee)) fail('CONFIRMATION');
  if (planType !== null && !(typeof planType === 'string' && PLAN_TYPES.has(planType))) fail('CONFIRMATION');
  if (targetForm === 'FIXED') {
    if (fixedAt === null || !isInstantOrNull(fixedAt) || flexibleDays !== null) fail('CONFIRMATION');
  } else if (targetForm === 'FLEXIBLE') {
    if (fixedAt !== null || typeof flexibleDays !== 'number' || !Number.isSafeInteger(flexibleDays)
      || flexibleDays < 1) {
      fail('CONFIRMATION');
    }
  } else {
    fail('CONFIRMATION');
  }
  if (typeof timezone !== 'string' || !IANA_PATTERN.test(timezone)) fail('CONFIRMATION');
  if (!isIntOrNull(duration) || (typeof duration === 'number' && duration < 1)) fail('CONFIRMATION');
  if (confirmationDigest(text) !== signature) fail('CONFIRMATION');
  return true;
}

/* ------------------------------------------------------------------ */
/* Chain set and A/B/C (§5 CHAIN_SET, ABC)                             */
/* ------------------------------------------------------------------ */

export type ProposalChangeActivity = {
  id: string;
  actorId: string | null;
  previousActivityId: string;
  receiptId: string;
  evidence: EngHistoryProposalChangeEvidence;
};

export type ChainInput = {
  submitActivityId: string;
  submittedVersion: number;
  aGroup: EngHistoryProposalFields | null;
  tipActivityId: string;
  /** Every PROPOSAL_CHANGE activity bound to this submission's scope. */
  changes: ProposalChangeActivity[];
};

const sameFields = (left: EngHistoryProposalFields | null, right: EngHistoryProposalFields | null) =>
  JSON.stringify(left === null ? null : sortedFields(left)) === JSON.stringify(right === null ? null : sortedFields(right));
const sortedFields = (fields: EngHistoryProposalFields) => ({
  instructions: fields.instructions,
  origin: fields.origin,
  proposedAssigneeId: fields.proposedAssigneeId,
  proposedAt: fields.proposedAt,
  proposedBy: fields.proposedBy,
  proposedType: fields.proposedType,
});

/** Walks tip → submit, proves set equality and returns the chain submit → tip. */
export function verifyChain(input: ChainInput): ProposalChangeActivity[] {
  const byId = new Map(input.changes.map((change) => [change.id, change]));
  if (byId.size !== input.changes.length) fail('CHAIN_SET');
  const walked: ProposalChangeActivity[] = [];
  const seen = new Set<string>();
  let cursor = input.tipActivityId;
  while (cursor !== input.submitActivityId) {
    const node = byId.get(cursor);
    if (!node || seen.has(cursor) || walked.length > input.changes.length) fail('CHAIN_SET');
    seen.add(cursor);
    walked.push(node!);
    cursor = node!.previousActivityId;
  }
  if (seen.size !== byId.size) fail('CHAIN_SET');
  const chain = walked.reverse();
  let state = input.aGroup;
  let version = input.submittedVersion;
  for (const link of chain) {
    if (state === null || !sameFields(link.evidence.before, state)) fail('CHAIN_SET');
    if (link.evidence.previousJobVersion < version
      || link.evidence.resultingJobVersion <= link.evidence.previousJobVersion) {
      fail('CHAIN_SET');
    }
    state = link.evidence.after;
    version = link.evidence.resultingJobVersion;
  }
  return chain;
}

export function tipState(aGroup: EngHistoryProposalFields | null, chain: ProposalChangeActivity[]) {
  return chain.length === 0 ? aGroup : chain[chain.length - 1]!.evidence.after;
}

export function proposalChangeEvidenceProjection(chain: ProposalChangeActivity[]) {
  return chain.map((link) => ({
    activityId: link.id,
    previousActivityId: link.previousActivityId,
    receiptId: link.receiptId,
    actorId: link.actorId,
    previousJobVersion: link.evidence.previousJobVersion,
    resultingJobVersion: link.evidence.resultingJobVersion,
    source: link.evidence.source,
    before: sortedFields(link.evidence.before),
    after: sortedFields(link.evidence.after),
  }));
}

function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : 1));
    return `{${entries.map(([key, entry]) => `${JSON.stringify(key)}:${canonicalJson(entry)}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

export function sameJson(left: unknown, right: unknown) {
  return canonicalJson(left) === canonicalJson(right);
}

/* ------------------------------------------------------------------ */
/* Database walk                                                       */
/* ------------------------------------------------------------------ */

const PAGE_SIZE = 200;

function quoteIdent(name: string) {
  if (!/^[a-z_][a-z0-9_]*$/.test(name)) throw new Error('ENG_RESTORE_SCHEMA_INVALID');
  return `"${name}"`;
}

const iso = (value: unknown): string | null => (value instanceof Date ? value.toISOString() : null);

function proposalGroup(row: Record<string, unknown>, prefix: 'a' | 'b'): EngHistoryProposalFields | null {
  const at = row[`${prefix}_proposed_at`];
  if (at === null || at === undefined) return null;
  return {
    proposedAt: iso(at)!,
    proposedType: row[`${prefix}_proposed_type`] as EngHistoryProposalFields['proposedType'],
    proposedAssigneeId: row[`${prefix}_proposed_assignee_id`] as string,
    instructions: row[`${prefix}_instructions`] as string,
    origin: row[`${prefix}_origin`] as EngHistoryProposalFields['origin'],
    proposedBy: row[`${prefix}_proposed_by`] as string,
  };
}

function parseOr(category: MeetingHistoryRestoreCategory, metadata: unknown) {
  try {
    return parseEngHistoryEvidence(metadata);
  } catch {
    return fail(category);
  }
}

/**
 * Runs every §5 check against the restored target. `schema` exists only so
 * the PostgreSQL tests can point the check at an isolated schema.
 */
export async function assertRestoredMeetingHistory(client: Queryable, schema = 'public'): Promise<void> {
  const s = quoteIdent(schema);
  await assertMarkersHaveRows(client, s);
  await assertCurrentCycles(client, s);
  let after = '00000000-0000-0000-0000-000000000000';
  for (;;) {
    const { rows } = await client.query(
      `SELECT s.*,
              sa.event_type AS submit_event_type, sa.metadata AS submit_metadata,
              si.state AS submit_intent_state, si.job_card_id AS submit_intent_card,
              sr.status AS submit_receipt_status,
              ssi.state AS sale_submit_intent_state, ssi.job_card_id AS sale_submit_intent_card,
              d.open_submission_id AS detail_open_submission_id,
              d.current_proposal_activity_id AS detail_tip_activity_id
         FROM ${s}.job_card_meeting_submissions s
         LEFT JOIN ${s}.job_card_activity_logs sa
           ON sa.organization_id = s.organization_id AND sa.job_card_id = s.job_card_id
          AND sa.id = s.submit_activity_id
         LEFT JOIN ${s}.job_card_lifecycle_intents si ON si.id = s.submit_intent_id
         LEFT JOIN ${s}.processed_actions sr ON sr.id = s.submit_receipt_id
         LEFT JOIN ${s}.job_card_lifecycle_intents ssi ON ssi.id = s.sale_submit_intent_id
         LEFT JOIN ${s}.job_card_meeting_details d
           ON d.organization_id = s.organization_id AND d.job_card_id = s.job_card_id
        WHERE s.id > $1::uuid
        ORDER BY s.id
        LIMIT ${PAGE_SIZE}`,
      [after],
    );
    if (rows.length === 0) return;
    const ids = rows.map((row) => row.id as string);
    const resolutions = await loadResolutions(client, s, ids);
    const changes = await loadChanges(client, s, ids);
    for (const row of rows) {
      verifySubmissionRow(row, resolutions.get(row.id as string) ?? null, changes.get(row.id as string) ?? []);
    }
    after = ids[ids.length - 1]!;
  }
}

async function assertMarkersHaveRows(client: Queryable, s: string) {
  const { rows } = await client.query<{ invalid: boolean }>(
    `SELECT EXISTS (
       SELECT 1 FROM ${s}.job_card_activity_logs a
        WHERE jsonb_typeof(a.metadata) = 'object' AND a.metadata ? 'engHistory'
          AND (
            (a.metadata->'engHistory'->>'kind' = 'SUBMIT' AND NOT EXISTS (
               SELECT 1 FROM ${s}.job_card_meeting_submissions x
                WHERE x.organization_id = a.organization_id AND x.job_card_id = a.job_card_id
                  AND x.submit_activity_id = a.id
                  AND x.id::text = a.metadata->'engHistory'->>'submissionId'))
            OR (a.metadata->'engHistory'->>'kind' = 'RESOLUTION' AND NOT EXISTS (
               SELECT 1 FROM ${s}.job_card_meeting_submission_resolutions r
                WHERE r.organization_id = a.organization_id AND r.job_card_id = a.job_card_id
                  AND r.resolution_activity_id = a.id
                  AND r.id::text = a.metadata->'engHistory'->>'resolutionId'))
            OR (a.metadata->'engHistory'->>'kind' = 'PROPOSAL_CHANGE'
                AND a.meeting_proposal_submission_id IS NULL)
            OR coalesce(a.metadata->'engHistory'->>'kind', '') NOT IN ('SUBMIT', 'RESOLUTION', 'PROPOSAL_CHANGE')
          )
     ) OR EXISTS (
       SELECT 1 FROM ${s}.job_card_activity_logs a
        WHERE a.meeting_proposal_submission_id IS NOT NULL
          AND NOT (jsonb_typeof(a.metadata) = 'object'
                   AND a.metadata->'engHistory'->>'kind' = 'PROPOSAL_CHANGE')
     ) AS invalid`,
  );
  if (rows[0]?.invalid !== false) fail('ORPHAN_MARKER');
}

async function assertCurrentCycles(client: Queryable, s: string) {
  const { rows } = await client.query<{ invalid: boolean }>(
    `SELECT EXISTS (
       SELECT 1
         FROM ${s}.job_cards j
         JOIN LATERAL (
           SELECT a.id, a.metadata FROM ${s}.job_card_activity_logs a
            WHERE a.organization_id = j.organization_id AND a.job_card_id = j.id
              AND a.event_type = 'JOB_SUBMITTED_FOR_APPROVAL'
            ORDER BY a.created_at DESC, a.id DESC
            LIMIT 1
         ) last_submit ON true
         LEFT JOIN ${s}.job_card_meeting_details d
           ON d.organization_id = j.organization_id AND d.job_card_id = j.id
         LEFT JOIN ${s}.job_card_meeting_submissions x
           ON x.organization_id = j.organization_id AND x.job_card_id = j.id
          AND x.submit_activity_id = last_submit.id
        WHERE j.status = 'WAITING_APPROVAL'
          AND jsonb_typeof(last_submit.metadata) = 'object'
          AND last_submit.metadata->'engHistory'->>'kind' = 'SUBMIT'
          AND (x.id IS NULL OR d.open_submission_id IS DISTINCT FROM x.id OR EXISTS (
            SELECT 1 FROM ${s}.job_card_meeting_submission_resolutions r
             WHERE r.organization_id = x.organization_id AND r.job_card_id = x.job_card_id
               AND r.submission_id = x.id))
     ) AS invalid`,
  );
  if (rows[0]?.invalid !== false) fail('CURRENT_CYCLE');
}

async function loadResolutions(client: Queryable, s: string, ids: string[]) {
  const { rows } = await client.query(
    `SELECT r.*,
            ra.event_type AS resolution_event_type, ra.metadata AS resolution_metadata,
            ri.state AS resolution_intent_state, ri.job_card_id AS resolution_intent_card,
            rr.status AS resolution_receipt_status,
            child.organization_id AS child_organization_id, child.source_job_card_id AS child_source,
            sri.state AS sale_resolution_intent_state, sri.job_card_id AS sale_resolution_intent_card
       FROM ${s}.job_card_meeting_submission_resolutions r
       LEFT JOIN ${s}.job_card_activity_logs ra
         ON ra.organization_id = r.organization_id AND ra.job_card_id = r.job_card_id
        AND ra.id = r.resolution_activity_id
       LEFT JOIN ${s}.job_card_lifecycle_intents ri ON ri.id = r.resolution_intent_id
       LEFT JOIN ${s}.processed_actions rr ON rr.id = r.resolution_receipt_id
       LEFT JOIN ${s}.job_cards child
         ON child.organization_id = r.organization_id AND child.id = r.follow_up_job_card_id
       LEFT JOIN ${s}.job_card_lifecycle_intents sri ON sri.id = r.sale_resolution_intent_id
      WHERE r.submission_id = ANY($1::uuid[])`,
    [ids],
  );
  return new Map(rows.map((row) => [row.submission_id as string, row]));
}

async function loadChanges(client: Queryable, s: string, ids: string[]) {
  const { rows } = await client.query(
    `SELECT a.id, a.organization_id, a.job_card_id, a.actor_id, a.event_type, a.metadata,
            a.meeting_proposal_submission_id, a.meeting_proposal_previous_activity_id,
            a.meeting_proposal_receipt_id, p.status AS receipt_status
       FROM ${s}.job_card_activity_logs a
       LEFT JOIN ${s}.processed_actions p ON p.id = a.meeting_proposal_receipt_id
      WHERE a.meeting_proposal_submission_id = ANY($1::uuid[])`,
    [ids],
  );
  const bySubmission = new Map<string, Record<string, unknown>[]>();
  for (const row of rows) {
    const key = row.meeting_proposal_submission_id as string;
    bySubmission.set(key, [...(bySubmission.get(key) ?? []), row]);
  }
  return bySubmission;
}

function verifySubmissionRow(
  row: Record<string, unknown>,
  resolution: Record<string, unknown> | null,
  changeRows: Record<string, unknown>[],
) {
  const submit = parseOr('SUBMIT_EVIDENCE', row.submit_metadata);
  const confirmationUsed = verifyConfirmation({
    confirmedEffectVersion: row.confirmed_effect_version as number | null,
    confirmedEffectPolicyVersion: row.confirmed_effect_policy_version as number | null,
    confirmedEffectSignature: row.confirmed_effect_signature as string | null,
    confirmedEffectCanonicalInput: row.confirmed_effect_canonical_input as string | null,
    occurrence: row.occurrence as string | null,
    meetingAt: iso(row.meeting_at),
    typedOutcome: row.typed_outcome as string | null,
    notHeldReason: row.not_held_reason as string | null,
    engagementKind: row.engagement_kind as string | null,
    customerId: row.customer_id as string | null,
    followUpIntent: row.follow_up_intent as string | null,
    requestedChannel: row.requested_channel as string | null,
    preferredAt: iso(row.preferred_at),
    customerConfirmedAt: iso(row.customer_confirmed_at),
  });
  if (
    row.submit_event_type !== 'JOB_SUBMITTED_FOR_APPROVAL'
    || submit === null || submit.kind !== 'SUBMIT'
    || submit.submissionId !== row.id
    || submit.previousJobVersion !== row.previous_version
    || submit.resultingJobVersion !== row.submitted_version
    || submit.effectConfirmationUsed !== confirmationUsed
    || row.submit_intent_state !== 'COMPLETED' || row.submit_intent_card !== row.job_card_id
    || row.submit_receipt_status !== 'completed'
  ) {
    fail('SUBMIT_EVIDENCE');
  }
  if (row.sale_job_card_id !== null
    && (row.sale_submit_intent_state !== 'COMPLETED' || row.sale_submit_intent_card !== row.sale_job_card_id)) {
    fail('SALE_LINKS');
  }

  const changes: ProposalChangeActivity[] = changeRows.map((change) => {
    const evidence = parseOr('CHAIN_SET', change.metadata);
    if (
      evidence === null || evidence.kind !== 'PROPOSAL_CHANGE'
      || change.event_type !== 'JOB_FIELDS_UPDATED'
      || change.organization_id !== row.organization_id || change.job_card_id !== row.job_card_id
      || change.receipt_status !== 'completed'
    ) {
      return fail('CHAIN_SET');
    }
    return {
      id: change.id as string,
      actorId: change.actor_id as string | null,
      previousActivityId: change.meeting_proposal_previous_activity_id as string,
      receiptId: change.meeting_proposal_receipt_id as string,
      evidence,
    };
  });

  const open = resolution === null;
  const tip = open ? row.detail_tip_activity_id : resolution.proposal_tip_activity_id;
  if (open && row.detail_open_submission_id !== row.id) fail('CURRENT_CYCLE');
  if (typeof tip !== 'string') return fail('CHAIN_SET');
  const aGroup = proposalGroup(row, 'a');
  const chain = verifyChain({
    submitActivityId: row.submit_activity_id as string,
    submittedVersion: row.submitted_version as number,
    aGroup,
    tipActivityId: tip,
    changes,
  });
  if (resolution === null) return;

  const evidence = parseOr('RESOLUTION_EVIDENCE', resolution.resolution_metadata);
  const kind = resolution.resolution_kind;
  if (
    evidence === null || evidence.kind !== 'RESOLUTION'
    || evidence.submissionId !== row.id
    || evidence.resolutionId !== resolution.id
    || evidence.resolutionKind !== kind
    || evidence.previousJobVersion !== resolution.previous_version
    || evidence.resultingJobVersion !== resolution.resolved_version
    || resolution.resolution_receipt_status !== 'completed'
    || (kind === 'INVALIDATE'
      ? resolution.resolution_intent_id !== null
      : resolution.resolution_intent_state !== 'COMPLETED' || resolution.resolution_intent_card !== row.job_card_id)
  ) {
    fail('RESOLUTION_EVIDENCE');
  }
  if (resolution.sale_job_card_id !== null && resolution.sale_resolution_intent_id !== null
    && (resolution.sale_resolution_intent_state !== 'COMPLETED'
      || resolution.sale_resolution_intent_card !== resolution.sale_job_card_id)) {
    fail('SALE_LINKS');
  }
  if (kind === 'APPROVE') {
    if (!sameJson(resolution.proposal_change_evidence, proposalChangeEvidenceProjection(chain))) fail('ABC');
    const bGroup = proposalGroup(resolution, 'b');
    if (!sameFields(bGroup, tipState(aGroup, chain))) fail('ABC');
    if (resolution.follow_up_job_card_id !== null
      && (resolution.child_organization_id !== row.organization_id || resolution.child_source !== row.job_card_id)) {
      fail('ABC');
    }
  }
}
