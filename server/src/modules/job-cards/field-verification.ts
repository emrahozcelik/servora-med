import { createHash } from 'node:crypto';
import type { PoolClient } from 'pg';
import { AppError } from '../../errors/index.js';
import { callbackRequirement, validateCallbackSource, type CallbackFacts } from './callback-source-policy.js';
import type { JobCardActor } from './types.js';

type Queryable = Pick<PoolClient, 'query'>;

export type FieldVerificationInput = {
  method: 'CUSTOMER_CALLBACK';
  contactId: string;
  confirmedInPerson?: true;
  verifiedAt: string;
  findings: string;
  source?: ReturnType<typeof validateCallbackSource>;
  proof: string;
};

const sha = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const normalizeText = (value: string) => value.replace(/\s+/g, ' ').trim().toLocaleLowerCase('tr');

export function parseFieldVerification(value: unknown): FieldVerificationInput | undefined {
  if (value === undefined) return undefined;
  const invalid = () => new AppError('VALIDATION_ERROR', 400, 'Saha doğrulama bilgilerini kontrol edin.');
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw invalid();
  const input = value as Record<string, unknown>;
  const keys = ['contactId', 'findings', 'method', 'proof', 'verifiedAt'];
  if ('confirmedInPerson' in input) keys.unshift('confirmedInPerson');
  if ('source' in input) keys.splice(-1, 0, 'source');
  if (Object.keys(input).sort().join() !== keys.join()
    || ('confirmedInPerson' in input && input.confirmedInPerson !== true)
    || input.method !== 'CUSTOMER_CALLBACK'
    || typeof input.contactId !== 'string' || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(input.contactId)
    || typeof input.proof !== 'string' || !/^[0-9a-f]{64}$/.test(input.proof)
    || typeof input.verifiedAt !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(input.verifiedAt)
    || !Number.isFinite(Date.parse(input.verifiedAt)) || new Date(input.verifiedAt).toISOString() !== input.verifiedAt
    || typeof input.findings !== 'string' || input.findings.trim().length < 12 || input.findings.trim().length > 1000
    || /https?:\/\//i.test(input.findings)) throw invalid();
  return {
    method: 'CUSTOMER_CALLBACK',
    contactId: input.contactId.toLowerCase(),
    ...(input.confirmedInPerson === true ? { confirmedInPerson: true } : {}),
    verifiedAt: input.verifiedAt,
    findings: input.findings.trim(),
    proof: input.proof,
    ...('source' in input ? { source: validateCallbackSource('SOURCE_REQUIRED', input.source) } : {}),
  };
}

// The replay wire format predates JOB-019. Keep the exact field order and
// hash layers shared by reservation and restore, including held-slot release.
export function fieldApprovalIdentity(base: string, evidence?: FieldVerificationInput, releaseHeldSlot?: string) {
  const verified = evidence ? sha(['FIELD_VERIFICATION', base, evidence]) : base;
  return {
    ...(evidence?.source ? { callbackBaseHash: base } : {}),
    ...(releaseHeldSlot ? { releaseHeldSlot } : {}),
    requestHash: releaseHeldSlot ? sha(['RELEASE_HELD_SLOT', verified, releaseHeldSlot]) : verified,
  };
}

type SourceContact = { id: string; name: string; version: number; phone: string; auditId: string; sourceRequired?: true };
type DeliveryLine = { id: string; name: string; quantity: string; unit: string; at: string };
type LinkedSale = { id: string; version: number; status: string };
type PlanSummary = {
  generation: number;
  version: number;
  kind: string;
  state: string;
  startsAt: string;
  endsAt: string;
  staffId: string;
};
type CorrectionSummary = { count: number; lastJobVersion: number | null; lastActualAt: string | null };
type HistorySummary = {
  declinedOffers: number;
  expiredOffers: number;
  lateStartCount: number;
  lateSubmissionCount: number;
};
type ApprovalSummary = {
  manager: string;
  managerName: string | null;
  callbackSource?: NonNullable<FieldVerificationInput['source']> & { version: 1; createdBy: string };
  method: string;
  contactName: string;
  verifiedAt: string;
  recordedAt: string;
  findings: string;
};
type Summary = {
  jobVersion: number;
  assignedTo: string | null;
  originId: string | null;
  sourceId: string | null;
  kind: 'PM' | 'DELIVERY' | 'PRIOR_CYCLE' | 'NEVER_ACCEPTED' | 'CURRENT_CYCLE';
  customerId: string;
  declarant: string;
  recordedAt: string;
  actual: string | null;
  firstActual: string | null;
  submittedAt: string | null;
  channel: string | null;
  declaration: string | null;
  meetingSummary: string | null;
  lines: DeliveryLine[];
  linkedSales: LinkedSale[];
  plan: PlanSummary | null;
  correction: CorrectionSummary;
  history: HistorySummary;
  contacts: SourceContact[];
  callbackAction: 'ADD_CONTACT' | 'SELECT_CONTACT' | 'OTHER_APPROVER' | null;
  submitLocation: string | null;
  priorCards: number;
  priorByPath: { kind: string; status: string; count: number }[];
  approval: ApprovalSummary | null;
  proof: string;
};

type JobRow = Omit<Summary, 'proof' | 'priorCards' | 'priorByPath' | 'contacts' | 'callbackAction'> & {
  historical: boolean;
  status: CallbackFacts['status'];
};

const missing = () => new AppError('FIELD_VERIFICATION_REQUIRED', 409,
  'Geçmiş gerçekleşmeyi onaylamak için güncel ekranı açın ve bağımsız müşteri teyidini kaydedin.');
const forbidden = (message = 'Bu işlem için aktif yönetici yetkisi gerekiyor.') =>
  new AppError('FORBIDDEN', 403, message);

export async function readFieldVerification(
  db: Queryable, actor: JobCardActor, id: string, lock = false,
): Promise<Summary | null> {
  const { rows: [actorRow] } = await db.query<{ is_active: boolean; role: string }>(
    `SELECT is_active, role FROM users WHERE organization_id=$1 AND id=$2` + (lock ? ' FOR SHARE' : ''),
    [actor.organizationId, actor.id],
  );
  if (!actorRow || !actorRow.is_active || actorRow.role !== actor.role
    || (actorRow.role !== 'ADMIN' && actorRow.role !== 'MANAGER')) {
    throw forbidden();
  }

  const { rows: [job] } = await db.query<JobRow>(
    `SELECT (j.retrospective_recorded_at IS NOT NULL OR j.outcome_origin_id IS NOT NULL) AS historical, j.status,
      j.version AS "jobVersion", j.assigned_to AS "assignedTo",
      j.outcome_origin_id AS "originId", pm.id AS "sourceId",
      coalesce(r.kind, 'PM') AS kind, j.customer_id AS "customerId",
      coalesce(e.actor_id, pm.actor_id, j.assigned_to) AS declarant,
      coalesce(o.applied_at, j.retrospective_recorded_at)::text AS "recordedAt",
      coalesce(md.meeting_at, d.latest)::text AS actual,
      coalesce(e.actual_at, (pm.metadata->>'meetingAt')::timestamptz, md.meeting_at)::text AS "firstActual",
      j.staff_completed_at::text AS "submittedAt",
      coalesce(e.payload->>'channel', declaration.payload->>'channel') AS channel,
      coalesce(e.payload->>'evidence', md.meeting_summary) AS declaration,
      md.meeting_summary AS "meetingSummary",
      coalesce(d.lines, '[]') AS lines,
      coalesce(ls.sales, '[]') AS "linkedSales",
      pl.plan AS plan,
      jsonb_build_object('count', coalesce(corr.cnt, 0), 'lastJobVersion', corr.last_ver, 'lastActualAt', corr.last_at) AS correction,
      jsonb_build_object(
        'declinedOffers', coalesce(hist_off.declined, 0),
        'expiredOffers', coalesce(hist_off.expired, 0),
        'lateStartCount', coalesce(hist_inc.late_start, 0),
        'lateSubmissionCount', coalesce(hist_inc.late_sub, 0)
      ) AS history,
      loc.capture_outcome AS "submitLocation",
      CASE WHEN fv.intent_id IS NOT NULL THEN jsonb_build_object(
        'manager', fv.manager_id, 'managerName', mu.name, 'method', fv.method,
        'contactName', fv.evidence->>'contactName',
        'verifiedAt', fv.verified_at, 'recordedAt', fv.recorded_at, 'findings', fv.findings
      ) || CASE WHEN fv.evidence ? 'callbackSource'
        THEN jsonb_build_object('callbackSource', fv.evidence->'callbackSource') ELSE '{}'::jsonb END
      ELSE NULL END AS approval
    FROM job_cards j
    LEFT JOIN job_field_verifications fv ON (fv.organization_id,fv.job_card_id)=(j.organization_id,j.id)
    LEFT JOIN users mu ON (mu.organization_id,mu.id)=(fv.organization_id,fv.manager_id)
    LEFT JOIN job_outcome_origins o ON (o.organization_id,o.job_card_id,o.review_id)=(j.organization_id,j.id,j.outcome_origin_id)
    LEFT JOIN job_outcome_reviews r ON (r.organization_id,r.job_card_id,r.review_id)=(o.organization_id,o.job_card_id,o.review_id)
    LEFT JOIN job_outcome_events e ON (e.organization_id,e.job_card_id,e.review_id,e.event_no)=(o.organization_id,o.job_card_id,o.review_id,o.event_no)
    LEFT JOIN LATERAL (
      SELECT e2.payload FROM job_outcome_events e2
      WHERE (e2.organization_id,e2.job_card_id,e2.review_id)=(o.organization_id,o.job_card_id,o.review_id)
        AND e2.action='DECLARE' AND e2.event_no<o.event_no
      ORDER BY e2.event_no DESC LIMIT 1
    ) declaration ON true
    LEFT JOIN job_card_meeting_details md ON (md.organization_id,md.job_card_id)=(j.organization_id,j.id)
    LEFT JOIN LATERAL (
      SELECT a.id,a.actor_id,a.metadata FROM job_card_activity_logs a
      WHERE (a.organization_id,a.job_card_id)=(j.organization_id,j.id)
        AND a.event_type='JOB_PAST_MEETING_RECORDED'
      ORDER BY a.created_at,a.id LIMIT 1
    ) pm ON j.retrospective_recorded_at IS NOT NULL
    LEFT JOIN LATERAL (
      SELECT max(i.delivered_at) AS latest, jsonb_agg(jsonb_build_object(
        'id',i.id,'name',i.product_name_snapshot,'quantity',i.quantity::text,'unit',i.unit,'at',i.delivered_at::text) ORDER BY i.id) AS lines
      FROM job_card_delivery_items i WHERE (i.organization_id,i.job_card_id)=(j.organization_id,j.id)
    ) d ON j.type='PRODUCT_DELIVERY'
    LEFT JOIN LATERAL (
      SELECT jsonb_agg(jsonb_build_object('id', s.id, 'version', s.version, 'status', s.status::text) ORDER BY s.id) AS sales
      FROM job_cards s
      WHERE s.organization_id=j.organization_id AND s.type='SALE'
        AND (s.sale_source_visit_id=j.id OR s.id=j.delivery_source_sale_id)
    ) ls ON true
    LEFT JOIN LATERAL (
      SELECT jsonb_build_object(
        'generation', p.generation, 'version', p.version, 'kind', p.kind, 'state', p.state,
        'startsAt', p.starts_at::text, 'endsAt', p.ends_at::text, 'staffId', p.staff_id
      ) AS plan
      FROM job_outcome_plans p
      WHERE (p.organization_id,p.job_card_id,p.review_id)=(j.organization_id,j.id,j.outcome_origin_id)
      ORDER BY p.generation DESC LIMIT 1
    ) pl ON j.outcome_origin_id IS NOT NULL
    LEFT JOIN LATERAL (
      SELECT count(*)::int AS cnt, max(c.job_version) AS last_ver,
        (array_agg(c.actual_at::text ORDER BY c.job_version DESC))[1] AS last_at
      FROM job_outcome_corrections c
      WHERE (c.organization_id,c.job_card_id)=(j.organization_id,j.id)
    ) corr ON j.outcome_origin_id IS NOT NULL
    LEFT JOIN LATERAL (
      SELECT count(*) FILTER (WHERE off.state='DECLINED')::int AS declined,
        count(*) FILTER (WHERE off.state='EXPIRED')::int AS expired
      FROM job_card_assignment_offers off
      WHERE (off.organization_id,off.job_card_id)=(j.organization_id,j.id)
    ) hist_off ON true
    LEFT JOIN LATERAL (
      SELECT count(*) FILTER (WHERE inc.delay_type='LATE_START')::int AS late_start,
        count(*) FILTER (WHERE inc.delay_type='LATE_SUBMISSION')::int AS late_sub
      FROM job_card_overdue_incidents inc
      WHERE (inc.organization_id,inc.job_card_id)=(j.organization_id,j.id)
    ) hist_inc ON true
    LEFT JOIN LATERAL (
      SELECT l.capture_outcome
      FROM (
        SELECT a.id, a.organization_id FROM job_card_activity_logs a
        WHERE a.job_card_id=j.id AND a.organization_id=j.organization_id AND a.event_type='JOB_SUBMITTED_FOR_APPROVAL'
        ORDER BY a.created_at DESC, a.id DESC LIMIT 1
      ) latest_submit
      LEFT JOIN job_action_locations l ON l.activity_id=latest_submit.id AND l.organization_id=latest_submit.organization_id
    ) loc ON j.staff_completed_at IS NOT NULL
    WHERE j.organization_id=$1 AND j.id=$2`,
    [actor.organizationId, id],
  );
  if (!job) throw new AppError('JOB_CARD_NOT_FOUND', 404, 'JobCard bulunamadı.');
  if (!job.historical) return null;

  const { historical: _historical, status, ...core } = job;
  // Compare at PostgreSQL precision. Ambiguous creation history cannot
  // establish who provided the phone number, even if one event looks valid.
  type Candidate = SourceContact & Pick<CallbackFacts, 'creation' | 'createdAfterRecording' | 'updatedAfterRecording'>;
  const { rows: candidates } = await db.query<Candidate>(
    `SELECT c.id,c.name,c.version,c.phone,source.id AS "auditId",
        c.created_at>$3::timestamptz AS "createdAfterRecording",
        c.updated_at>$3::timestamptz AS "updatedAfterRecording",
        jsonb_build_object('actorId',source.actor_user_id,'afterRecording',source.created_at>$3::timestamptz,
          'staffEnrichment',source.metadata->>'action' IS NOT DISTINCT FROM 'STAFF_ENRICHMENT') AS creation
      FROM contacts c
      JOIN LATERAL (
        SELECT a.id,a.actor_user_id,a.created_at,a.metadata,a.new_value,count(*) OVER () AS creations
        FROM audit_events a
        WHERE a.organization_id=c.organization_id AND a.subject_type='CONTACT'
          AND a.subject_id=c.id AND a.event_type='CONTACT_CREATED'
      ) source ON source.creations=1 AND source.new_value->>'customerId'=c.customer_id::text
      WHERE c.organization_id=$1 AND c.customer_id=$2 AND c.is_active
      ORDER BY c.name,c.id` + (lock ? ' FOR SHARE OF c' : ''),
    [actor.organizationId, core.customerId, core.recordedAt],
  );
  const sources: SourceContact[] = [];
  for (const { creation, createdAfterRecording, updatedAfterRecording, ...contact } of candidates) {
    const requirement = callbackRequirement(actor, {
      status, organizationId: actor.organizationId, declarantId: core.declarant,
      contactActive: true, phone: contact.phone, version: contact.version,
      creation, createdAfterRecording, updatedAfterRecording,
    });
    if (requirement === 'STANDARD') sources.push(contact);
    if (requirement === 'SOURCE_REQUIRED') sources.push({ ...contact, sourceRequired: true });
  }
  const { rows: priorByPath } = await db.query<Summary['priorByPath'][number]>(
    `WITH cards AS (
      SELECT j.id,coalesce(r.kind,'PM') AS kind,j.status::text AS status
      FROM job_cards j
      LEFT JOIN job_outcome_reviews r ON (r.organization_id,r.job_card_id,r.review_id)=(j.organization_id,j.id,j.outcome_origin_id)
      LEFT JOIN job_outcome_origins o ON (o.organization_id,o.job_card_id,o.review_id)=(r.organization_id,r.job_card_id,r.review_id)
      LEFT JOIN job_outcome_events e ON (e.organization_id,e.job_card_id,e.review_id,e.event_no)=(o.organization_id,o.job_card_id,o.review_id,o.event_no)
      LEFT JOIN LATERAL (
        SELECT a.actor_id FROM job_card_activity_logs a
        WHERE (a.organization_id,a.job_card_id)=(j.organization_id,j.id)
          AND a.event_type='JOB_PAST_MEETING_RECORDED'
        ORDER BY a.created_at,a.id LIMIT 1
      ) pm_prior ON j.retrospective_recorded_at IS NOT NULL
      WHERE j.organization_id=$1 AND j.id<>$2
        AND ((e.actor_id=$3 AND o.applied_at >= now()-interval '30 days')
          OR (coalesce(pm_prior.actor_id, j.assigned_to)=$3 AND j.retrospective_recorded_at >= now()-interval '30 days'))
      UNION ALL
      SELECT * FROM (SELECT DISTINCT ON (r.job_card_id) r.job_card_id,r.kind,r.phase
      FROM job_outcome_reviews r JOIN job_cards j ON (j.organization_id,j.id)=(r.organization_id,r.job_card_id)
      JOIN job_outcome_events e ON (e.organization_id,e.job_card_id,e.review_id)=(r.organization_id,r.job_card_id,r.review_id)
      WHERE r.organization_id=$1 AND r.job_card_id<>$2 AND j.outcome_origin_id IS NULL
        AND j.retrospective_recorded_at IS NULL AND e.actor_id=$3 AND e.recorded_at>=now()-interval '30 days'
        AND e.action IN ('RESULT_REPORTED','DECLARE')
      ORDER BY r.job_card_id,e.recorded_at DESC,e.event_no DESC,r.review_id) latest
    )
    SELECT kind,status,count(DISTINCT id)::int AS count FROM cards GROUP BY kind,status ORDER BY kind,status`,
    [actor.organizationId, id, core.declarant],
  );
  return {
    ...core,
    contacts: sources,
    callbackAction: status !== 'WAITING_APPROVAL' ? null : actor.id === core.declarant ? 'OTHER_APPROVER'
      : sources.length ? 'SELECT_CONTACT' : 'ADD_CONTACT',
    priorByPath,
    priorCards: priorByPath.reduce((total, row) => total + row.count, 0),
    proof: sha([actor.organizationId, id, actor.id, core, sources]),
  };
}

export async function recordFieldVerification(db: Queryable, actor: JobCardActor, id: string,
  input: FieldVerificationInput | undefined, clientActionId: string, callbackBaseHash?: string,
) {
  const view = await readFieldVerification(db, actor, id, true);
  if (!view) {
    if (input) throw missing();
    return;
  }
  if (actor.id === view.declarant) {
    throw forbidden('Kendi geçmiş gerçekleşme beyanınızı onaylayamazsınız.');
  }
  const contact = view.contacts.find(source => source.id === input?.contactId);
  const normalizedFindings = input ? normalizeText(input.findings) : '';
  const copiesDeclaration = Boolean(
    (view.declaration && normalizedFindings === normalizeText(view.declaration))
    || (view.meetingSummary && normalizedFindings === normalizeText(view.meetingSummary)),
  );
  if (!input || !contact || input.proof !== view.proof
    || !view.actual || !view.submittedAt || Boolean(view.sourceId) === Boolean(view.originId)
    || Date.parse(input.verifiedAt) < Date.parse(view.actual)
    || (view.kind === 'DELIVERY' ? input.confirmedInPerson !== undefined
      : input.confirmedInPerson !== true || (view.kind !== 'PM' && view.channel !== 'IN_PERSON'))
    || copiesDeclaration) {
    throw missing();
  }
  if (contact.sourceRequired && !input.source) {
    throw new AppError('FIELD_VERIFICATION_REQUIRED', 409,
      'Ekranı yenileyin ve eklediğiniz irtibatın telefon numarasını nereden doğruladığınızı belirtin.');
  }
  const source = validateCallbackSource(contact.sourceRequired ? 'SOURCE_REQUIRED' : 'STANDARD', input.source);
  // Never derive this from the evidence being saved. It is the intermediate
  // hash of the original single or paired claim, before FIELD_VERIFICATION.
  if (source && !callbackBaseHash) throw missing();
  const written = await db.query<{ intact: boolean }>(
    `INSERT INTO job_field_verifications (organization_id,job_card_id,customer_id,manager_id,declarant_id,
      contact_id,contact_version,origin_id,pm_activity_id,intent_id,job_version,verified_at,findings,proof,evidence)
    SELECT $1,$2,$3,$4,$5,$6,$7,$8,$9,i.id,$10,$11,$12,$13,$14
    FROM job_card_lifecycle_intents i JOIN users u ON u.organization_id=i.organization_id AND u.id=i.user_id
    WHERE i.organization_id=$1 AND i.job_card_id=$2 AND i.user_id=$4 AND i.client_action_id=$15
      AND i.command='APPROVE' AND i.state='PENDING' AND i.expected_version=$10
      AND u.is_active AND u.role=$16 AND u.role IN ('MANAGER','ADMIN') AND $11::timestamptz<=clock_timestamp()
    RETURNING evidence = $14::jsonb AS intact`,
    [actor.organizationId, id, view.customerId, actor.id, view.declarant, contact.id, contact.version,
      view.originId, view.sourceId, view.jobVersion, input.verifiedAt, input.findings, input.proof, {
        actual: view.actual, firstActual: view.firstActual, submittedAt: view.submittedAt,
        kind: view.kind, channel: view.channel, lines: view.lines, contactName: contact.name,
        contactAuditId: contact.auditId,
        ...(source ? { callbackBaseHash, callbackSource: { version: 1, createdBy: actor.id, ...source } } : {}),
        ...(input.confirmedInPerson === true ? { confirmedInPerson: true } : {}),
        linkedSales: view.linkedSales, plan: view.plan, correction: view.correction,
      }, clientActionId, actor.role],
  );
  if (written.rowCount !== 1 || !written.rows[0].intact) throw missing();
}
