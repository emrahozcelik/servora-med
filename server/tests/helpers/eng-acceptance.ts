import { PostgresWebPushRepository } from '../../src/modules/web-push/repository.js';
import { PostgresOverdueBreachScannerRepository } from '../../src/modules/job-cards/overdue-breach-scanner.js';
import { PostgresCalendarReminderWorkerRepository } from '../../src/modules/calendar/reminder-worker.js';
import { createFollowUpPlanReader, createVisitHistoryReader } from '../../src/modules/job-cards/follow-up-plans.js';
import { assertRestoredVisitCycles, readVisitSource, visitOrigin } from '../../src/modules/job-cards/visit-cycle.js';
import { startFixtureCycle } from './eng-cycle-fixture.js';
import type { MeetingSourceReader, MeetingSourceEvidence } from '../../src/modules/job-cards/meeting-source.js';
import { meetingFixture } from './eng-submit.js';
import type { Confirmation } from '../../src/modules/job-cards/meeting-draft.js';
import Fastify from 'fastify';
import { randomUUID } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { expect } from 'vitest';
import { AppError, toErrorResponse } from '../../src/errors/index.js';
import { jobCardRoutes } from '../../src/modules/job-cards/routes.js';
import { JobCardService } from '../../src/modules/job-cards/service.js';
import { PostgresJobCardRepository } from '../../src/modules/job-cards/repository.js';
import { assertRestoredMeetingHistory } from '../../src/modules/job-cards/meeting-history-restore.js';
import { peopleRoutes } from '../../src/modules/people/routes.js';
import { PostgresStaffOffboardingService } from '../../src/modules/people/offboarding.js';
import { PostgresPeopleRepository } from '../../src/modules/people/repository.js';
import { PeopleService } from '../../src/modules/people/service.js';
import { PostgresReportsRepository } from '../../src/modules/reports/repository.js';
import { waitFor } from '../support/lifecycle-intent-harness.js';

type Isolation = 'READ COMMITTED' | 'REPEATABLE READ';
type LifecycleTrace = { finalizers: string[]; work: string[] };
type Request = {
  actor: string;
  path: string;
  payload?: Record<string, unknown>;
  version?: string;
  requireSnapshot?: boolean;
  cardPatch?: boolean;
  legacyWriter?: boolean;
  routineV2?: boolean;
  calendarEnabled?: boolean;
  previewAt?: Date;
  lifecycleTrace?: LifecycleTrace;
};
type Probe = (sql: string, client: PoolClient) => Promise<void>;

// Instrument only the connection used by this request. Do not change the
// default isolation of the observer, pooled sessions or production code.
export function instrument(pool: Pool, level: Isolation, probe: Probe, observeReads = false): Pool {
  return new Proxy(pool, { get(target, key) {
    if (observeReads && key === 'query') return async (...args: unknown[]) => {
      const client = await target.connect();
      try {
        const result = await Reflect.apply(client.query, client, args);
        await probe(String(args[0]), client);
        return result;
      } finally { client.release(); }
    };
    if (key !== 'connect') {
      const value = Reflect.get(target, key);
      return typeof value === 'function' ? value.bind(target) : value;
    }
    return async () => {
      const client = await target.connect();
      return new Proxy(client, { get(c, property) {
        if (property !== 'query') return Reflect.get(c, property);
        return async (...args: unknown[]) => {
          const sql = String(typeof args[0] === 'string' ? args[0] : (args[0] as { text: string }).text).trim();
          // A command can also open a separate read-only detail snapshot after commit.
          const begin = /^BEGIN\b/i.test(sql) && !observeReads && !/READ ONLY/i.test(sql);
          if (begin) args[0] = 'BEGIN ISOLATION LEVEL ' + level;
          if (sql === 'COMMIT') await probe('before commit', c);
          const result = await Reflect.apply(c.query, c, args);
          if (begin) expect((await c.query('SHOW transaction_isolation')).rows[0].transaction_isolation)
            .toBe(level.toLowerCase());
          await probe(sql, c);
          return result;
        };
      } });
    };
  } });
}

const tables = ['eng_fixture_cycles', 'job_cards', 'job_card_meeting_details', 'job_card_meeting_submissions',
  'job_card_meeting_submission_resolutions', 'job_card_activity_logs', 'processed_actions',
  'job_card_schedule_revisions', 'job_card_assignment_history', 'realtime_events', 'job_card_sale_details', 'job_card_sale_items',
  'users', 'job_card_delivery_items', 'in_app_notifications', 'audit_events'];
// Compare all row values including versions, slot, 027 and receipt payloads.
// 049 reservations are durable separately, so compare only completed intents.
async function effects(db: Pool | PoolClient, ledger = false) {
  const selected = ledger ? ['submission_preference_manifest', 'job_card_early_start_authorizations', 'draft_time_preferences', 'web_push_deliveries', 'calendar_reminders', 'job_card_assignment_offers', 'visit_cycles', 'visit_cycle_members', ...tables.slice(1)] : tables;
  return (await db.query('SELECT ' + [...selected, 'job_card_lifecycle_intents'].map(table =>
    `(SELECT md5(jsonb_agg(to_jsonb(t) ORDER BY to_jsonb(t)::text)::text) FROM ${table} t
      ${table === 'job_card_lifecycle_intents' ? "WHERE state='COMPLETED'" : ''}) AS ${table}`).join(','))).rows[0];
}

export const cancellationCases = ['linked', 'sourceless', 'ending', 'pending', 'race', 'approve_first', 'cancel_first', 'replace_end'] as const;
export const oneOffCases = ['training', 'demo', 'interest', 'fixed', 'positive', 'complete'] as const;
export type LedgerScenario = typeof oneOffCases[number] | 'history' | 'previous' | 'descendants' | 'current' | 'independent' | typeof cancellationCases[number];

export async function exerciseAcceptance(db: Pool, restoreLedger?: (stage: 'copy' | 'confirmed' | 'approved') => Promise<Pool>,
  olderSchema?: 'preview' | 'draft-v1', transition?: {
    days: 7 | 14;
    promote(): Promise<void>;
    damage(check: () => Promise<void>): Promise<void>;
  }, scenario: LedgerScenario | 'approval-child' | 'missing' | 'unguarded' = 'current') {
  const ledger = scenario === 'approval-child' || !!restoreLedger || !!olderSchema || scenario === 'missing' || scenario === 'unguarded';
  const oneOffCase = oneOffCases.some(name => name === scenario);
  const job009 = cancellationCases.some(name => name === scenario);
  const schema = olderSchema ?? 'snapshot-v1';
  const organizationId = (await db.query('SELECT id FROM organizations')).rows[0].id;
  async function user(role: string): Promise<string> {
    return (await db.query(`INSERT INTO users(organization_id,name,email,password_hash,role)
      VALUES ($1,'Acceptance',$2,'synthetic',$3) RETURNING id`,
    [organizationId, randomUUID()+'@eng.invalid', role])).rows[0].id;
  }
  // Stand in for the future locked creation/membership projection. No
  // request field selects a class, even on the legacy endpoints.
  const records = new Map<string, MeetingSourceEvidence>();
  const readSource: MeetingSourceReader = job => {
    const proof = records.get(job.id);
    if (!proof) throw new Error('Missing fixture projection');
    return proof;
  };
  const admin = await user('ADMIN');
  const manager = await user('MANAGER');
  const submit = 'submit-for-approval';
  const patch = 'meeting-details';
  const withdraw = 'withdraw-from-approval';
  const revision = 'request-revision';
  const transfer = 'offboarding/execute';
  let level: Isolation = 'READ COMMITTED';
  // Start with only the reader installed, as in a staged deployment.
  let writer: typeof startFixtureCycle | undefined;
  // Freeze D03-6 service time. Lifecycle arbitration still uses the database clock.
  const previewNow = new Date('2099-01-05T10:07:00.000Z'); // Monday, fixture timezone UTC
  const timingPath = '/meeting-details/follow-up-time';
  const debits: string[] = [];
  const lookups: string[] = [];
  const geolocation: ConstructorParameters<typeof JobCardService>[3] = {
    enabled: true,
    quotaGuard: { async reserve(scope) {
      debits.push(scope.actorUserId);
      return { allowed: true, userUsed: 1, organizationUsed: 1, globalUsed: 1 };
    } },
    reverseGeocoder: { async reverse(input) {
      lookups.push(input.correlationId);
      return { neighborhood: null, district: null, city: 'Ankara', approximateLabel: 'Ankara' };
    } },
  };
  async function send(request: Request, probe: Probe = async () => {}, enabled = true) {
    const pool = instrument(db, level, probe, ledger && (!request.payload || !!request.payload.locationCapture));
    const app = Fastify();
    const authenticate = async (req: import('fastify').FastifyRequest) => {
      req.currentUser = { id: request.actor, organizationId, name: 'Acceptance', email: 'test@eng.invalid',
        isActive: true, mustChangePassword: false, version: 1,
        role: request.actor === admin ? 'ADMIN' : request.actor === manager ? 'MANAGER' : 'STAFF' };
    };
    app.setErrorHandler((error, _request, reply) => {
      const response = toErrorResponse(error);
      return reply.code(response.statusCode).send(response.body);
    });
    if (request.path.startsWith('users/')) {
      const credentials = { resetTemporaryPassword: async () => { throw new Error('Unexpected reset'); },
        validateNewPassword: () => undefined, hashPassword: async () => 'synthetic' };
      const people = new PostgresPeopleRepository(pool, credentials, { revokeAllSessions: async () => undefined });
      await app.register(peopleRoutes, { prefix: '/api', authenticate,
        service: new PeopleService(people, credentials, new PostgresReportsRepository(pool)),
        offboardingService: new PostgresStaffOffboardingService(pool) });
    } else {
      const repo = new class extends PostgresJobCardRepository {
        readonly draftWritesEnabled = enabled;
      }(pool, request.legacyWriter ? undefined : ledger ? 'ledger' : readSource, writer, request.requireSnapshot ? 'snapshot-v1' : schema);
      // Observe the real callback boundary on this request's repository.
      // A later expiry check can produce the same 409 even if work ran.
      const trace = request.lifecycleTrace;
      if (trace) {
        const finalize = repo.finalizeLifecycleIntent.bind(repo);
        repo.finalizeLifecycleIntent = <T>(...args: Parameters<typeof finalize<T>>) => {
          const [claim, reservation, work, options] = args;
          trace.finalizers.push(reservation.intentId);
          return finalize<T>(claim, reservation, tx => {
            trace.work.push(reservation.intentId);
            return work(tx);
          }, options);
        };
      }
      const timing = request.path.endsWith(timingPath) || request.calendarEnabled !== undefined;
      const service = timing || request.path.endsWith('/bring-forward')
        ? new JobCardService(repo, timing ? () => request.previewAt ?? previewNow : undefined, undefined, undefined, undefined,
          { enabled: request.calendarEnabled ?? true, reminderLeadMinutes: 30 }, {}, { enabled: true })
        : new JobCardService(repo, undefined, undefined, request.payload?.locationCapture ? geolocation : undefined);
      await app.register(jobCardRoutes, { prefix: '/api/job-cards', authenticate, service,
        bringForwardEnabled: ledger, draftFollowUpTimeEnabled: ledger,
        independentRoutineEnabled: ledger && enabled,
        routineStartV2Enabled: request.routineV2 === true,
        draftTimePreferenceEnabled: ledger && schema !== 'preview',
        visitHistory: ledger ? createVisitHistoryReader(pool) : undefined,
        followUpPlans: ledger ? createFollowUpPlanReader(pool) : undefined });
    }
    try {
      const method = !request.payload ? 'GET' : (request.cardPatch || request.path.endsWith(patch)) ? 'PATCH' : 'POST';
      const typedHttp = oneOffCase || scenario === 'history';
      if (typedHttp || (job009 && /\/(cancel|approve|invalidate)$/.test(request.path))
        || scenario === 'independent' && /\/(routine-start(?:\/resolve)?|follow-up-plans|bring-forward)$/.test(request.path)) {
        const address = await app.listen({ host: '127.0.0.1', port: 0 });
        const query = request.version ?? (typedHttp && method === 'PATCH'
          ? '?meetingContractVersion=2&meetingWriteCapability=true' : job009 || typedHttp ? '?meetingContractVersion=2' : '');
        const response = await fetch(address + '/api/' + request.path + query, {
          method, headers: request.payload ? { 'content-type': 'application/json' } : {},
          body: JSON.stringify(request.payload),
        });
        return { status: response.status, body: await response.json() as Record<string, any> };
      }
      const result = await app.inject({ method, url: '/api/' + request.path + (request.version ??
        (request.path.startsWith('users/') ? '' : method === 'PATCH' ? '?meetingContractVersion=2&meetingWriteCapability=true' : '?meetingContractVersion=2')),
        payload: request.payload });
      return { status: result.statusCode, body: result.json() };
    } finally { await app.close(); }
  }
  async function ok(request: Request) {
    const result = await send(request);
    expect(result.status, request.path + ' ' + result.body.code + ' ' + result.body.error).toBe(200);
    return result.body;
  }
  type VisitMode = 'typed' | 'follow-up-root' | 'legacy' | 'prewriter-root' | 'one-off' | 'legacy-follow-up';
  async function startVisit(mode: VisitMode, activeId?: string) {
    const marked = mode !== 'legacy' && mode !== 'legacy-follow-up';
    const engagementKind = ['one-off', 'legacy-follow-up', 'follow-up-root'].includes(mode) ? 'FOLLOW_UP' : 'CUSTOMER_VISIT';
    const staff = activeId ? (await db.query('SELECT assigned_to FROM job_cards WHERE id=$1', [activeId])).rows[0].assigned_to
      : await user('STAFF');
    if (ledger && mode === 'one-off' && !activeId) activeId = await createManualVisit(staff);
    const { rows: [job] } = activeId ? await db.query(`UPDATE job_cards SET status='IN_PROGRESS',
      started_at=now()-interval '2 hours',accepted_at=now()-interval '3 hours',accepted_by=assigned_to,version=3
      WHERE id=$1 RETURNING id,customer_id`, [activeId]) : await db.query(`INSERT INTO job_cards
      (organization_id,type,title,customer_id,assigned_to,created_by,engagement_kind,status,
       started_at,accepted_at,accepted_by,version)
      SELECT organization_id,'SALES_MEETING','Race',id,$1,$1,$2,'IN_PROGRESS',
        now()-interval '2 hours',now()-interval '3 hours',$1,3 FROM customers WHERE name='Customer' RETURNING id,customer_id`, [staff, engagementKind]);
    if (ledger && !activeId) {
      await db.query(`INSERT INTO job_card_activity_logs
        (organization_id,job_card_id,actor_id,event_type,metadata,client_action_id)
        VALUES ($1,$2,$3,'JOB_CREATED',$4,$5)`, [organizationId, job.id, staff,
        marked ? visitOrigin('ROUTINE_START', job.customer_id, engagementKind) : {},
        randomUUID()]);
    }
    if (!ledger) records.set(job.id, marked ? { origin: 'MARKED', cycleId: null, cycle: null, creation: {
      version: 1, kind: mode === 'one-off' ? 'NON_ROUTINE' : 'ROUTINE_START', activityId: randomUUID(), id: job.id, organizationId,
      customerId: job.customer_id, type: 'SALES_MEETING', engagementKind, sourceJobCardId: null,
    } } : { origin: 'UNMARKED', creation: null, cycleId: null, cycle: null });
    if (!activeId) await db.query('INSERT INTO job_card_meeting_details(organization_id,job_card_id) VALUES ($1,$2)',
      [organizationId, job.id]);
    const path = `job-cards/${job.id}/`;
    const details = { actor: staff, path: path + patch };
    return { job, staff, path, details };
  }

  async function createManualVisit(staff: string): Promise<string> {
    const customerId = (await db.query("SELECT id FROM customers WHERE name='Customer'")).rows[0].id;
    const create = await send({ actor: staff, path: 'job-cards/', version: '', payload: {
      clientActionId: randomUUID(), type: 'SALES_MEETING', title: 'Clinic session', assignedTo: staff,
      customerId, engagementKind: 'TRAINING',
      scheduledAt: new Date(Date.now()+86400000).toISOString(),
    } });
    expect(create.status, JSON.stringify(create.body)).toBe(201);
    const id = create.body.id;
    const { details, path } = await startVisit('typed', id);
    const saved = await ok({ ...details, payload: {
      clientActionId: randomUUID(), expectedVersion: 3, meetingSummary: 'Training completed',
      meetingAt: new Date(Date.now()-3600000).toISOString(),
      draft: { occurrence: 'HELD', typedOutcome: 'NONCOMMERCIAL_COMPLETED', followUpIntent: 'NO_ADDITIONAL_FOLLOW_UP' },
    } });
    const sent = await ok({ actor: staff, path: path+submit, payload: {
      clientActionId: randomUUID(), expectedVersion: saved.jobCardVersion, note: 'Session completed',
    } });
    await ok({ actor: manager, path: path+'approve', payload: {
      clientActionId: randomUUID(), expectedVersion: sent.version, meetingSubmissionId: sent.meetingSubmissionId,
      meetingDecision: 'NON_ROUTINE_NO_FOLLOW_UP',
    } });
    return manualFollowUp(staff, path);
  }

  async function manualFollowUp(staff: string, path: string): Promise<string> {
    const manual = await send({ actor: manager, path: path+'follow-ups', version: '', payload: {
      clientActionId: randomUUID(), type: 'SALES_MEETING', title: 'Equipment questions', assignedTo: staff,
      followUpInstructions: 'Check equipment', engagementKind: 'FOLLOW_UP',
      scheduledAt: '2099-05-10T09:00:00.000Z', priority: 'normal',
    } });
    expect(manual.status, JSON.stringify(manual.body)).toBe(201);
    expect(manual.body.oneOffFollowUp).toBe(true);
    return manual.body.id;
  }

  async function prepare(first: string, second: string, paired = false, mode: VisitMode = 'typed',
    activeId?: string, selection?: 'suggested' | 'adjusted', days: 7 | 14 = 7) {
    const legacySource = mode !== 'typed' && mode !== 'follow-up-root';
    const { job, staff, path, details } = await startVisit(mode, activeId);
    let preference: Record<string, unknown> | undefined;
    const ready = legacySource ? await ok({ ...details, version: '', payload: {
      clientActionId: randomUUID(), expectedVersion: 3, meetingSummary: 'Legacy result',
      outcome: 'POSITIVE', meetingAt: new Date(Date.now() - 3600000).toISOString(),
    } }) : await confirmRoutine();
    async function confirmRoutine() {
      const saved = await ok({ ...details, payload: { expectedVersion: 3, clientActionId: randomUUID(),
        meetingSummary: 'Race fixture', meetingAt: days === 7 ? null : new Date(Date.now() - 60000).toISOString(),
        draft: days === 7
          ? { occurrence: 'NOT_HELD', notHeldReason: 'CONTACT_BUSY', followUpIntent: 'CONFIRM_ROUTINE_PLAN' }
          : { occurrence: 'HELD', typedOutcome: 'INTERESTED', requestedChannel: 'ON_SITE',
            followUpIntent: 'CONFIRM_ROUTINE_PLAN' } } });
      let read = await ok(details);
      if (ledger) {
        const suggested = await ok({ actor: staff, path: 'job-cards/' + job.id + timingPath,
          version: '?expectedVersion=' + saved.jobCardVersion });
        expect(suggested).toMatchObject({ jobCardId: job.id, jobCardVersion: saved.jobCardVersion,
          visitCycle: read.visitCycle ?? null, assignedTo: staff, targetDays: days });
        if (schema === 'preview') {
          expect(suggested).not.toHaveProperty('lastPreference');
          expect((await send({ actor: staff, path: 'job-cards/' + job.id + timingPath, version: '', payload: {} })).status).toBe(404);
        }
        if (selection) {
          const chosen = await ok({ actor: staff, path: 'job-cards/' + job.id + timingPath, version: '', payload: {
            expectedVersion: saved.jobCardVersion, clientActionId: randomUUID(), contextId: suggested.contextId,
            ...(selection === 'suggested' ? { selectedAt: suggested.scheduledAt }
              : { selectedAt: activeId && days === 14 ? '2099-01-16T12:00:00.000Z' : '2099-01-15T12:00:00.000Z',
                reason: 'OTHER', explanation: 'Clinic hours' }),
          } });
          preference = chosen.preference;
          read = await ok(details);
        }
      }
      return ok({ ...details, payload: { expectedVersion: read.jobCardVersion,
        clientActionId: randomUUID(), draft: { confirmEffect: read.draftReadiness.preview.confirmation } } });
    }
    const sale = activeId && !paired ? null : await meetingFixture(db, organizationId)
      .prepareSale(job, ready.jobCardVersion, paired ? 'IN_PROGRESS' : null, !!activeId || (ledger && mode === 'one-off'));
    const submission = { version: legacySource ? '' : undefined, actor: staff, path: path + submit, payload: {
      clientActionId: randomUUID(), expectedVersion: ready.jobCardVersion, note: 'Race submission', ...(sale ? { expectedSaleVersion: sale.version } : {}) } };
    const sent = [first, second].includes(submit) ? null : await ok(submission);
    async function command(name: string): Promise<Request> {
      const clientActionId = randomUUID();
      if (name === submit) return submission;
      if (name === patch) return { ...details, payload: { clientActionId, expectedVersion: ready.jobCardVersion,
        draft: { notHeldReason: 'CONTACT_BUSY' }, meetingSummary: 'Changed meeting' } };
      if (name === transfer) {
        const plan = await ok({ actor: admin, path: `users/${staff}/offboarding/preview`, payload: {} });
        const replacementUserId = await user('STAFF');
        return { actor: admin, path: `users/${staff}/${transfer}`, payload: {
          clientActionId, reasonCode: 'ACCESS_ENDED', planHash: plan.planHash,
          jobDecisions: [{ jobCardId: job.id, replacementUserId }],
          followUpDecisions: plan.followUps.map(({ jobCardId }: {jobCardId: string}) => ({ jobCardId, replacementUserId })), customerDecisions: [], calendarDecisions: [], reminderDecisions: [] } };
      }
      const target = { clientActionId, expectedVersion: ready.jobCardVersion + 1,
        meetingSubmissionId: sent.meetingSubmissionId };
      const extra = name === 'approve' ? { meetingDecision: 'ROUTINE_CONTINUE' }
        : name === revision ? { revisionReason: 'Clarify meeting' }
        : name === 'cancel' ? { cancelReason: 'Cancelled by customer' }
        : name === 'invalidate' ? { reasonCode: 'DUPLICATE', note: null } : {};
      return { actor: name === withdraw ? staff : name === 'invalidate' ? admin : manager,
        path: path + name, payload: { ...target, ...extra } };
    }
    return { id: job.id, sale, sent, details, preference, submission, first: await command(first), second: await command(second) };
  }

  async function attachDelivery(request: Request, sale: { id: string; version: number }, assignedTo: string) {
    request.payload!.expectedSaleVersion = sale.version + 1;
    request.payload!.delivery = { assignedTo, scheduledAt: new Date(Date.now() + 864000000).toISOString(),
      items: (await db.query('SELECT product_id AS "productId", quantity::int AS quantity FROM job_card_sale_items WHERE job_card_id=$1',
        [sale.id])).rows };
  }

  if (scenario === 'approval-child') {
    const root = await prepare('approve', 'approve', false, 'follow-up-root');
    const approved = await ok(root.first);
    const { rows } = await db.query(`SELECT j.title, e.current_id, e.valid
      FROM visit_cycle_evidence e JOIN job_cards j ON j.id=e.job_card_id
      WHERE e.previous_id=$1 AND e.job_card_id=$2`, [root.id, approved.followUpJobCardId]);
    expect(rows).toEqual([{ title: 'Takip: Race', current_id: approved.followUpJobCardId, valid: true }]);
    return;
  }

  if (restoreLedger && scenario === 'history') {
    const open = await prepare('approve', 'approve');
    const active = await ok(open.first);
    const other = await ok((await prepare('approve', 'approve')).first);
    await ok({ actor: manager, path: 'job-cards/'+other.followUpJobCardId+'/cancel', version: '', payload: {
      clientActionId: randomUUID(), expectedVersion: 1, cancelReason: 'Clinic request',
      followUpContinuity: { decision: 'END_CYCLE', endReason: 'NOT_INTERESTED' },
    } });
    const legacy = await startVisit('legacy');
    const root = await startVisit('typed');
    const customer = root.job.customer_id;
    const path = 'job-cards/customers/'+customer+'/';
    const read = { actor: manager, path: path+'visit-history', version: '' };
    const plans = { ...read, path: path+'follow-up-plans' };
    const list = async () => (await ok(read)).items as Array<{ id: string }>;
    const initial = await list();
    const member = (id: string) => initial.find(row => row.id === id);
    expect(member(open.id)).toMatchObject({ source: 'HISTORICAL_MEMBER',
      cycle: { id: active.visitCycle.id, state: 'ACTIVE', current: false } });
    expect(member(active.followUpJobCardId)).toMatchObject({ source: 'ACTIVE_MEMBER',
      cycle: { id: active.visitCycle.id, state: 'ACTIVE', current: true } });
    expect(other.visitCycle.id).not.toBe(active.visitCycle.id);
    for (const id of [other.id, other.followUpJobCardId]) {
      expect(member(id)).toMatchObject({ source: 'HISTORICAL_MEMBER',
        cycle: { id: other.visitCycle.id, state: 'ENDED', current: false } });
    }
    expect(member(root.job.id)).toMatchObject({ source: 'ROUTINE_ROOT', cycle: null });
    expect(member(legacy.job.id)).toMatchObject({ source: 'UNKNOWN_LEGACY', cycle: null });
    expect((await ok({ ...read, actor: admin })).items).toEqual(initial);
    expect(await ok({ ...read, version: '?limit=1&offset=1' })).toEqual({
      total: initial.length, items: initial.slice(1,2), limit: 1, offset: 1,
    });
    expect((await send({ ...read, version: '?limit=-1' })).status).toBe(400);
    expect((await send({ ...read, path: read.path.replace(customer, 'invalid') })).status).toBe(400);
    const stranger = await user('STAFF');
    const hidden = await ok({ ...read, actor: stranger });
    expect(hidden).toMatchObject({ total: 0, items: [] });
    expect(await ok({ ...read, path: read.path.replace(customer, randomUUID()) })).toEqual(hidden);

    // A separate purpose may be replaced, but cannot consume a routine or move its slot.
    const side = await createManualVisit(stranger);
    const replace = { actor: manager, path: 'job-cards/'+side+'/cancel', payload: {
      clientActionId: randomUUID(), expectedVersion: 1, cancelReason: 'Training postponed',
      followUpContinuity: { decision: 'RESCHEDULE', scheduledAt: '2099-05-11T10:00:00.000Z' },
    } };
    // No receipt exists yet. A stale authenticated manager cannot turn an
    // explicit retry into a first cancellation after losing authority.
    await db.query("UPDATE users SET role='STAFF' WHERE id=$1", [manager]);
    const beforeDenied = await effects(db, true);
    expect((await send(replace)).status).toBe(403);
    expect(await effects(db, true)).toEqual(beforeDenied);
    await db.query("UPDATE users SET role='MANAGER' WHERE id=$1", [manager]);
    const moved = await ok(replace);
    const afterCancel = await effects(db, true);
    expect(await ok({ actor: manager, path: 'job-cards/'+side, version: '' }))
      .toMatchObject({ id: side, version: 2, status: 'CANCELLED' });
    expect(await ok(replace)).toEqual(moved);
    expect(await effects(db, true)).toEqual(afterCancel);
    const earlier = { actor: manager, path: 'job-cards/'+moved.followUpJobCardId+'/bring-forward', version: '',
      payload: { clientActionId: randomUUID(), expectedVersion: 1, customerId: customer, expectedVisitCycle: null,
        type: 'SALES_MEETING', engagementKind: 'FOLLOW_UP', scheduledAt: '2099-05-11T09:00:00.000Z' } };
    const receipt = await ok(earlier);
    expect(receipt).toMatchObject({ jobCardId: moved.followUpJobCardId, visitCycle: null,
      previousScheduledAt: replace.payload.followUpContinuity.scheduledAt, scheduledAt: earlier.payload.scheduledAt });
    expect(await ok(earlier)).toEqual(receipt);
    expect(await ok(replace)).toEqual(moved);
    const updated = await list();
    expect(updated.filter(item => member(item.id))).toEqual(initial);
    for (const id of [side, moved.followUpJobCardId]) {
      expect(updated.find(row => row.id === id)).toMatchObject({ source: 'NON_ROUTINE', cycle: null, engagementKind: 'FOLLOW_UP' });
    }

    // A transfer commits on another connection between the count and the page.
    const mine = { ...read, actor: open.details.actor };
    const card = (actor: string, id: string) => ({ actor, path: 'job-cards/'+id, version: '' });
    const submitted = (actor: string) => ({ actor, version: '',
      path: 'job-cards/'+open.id+'/meeting-submissions/'+open.sent.meetingSubmissionId });
    const original = await ok(submitted(mine.actor));
    expect(original).toMatchObject({ submittedBy: mine.actor, assignedToAtSubmit: mine.actor,
      meetingSummary: 'Race fixture' });
    const reviewed = await ok(submitted(manager));
    const before = await ok(mine);
    expect(before.total).toBe(2);
    const next = await user('STAFF');
    let changed = false;
    const during = await send(mine, async (sql, client) => {
      if (changed || !sql.includes('count(*)')) return;
      expect((await client.query('SHOW transaction_read_only')).rows[0].transaction_read_only).toBe('on');
      expect((await db.query('UPDATE job_cards SET assigned_to=$1,version=version+1 WHERE id=$2',
        [next, active.followUpJobCardId])).rowCount).toBe(1);
      changed = true;
    });
    expect(changed).toBe(true);
    expect(during).toEqual({ status: 200, body: before });
    const former = await ok(mine);
    expect(former).toMatchObject({ total: 1, items: [{ id: open.id }] });
    expect(JSON.stringify(former)).not.toContain(active.followUpJobCardId);
    const recipient = await ok({ ...read, actor: next });
    expect(recipient).toMatchObject({ total: 1, items: [{ id: active.followUpJobCardId, source: 'ACTIVE_MEMBER' }] });
    expect(JSON.stringify(recipient)).not.toContain(open.id);
    expect(recipient.items[0].cycle).toEqual({ id: active.visitCycle.id, current: true, state: 'ACTIVE' });
    const checkAccess = async () => {
      expect(await ok(submitted(mine.actor))).toEqual(original);
      expect(await ok(submitted(manager))).toEqual(reviewed);
      expect((await db.query('SELECT staff_completed_by FROM job_cards WHERE id=$1', [open.id]))
        .rows[0].staff_completed_by).toBe(mine.actor);
      expect((await ok(card(mine.actor, open.id))).assignedTo).toBe(mine.actor);
      expect((await ok(card(manager, open.id))).assignedTo).toBe(mine.actor);
      const child = await ok(card(next, active.followUpJobCardId));
      expect(child).toMatchObject({ assignedTo: next, followUpContext: {
        sourceAccess: 'RESTRICTED', sourceJobCardId: open.id, sourceJobPath: null,
      } });
      expect(child.followUpContext.sourceSummary).not.toHaveProperty('meetingSummary');
      for (const hiddenId of [side, moved.followUpJobCardId, other.id]) {
        expect(JSON.stringify(child)).not.toContain(hiddenId);
      }
      for (const request of [card(next, open.id), submitted(next), card(mine.actor, active.followUpJobCardId),
        card(next, side), card(next, moved.followUpJobCardId), card(next, other.id)]) {
        const denied = await send(request);
        expect(denied.status, request.path).toBe(404);
        expect(denied.body).not.toHaveProperty('followUpContext');
        expect(denied.body).not.toHaveProperty('meetingSummary');
      }
    };
    await checkAccess();
    for (const change of ["role='STAFF'", 'is_active=false']) {
      await db.query('UPDATE users SET '+change+' WHERE id=$1', [manager]);
      for (const request of [read, plans, card(manager, side), replace]) {
        const denied = await send(request);
        expect(denied.status, request.path).toBe(403);
        expect(denied.body).not.toHaveProperty('followUpJobCardId');
      }
      await db.query("UPDATE users SET role='MANAGER',is_active=true WHERE id=$1", [manager]);
    }
    // Actual staff offboarding also invalidates the former actor's authenticated request.
    const handoff = await prepare(transfer, withdraw);
    const oldReader = { ...read, actor: handoff.details.actor };
    expect((await ok(oldReader)).items).toMatchObject([{ id: handoff.id }]);
    await ok(handoff.first);
    expect((await send(oldReader)).status).toBe(403);
    const transferred = (await db.query('SELECT assigned_to FROM job_cards WHERE id=$1', [handoff.id])).rows[0];
    expect((await ok({ ...read, actor: transferred.assigned_to })).items).toMatchObject([{ id: handoff.id }]);
    const snapshot = await effects(db, true);
    const final = await ok(read);
    expect((await send(read, undefined, false)).body).toEqual(final);
    db = await restoreLedger('copy');
    await assertRestoredVisitCycles(db, 'snapshot-v1');
    await assertRestoredMeetingHistory(db);
    expect(await ok(read)).toEqual(final);
    expect(await ok(mine)).toEqual(former);
    await checkAccess();
    expect((await send(oldReader)).status).toBe(403);
    expect(await ok(earlier)).toEqual(receipt);
    expect(await ok(replace)).toEqual(moved);
    expect(await effects(db, true)).toEqual(snapshot);
    return;
  }

  if (restoreLedger && oneOffCase) {
    const staff = await user('STAFF');
    const customerId = (await db.query("SELECT id FROM customers WHERE name='Customer'")).rows[0].id;
    const create = await send({ actor: staff, path: 'job-cards/', version: '', payload: {
      clientActionId: randomUUID(), type: 'SALES_MEETING', title: 'Clinic session', assignedTo: staff,
      customerId, engagementKind: scenario === 'training' ? 'TRAINING' : 'PRODUCT_DEMO',
      scheduledAt: new Date(Date.now()+86400000).toISOString(),
    } });
    expect(create.status, JSON.stringify(create.body)).toBe(201);
    const id = create.body.id;
    const { details, path } = await startVisit('typed', id);
    const follow = scenario !== 'training' && scenario !== 'positive';
    const fixed = scenario === 'fixed' ? '2099-05-06T09:00:00.000Z' : null;
    const draft = { occurrence: 'HELD', typedOutcome: ['interest','positive'].includes(scenario)
      ? 'INTERESTED' : 'NONCOMMERCIAL_COMPLETED',
      followUpIntent: follow ? 'REQUEST_FOLLOW_UP' : 'NO_ADDITIONAL_FOLLOW_UP',
      requestedChannel: follow ? 'ON_SITE' : null, customerConfirmedAt: fixed };
    const save = async (expectedVersion: number, fields: object) => ok({ ...details, payload: {
      clientActionId: randomUUID(), expectedVersion, meetingSummary: 'Equipment demonstration',
      meetingAt: '2026-01-01T09:00:00.000Z', draft: fields,
    } });
    const phone = await save(3, { ...draft, followUpIntent: 'REQUEST_FOLLOW_UP',
      requestedChannel: 'PHONE', customerConfirmedAt: null });
    const submitVisit = (expectedVersion: number): Request => ({ actor: staff, path: path + submit,
      payload: { clientActionId: randomUUID(), expectedVersion, note: 'Session completed' } });
    expect((await send(submitVisit(phone.jobCardVersion))).status).toBe(400);
    let saved = await save(phone.jobCardVersion, draft);
    const read = await ok(details);
    expect(read.draftReadiness.cell).toBe(follow ? scenario === 'interest' ? 'G14' : 'G7' : 'G0');
    if (follow) {
      const preview = read.draftReadiness.preview;
      expect(preview.plan).toMatchObject({ fixedAt: fixed, flexibleDays: fixed ? null : scenario === 'interest' ? 14 : 7 });
      expect((await send(submitVisit(saved.jobCardVersion))).status).toBe(400);
      saved = await save(saved.jobCardVersion, { confirmEffect: preview.confirmation });
    }
    const submission = submitVisit(saved.jobCardVersion);
    const sent = await ok(submission);
    expect(sent.visitCycle).toBeUndefined();
    let approve: Request = { actor: manager, path: path+'approve', payload: {
      clientActionId: randomUUID(), expectedVersion: sent.version, meetingSubmissionId: sent.meetingSubmissionId,
      meetingDecision: follow ? 'NON_ROUTINE_FOLLOW_UP' : 'NON_ROUTINE_NO_FOLLOW_UP',
    } };
    const baseline = await effects(db, true);
    const wrong = { ...approve, payload: { ...approve.payload, clientActionId: randomUUID(), meetingDecision: 'ROUTINE_CONTINUE' } };
    expect((await send(wrong)).status).toBe(409);
    expect(await effects(db, true)).toEqual(baseline);
    if (scenario === 'demo') {
      let rolledBack = false;
      const attempt = () => ({ ...approve, payload: { ...approve.payload, clientActionId: randomUUID() } });
      const failed = await send(attempt(), async sql => {
        if (sql.includes('INSERT INTO job_card_meeting_submission_resolutions')) {
          rolledBack = true;
          throw new AppError('VERSION_CONFLICT', 409, 'Injected resolution failure');
        }
      });
      expect(rolledBack).toBe(true);
      expect(failed.status).toBe(409);
      expect(await effects(db, true)).toEqual(baseline);

      // Both approval reservations must exist before either can open a child.
      const peers = new Set<number>();
      const barrier: Probe = async (sql, client) => {
        if (sql !== 'COMMIT' || peers.size === 2) return;
        peers.add((await client.query('SELECT pg_backend_pid() AS pid')).rows[0].pid);
        await waitFor(async () => peers.size === 2, 5000, 'concurrent one-off approvals');
      };
      const commands = [approve, { ...attempt(), actor: admin }];
      const results = await Promise.all(commands.map(command => send(command, barrier)));
      expect(peers.size).toBe(2);
      expect(results.map(result => result.status).sort()).toEqual([200, 409]);
      approve = commands[results.findIndex(result => result.status === 200)]!;
    }
    const accepted = await ok(approve);
    expect(accepted.status).toBe('COMPLETED');
    expect(accepted.visitCycle).toBeUndefined();
    if (scenario === 'fixed') {
      const before = await effects(db, true);
      const modern = { ...details, version: '?meetingContractVersion=2&includeOneOffPlan=true' };
      for (const enabled of [true, false]) {
        const old = await send(details, undefined, enabled);
        const current = await send(modern, undefined, enabled);
        expect(old.status).toBe(200);
        expect(old.body.approvedPlan).toBeUndefined();
        expect(old.body.declaration).toEqual(current.body.declaration);
        expect(current.body.approvedPlan).toMatchObject({
          decision: 'NON_ROUTINE_FOLLOW_UP', scheduledAt: fixed,
        });
        expect(old.body.managerReview).toBeUndefined();
      }
      expect(await effects(db, true)).toEqual(before);
    }
    const children = async () => (await db.query(`SELECT j.id, j.status, j.version, j.scheduled_at,
      a.metadata#>>'{engSource,kind}' AS origin FROM job_cards j
      JOIN job_card_activity_logs a ON a.job_card_id=j.id AND a.event_type='JOB_CREATED'
      WHERE j.source_job_card_id=$1 ORDER BY j.created_at`, [id])).rows;
    const initial = await children();
    expect(initial).toHaveLength(follow ? 1 : 0);
    if (scenario === 'positive') {
      // An explicitly created side visit keeps its own class even after a positive outcome.
      const manualId = await manualFollowUp(staff, path);
      expect(await children()).toMatchObject([{ id: manualId, origin: 'NON_ROUTINE' }]);
    }
    if (follow) {
      const child = accepted.followUpJobCardId;
      expect(initial[0]).toMatchObject({ id: child, origin: 'NON_ROUTINE', status: 'ACCEPTED' });
      if (fixed) expect(initial[0].scheduled_at.toISOString()).toBe(fixed);
      const childRead = { actor: staff, path: 'job-cards/'+child, version: '' };
      expect((await ok(childRead)).oneOffFollowUp).toBe(true);
      if (scenario === 'complete' || scenario === 'interest') {
        const next = await startVisit('typed', child);
        const done = await ok({ ...next.details, payload: { clientActionId: randomUUID(), expectedVersion: 3,
          meetingAt: new Date(Date.now() - 3600000).toISOString(), meetingSummary: 'Answered questions',
          draft: { occurrence: 'HELD', typedOutcome: 'INTERESTED', followUpIntent: 'NO_ADDITIONAL_FOLLOW_UP' } } });
        const submitted = await ok({ ...submitVisit(done.jobCardVersion), path: next.path+submit });
        const close = scenario === 'complete' ? { path: next.path+'approve', choice: {
          meetingDecision: 'NON_ROUTINE_NO_FOLLOW_UP',
        } } : { path: next.path+'cancel', choice: {
          cancelReason: 'Request withdrawn', followUpContinuity: { decision: 'CANCEL_ONCE' },
        } };
        const closed = await ok({ actor: manager, path: close.path, payload: {
          clientActionId: randomUUID(), expectedVersion: submitted.version,
          meetingSubmissionId: submitted.meetingSubmissionId, ...close.choice,
        } });
        expect(closed.status).toBe(scenario === 'complete' ? 'COMPLETED' : 'CANCELLED');
        expect(closed.meetingResolutionId).toBeTruthy();
        expect(closed.followUpJobCardId).toBeUndefined();
        expect((await db.query('SELECT id FROM job_cards WHERE source_job_card_id=$1',[child])).rows).toEqual([]);
      } else {
        const cancel = (jobId: string, choice: object): Request => ({ actor: manager,
          path: 'job-cards/'+jobId+'/cancel', payload: { clientActionId: randomUUID(), expectedVersion: initial.find(row => row.id === jobId)?.version ?? 1,
            cancelReason: 'Customer request', followUpContinuity: choice } });
        expect((await send(cancel(child, { decision: 'END_CYCLE', endReason: 'OTHER' }))).status).toBe(409);
        const move = cancel(child, { decision: 'RESCHEDULE', scheduledAt: '2099-05-08T11:00:00.000Z' });
        expect((await send({ ...move, version: '' })).status).toBe(409);
        const moved = await ok({ ...move, payload: { ...move.payload, clientActionId: randomUUID() } });
        expect(await children()).toMatchObject([{ id: child, status: 'CANCELLED' },
          { id: moved.followUpJobCardId, origin: 'NON_ROUTINE', status: 'NEW' }]);
        const stop = cancel(moved.followUpJobCardId, { decision: 'CANCEL_ONCE' });
        expect((await ok(stop)).status).toBe('CANCELLED');
        expect((await children()).every(row => row.status === 'CANCELLED')).toBe(true);
        expect((await ok(stop)).status).toBe('CANCELLED');
        expect((await send({ ...stop, payload: { ...stop.payload,
          followUpContinuity: { decision: 'RESCHEDULE', scheduledAt: '2099-06-10T10:00:00.000Z' } } })).status).toBe(409);
      }
    }
    for (const table of ['visit_cycles', 'visit_cycle_members']) {
      expect((await db.query('SELECT * FROM '+table)).rows).toEqual([]);
    }
    const after = await effects(db, true);
    db = await restoreLedger('copy');
    await assertRestoredVisitCycles(db, 'snapshot-v1');
    await assertRestoredMeetingHistory(db);
    expect((await ok(approve)).followUpJobCardId).toBe(accepted.followUpJobCardId);
    expect(await effects(db, true)).toEqual(after);
    return;
  }

  if (restoreLedger && job009) {
    const sibling = await ok((await prepare('approve', 'approve')).first);
    const chain = async (root: string) => (await db.query(
      'SELECT * FROM visit_cycle_evidence WHERE root_id=$1 ORDER BY position', [root])).rows;
    const untouched = await chain(sibling.id);
    expect(untouched).toHaveLength(2);
    const independent = scenario === 'sourceless';
    const root = independent ? await startVisit('follow-up-root') : null;
    const approved = independent ? null : await ok((await prepare('approve', 'approve')).first);
    const rootId = approved?.id ?? root!.job.id;
    const current = approved?.followUpJobCardId ?? rootId;
    const command = (id: string, expectedVersion: number, end: boolean): Request => ({
      actor: manager, path: 'job-cards/' + id + '/cancel', version: '', payload: {
        clientActionId: randomUUID(), expectedVersion, cancelReason: 'Clinic request',
        followUpContinuity: end ? { decision: 'END_CYCLE', endReason: 'NOT_INTERESTED' }
          : { decision: 'RESCHEDULE', scheduledAt: '2099-05-05T09:00:00.000Z' },
      },
    });
    const competing = ['race', 'approve_first', 'cancel_first', 'replace_end'].includes(scenario);
    const pending = scenario === 'pending' || competing
      ? await prepare('approve', 'cancel', scenario === 'pending', 'follow-up-root', current) : undefined;
    const cancel = command(current, Number(pending?.second.payload?.expectedVersion ?? (independent ? 3 : 1)),
      scenario === 'ending' || competing);
    if (pending) {
      cancel.version = '?meetingContractVersion=2';
      Object.assign(cancel.payload!, { meetingSubmissionId: pending.sent.meetingSubmissionId, expectedVisitCycle: approved!.visitCycle });
      Object.assign(pending.first.payload!, { expectedVisitCycle: approved!.visitCycle });
    }
    if (root) {
      cancel.actor = root.staff;
      const ordinary = await startVisit('typed');
      const plain = command(ordinary.job.id, 3, true);
      delete plain.payload!.followUpContinuity;
      expect((await ok(plain)).status).toBe('CANCELLED');
      expect(await chain(ordinary.job.id)).toEqual([]);
    }
    const outsider = await user('STAFF');
    const before = await effects(db, true);
    expect((await send({ ...cancel, legacyWriter: true,
      payload: { ...cancel.payload, clientActionId: randomUUID() } })).status).toBe(409);
    expect([403, 404]).toContain((await send({ ...cancel, actor: outsider })).status);
    if (approved) {
      for (const expectedVisitCycle of [sibling.visitCycle, { ...approved.visitCycle, version: 7 }]) {
        expect(await send({ ...cancel, version: '?meetingContractVersion=2',
          payload: { ...cancel.payload, expectedVisitCycle, clientActionId: randomUUID() } }))
          .toMatchObject({ status: 409, body: { code: 'VERSION_CONFLICT' } });
      }
    }
    if (pending) {
      expect((await send({ ...cancel, payload: { ...cancel.payload, expectedVisitCycle: undefined,
        clientActionId: randomUUID() } })).status).toBe(409);
      expect((await send({ ...cancel, payload: { ...cancel.payload, meetingSubmissionId: randomUUID(),
        clientActionId: randomUUID() } })).status).toBe(409);
    }
    expect(await effects(db, true)).toEqual(before);
    if (competing) {
      const invalidate: Request = { actor: admin, path: 'job-cards/' + current + '/invalidate',
        payload: { clientActionId: randomUUID(), expectedVersion: cancel.payload!.expectedVersion,
          meetingSubmissionId: pending!.sent.meetingSubmissionId, reasonCode: 'DUPLICATE', note: null } };
      expect((await send(invalidate)).status).toBe(409);
      expect(await effects(db, true)).toEqual(before);
      const replace = { ...cancel, payload: { ...cancel.payload, clientActionId: randomUUID(),
        followUpContinuity: { decision: 'RESCHEDULE', scheduledAt: '2099-05-05T09:00:00.000Z' } } };
      // The fixture starts the current visit ahead of its scheduled day.
      // Use a distinct date so duplicate prevention cannot decide this race.
      Object.assign(pending!.first.payload!, { meetingDecision: 'ROUTINE_CONTINUE_RESCHEDULED', followUp: {
        scheduledAt: '2099-05-07T09:00:00.000Z', type: 'SALES_MEETING',
        assignedTo: pending!.details.actor, followUpInstructions: 'Next visit',
      } });
      const actions = [scenario === 'replace_end' ? replace : pending!.first, cancel];
      const forced = scenario === 'approve_first' ? 0 : scenario === 'cancel_first' ? 1 : undefined;
      // Hold both reservations after COMMIT. For ordered cases release the loser
      // only after the winner has committed the job and resolution together.
      let committedWinner = false;
      const connections = new Set<number>();
      const results = await Promise.all(actions.map(async (request, index) => {
        const response = await send(request, async (sql, client) => {
          if (sql !== 'COMMIT' || connections.size === 2) return;
          connections.add((await client.query('SELECT pg_backend_pid() AS pid')).rows[0].pid);
          await waitFor(async () => connections.size === 2, 5000, 'concurrent JOB-009 reservations');
          if (forced !== undefined && index !== forced) {
            await waitFor(async () => committedWinner, 10000, 'first finalizer');
          }
        });
        if (index === forced) committedWinner = true;
        return response;
      }));
      if (forced !== undefined) expect(results[forced]!.status, results[forced]!.body.code).toBe(200);
      expect(results.some(result => result.body.code === 'CUSTOMER_VISIT_DUPLICATE')).toBe(false);
      expect(connections.size).toBe(2);
      expect(results.map(r => r.status).sort()).toEqual([200, 409]);
      const winner = results[0]!.status === 200 ? 0 : 1;
      const state = await chain(rootId);
      expect(state).toHaveLength(winner === 0 ? 3 : 2);
      expect(state.every(row => row.valid && row.version === 2)).toBe(true);
      expect(state.at(-1).current_id).toBe(results[winner]!.body.followUpJobCardId ?? null);
      expect(await chain(sibling.id)).toEqual(untouched);
      const committed = await effects(db, true);
      db = await restoreLedger('copy');
      await assertRestoredVisitCycles(db, 'snapshot-v1');
      await assertRestoredMeetingHistory(db);
      expect(await ok(actions[winner]!)).toEqual(results[winner]!.body);
      expect((await send(actions[1-winner]!)).status).toBe(409);
      expect(await effects(db, true)).toEqual(committed);
      return;
    }
    let rolledBack = false;
    const failure = await send({ ...cancel, payload: { ...cancel.payload, clientActionId: randomUUID() } }, async sql => {
      if (sql.startsWith(scenario === 'ending' ? 'UPDATE visit_cycles' : 'INSERT INTO visit_cycle_members') &&
        (scenario !== 'sourceless' || sql.includes('cancellation_activity_id'))) {
        rolledBack = true;
        throw new AppError('VERSION_CONFLICT', 409, 'Injected cycle failure');
      }
    });
    expect(rolledBack, JSON.stringify(failure)).toBe(true);
    expect(failure.status).toBe(409);
    expect(await effects(db, true)).toEqual(before);
    const sale = async () => (await db.query(`SELECT j.*,
      (SELECT to_jsonb(s) FROM job_card_sale_details s WHERE s.job_card_id=j.id) AS details,
      (SELECT jsonb_agg(to_jsonb(i) ORDER BY i.id) FROM job_card_sale_items i WHERE i.job_card_id=j.id) AS items,
      (SELECT jsonb_agg(to_jsonb(a) ORDER BY a.id) FROM job_card_activity_logs a WHERE a.job_card_id=j.id) AS activities
      FROM job_cards j WHERE j.id=$1`, [pending!.sale.id])).rows;
    const saleBefore = pending ? await sale() : null;
    let duplicate: Awaited<ReturnType<typeof send>> | undefined;
    const response = await send(cancel, async sql => {
      if (scenario === 'pending' && sql === 'COMMIT' && !duplicate) duplicate = await send(cancel);
    });
    if (scenario === 'pending') expect(duplicate).toMatchObject({ status: 409, body: { code: 'ACTION_IN_PROGRESS' } });
    expect(response.status).toBe(200);
    const receipt = response.body;
    expect(receipt.status).toBe('CANCELLED');
    if (pending) {
      expect(saleBefore).toMatchObject([{ status: 'WAITING_APPROVAL' }]);
      expect(await sale()).toEqual(saleBefore);
      expect(receipt.visitCycle).toEqual({ ...approved!.visitCycle, version: 2 });
      expect((await db.query(`SELECT r.resolution_kind,r.sale_job_card_id,d.open_submission_id
        FROM job_card_meeting_submission_resolutions r JOIN job_card_meeting_details d ON d.job_card_id=r.job_card_id
        WHERE r.submission_id=$1`, [pending.sent.meetingSubmissionId])).rows)
        .toEqual([{ resolution_kind: 'CANCEL', sale_job_card_id: null, open_submission_id: null }]);
    }
    const replacement = receipt.followUpJobCardId;
    const version = independent ? 1 : 2;
    const history = await chain(rootId);
    expect(history).toHaveLength(version + (scenario === 'ending' ? 0 : 1));
    expect(history.every(row => row.valid && row.version === version)).toBe(true);
    if (approved) expect(history[0].cycle_id).toBe(approved.visitCycle.id);
    if (scenario === 'ending') {
      expect(replacement).toBeUndefined();
      expect(history.at(-1)).toMatchObject({ current_id: null, state: 'ENDED', job_card_id: current });
    } else {
      expect(history.at(-1)).toMatchObject({ state: 'ACTIVE', current_id: replacement, job_card_id: replacement,
        entry_kind: 'REPLACEMENT', previous_id: current, source_job_card_id: independent ? null : rootId });
    }
    expect(await chain(sibling.id)).toEqual(untouched);
    // A second command acts on the replacement, never on the cancelled card.
    // Replaying the first key must still identify its original child and cycle.
    if (independent) {
      const end = command(replacement, 1, true);
      expect((await ok(end)).status).toBe('CANCELLED');
      const ended = await chain(rootId);
      expect(ended).toHaveLength(2);
      expect(ended.every(row => row.valid && row.version === 2 && row.state === 'ENDED')).toBe(true);
      expect(ended.at(-1)).toMatchObject({ job_card_id: replacement, current_id: null });
      const freshRoot = await startVisit('follow-up-root');
      expect((await ok(command(freshRoot.job.id, 3, true))).status).toBe('CANCELLED');
      expect(await chain(freshRoot.job.id)).toMatchObject([
        { state: 'ENDED', version: 1, current_id: null, valid: true },
      ]);
    }
    const finalHistory = await chain(rootId);
    const after = await effects(db, true);
    expect(after).not.toEqual(before);
    for (const restored of [false, true]) {
      if (restored) db = await restoreLedger('copy');
      await assertRestoredVisitCycles(db, 'snapshot-v1');
      await assertRestoredMeetingHistory(db);
      expect(await chain(rootId)).toEqual(finalHistory);
      expect(await ok(cancel)).toEqual(receipt);
      expect((await send({ ...cancel, payload: { ...cancel.payload, cancelReason: 'Different' } })).status).toBe(409);
      const changed = command(current, Number(cancel.payload!.expectedVersion), scenario !== 'ending');
      expect((await send({ ...cancel, payload: { ...cancel.payload,
        followUpContinuity: changed.payload!.followUpContinuity } })).status).toBe(409);
      expect(await effects(db, true)).toEqual(after);
    }
    return;
  }

  if (scenario === 'missing' || scenario === 'unguarded') {
    const id = (await db.query("SELECT id FROM customers WHERE name='Customer'")).rows[0].id;
    const review = { actor: manager, path: 'job-cards/customers/' + id + '/routine-start', version: '' };
    const request = { ...review, payload: { clientActionId: randomUUID(), reviewId: '0'.repeat(64),
      purpose: 'New line', reason: 'Independent', assignedTo: await user('STAFF'),
      confirmIndependent: true, scheduledAt: '2099-01-15T10:00:00.000Z' } };
    const counts = async () => (await db.query(`SELECT to_regclass('visit_cycles') AS cycles,
      (SELECT count(*) FROM job_cards) AS cards, (SELECT count(*) FROM processed_actions) AS receipts,
      (SELECT count(*) FROM job_card_activity_logs) AS activities`)).rows[0];
    const baseline = await counts();
    expect(baseline.cycles).toBe(scenario === 'missing' ? null : 'visit_cycles');
    for (const input of [review, request]) {
      expect(await send(input)).toMatchObject({ status: 409, body: { code: 'VERSION_CONFLICT' } });
    }
    expect(await counts()).toEqual(baseline);
    return;
  }

  if (scenario === 'independent' && restoreLedger) {
    const oneOff = await startVisit('one-off');
    const legacy = await startVisit('legacy');
    await db.query("UPDATE job_cards SET title='Önceki ziyaret' WHERE id=$1", [legacy.job.id]);
    const customerId = oneOff.job.customer_id;
    const read = { actor: manager, path: 'job-cards/customers/' + customerId + '/routine-start', version: '' };
    const staff = await user('STAFF');
    const other = await user('STAFF');
    const initial = await ok(read);
    expect(initial.hasLegacyHistory).toBe(true);
    expect(initial.plans).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: oneOff.job.id, source: 'NON_ROUTINE' }),
      expect.objectContaining({ id: legacy.job.id, source: 'UNKNOWN_LEGACY' }),
    ]));
    const oldCards = async () => (await db.query(`SELECT j.*,to_jsonb(d) AS details FROM job_cards j
      JOIN job_card_meeting_details d ON d.job_card_id=j.id WHERE j.id IN ($1,$2) ORDER BY j.id`,
    [oneOff.job.id, legacy.job.id])).rows;
    const original = await oldCards();
    const first = { ...read, payload: { clientActionId: randomUUID(), reviewId: initial.reviewId,
      purpose: 'İmplant örneği', reason: 'New product line', confirmIndependent: true,
      assignedTo: staff, scheduledAt: '2099-01-12T10:00:00.000Z' } };
    const before = await effects(db, true);
    expect((await send(read, undefined, false)).status).toBe(404);
    expect((await send(first, undefined, false)).status).toBe(404);
    expect((await send({ ...read, actor: staff })).status).toBe(403);
    expect((await send({ ...first, actor: staff })).status).toBe(403);
    for (const change of [{ reason: ' ' }, { purpose: '' }, { confirmIndependent: false },
      { purpose: '0'.repeat(254) + '\u0344' }, // NFC expands the last code point to two marks.
      { scheduledAt: '2001-01-01T10:00:00.000Z' }, { sourceJobCardId: oneOff.job.id }]) {
      expect((await send({ ...first, payload: { ...first.payload, ...change } })).status).toBe(400);
    }
    const blocker = await db.connect();
    try {
      await blocker.query('BEGIN');
      await blocker.query('SELECT id FROM job_cards WHERE id=$1 FOR UPDATE', [oneOff.job.id]);
      expect(await ok(read)).toEqual(initial);
      expect(await send(first)).toMatchObject({ status: 409, body: { code: 'VERSION_CONFLICT' } });
    } finally {
      await blocker.query('ROLLBACK');
      blocker.release();
    }
    expect(await effects(db, true)).toEqual(before);
    // Let a real deactivation commit after HTTP authentication but before the
    // fresh command can lock the actor. No job, activity or receipt may survive.
    const account = (action: 'activate' | 'deactivate', expectedVersion: number) => ({
      actor: admin, path: 'users/' + manager + '/' + action, payload: { expectedVersion },
    });
    let deactivated = false;
    const denied = await send(first, async sql => {
      if (sql !== 'BEGIN' || deactivated) return;
      await ok(account('deactivate', 1));
      deactivated = true;
    });
    expect(deactivated).toBe(true);
    expect(denied).toMatchObject({ status: 403, body: { code: 'FORBIDDEN' } });
    const deniedEffects = await effects(db, true);
    for (const table of ['job_cards', 'job_card_activity_logs', 'processed_actions']) {
      expect(deniedEffects[table], table).toEqual(before[table]);
    }
    await ok(account('activate', 2));

    // Only the manual Calendar event overlaps. The same key can retry after rollback.
    const event = await db.query(`INSERT INTO calendar_events
      (organization_id,assigned_user_id,title,starts_at,ends_at,timezone,created_by,updated_by)
      VALUES ($1,$2,'Manual appointment',$3,$4,'UTC',$5,$5) RETURNING *`,
    [organizationId, staff, first.payload.scheduledAt, '2099-01-12T11:00:00.000Z', manager]);
    const preCalendar = await effects(db, true);
    expect(await send({ ...first, calendarEnabled: true }))
      .toMatchObject({ status: 409, body: { code: 'CALENDAR_CONFLICT' } });
    expect(await effects(db, true)).toEqual(preCalendar);

    // Opposite order. Observe the actual blocked backend before releasing the writer.
    let pending: ReturnType<typeof send> | undefined;
    let blocked = false;
    const accepted = await send({ ...first, calendarEnabled: false }, async (sql, client) => {
      if (sql !== 'before commit' || pending) return;
      // The receipt FK alone takes KEY SHARE, which would allow NO KEY UPDATE.
      await expect(db.query('SELECT id FROM users WHERE id=$1 FOR NO KEY UPDATE NOWAIT', [manager]))
        .rejects.toMatchObject({ code: '55P03' });
      let pid = 0;
      pending = send(account('deactivate', 3), async (query, connection) => {
        if (query.startsWith('BEGIN')) pid = (await connection.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
      });
      await waitFor(async () => pid !== 0 && (await client.query(
        'SELECT pg_backend_pid() = ANY(pg_blocking_pids($1)) AS blocked', [pid])).rows[0].blocked,
      5000, 'manager deactivation waits for routine start');
      blocked = true;
    });
    expect(await pending).toMatchObject({ status: 200 });
    expect(blocked).toBe(true);
    expect(accepted.status).toBe(200);
    expect((await db.query(`SELECT
      (SELECT count(*)::int FROM job_cards WHERE id=$1 AND created_by=$2) AS roots,
      (SELECT count(*)::int FROM job_card_activity_logs WHERE actor_id=$2 AND client_action_id=$3
        AND event_type='JOB_CREATED') AS activities,
      (SELECT count(*)::int FROM processed_actions WHERE user_id=$2 AND client_action_id=$3
        AND status='completed') AS receipts`, [accepted.body.jobCardId, manager, first.payload.clientActionId])).rows)
      .toEqual([{ roots: 1, activities: 1, receipts: 1 }]);
    await ok(account('activate', 4));
    expect((await db.query('SELECT * FROM calendar_events WHERE id=$1', [event.rows[0].id])).rows).toEqual(event.rows);
    const root = accepted.body;
    expect(root).toMatchObject({ source: 'ROUTINE_ROOT', customerId, actorId: manager, ...first.payload });
    expect(await ok(first)).toEqual(root);
    expect(await send({ ...first, payload: { ...first.payload, reason: 'Changed' } }))
      .toMatchObject({ status: 409, body: { code: 'CLIENT_ACTION_REUSED' } });
    expect(initial).not.toHaveProperty('routineStartVersion');
    const secondRead = { ...read, actor: admin, routineV2: true };
    const review = await ok(secondRead);
    expect(review.plans).toContainEqual(expect.objectContaining({ id: root.jobCardId, source: 'ROUTINE_ROOT', visitCycle: null }));
    expect(review.routineStartVersion).toBe(2);
    expect(await ok({ ...first, routineV2: true })).toEqual(root);
    const second = { ...secondRead, payload: { commandVersion: 2, clientActionId: randomUUID(),
      reviewId: review.reviewId, purpose: 'Prosthetics', assignedTo: other, scheduledAt: '2099-01-15T10:00:00.000Z' } };
    const preV2 = await effects(db, true);
    for (const extra of [{ commandVersion: 3 }, { commandVersion: undefined }, { confirmIndependent: true }, { reason: 'Copied' }]) {
      expect((await send({ ...second, payload: { ...second.payload, ...extra } })).status).toBe(400);
    }
    expect((await send({ ...second, actor: staff })).status).toBe(403);
    const paused = { status: 409, body: { code: 'VERSION_CONFLICT', details: { reason: 'ROUTINE_START_PAUSED' } } };
    expect(await send({ ...second, routineV2: false })).toMatchObject(paused);
    expect(await effects(db, true)).toEqual(preV2);
    expect(await send({ ...second, payload: { ...second.payload, reviewId: initial.reviewId } }))
      .toMatchObject({ status: 409, body: { code: 'VERSION_CONFLICT' } });
    for (const purpose of ['  İmplant   örneği ', 'implant örneg\u0306i', '  ÖNCEKİ   ZİYARET ']) {
      expect(await send({ ...second, payload: { ...second.payload, purpose } }))
        .toMatchObject({ status: 409, body: { code: 'VERSION_CONFLICT' } });
    }
    expect(await send({ ...second, payload: { ...second.payload, assignedTo: staff, scheduledAt: first.payload.scheduledAt } }))
      .toMatchObject({ status: 409, body: { code: 'CUSTOMER_VISIT_DUPLICATE' } });
    const competing = { ...second, payload: { ...second.payload, clientActionId: randomUUID(), assignedTo: staff } };
    const attempts = [second, competing].map(request => ({ ...request, calendarEnabled: true }));
    // Before either enabled writer claims its key, an identical retry on a
    // paused instance can win and roll back. Exercise both potential winners.
    const pausedReplies = new Map<string, Awaited<ReturnType<typeof send>>>();
    const busy = { status: 409, body: { code: 'VERSION_CONFLICT', details: { reason: 'ROUTINE_PLAN_BUSY' } } };
    async function retryUnderLock() {
      const holder = await db.connect();
      try {
        await holder.query('BEGIN');
        const locked = await holder.query('SELECT status FROM job_cards WHERE id=$1 FOR UPDATE', [oneOff.job.id]);
        expect(locked.rows).toEqual([{ status: 'IN_PROGRESS' }]);
        return await Promise.all(attempts.map(request => send(request)));
      } finally {
        await holder.query('ROLLBACK');
        holder.release();
      }
    }
    // Manual calendar entries do not change the customer plan review.
    // A same-key retry can lose to a conflict which later moves away.
    async function retryWithCalendarConflict() {
      const events = await db.query(`INSERT INTO calendar_events
        (organization_id,assigned_user_id,title,starts_at,ends_at,timezone,created_by,updated_by)
        SELECT $1,person,'Temporary appointment',$2,$3,'UTC',$4,$4 FROM unnest($5::uuid[]) AS person
        RETURNING id`, [organizationId, second.payload.scheduledAt, '2099-01-15T11:00:00.000Z', admin, [staff, other]]);
      const replies = await Promise.all(attempts.map(request => send(request)));
      await db.query(`UPDATE calendar_events SET starts_at=starts_at + interval '30 days',
        ends_at=ends_at + interval '30 days' WHERE id=ANY($1::uuid[])`, [events.rows.map(row => row.id)]);
      return replies;
    }
    async function changeAndRestorePlans() {
      const temporary = await ok({ ...first, payload: { ...first.payload, clientActionId: randomUUID(),
        purpose: 'Temporary plan', scheduledAt: '2099-02-13T10:00:00.000Z', reviewId: (await ok(read)).reviewId } });
      expect((await ok(secondRead)).reviewId).not.toEqual(review.reviewId);
      const replies = await Promise.all(attempts.map(request => send(request)));
      await ok({ actor: manager, path: 'job-cards/' + temporary.jobCardId + '/cancel', version: '',
        payload: { clientActionId: randomUUID(), expectedVersion: 1, cancelReason: 'Schedule changed' } });
      expect((await ok(secondRead)).reviewId).toEqual(review.reviewId);
      return replies;
    }
    let planReplies: ReturnType<typeof changeAndRestorePlans> | undefined;
    let calendarReplies: ReturnType<typeof retryWithCalendarConflict> | undefined;
    // Both enabled requests stop before claiming their keys. Identical
    // enabled retries see NOWAIT contention, then the unchanged lock is released.
    let early: ReturnType<typeof retryUnderLock> | undefined;
    let late: ReturnType<typeof send> | undefined;
    const results = await Promise.all(attempts.map(request => send(request, async (sql, client) => {
      const key = request.payload.clientActionId;
      if (sql === 'BEGIN' && !pausedReplies.has(key)) {
        pausedReplies.set(key, await send({ ...request, routineV2: false }));
        await waitFor(async () => pausedReplies.size === attempts.length, 5000, 'both enabled writers reach pre-claim');
        early ??= retryUnderLock();
        await early;
        calendarReplies ??= retryWithCalendarConflict();
        await calendarReplies;
        planReplies ??= changeAndRestorePlans();
        await planReplies;
      }
      if (sql === 'before commit' && !late) {
        // Reverse order: the winning key is claimed but still uncommitted.
        let pid = 0;
        late = send(request, async (query, connection) => {
          if (query === 'BEGIN') pid = (await connection.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
        });
        await waitFor(async () => pid !== 0 && (await client.query(
          'SELECT pg_backend_pid() = ANY(pg_blocking_pids($1)) AS blocked', [pid])).rows[0].blocked,
        5000, 'same-key retry waits for the enabled routine writer');
      }
    })));
    const changed = { status: 409, body: { code: 'VERSION_CONFLICT' } };
    expect(await planReplies).toMatchObject([changed, changed]);
    expect(await early).toMatchObject([busy, busy]);
    const calendarConflict = { status: 409, body: { code: 'CALENDAR_CONFLICT' } };
    expect(await calendarReplies).toMatchObject([calendarConflict, calendarConflict]);
    for (const request of attempts) expect(pausedReplies.get(request.payload.clientActionId)).toMatchObject(paused);
    expect(results.map(r => r.status).sort()).toEqual([200, 409]);
    const won = results.findIndex(r => r.status === 200);
    const next = results[won]!.body;
    expect(await late).toEqual({ status: 200, body: next });
    expect(next).toMatchObject({ actorId: admin, ...attempts[won]!.payload });
    expect(next).not.toHaveProperty('reason');
    expect(next).not.toHaveProperty('confirmIndependent');
    const winner = attempts[won]!;
    expect(await ok({ ...winner, routineV2: false })).toEqual(next);
    const chain = async () => (await db.query('SELECT * FROM visit_cycle_evidence ORDER BY cycle_id,position')).rows;
    expect(await chain()).toEqual([]);
    // Before membership exists the FK cannot protect this root. Exercise a
    // second writer with no meetingSource and the same database credentials.
    const alternate = (await db.query(`INSERT INTO customers(organization_id,name,customer_type,status)
      VALUES ($1,'Another clinic','clinic','active') RETURNING id`, [organizationId])).rows[0].id;
    const legacyPatch = { actor: manager, path: 'job-cards/' + root.jobCardId, version: '',
      cardPatch: true, legacyWriter: true };
    const unchanged = await effects(db, true);
    // A binary predating HTTP error mapping must still fail at the table.
    await expect(db.query('UPDATE job_cards SET customer_id=$2 WHERE id=$1', [root.jobCardId, alternate]))
      .rejects.toMatchObject({ code: '23514', constraint: 'independent_routine_identity' });
    await expect(db.query("UPDATE job_cards SET engagement_kind='FOLLOW_UP' WHERE id=$1", [root.jobCardId]))
      .rejects.toMatchObject({ code: '23514', constraint: 'independent_routine_identity' });
    for (const change of [{ customerId: alternate }, { engagementKind: 'FOLLOW_UP' }]) {
      expect(await send({ ...legacyPatch, payload: { expectedVersion: 1, ...change } }))
        .toMatchObject({ status: 400, body: { code: 'VALIDATION_ERROR' } });
      expect(await effects(db, true)).toEqual(unchanged);
    }
    const control = (await db.query(`INSERT INTO job_cards
      (organization_id,type,title,customer_id,assigned_to,created_by,engagement_kind,scheduled_at,scheduled_ends_at)
      VALUES ($1,'SALES_MEETING','Unmarked',$2,$3,$4,'CUSTOMER_VISIT',
        '2099-03-01T10:00:00Z','2099-03-01T11:00:00Z') RETURNING id`,
    [organizationId, customerId, staff, manager])).rows[0].id;
    await ok({ ...legacyPatch, path: 'job-cards/' + control,
      payload: { expectedVersion: 1, customerId: alternate, engagementKind: 'FOLLOW_UP' } });
    expect((await db.query('SELECT customer_id, engagement_kind FROM job_cards WHERE id=$1', [control])).rows)
      .toEqual([{ customer_id: alternate, engagement_kind: 'FOLLOW_UP' }]);

    const later = '2099-01-13T12:00:00.000Z';
    const replacement = await user('STAFF');
    await ok({ ...legacyPatch, payload: { expectedVersion: 1, scheduledAt: later, assignedTo: replacement } });
    expect((await ok(read)).plans).toContainEqual(expect.objectContaining({
      id: root.jobCardId, scheduledAt: later, assignedTo: replacement }));
    expect(await ok(first)).toEqual(root);
    async function advance(id: string, actor: string, version = 1) {
      const path = 'job-cards/' + id + '/';
      const action = (who: string, name: string, expectedVersion: number) => ok({ actor: who, path: path + name,
        version: '', payload: { expectedVersion, clientActionId: randomUUID() } });
      await action(actor, 'accept', version);
      await action(manager, 'early-start-authorization', version + 1);
      await action(actor, 'start', version + 2);
      const details = { actor, path: path + patch };
      const saved = await ok({ ...details, payload: { expectedVersion: version + 3, clientActionId: randomUUID(),
        meetingSummary: 'Contact unavailable', draft: { occurrence: 'NOT_HELD', notHeldReason: 'CONTACT_BUSY',
          followUpIntent: 'CONFIRM_ROUTINE_PLAN' } } });
      const confirmed = await ok({ ...details, payload: { expectedVersion: saved.jobCardVersion,
        clientActionId: randomUUID(), draft: { confirmEffect: saved.draftReadiness.preview.confirmation } } });
      const sent = await ok({ actor, path: path + submit, payload: { expectedVersion: confirmed.jobCardVersion,
        clientActionId: randomUUID(), note: 'Continue routine' } });
      expect((await chain()).some(row => row.root_id === id)).toBe(false);
      const approval = { actor: manager, path: path + 'approve', payload: { expectedVersion: confirmed.jobCardVersion + 1,
        clientActionId: randomUUID(), meetingSubmissionId: sent.meetingSubmissionId, meetingDecision: 'ROUTINE_CONTINUE' } };
      const receipt = await ok(approval);
      expect(receipt.visitCycle).toEqual({ id: expect.any(String), version: 1 });
      return { approval, receipt };
    }
    const a = await advance(root.jobCardId, replacement, 2);
    const b = await advance(next.jobCardId, next.assignedTo);
    expect(a.receipt.visitCycle.id).not.toBe(b.receipt.visitCycle.id);
    const rows = await chain();
    expect(rows).toHaveLength(4);
    for (const [created, decision] of [[root, a], [next, b]] as const) {
      expect(rows.filter(row => row.root_id === created.jobCardId)).toMatchObject([
        { job_card_id: created.jobCardId, valid: true, cycle_id: decision.receipt.visitCycle.id },
        { job_card_id: decision.receipt.followUpJobCardId, valid: true, previous_id: created.jobCardId },
      ]);
    }
    // Select the V2 root's active successor alongside an unrelated V1 chain.
    const list = { actor: manager, path: 'job-cards/customers/' + customerId + '/follow-up-plans', version: '' };
    const selectedId = b.receipt.followUpJobCardId;
    const plans = (await ok(list)).items;
    const selected = plans.find((item: { id: string }) => item.id === selectedId);
    expect(selected).toMatchObject({ status: 'ACCEPTED', source: 'ACTIVE_MEMBER', visitCycle: b.receipt.visitCycle,
      nextStep: 'REVIEW_EARLIER_TIME' });
    const ids = async () => (await db.query('SELECT id FROM job_cards WHERE customer_id=$1 ORDER BY id', [customerId])).rows;
    const originalIds = await ids();
    const move = { actor: manager, path: 'job-cards/' + selectedId + '/bring-forward', version: '',
      calendarEnabled: false, previewAt: new Date(), payload: {
        expectedVersion: selected.version, clientActionId: randomUUID(), customerId, type: 'SALES_MEETING',
        engagementKind: 'FOLLOW_UP', expectedVisitCycle: selected.visitCycle,
        scheduledAt: new Date(Date.parse(selected.scheduledAt) - 7200000).toISOString(),
      } };
    const prior = await effects(db, true);
    expect((await send({ ...move, payload: { ...move.payload, expectedVisitCycle: a.receipt.visitCycle } })).status).toBe(409);
    expect(await effects(db, true)).toEqual(prior);
    const moved = await ok(move);
    expect(moved).toMatchObject({ jobCardId: selectedId, jobCardVersion: selected.version + 1,
      scheduledAt: move.payload.scheduledAt, previousScheduledAt: selected.scheduledAt, visitCycle: selected.visitCycle });
    // Resolve never starts a visit. It either returns the winning receipt
    // or seals the key first, including when the original POST is still queued.
    const unresolved = { ...second, payload: { ...second.payload, reviewId: (await ok(secondRead)).reviewId,
      clientActionId: randomUUID(), scheduledAt: '2099-05-15T10:00:00.000Z', purpose: 'Unconfirmed visit' } };
    const resolve = { ...unresolved, path: read.path + '/resolve' };
    const sealed = { actorId: admin, customerId, source: 'ROUTINE_NOT_STARTED', ...unresolved.payload };
    expect((await send({ ...resolve, actor: staff })).status).toBe(403);
    expect((await send({ ...resolve, payload: first.payload })).status).toBe(400);
    expect((await send({ ...resolve, routineV2: false })).status).toBe(409);
    let resolution: Awaited<ReturnType<typeof send>> | undefined;
    const delayed = await send(unresolved, async sql => {
      if (sql === 'BEGIN' && !resolution) resolution = await send(resolve);
    });
    expect(resolution).toEqual({ status: 200, body: sealed });
    expect(delayed).toMatchObject({ status: 409, body: { code: 'ROUTINE_START_CLOSED' } });
    expect(await ids()).toEqual(originalIds);
    for (const restored of [false, true]) {
      if (restored) db = await restoreLedger('approved');
      await assertRestoredVisitCycles(db, 'snapshot-v1');
      await assertRestoredMeetingHistory(db);
      const baseline = await effects(db, true);
      expect(await ok(resolve)).toEqual(sealed);
      expect(await ok({ ...winner, path: resolve.path })).toEqual(next);
      expect(await send(unresolved)).toMatchObject({ status: 409, body: { code: 'ROUTINE_START_CLOSED' } });
      expect(await send({ ...resolve, payload: { ...resolve.payload, purpose: 'Changed' } }))
        .toMatchObject({ status: 409, body: { code: 'CLIENT_ACTION_REUSED' } });
      expect(await ok(move)).toEqual(moved);
      expect(await ids()).toEqual(originalIds);
      const refreshed = (await ok(list)).items;
      const isTarget = (item: { id: string }) => item.id === selectedId;
      expect(refreshed.filter(isTarget)).toEqual([expect.objectContaining({ ...selected,
        status: 'NEW', scheduledAt: moved.scheduledAt, scheduledEndsAt: moved.scheduledEndsAt, version: moved.jobCardVersion })]);
      expect(refreshed.filter((item: { id: string }) => !isTarget(item)))
        .toEqual(plans.filter((item: { id: string }) => !isTarget(item)));
      const after = await ok(read);
      expect(after.plans).toContainEqual(expect.objectContaining({ id: a.receipt.followUpJobCardId,
        purpose: first.payload.purpose, source: 'ACTIVE_MEMBER', visitCycle: a.receipt.visitCycle }));
      expect(await send({ ...first, payload: { ...first.payload, reviewId: after.reviewId,
        clientActionId: randomUUID(), scheduledAt: '2099-02-21T10:00:00.000Z' } }))
        .toMatchObject({ status: 409, body: { code: 'VERSION_CONFLICT' } });
      const schedule = await db.query(`SELECT revision_no, source, scheduled_at, scheduled_ends_at, created_by
        FROM job_card_schedule_revisions WHERE job_card_id=$1 ORDER BY revision_no`, [root.jobCardId]);
      expect(schedule.rows).toEqual([
        { revision_no: 1, source: 'CREATE', scheduled_at: new Date(first.payload.scheduledAt),
          scheduled_ends_at: new Date('2099-01-12T11:00:00.000Z'), created_by: manager },
        { revision_no: 2, source: 'RESCHEDULE', scheduled_at: new Date(later),
          scheduled_ends_at: new Date('2099-01-13T13:00:00.000Z'), created_by: manager },
      ]);
      const history = await db.query(`SELECT source, from_user_id, to_user_id, changed_by
        FROM job_card_assignment_history WHERE job_card_id=$1 ORDER BY source`, [root.jobCardId]);
      expect(history.rows).toEqual([
        { source: 'CREATE', from_user_id: null, to_user_id: staff, changed_by: manager },
        { source: 'PATCH_REASSIGN', from_user_id: staff, to_user_id: replacement, changed_by: manager },
      ]);
      const creation = await db.query(`SELECT actor_id, client_action_id, metadata FROM job_card_activity_logs
        WHERE job_card_id=$1 AND event_type='JOB_CREATED'`, [root.jobCardId]);
      expect(creation.rows).toMatchObject([{ actor_id: manager, client_action_id: first.payload.clientActionId,
        metadata: { independentRoutine: first.payload, engSource: { kind: 'ROUTINE_START', customerId } } }]);
      // Reuse the completed legacy key with only its wire version changed.
      // The original receipt must survive on both the source and the restored database.
      const { clientActionId, reviewId, purpose, assignedTo, scheduledAt } = first.payload;
      const beforeReuse = await effects(db, true);
      expect(await send({ ...first, routineV2: true, payload: {
        commandVersion: 2, clientActionId, reviewId, purpose, assignedTo, scheduledAt,
      } })).toMatchObject({ status: 409, body: { code: 'CLIENT_ACTION_REUSED' } });
      expect(await effects(db, true)).toEqual(beforeReuse);
      expect(await ok({ ...first, routineV2: true })).toEqual(root);
      expect(await effects(db, true)).toEqual(beforeReuse);
      expect(await ok(first)).toEqual(root);
      expect(await ok(attempts[won]!)).toEqual(next);
      expect(await send({ ...winner, payload: { ...winner.payload, commandVersion: undefined,
        reason: 'Legacy', confirmIndependent: true } })).toMatchObject({ status: 409, body: { code: 'CLIENT_ACTION_REUSED' } });
      expect(await ok({ ...winner, routineV2: false })).toEqual(next);
      const evidence = await db.query(`SELECT p.status, j.id FROM processed_actions p
        JOIN job_card_activity_logs a ON a.client_action_id=p.client_action_id AND a.actor_id=p.user_id
        JOIN job_cards j ON j.id=a.job_card_id
        WHERE p.client_action_id=$1 AND p.user_id=$2 AND a.event_type='JOB_CREATED'`,
        [winner.payload.clientActionId, admin]);
      expect(evidence.rows).toEqual([{ status: 'completed', id: next.jobCardId }]);
      for (const decision of [a, b]) expect(await ok(decision.approval)).toEqual(decision.receipt);
      // Management resets acceptance. Every membership and evidence field stays identical.
      expect(await chain()).toEqual(rows.map(row => row.job_card_id === selectedId
        ? { ...row, status: 'NEW' } : row));
      expect(await oldCards()).toEqual(original);
      expect(await effects(db, true)).toEqual(baseline);
    }
    return;
  }

  if (olderSchema) {
    const counts = async () => (await db.query(`SELECT
      (SELECT count(*)::int FROM job_card_meeting_submissions) AS submissions,
      (SELECT count(*)::int FROM processed_actions) AS receipts,
      (SELECT count(*)::int FROM job_card_lifecycle_intents) AS intents,
      (SELECT count(*)::int FROM job_card_activity_logs) AS activities,
      (SELECT sum(version)::int FROM job_cards) AS versions`)).rows[0];
    if (!transition) throw new Error('Missing catalog transition fixture');
    const { days } = transition;
    const prepareSubmission = (paired = false, selection?: 'adjusted') =>
      prepare(submit, patch, paired, 'typed', undefined, selection, days);
    const prepareBoth = async () => [await prepareSubmission(), await prepareSubmission(true)];
    for (const paired of [false, true]) {
      const fixture = await prepareSubmission(paired);
      const before = await counts();
      expect(await send({ ...fixture.submission, requireSnapshot: true }))
        .toMatchObject({ status: 503, body: { code: 'TIME_PREFERENCE_SCHEMA_REQUIRED' } });
      expect(await counts()).toEqual(before);
      const result = await ok(fixture.submission);
      expect(result).toMatchObject({ status: 'WAITING_APPROVAL', meetingSubmissionId: expect.any(String) });
      const committed = await submissionState(fixture);
      verifyLinks(fixture, committed, result);
      const saved = await counts();
      expect(saved.submissions).toBe(before.submissions + 1);
      expect(saved.versions).toBe(before.versions + (paired ? 2 : 1));
      expect(saved.activities).toBe(before.activities + (paired ? 2 : 1));
      const replay = await ok(fixture.submission);
      expect(replay).toEqual(result);
      const replayed = await submissionState(fixture);
      verifyLinks(fixture, replayed, replay);
      expect(replayed).toStrictEqual(committed);
      const snapshot = await ok({ actor: manager, version: '?includeSaleCapability=true',
        path: `job-cards/${fixture.id}/meeting-submissions/${result.meetingSubmissionId}` });
      expect(snapshot).not.toHaveProperty('timePreference');
      if (paired) expect(snapshot.saleJobCardId).toBe(fixture.sale.id);
      expect(await counts()).toEqual(saved);
    }
    if (schema === 'draft-v1') {
      const pending = await prepareSubmission(false, 'adjusted');
      const before = await counts();
      expect(await send(pending.submission)).toMatchObject({
        status: 503, body: { code: 'TIME_PREFERENCE_SCHEMA_REQUIRED' },
      });
      expect(await counts()).toEqual(before);
    }
    const cases = await prepareBoth();
    for (const fixture of cases) {
      Object.assign(fixture.submission.payload, { locationCapture: {
        outcome: 'captured', latitude: 39.92, longitude: 32.85, accuracyMeters: 18,
        capturedAt: new Date().toISOString(),
      } });
    }
    // Only the expiry probes need the real 60-second wait. Race and plain
    // replay run for both target days on each source catalog.
    const checkExpiry = schema === 'preview' && days === 7;
    const expiring = checkExpiry ? await prepareBoth() : [];
    const plain = await prepareBoth();
    const crossing = checkExpiry ? await prepareBoth() : [];
    const all = [...cases, ...plain, ...expiring, ...crossing];
    const expectedIntents = all.reduce((n, f) => n + (f.sale ? 2 : 1), 0);
    const before = await counts();
    const keys = all.map(f => f.submission.payload!.clientActionId);
    const intents = async () => (await db.query(`SELECT id,job_card_id,client_action_id,reserved_at,expires_at,
      request_hash FROM job_card_lifecycle_intents WHERE client_action_id=ANY($1) ORDER BY id`, [keys])).rows;
    const permits = async () => (await db.query('SELECT intent_id FROM submission_schema_retries ORDER BY intent_id')).rows;
    type Fixture = typeof cases[number];
    // Sample the PostgreSQL clock on barrier entry, including while only a
    // subset of the reservations has committed. Never log keys or payloads.
    async function sampleBudget(stage: string, source: Pool | PoolClient, fixture?: Fixture) {
      const { rows: [sample] } = await source.query(`SELECT clock_timestamp() AS sampled_at,
        min(expires_at) AS earliest, max(expires_at) AS latest,
        min(expires_at) FILTER (WHERE client_action_id=$2) AS own
        FROM job_card_lifecycle_intents WHERE client_action_id=ANY($1)`,
      [keys, fixture?.submission.payload.clientActionId ?? null]);
      const now = sample.sampled_at.valueOf();
      const remaining = (fixture ? sample.own : sample.earliest).valueOf() - now;
      const spread = sample.latest.valueOf() - sample.earliest.valueOf();
      const scope = fixture ? (fixture.sale ? 'paired' : 'single') : 'earliest';
      const label = `049 ${schema}/G${days} ${stage} ${scope} remainingMs=${remaining} spreadMs=${spread}`;
      console.info(label);
      return { now, remaining, label };
    }
    let arrivals = 0;
    let promotion: Promise<void> | undefined;
    const attempts = all.map(async fixture => {
      let reserved = false;
      return send(fixture.submission, async (sql, client) => {
        if (sql.startsWith('INSERT INTO job_card_lifecycle_intents')) reserved = true;
        if (!reserved || sql !== 'COMMIT') return;
        reserved = false;
        const budget = await sampleBudget('reservation', client, fixture);
        arrivals++;
        await waitFor(async () => arrivals === all.length, 10000, budget.label);
        promotion ??= transition.promote();
        await promotion;
      });
    });
    for (const result of await Promise.all(attempts)) {
      expect(result).toMatchObject({ status: 503, body: { code: 'TIME_PREFERENCE_SCHEMA_REQUIRED' } });
    }
    expect(arrivals).toBe(all.length);
    expect(await counts()).toEqual({ ...before, intents: before.intents + expectedIntents });
    const retained = await intents();
    expect(retained).toHaveLength(expectedIntents);
    for (const row of retained) expect(row.expires_at.valueOf() - row.reserved_at.valueOf()).toBe(60_000);
    const cards = async () => (await db.query<{ id: string; status: string; version: number }>(
      'SELECT id,status,version FROM job_cards ORDER BY id')).rows;
    // Read the complete rows in one observer statement, including timestamps
    // and the persisted receipt body, independently of the HTTP projection.
    async function submissionState(f: Fixture) {
      const ids = f.sale ? [f.id, f.sale.id] : [f.id];
      return (await db.query(`SELECT
        d.open_submission_id, d.current_proposal_activity_id,
        (SELECT jsonb_agg(c ORDER BY c.id) FROM job_cards c WHERE c.id=ANY($1::uuid[])) AS cards,
        (SELECT jsonb_agg(s ORDER BY s.id) FROM job_card_meeting_submissions s WHERE s.job_card_id=$2) AS snapshots,
        (SELECT jsonb_agg(a ORDER BY a.job_card_id, a.id) FROM job_card_activity_logs a
          WHERE a.organization_id=$4 AND a.event_type='JOB_SUBMITTED_FOR_APPROVAL'
            AND (a.job_card_id=ANY($1::uuid[]) OR a.client_action_id=$3)) AS submit_activities,
        (SELECT jsonb_agg(p ORDER BY p.id) FROM processed_actions p WHERE p.client_action_id=$3) AS receipts,
        (SELECT jsonb_agg(i ORDER BY i.id) FROM job_card_lifecycle_intents i WHERE i.client_action_id=$3) AS intents
        FROM job_card_meeting_details d WHERE d.job_card_id=$2 AND d.organization_id=$4`,
      [ids, f.id, f.submission.payload.clientActionId, organizationId])).rows[0];
    }
    type SubmitResponse = { meetingSubmissionId: string };
    function verifyLinks(f: Fixture, state: Awaited<ReturnType<typeof submissionState>>, response: SubmitResponse) {
      expect(state.snapshots).toMatchObject([{ id: response.meetingSubmissionId, submit_activity_id: expect.any(String) }]);
      // The frozen confirmation must retain the same target as the original preview.
      const canonical = JSON.parse(state.snapshots[0].confirmed_effect_canonical_input);
      expect(canonical).toHaveLength(19);
      expect(canonical[15]).toBe(days);
      expect(state.open_submission_id).toBe(state.snapshots[0].id);
      expect(state.current_proposal_activity_id).toBe(state.snapshots[0].submit_activity_id);
      // These fresh cards have no earlier submissions. Observe by card OR key
      // so an extra event with the wrong card or a different key also fails.
      const activity = { actor_id: f.submission.actor, client_action_id: f.submission.payload.clientActionId };
      expect(state.submit_activities).toHaveLength(f.sale ? 2 : 1);
      expect(state.submit_activities).toContainEqual(expect.objectContaining({
        ...activity, job_card_id: f.id, id: state.snapshots[0].submit_activity_id,
      }));
      if (f.sale) {
        expect(state.submit_activities).toContainEqual(expect.objectContaining({
          ...activity, job_card_id: f.sale.id, id: expect.any(String),
          metadata: expect.objectContaining({ pair: true, linkedJobCardId: f.id }),
        }));
        expect(state.submit_activities[0].id).not.toBe(state.submit_activities[1].id);
      }
      expect(state.receipts).toHaveLength(1);
      // The HTTP projection applies current visibility. Compare only the links.
      for (const body of [state.receipts[0].response_body, response]) {
        if (f.sale) {
          expect(body).toMatchObject({ meetingSaleId: f.sale.id, linkedSaleJobCardId: f.sale.id });
        } else {
          expect(body).not.toHaveProperty('meetingSaleId');
          expect(body).not.toHaveProperty('linkedSaleJobCardId');
        }
      }
    }
    async function verifySubmission(f: Fixture, prior: Awaited<ReturnType<typeof cards>>, response: SubmitResponse) {
      const state = await submissionState(f);
      verifyLinks(f, state, response);
      const submissionId = response.meetingSubmissionId;
      const ids = f.sale ? [f.id, f.sale.id] : [f.id];
      const intent = (id: string) => retained.find(r => r.job_card_id === id)!;
      expect(state.cards).toHaveLength(ids.length);
      expect(state.intents).toHaveLength(ids.length);
      for (const id of ids) {
        const version = id === f.id ? f.submission.payload.expectedVersion : f.sale.version;
        expect(prior.find(c => c.id === id)).toMatchObject({ status: 'IN_PROGRESS', version });
        expect(state.cards).toContainEqual(expect.objectContaining({ id, status: 'WAITING_APPROVAL', version: version + 1 }));
        expect(state.intents).toContainEqual(expect.objectContaining({
          id: intent(id).id, job_card_id: id, state: 'COMPLETED', request_hash: intent(id).request_hash,
        }));
      }
      const visitVersion = f.submission.payload.expectedVersion;
      expect(state.receipts).toMatchObject([{
        user_id: f.submission.actor, status: 'completed', status_code: 200, request_hash: intent(f.id).request_hash,
        response_body: { jobCardId: f.id, meetingSubmissionId: submissionId },
      }]);
      expect(state.snapshots).toMatchObject([{
        id: submissionId, job_card_id: f.id, submitted_by: f.submission.actor,
        previous_version: visitVersion, submitted_version: visitVersion + 1,
        submit_receipt_id: state.receipts[0].id, submit_intent_id: intent(f.id).id,
        sale_job_card_id: f.sale?.id ?? null, sale_submit_intent_id: f.sale ? intent(f.sale.id).id : null,
        sale_previous_version: f.sale?.version ?? null, sale_submitted_version: f.sale ? f.sale.version + 1 : null,
      }]);
      // Compare every card so an unrelated increment cannot mask a missed participant.
      expect(await cards()).toEqual(prior.map(c => ids.includes(c.id)
        ? { ...c, status: 'WAITING_APPROVAL', version: c.version + 1 } : c));
      return state;
    }
    const waiting = retained.filter(row => expiring.some(f => f.id === row.job_card_id));
    const waitingPermits = waiting.map(row => ({ intent_id: row.id }));
    expect(await permits()).toHaveLength(all.length);
    for (const fixture of cases) {
      const retry = { ...fixture.submission, requireSnapshot: true };
      const changed = { ...retry, payload: { ...retry.payload, note: 'Different payload' } };
      expect(await send(changed)).toMatchObject({ status: 409, body: { code: 'CLIENT_ACTION_REUSED' } });
      const prior = await counts();
      const priorCards = await cards();
      const available = await permits();
      expect(await send(fixture.submission)).toMatchObject({
        status: 503, body: { code: 'TIME_PREFERENCE_SCHEMA_REQUIRED' },
      });
      expect(await permits()).toEqual(available);
      expect(await counts()).toEqual(prior);
      const { actor, payload } = fixture.submission;
      const cost = () => [debits.filter(id => id === actor).length,
        lookups.filter(id => id === payload.clientActionId).length];
      // Initial attempt enriched before the schema abort. Changed payload
      // and failed preflight did not reserve quota again.
      expect(cost()).toEqual([1, 1]);
      let readers = 0;
      const compete = () => send(retry, async (sql, client) => {
        if (!sql.startsWith('SELECT 1 FROM submission_schema_retries')) return;
        const budget = await sampleBudget('permit reader', client, fixture);
        readers++;
        await waitFor(async () => readers === 2, 5000, budget.label);
      }).then(async result => ({
        ...result,
        // Observe each 200 as it arrives, before waiting for the other caller.
        state: result.status === 200
          ? await verifySubmission(fixture, priorCards, result.body) : undefined,
      }));
      const results = await Promise.all([compete(), compete()]);
      expect(readers).toBe(2);
      const winner = results.find(r => r.status === 200);
      expect(winner, JSON.stringify(results)).toBeDefined();
      const receipt = winner!.body;
      const other = results.find(r => r !== winner)!;
      if (other.status === 200) {
        expect(other.body).toEqual(receipt);
        expect(other.state).toStrictEqual(winner!.state);
      } else expect(other).toMatchObject({ status: 409, body: { code: 'ACTION_IN_PROGRESS' } });
      expect(cost()).toEqual([2, 2]);
      const replay = await ok(retry);
      expect(replay).toEqual(receipt);
      expect(cost()).toEqual([2, 2]);
      expect((await db.query('SELECT geocoding_status FROM job_action_locations WHERE job_card_id=$1',
        [fixture.id])).rows).toEqual([{ geocoding_status: 'RESOLVED' }]);
      expect(await verifySubmission(fixture, priorCards, replay)).toStrictEqual(winner!.state);
      expect(await counts()).toMatchObject({ intents: prior.intents, receipts: prior.receipts + 1,
        activities: prior.activities + (fixture.sale ? 2 : 1),
        submissions: prior.submissions + 1, versions: prior.versions + (fixture.sale ? 2 : 1) });
    }
    // Finish successful submissions and their replays before the timed window.
    for (const fixture of plain) {
      // Positive control for the same single and paired permit paths.
      const lifecycleTrace: LifecycleTrace = { finalizers: [], work: [] };
      const retry = { ...fixture.submission, requireSnapshot: true, lifecycleTrace };
      const prior = await counts();
      const priorCards = await cards();
      const receipt = await ok(retry);
      const committed = await verifySubmission(fixture, priorCards, receipt);
      const anchor = retained.find(r => r.job_card_id === fixture.id)!;
      expect(lifecycleTrace).toEqual({ finalizers: [anchor.id], work: [anchor.id] });
      const replay = await ok(retry);
      expect(replay).toEqual(receipt);
      expect(await verifySubmission(fixture, priorCards, replay)).toStrictEqual(committed);
      expect(lifecycleTrace).toEqual({ finalizers: [anchor.id], work: [anchor.id] });
      expect(await counts()).toMatchObject({ intents: prior.intents, receipts: prior.receipts + 1,
        activities: prior.activities + (fixture.sale ? 2 : 1),
        submissions: prior.submissions + 1, versions: prior.versions + (fixture.sale ? 2 : 1) });
    }
    expect([debits.length, lookups.length]).toEqual([4, 4]);
    expect(await intents()).toEqual(retained);
    if (crossing.length) {
      const unchanged = await effects(db, true);
      const deadlines = retained.map(r => r.expires_at.valueOf());
      const earliestExpiry = Math.min(...deadlines);
      const latestExpiry = Math.max(...deadlines);
      // Use one PostgreSQL instant for both the live check and its diagnostics.
      // Include expired rows so a slow run reports the signed shortfall.
      const pending = await db.query<{ state: string; live: boolean; remaining_ms: number }>(`
        WITH sample AS (SELECT clock_timestamp() AS sampled_at)
        SELECT state, expires_at > sampled_at AS live,
          floor(extract(epoch FROM expires_at - sampled_at) * 1000)::int AS remaining_ms
        FROM job_card_lifecycle_intents CROSS JOIN sample
        WHERE client_action_id=ANY($1) ORDER BY expires_at, id`,
      [[...expiring, ...crossing].map(f => f.submission.payload.clientActionId)]);
      const first = pending.rows[0]?.remaining_ms;
      const last = pending.rows.at(-1)?.remaining_ms;
      const spread = first === undefined || last === undefined ? 'n/a' : last - first;
      const precheck = `049 ${schema}/G${days} PENDING precheck earliest remainingMs=${first ?? 'n/a'} spreadMs=${spread}`;
      console.info(precheck);
      expect(pending.rows, precheck).toHaveLength(6);
      for (const row of pending.rows) {
        expect(row, `${precheck} rowRemainingMs=${row.remaining_ms}`).toMatchObject({ state: 'PENDING', live: true });
      }

      async function waitUntilDatabaseTime(stage: string, target: number, fixture?: Fixture) {
        const entry = await sampleBudget(stage, db, fixture);
        await new Promise(resolve => setTimeout(resolve, Math.max(0, target - entry.now)));
        await waitFor(async () => (await db.query('SELECT clock_timestamp() >= $1 AS reached',
          [new Date(target)])).rows[0].reached, 5000, entry.label);
      }
      const timeout = { status: 409, body: { code: 'LIFECYCLE_INTENT_EXPIRED' } };
      async function verifyFailure(f: Fixture) {
        const retry = { ...f.submission, requireSnapshot: true };
        const key = retry.payload.clientActionId;
        // JSON preserves PostgreSQL timestamp precision across replay.
        const rows = async () => (await db.query(`SELECT to_jsonb(i) AS intent,
          failed_at >= expires_at AS timely FROM job_card_lifecycle_intents i
          WHERE client_action_id=$1 ORDER BY id`, [key])).rows;
        const first = await rows();
        expect(first.map(r => r.intent.id)).toEqual(retained.filter(r => r.client_action_id === key).map(r => r.id));
        expect(first).toHaveLength(f.sale ? 2 : 1);
        for (const row of first) {
          expect(row.timely).toBe(true);
          expect(row.intent).toMatchObject({ state: 'FAILED', failure_code: 'LIFECYCLE_INTENT_EXPIRED',
            completed_at: null, failed_at: first[0].intent.failed_at });
        }
        await waitUntilDatabaseTime('failure replay', Date.parse(first[0].intent.failed_at) + 2, f);
        expect(await send(retry)).toMatchObject(timeout);
        expect(await rows()).toEqual(first);
      }

      await waitUntilDatabaseTime('before expiry window', earliestExpiry - 10_000);
      const windowEntry = await sampleBudget('expiry window', db);
      expect(windowEntry.remaining, windowEntry.label).toBeGreaterThan(0);
      // The fixtures share a customer lock. Pause the single finalizer at
      // receipt claim before that lock, and the pair at the last snapshot
      // fence. This exercises both expiry checks in one real TTL window.
      await Promise.all(crossing.map(async f => {
        const anchor = retained.find(r => r.job_card_id === f.id)!;
        const stage = f.sale ? 'INSERT INTO job_card_meeting_submissions' : 'INSERT INTO processed_actions';
        let observed;
        let timing = windowEntry.label;
        const lifecycleTrace: LifecycleTrace = { finalizers: [], work: [] };
        const response = await send({ ...f.submission, requireSnapshot: true, lifecycleTrace }, async (sql, client) => {
          if (!sql.startsWith(stage)) return;
          timing = (await sampleBudget('finalizer entry', client, f)).label;
          const inside = await client.query(`SELECT clock_timestamp() < $1 AS live,
            EXISTS(SELECT 1 FROM job_card_meeting_submissions WHERE submit_intent_id=$2) AS snapshot,
            (SELECT status FROM processed_actions WHERE client_action_id=$3) AS receipt`,
          [anchor.expires_at, anchor.id, anchor.client_action_id]);
          observed = { ...inside.rows[0], permits: await permits(), effects: await effects(db, true) };
          // Both finalizers must resume after all original reservations expire.
          await waitUntilDatabaseTime('await expiry', latestExpiry, f);
        });
        expect(observed, `${stage}: ${timing}`).toMatchObject({ live: true, snapshot: !!f.sale,
          receipt: f.sale ? 'completed' : 'processing', effects: unchanged,
          permits: expect.not.arrayContaining([{ intent_id: anchor.id }]) });
        expect(lifecycleTrace.finalizers).toEqual([anchor.id]);
        expect(lifecycleTrace.work, stage).toEqual(f.sale ? [anchor.id] : []);
        expect(response).toMatchObject(timeout);
        await verifyFailure(f);
      }));
      expect(await effects(db, true)).toEqual(unchanged);
      for (const f of expiring) {
        const pending = await db.query(`SELECT state,expires_at<=clock_timestamp() AS expired
          FROM job_card_lifecycle_intents WHERE client_action_id=$1`, [f.submission.payload.clientActionId]);
        expect(pending.rows).toEqual(Array(f.sale ? 2 : 1).fill({ state: 'PENDING', expired: true }));
        expect(await send({ ...f.submission, requireSnapshot: true })).toMatchObject(timeout);
        await verifyFailure(f);
      }
      expect(await intents()).toEqual(retained);
      expect(await effects(db, true)).toEqual(unchanged);
    }
    expect(await permits()).toEqual(waitingPermits);
    expect((await db.query(`SELECT state FROM job_card_lifecycle_intents WHERE client_action_id=ANY($1)`,
      [[...cases, ...plain].map(f => f.submission.payload.clientActionId)])).rows).toEqual(Array(6).fill({ state: 'COMPLETED' }));

    // New requests use the promoted composition. Missing required columns
    // fail before reservation, so even the same action id remains usable.
    const fresh = await prepareSubmission();
    const request = { ...fresh.submission, requireSnapshot: true };
    const clean = await counts();
    await transition.damage(async () => {
      expect(await send(request)).toMatchObject({ status: 503, body: { code: 'TIME_PREFERENCE_SCHEMA_REQUIRED' } });
      expect(await counts()).toEqual(clean);
    });
    let finalized = false;
    let lostAck = false;
    const uncertain = await send(request, async sql => {
      if (sql.startsWith('INSERT INTO job_card_meeting_submissions')) finalized = true;
      if (finalized && !lostAck && sql === 'COMMIT') {
        lostAck = true;
        throw new AppError('TIME_PREFERENCE_SCHEMA_REQUIRED', 503, 'Lost COMMIT acknowledgement');
      }
    });
    expect(lostAck).toBe(true);
    expect(uncertain.status).toBe(200);
    expect(await ok(request)).toEqual(uncertain.body);
    expect(await counts()).toMatchObject({ receipts: clean.receipts + 1, submissions: clean.submissions + 1 });
    expect(await permits()).toEqual(waitingPermits);

    // A connection loss at COMMIT can also leave no visible receipt. Even
    // a schema-shaped error here must not authorize another execution.
    const pair = await prepareSubmission(true);
    const pendingRequest = { ...pair.submission, requireSnapshot: true };
    const baseline = await counts();
    let committing = false;
    const lost = await send(pendingRequest, async sql => {
      if (sql.startsWith('INSERT INTO job_card_meeting_submissions')) committing = true;
      if (committing && sql === 'before commit') {
        throw new AppError('TIME_PREFERENCE_SCHEMA_REQUIRED', 503, 'Connection lost at COMMIT');
      }
    });
    expect(committing).toBe(true);
    expect(lost.status).toBe(503);
    expect(await permits()).toEqual(waitingPermits);
    expect(await send(pendingRequest)).toMatchObject({ status: 409, body: { code: 'ACTION_IN_PROGRESS' } });
    expect(await counts()).toEqual({ ...baseline, intents: baseline.intents + 2 });
    return;
  }

  if (restoreLedger) {
    const first = await prepare('approve', 'approve', false, 'follow-up-root');
    const chain = async () => (await db.query('SELECT * FROM visit_cycle_evidence ORDER BY cycle_id,position')).rows;
    expect(await chain()).toEqual([]);
    for (const failAt of [1, 2, 3]) {
      let writes = 0;
      const failed = await send({ ...first.first, payload: { ...first.first.payload, clientActionId: randomUUID() } },
        async sql => {
          if (/^INSERT INTO visit_cycle/.test(sql) && ++writes === failAt) {
            throw new AppError('VERSION_CONFLICT', 409, 'Injected after cycle write');
          }
        });
      expect(writes).toBe(failAt);
      expect(failed.status).toBe(409);
      expect(await chain()).toEqual([]);
      expect((await db.query('SELECT id FROM job_cards WHERE source_job_card_id=$1', [first.id])).rows).toEqual([]);
    }
    const approved = await ok(first.first);
    const history = await chain();
    expect(approved.visitCycle).toEqual({ id: history[0].cycle_id, version: 1 });
    expect(history).toMatchObject([
      { valid: true, position: 0, job_card_id: first.id, previous_id: null },
      { valid: true, position: 1, previous_id: first.id, job_card_id: approved.followUpJobCardId,
        resolution_id: approved.meetingResolutionId, current_id: approved.followUpJobCardId },
    ]);
    const child = approved.followUpJobCardId;
    // The approval writer prefixes the child title. A verified marker-only
    // root still identifies the same purpose, even on the active-only ledger.
    const assertRootPurpose = async (target = child, parent = first.id) => {
      const { rows: [tip] } = await db.query(`SELECT title,customer_id,assigned_to FROM job_cards
        WHERE id=$1 AND source_job_card_id=$2`, [target, parent]);
      expect(tip.title).toMatch(/^Takip: /);
      if (target === child) expect(tip.title).toBe('Takip: Race');
      const actor = { organizationId, id: manager, role: 'MANAGER' as const };
      const service = new JobCardService(new PostgresJobCardRepository(db));
      const before = await effects(db, true);
      const staff = { organizationId, id: tip.assigned_to, role: 'STAFF' as const };
      for (const creator of [actor, staff]) {
        for (const engagementKind of ['CUSTOMER_VISIT', 'FOLLOW_UP'] as const) {
          await expect(service.create(creator, {
            type: 'SALES_MEETING', engagementKind, customerId: tip.customer_id, title: ' RACE ',
            assignedTo: tip.assigned_to, clientActionId: randomUUID(), priority: 'normal',
            scheduledAt: '2099-02-15T10:00:00.000Z', description: null, contactId: null, dueDate: null,
          })).rejects.toMatchObject({ statusCode: 409, code: 'CUSTOMER_VISIT_DUPLICATE', details: { conflicts: [] } });
        }
      }
      if (scenario !== 'previous') {
        const ledgerService = new JobCardService(new PostgresJobCardRepository(db, 'ledger'));
        const review = await ledgerService.reviewRoutineStart(actor, tip.customer_id);
        expect(review.plans).toContainEqual(expect.objectContaining({
          id: target, source: 'ACTIVE_MEMBER', title: tip.title, purpose: 'Race',
        }));
        await expect(ledgerService.startIndependentRoutine(actor, tip.customer_id, {
          purpose: ' RACE ', assignedTo: tip.assigned_to, reviewId: review.reviewId,
          clientActionId: randomUUID(), scheduledAt: '2099-02-15T10:00:00.000Z',
          reason: 'Check original purpose', confirmIndependent: true,
        })).rejects.toMatchObject({ statusCode: 409, code: 'VERSION_CONFLICT', message: expect.stringContaining('Bu amaçla') });
      }
      expect(await ok(first.first)).toEqual(approved);
      expect(await effects(db, true)).toEqual(before);
    };
    await assertRootPurpose();
    if (scenario === 'descendants') {
      // Keep a single active cycle: another Race root could mask a missed
      // duplicate on the second generation of this specific chain.
      const next = await prepare('approve', 'approve', false, 'follow-up-root', child, 'adjusted', 14);
      next.first.payload!.expectedVisitCycle = approved.visitCycle;
      const advanced = await ok(next.first);
      const verify = async () => {
        expect(await chain()).toMatchObject([
          { valid: true, position: 0, job_card_id: first.id },
          { valid: true, position: 1, job_card_id: child, previous_id: first.id },
          { valid: true, position: 2, previous_id: child, job_card_id: advanced.followUpJobCardId,
            current_id: advanced.followUpJobCardId, cycle_id: approved.visitCycle.id },
        ]);
        await assertRootPurpose(advanced.followUpJobCardId, child);
        const beforeReplay = await effects(db, true);
        expect(await ok(next.first)).toEqual(advanced);
        expect(await effects(db, true)).toEqual(beforeReplay);
      };
      await verify();
      db = await restoreLedger('copy');
      await assertRestoredVisitCycles(db, 'snapshot-v1');
      await verify();
      return;
    }
    if (scenario === 'previous') {
      const previous = await effects(db, true);
      const cancel = { actor: manager, path: 'job-cards/' + child + '/cancel', version: '', payload: {
        clientActionId: randomUUID(), expectedVersion: 1, cancelReason: 'Legacy installation',
        followUpContinuity: { decision: 'END_CYCLE', endReason: 'NOT_INTERESTED' },
      } };
      expect(await send(cancel)).toMatchObject({ status: 409, body: { code: 'VERSION_CONFLICT' } });
      expect(await effects(db, true)).toEqual(previous);
      db = await restoreLedger('copy');
      await assertRestoredVisitCycles(db, 'snapshot-v1');
      expect(await chain()).toEqual(history);
      await assertRootPurpose();
      const customer = (await db.query('SELECT customer_id FROM job_cards WHERE id=$1', [child])).rows[0].customer_id;
      const review = { actor: manager, path: 'job-cards/customers/' + customer + '/routine-start', version: '' };
      expect(await send(review)).toMatchObject({ status: 409, body: { code: 'VERSION_CONFLICT' } });
      expect(await send({ ...review, payload: { clientActionId: randomUUID(), reviewId: '0'.repeat(64),
        purpose: 'New line', reason: 'Independent', assignedTo: await user('STAFF'),
        confirmIndependent: true, scheduledAt: '2099-01-15T10:00:00.000Z' } }))
        .toMatchObject({ status: 409, body: { code: 'VERSION_CONFLICT' } });
      const { staff, path, details } = await startVisit('follow-up-root', child);
      for (const followUpIntent of ['REQUEST_ROUTINE_END', 'NO_ADDITIONAL_FOLLOW_UP']) {
        const current = await ok(details);
        const saved = await ok({ ...details, payload: {
          expectedVersion: current.jobCardVersion, clientActionId: randomUUID(), meetingSummary: 'Legacy ledger',
          draft: { occurrence: 'NOT_HELD', notHeldReason: 'OTHER', otherExplanation: 'Closed', followUpIntent,
            endRequestReason: followUpIntent === 'REQUEST_ROUTINE_END' ? 'Closed permanently' : null },
        } });
        expect(saved.draftReadiness).toMatchObject({ cell: 'T', ready: false });
        const before = await effects(db, true);
        expect(await send({ actor: staff, path: path + submit, payload: {
          expectedVersion: saved.jobCardVersion, clientActionId: randomUUID(), note: 'Legacy review' } }))
          .toMatchObject({ status: 400, body: { code: 'MEETING_NOT_READY' } });
        expect(await effects(db, true)).toEqual(before);
      }
      return;
    }
    await expect(db.query("UPDATE job_cards SET status='CANCELLED' WHERE id=$1", [child])).rejects.toThrow();
    await expect(db.query('UPDATE visit_cycles SET version=version+2 WHERE root_id=$1', [first.id]))
      .rejects.toMatchObject({ code: '23514' });
    await expect(db.query('UPDATE visit_cycles SET current_id=root_id WHERE root_id=$1', [first.id]))
      .rejects.toMatchObject({ code: '23514' });
    await expect(db.query('DELETE FROM visit_cycle_members')).rejects.toMatchObject({ code: '42501' });
    const invalidate = { actor: admin, path: `job-cards/${child}/invalidate`, version: '', payload: {
      clientActionId: randomUUID(), expectedVersion: (await db.query('SELECT version FROM job_cards WHERE id=$1', [child])).rows[0].version,
      reasonCode: 'DUPLICATE', note: null } };
    expect(await send(invalidate)).toMatchObject({ status: 409, body: { code: 'VERSION_CONFLICT' } });
    const second = await prepare('approve', 'approve', true, 'typed', undefined, 'suggested');
    async function occupySelection(fixture: Awaited<ReturnType<typeof prepare>>) {
      expect((await db.query('SELECT id FROM job_cards WHERE source_job_card_id=$1', [fixture.id])).rows).toEqual([]);
      await db.query(`INSERT INTO job_cards
        (organization_id,type,title,customer_id,assigned_to,created_by,engagement_kind,scheduled_at,scheduled_ends_at)
        SELECT organization_id,'SALES_MEETING','Approval blocker',customer_id,assigned_to,$2,'CUSTOMER_VISIT',
          $3::timestamptz,$3::timestamptz + interval '1 hour' FROM job_cards WHERE id=$1`,
      [fixture.id, manager, fixture.preference!.selectedAt]);
    }
    await occupySelection(second);
    await attachDelivery(second.first, second.sale, second.details.actor);
    second.second.payload = { ...second.first.payload, clientActionId: randomUUID() };
    const results = await Promise.all([send(second.first), send(second.second)]);
    expect(results.map(r => r.status).sort()).toEqual([200, 409]);
    const winner = results.findIndex(r => r.status === 200);
    const paired = winner === 0 ? second.first : second.second;
    const pairedResult = results[winner]!.body;
    expect(pairedResult).toMatchObject({ deliveryJobCardId: expect.any(String), linkedSaleJobCardId: second.sale.id,
      visitCycle: { id: expect.any(String), version: 1 } });
    expect(pairedResult.visitCycle.id).not.toBe(approved.visitCycle.id);
    expect((await db.query('SELECT id FROM job_cards WHERE delivery_source_sale_id=$1', [second.sale.id])).rows)
      .toHaveLength(1);
    expect((await chain()).filter(r => r.root_id === first.id)).toEqual(history);
    const customer = (await db.query('SELECT customer_id FROM job_cards WHERE id=$1', [child])).rows[0].customer_id;
    const plans = { actor: manager, path: `job-cards/customers/${customer}/follow-up-plans`, version: '' };
    let evidenceQueries = 0;
    const readPlans = await send(plans, async sql => {
      if (sql.includes('visit_cycle_evidence')) evidenceQueries++;
    });
    expect(readPlans.status).toBe(200);
    expect(evidenceQueries).toBe(1);
    const originalPlans = readPlans.body;
    expect(originalPlans.total).toBe(2);
    expect(originalPlans.items).toEqual(expect.arrayContaining([approved, pairedResult].map(receipt =>
      expect.objectContaining({ id: receipt.followUpJobCardId, source: 'ACTIVE_MEMBER', visitCycle: receipt.visitCycle }))));
    expect(await ok({ ...plans, actor: first.details.actor })).toMatchObject({ total: 1, items: [{ id: child }] });
    expect(await ok({ ...plans, actor: await user('STAFF') })).toMatchObject({ total: 0, items: [] });
    expect(await ok({ ...plans, path: plans.path.replace(customer, randomUUID()) })).toEqual({
      total: 0, items: [], limit: 25, offset: 0 });
    expect((await send({ ...plans, version: '?assignedTo=' + first.details.actor })).status).toBe(400);
    expect((await send({ ...plans, version: '?limit=0' })).status).toBe(400);
    expect((await send({ ...plans, path: plans.path.replace(customer, 'bad') })).status).toBe(400);
    // Move an actual approval child before continuing it through a second approval.
    const plan = originalPlans.items.find((item: { id: string }) => item.id === child);
    const earlier = new Date(Date.parse(plan.scheduledAt) - 3600000).toISOString();
    const move = { actor: first.details.actor, path: `job-cards/${child}/bring-forward`, version: '', payload: {
      clientActionId: randomUUID(), expectedVersion: plan.version, customerId: customer,
      type: 'SALES_MEETING', engagementKind: 'FOLLOW_UP', scheduledAt: earlier, expectedVisitCycle: approved.visitCycle,
    } };
    const other = await user('STAFF');
    const reminders = new PostgresCalendarReminderWorkerRepository(db);
    await db.query(`INSERT INTO calendar_reminders
      (organization_id,job_card_id,recipient_user_id,remind_at,next_attempt_at,dedupe_key)
      VALUES ($1,$2,$3,now(),now(),$4)`, [organizationId, child, move.actor, randomUUID()]);
    const claims = await reminders.claimDue(new Date(Date.now()+1000), randomUUID(), new Date(Date.now()+60000), 10);
    const claimed = claims.find(entry => entry.jobCardId === child)!;
    expect(claimed).toBeDefined();
    const priorMove = await effects(db, true);
    expect((await send({ ...move, actor: other })).status).toBe(404);
    for (const [change, status] of [
      [{ type: 'PRODUCT_DELIVERY' }, 400], [{ type: 'SALE' }, 400], [{ engagementKind: 'TRAINING' }, 400],
      [{ assignedTo: other }, 400], [{ expectedVisitCycle: null }, 409],
      [{ expectedVisitCycle: pairedResult.visitCycle }, 409],
      [{ expectedVisitCycle: { ...approved.visitCycle, version: 2 } }, 409],
      [{ scheduledAt: plan.scheduledAt }, 409], [{ scheduledAt: new Date(0).toISOString() }, 409],
      [{ customerId: randomUUID() }, 409],
    ] as const) {
      expect((await send({ ...move, payload: { ...move.payload, ...change } })).status, JSON.stringify(change)).toBe(status);
    }
    let attemptedReceipt = false;
    const failedMove = await send(move, async sql => {
      if (!sql.startsWith('UPDATE processed_actions')) return;
      attemptedReceipt = true;
      throw new AppError('VERSION_CONFLICT', 409, 'Injected receipt failure');
    });
    expect(attemptedReceipt).toBe(true);
    expect(failedMove.status, JSON.stringify(failedMove.body)).toBe(409);
    expect(await effects(db, true)).toEqual(priorMove);
    const moved = await ok(move);
    const due = new Date(Date.parse(earlier) - 1800000);
    expect(await reminders.project(claimed, due, false)).toBeNull();
    expect((await db.query(`SELECT state,remind_at FROM calendar_reminders
      WHERE job_card_id=$1 ORDER BY state`, [child])).rows).toMatchObject([
      { state: 'CANCELLED' }, { state: 'PENDING', remind_at: new Date(Date.parse(earlier)-1800000) },
    ]);
    const newClaim = (await reminders.claimDue(due, randomUUID(), new Date(+due + 60000), 100))
      .find(entry => entry.jobCardId === child)!;
    expect(newClaim.id).not.toBe(claimed.id);
    expect(await reminders.project(newClaim, due, false)).not.toBeNull();
    expect(await reminders.project(newClaim, due, false)).toBeNull();
    expect((await db.query(`SELECT calendar_reminder_id, created_at FROM realtime_events
      WHERE calendar_reminder_id IN ($1,$2)`, [claimed.id, newClaim.id])).rows)
      .toEqual([{ calendar_reminder_id: newClaim.id, created_at: due }]);
    expect(moved).toEqual({ jobCardId: child, jobCardVersion: plan.version + 1, visitCycle: approved.visitCycle,
      previousScheduledAt: plan.scheduledAt, previousScheduledEndsAt: plan.scheduledEndsAt,
      scheduledAt: earlier, scheduledEndsAt: new Date(Date.parse(plan.scheduledEndsAt) - 3600000).toISOString() });
    expect(await ok({ ...move, path: `job-cards/${child.toUpperCase()}/bring-forward`,
      payload: { ...move.payload, expectedVisitCycle: { ...approved.visitCycle, id: approved.visitCycle.id.toUpperCase() } } }))
      .toEqual(moved);
    expect(await send({ ...move, payload: { ...move.payload, scheduledAt: plan.scheduledAt } }))
      .toMatchObject({ status: 409, body: { code: 'CLIENT_ACTION_REUSED' } });
    expect((await ok(plans)).items).toContainEqual({ ...plan, version: moved.jobCardVersion,
      scheduledAt: earlier, scheduledEndsAt: moved.scheduledEndsAt });
    expect((await chain()).filter(r => r.root_id === first.id)).toEqual(history);
    const next = await prepare('approve', 'approve', false, 'follow-up-root', child, 'adjusted', 14);
    // Both approval keys use Calendar and the same frozen previewNow clock.
    // The original hour stays occupied while the manager selects the adjacent free hour.
    expect(next.preference!.selectedAt).toBe('2099-01-16T12:00:00.000Z');
    const correctedAt = '2099-01-16T13:00:00.000Z';
    next.first.calendarEnabled = true;
    Object.assign(next.first.payload!, { meetingDecision: 'ROUTINE_CONTINUE_RESCHEDULED', followUp: {
      scheduledAt: correctedAt, type: 'SALES_MEETING',
      assignedTo: next.details.actor, followUpInstructions: 'Next visit' } });
    const shown = (await ok({ ...next.details, actor: manager })).visitCycle;
    expect(shown).toEqual(approved.visitCycle);
    // A human selection cannot silently shift, even when the slot fills after SUBMIT.
    await occupySelection(next);
    const beforeConflict = await effects(db, true);
    const approvalConflict = { ...next.second, calendarEnabled: true,
      payload: { ...next.second.payload, expectedVisitCycle: shown } };
    const rejectedKey = next.second.payload!.clientActionId;
    const correctedKey = next.first.payload!.clientActionId;
    // Resolve db on each read so the same keys are checked on the restored pool.
    function approvalIntentReader(rejected: Request, accepted: Request) {
      const keys = [rejected.payload!.clientActionId, accepted.payload!.clientActionId];
      expect(keys[0]).not.toBe(keys[1]);
      return async () => (await db.query(`SELECT i.*,
        extract(epoch FROM i.failed_at)::text AS failed_epoch,
        extract(epoch FROM i.completed_at)::text AS completed_epoch,
        (SELECT count(*)::int FROM processed_actions p WHERE p.client_action_id=i.client_action_id) AS receipts
        FROM job_card_lifecycle_intents i WHERE i.client_action_id IN ($1,$2)
        ORDER BY i.client_action_id=$2`, keys)).rows;
    }
    const approvalIntents = approvalIntentReader(approvalConflict, next.first);
    expect(await approvalIntents()).toEqual([]);
    expect(await send(approvalConflict)).toMatchObject({ status: 409, body: { code: 'CALENDAR_CONFLICT' } });
    const failed = await approvalIntents();
    expect(failed).toMatchObject([{ job_card_id: next.id, user_id: manager, command: 'APPROVE',
      client_action_id: rejectedKey, state: 'FAILED', failure_code: 'CALENDAR_CONFLICT',
      failed_at: expect.any(Date), completed_at: null, receipts: 0 }]);
    expect(await effects(db, true)).toEqual(beforeConflict);
    expect(await send(approvalConflict)).toMatchObject({ status: 409, body: { code: 'CALENDAR_CONFLICT' } });
    expect(await approvalIntents()).toEqual(failed);
    expect(await effects(db, true)).toEqual(beforeConflict);
    expect((await send({ ...move, payload: { ...move.payload, expectedVersion: next.first.payload!.expectedVersion,
      clientActionId: randomUUID() } })).status).toBe(409);
    const before = await effects(db, true);
    for (const [target, status] of [[undefined, 409], [pairedResult.visitCycle, 409], [{ ...shown, version: 2 }, 409],
      [{ id: shown.id }, 400], [{ ...shown, version: 0 }, 400], [{ ...shown, id: 'bad' }, 400]] as const) {
      const rejected = await send({ ...next.first, payload: { ...next.first.payload, clientActionId: randomUUID(),
        expectedVisitCycle: target } });
      expect(rejected.status).toBe(status);
      if (status === 409) expect(rejected.body.code).toBe('VERSION_CONFLICT');
      expect(await effects(db, true)).toEqual(before);
    }
    // Commit a real decision on a second backend between the GET's model
    // and tip reads. The first GET must still see the entire prior state.
    async function readAcrossDecision(request: Request, decision: Request, boundary: string) {
      let settings: { pid: number; isolation: string; readonly: string } | undefined;
      let writerPid: number | undefined;
      const readers = new Set<PoolClient>();
      const statements: string[] = [];
      let mutation: Awaited<ReturnType<typeof send>> | undefined;
      const concurrent = await send(request, async (sql, reader) => {
        readers.add(reader);
        statements.push(sql);
        if (!sql.includes(boundary) || settings) return;
        settings = (await reader.query(`SELECT pg_backend_pid() AS pid,
          current_setting('transaction_isolation') AS isolation, current_setting('transaction_read_only') AS readonly`)).rows[0];
        mutation = await send(decision, async (statement, writer) => {
          if (statement.includes('INSERT INTO job_card_meeting_submission_resolutions')) {
            writerPid = (await writer.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
          }
        });
      });
      expect(writerPid).toBeTypeOf('number');
      expect(writerPid).not.toBe(settings?.pid);
      expect(mutation?.status).toBe(200);
      expect(concurrent.status, concurrent.body.code).toBe(200);
      expect(settings).toMatchObject({ pid: expect.any(Number), isolation: 'repeatable read', readonly: 'on' });
      expect(readers.size).toBe(1);
      expect(statements.some(sql => sql.includes('visit_cycle_evidence'))).toBe(true);
      expect(statements.some(sql => sql.includes('FROM job_card_meeting_details m WHERE'))).toBe(true);
      return { body: concurrent.body, result: mutation!.body, writerPid };
    }

    async function raceDecision(visit: Awaited<ReturnType<typeof prepare>>, decision: Request) {
      const prior = await ok(visit.details);
      expect(prior.history.openSubmissionId).toBe(visit.sent.meetingSubmissionId);
      const { body, result, writerPid } = await readAcrossDecision(visit.details, decision, 'AS last_submit_metadata');
      expect(body).toMatchObject({ jobCardVersion: prior.jobCardVersion,
        history: prior.history, visitCycle: prior.visitCycle, draftReadiness: prior.draftReadiness });
      const after = await ok(visit.details);
      expect(after).toMatchObject({ jobCardVersion: prior.jobCardVersion + 1, history: { openSubmissionId: null } });
      return { result, after, writerPid };
    }

    next.first.payload!.expectedVisitCycle = { id: shown.id.toUpperCase(), version: shown.version };
    // Hold discovery after the page SELECT while the existing detail race
    // commits a real approval. Both readers must retain their old snapshots.
    const priorPlans = await ok(plans);
    const untouched = priorPlans.items.find((item: { id: string }) => item.id === pairedResult.followUpJobCardId);
    // Monday UTC. The selected hour is occupied, the next contiguous hour is free.
    expect(second.preference!.selectedAt).toBe('2099-01-12T10:15:00.000Z');
    expect(untouched).toMatchObject({ visitCycle: pairedResult.visitCycle,
      scheduledAt: '2099-01-12T11:15:00.000Z', scheduledEndsAt: '2099-01-12T12:15:00.000Z' });
    expect(priorPlans.items).toContainEqual(expect.objectContaining({
      id: child, version: next.first.payload!.expectedVersion, status: 'WAITING_APPROVAL', visitCycle: shown,
    }));
    let approval: Awaited<ReturnType<typeof raceDecision>> | undefined;
    let pageClient: PoolClient | undefined;
    let evidenceAfterApproval = false;
    const inFlight = await send(plans, async (sql, reader) => {
      if (sql.includes('AS "assigneeName"')) {
        expect(pageClient).toBeUndefined();
        pageClient = reader;
        const { rows: [snapshot] } = await reader.query(`SELECT pg_backend_pid() AS pid,
          current_setting('transaction_isolation') AS isolation, current_setting('transaction_read_only') AS readonly`);
        expect(snapshot).toMatchObject({ isolation: 'repeatable read', readonly: 'on' });
        approval = await raceDecision(next, next.first);
        expect(snapshot.pid).not.toBe(approval.writerPid);
      }
      if (sql.includes('visit_cycle_evidence')) {
        expect(reader).toBe(pageClient);
        expect(approval).toBeDefined();
        evidenceAfterApproval = true;
      }
    });
    expect(evidenceAfterApproval).toBe(true);
    expect(inFlight).toEqual({ status: 200, body: priorPlans });
    const { result: advanced, after: historical } = approval!;
    expect(advanced.followUpJobCardId).not.toBe(child);
    const correctedIntents = await approvalIntents();
    expect(correctedIntents).toEqual([failed[0], expect.objectContaining({
      job_card_id: next.id, user_id: manager, command: 'APPROVE', client_action_id: correctedKey,
      state: 'COMPLETED', completed_at: expect.any(Date), failed_at: null, receipts: 1,
    })]);
    const scanner = new PostgresOverdueBreachScannerRepository(new PostgresJobCardRepository(db, 'ledger'));
    expect(await scanner.scanCandidate({ delayType: 'LATE_START',
      candidate: { organizationId, jobCardId: child }, scanTime: new Date(Date.parse(plan.scheduledEndsAt) + 60000) }))
      .toEqual({ kind: 'skipped-state-changed' });
    const refreshed = await ok(plans);
    expect(refreshed.total).toBe(2);
    expect(refreshed.items).toHaveLength(2);
    expect(refreshed.items).toEqual(expect.arrayContaining([untouched, expect.objectContaining({
      id: advanced.followUpJobCardId, version: 1, source: 'ACTIVE_MEMBER', visitCycle: advanced.visitCycle,
      scheduledAt: correctedAt, scheduledEndsAt: '2099-01-16T14:00:00.000Z',
    })]));
    expect(historical).not.toHaveProperty('visitCycle');
    expect(advanced.visitCycle).toEqual({ id: shown.id, version: 2 });
    // A new successor has no readable meeting result until work starts.
    const successor = await send({ actor: manager, path: `job-cards/${advanced.followUpJobCardId}/meeting-details` });
    expect(successor).toMatchObject({ status: 409, body: { code: 'JOB_NOT_EDITABLE' } });
    next.first.payload!.expectedVisitCycle = shown;
    // Fresh job version and submission, correct UUID, stale cycle version only.
    const latest = await prepare('approve', withdraw, false, 'follow-up-root', advanced.followUpJobCardId, 'adjusted');
    expect(await ok({ ...latest.details, actor: manager })).toMatchObject({
      jobCardId: advanced.followUpJobCardId, visitCycle: advanced.visitCycle });
    const beforeStale = await effects(db, true);
    latest.first.payload!.expectedVisitCycle = shown;
    expect(await send(latest.first)).toMatchObject({ status: 409, body: { code: 'VERSION_CONFLICT' } });
    expect(await effects(db, true)).toEqual(beforeStale);
    const withdrawn = await raceDecision(latest, latest.second);
    expect(withdrawn.after.visitCycle).toEqual(advanced.visitCycle);
    // A new choice on the withdrawn card must never change the old snapshot.
    const revised = { actor: latest.details.actor, path: 'job-cards/' + latest.id + timingPath };
    const fresh = await ok({ ...revised, version: '?expectedVersion=' + withdrawn.after.jobCardVersion });
    expect(fresh.lastPreference).toEqual(latest.preference);
    const changedTime = await ok({ ...revised, version: '', payload: {
      clientActionId: randomUUID(), expectedVersion: fresh.jobCardVersion, contextId: fresh.contextId,
      selectedAt: fresh.scheduledAt,
    } });
    expect(changedTime.preference.reason).toBeNull();
    await expect(db.query('UPDATE job_card_meeting_submissions SET time_preference=NULL WHERE id=$1',
      [latest.sent.meetingSubmissionId])).rejects.toMatchObject({ code: '42501' });
    // Move the same preference-backed child. Its approval must retain the original hour.
    const pairedMove = { ...move, actor: second.details.actor,
      path: `job-cards/${pairedResult.followUpJobCardId}/bring-forward`,
      payload: { ...move.payload, clientActionId: randomUUID(), expectedVersion: untouched.version,
        expectedVisitCycle: pairedResult.visitCycle, scheduledAt: '2099-01-12T09:15:00.000Z' } };
    const pairedMoved = await ok(pairedMove);
    expect(pairedMoved).toMatchObject({ jobCardId: pairedResult.followUpJobCardId,
      previousScheduledAt: untouched.scheduledAt, previousScheduledEndsAt: untouched.scheduledEndsAt,
      scheduledAt: pairedMove.payload.scheduledAt, scheduledEndsAt: '2099-01-12T10:15:00.000Z' });
    // The unversioned card endpoint computes readiness separately from
    // meeting-details. Use another active chain and the real staff route.
    const card = await prepare(withdraw, withdraw, false, 'follow-up-root', pairedResult.followUpJobCardId);
    const detail = { actor: card.details.actor, path: `job-cards/${card.id}`, version: '' };
    const prior = await ok(detail);
    expect(prior.status).toBe('WAITING_APPROVAL');
    const { body } = await readAcrossDecision(detail, card.first, 'org.timezone AS organization_timezone');
    expect(body).toMatchObject({ id: card.id, status: prior.status, version: prior.version,
      workflowContext: { allowedCommands: prior.workflowContext.allowedCommands,
        submissionReadiness: { ready: prior.workflowContext.submissionReadiness.ready,
          items: prior.workflowContext.submissionReadiness.items } } });
    expect(body).not.toHaveProperty('visitCycle');
    expect(body.workflowContext.allowedCommands).toContain('WITHDRAW_FROM_APPROVAL');
    const current = await ok(detail);
    expect(current).toMatchObject({ id: card.id, status: 'IN_PROGRESS', version: prior.version + 1 });
    expect(current.workflowContext.allowedCommands).not.toContain('WITHDRAW_FROM_APPROVAL');
    expect(await send({ ...detail, actor: latest.details.actor }))
      .toMatchObject({ status: 404, body: { code: 'JOB_CARD_NOT_FOUND' } });
    expect((await ok(card.details)).visitCycle).toEqual(pairedResult.visitCycle);
    const visit = await prepare(patch, submit, false, 'prewriter-root');
    const oneOffVisit = await prepare(patch, submit, false, 'one-off');
    const legacyVisit = await prepare(patch, submit, false, 'legacy');
    const both = await chain();
    expect(both).toHaveLength(5);
    expect(new Set(both.map(r => r.cycle_id)).size).toBe(2);
    expect(both.filter(r => r.root_id === first.id)).toMatchObject([
      { cycle_id: history[0].cycle_id, version: 2, position: 0 },
      { cycle_id: history[0].cycle_id, version: 2, position: 1 },
      { cycle_id: history[0].cycle_id, version: 2, position: 2, previous_id: child,
        current_id: advanced.followUpJobCardId, resolution_id: advanced.meetingResolutionId },
    ]);
    // Include the manual event and both terminal approvals in the real dump.
    const manual = await prepareManualEventApproval();
    const withManual = await chain();
    expect(withManual.filter(r => r.root_id !== manual.rootId)).toEqual(both);
    expect(withManual.filter(r => r.root_id === manual.rootId)).toMatchObject([
      { position: 0, current_id: manual.childId }, { position: 1, current_id: manual.childId },
    ]);
    const confirmRootInterest = await prepareInterestPreview();
    const pendingRoot = await approvePending();
    const pendingMember = await approvePending(pendingRoot.receipt);
    const confirmMemberInterest = await prepareInterestPreview(pendingMember.receipt);
    const singles = await chain();
    expect(singles.filter(r => r.root_id !== pendingRoot.id)).toEqual(withManual);
    expect(singles.filter(r => r.root_id === pendingRoot.id)).toMatchObject([
      { position: 0, job_card_id: pendingRoot.id }, { position: 1, job_card_id: pendingMember.id },
      { position: 2, job_card_id: pendingMember.receipt.followUpJobCardId },
    ]);
    const saleMemberParent = await approvePending();
    const confirmSaleRoot = await prepareInterestPreview(undefined, true);
    const confirmSaleMember = await prepareInterestPreview(saleMemberParent.receipt, true);
    const withSaleRoot = await chain();
    expect(withSaleRoot.filter(r => r.root_id !== saleMemberParent.id)).toEqual(singles);
    expect(withSaleRoot.filter(r => r.root_id === saleMemberParent.id)).toMatchObject([
      { position: 0, job_card_id: saleMemberParent.id }, { position: 1, job_card_id: saleMemberParent.receipt.followUpJobCardId },
    ]);
    const pairs: Awaited<ReturnType<typeof approvePendingPair>>[] = [];
    try {
      for (const zone of ['Europe/Istanbul', 'Europe/Berlin'] as const) pairs.push(await approvePendingPair(zone));
    } finally {
      await db.query("UPDATE organizations SET timezone='UTC' WHERE id=$1", [organizationId]);
    }
    const allChains = await chain();
    expect(allChains.filter(r => !pairs.some(pair => pair.id === r.root_id))).toEqual(withSaleRoot);
    for (const pair of pairs) {
      expect(allChains.filter(r => r.root_id === pair.id)).toMatchObject([
        { position: 0, job_card_id: pair.id, cycle_id: pair.receipt.visitCycle.id },
        { position: 1, job_card_id: pair.receipt.followUpJobCardId, cycle_id: pair.receipt.visitCycle.id },
      ]);
    }
    // A far-future unmarked plan remains discoverable without creating membership.
    for (const reader of [createFollowUpPlanReader(db), createVisitHistoryReader(db)]) {
      await expect(reader({ id: manager, organizationId: randomUUID(), role: 'MANAGER' }, customer,
        { limit: 25, offset: 0 })).rejects.toMatchObject({ code: 'FORBIDDEN' });
    }
    // Insert the tied pair in reverse UUID order. The smallest UUID is
    // unscheduled and must come last, independent of the endpoint's own order.
    const pageStaff = await user('STAFF');
    const low = '10000000-0000-4000-8000-000000000001';
    const high = '20000000-0000-4000-8000-000000000002';
    const undated = '00000000-0000-4000-8000-000000000003';
    await db.query(`INSERT INTO job_cards
      (id,organization_id,type,title,customer_id,assigned_to,created_by,engagement_kind,scheduled_at,scheduled_ends_at)
      SELECT id,$1,'SALES_MEETING','Tied plan',$2,$3,$3,'FOLLOW_UP',t,t+interval '1 hour'
      FROM (VALUES ($4::uuid,NULL::timestamptz), ($5::uuid,now()+interval '30 days'),
        ($6::uuid,now()+interval '30 days')) AS plans(id,t)`,
    [organizationId, customer, pageStaff, undated, high, low]);
    for (const [offset, id] of [low, high, undated, null].entries()) {
      expect(await ok({ ...plans, actor: pageStaff, version: `?limit=1&offset=${offset}` })).toMatchObject({
        total: 3, offset, limit: 1, items: id ? [{ id }] : [],
      });
    }
    const legacyStaff = await user('STAFF');
    const legacyPlans = { ...plans, actor: legacyStaff };
    const { rows: [future, overdue] } = await db.query(`INSERT INTO job_cards
      (organization_id,type,title,customer_id,assigned_to,created_by,engagement_kind,scheduled_at,scheduled_ends_at)
      SELECT $1,'SALES_MEETING','Legacy plan',$2,$3,$3,'FOLLOW_UP',t,t+interval '1 hour'
      FROM (VALUES (now()+interval '20 days'), (now()-interval '2 days')) AS plans(t)
      RETURNING id, scheduled_at`, [organizationId, customer, legacyStaff]);
    const visible = await ok(legacyPlans);
    expect(visible).toMatchObject({ total: 2, items: [
      { id: overdue.id, source: 'UNKNOWN_LEGACY', visitCycle: null, nextStep: 'REVIEW_TIMING' },
      { id: future.id, scheduledAt: future.scheduled_at.toISOString(), source: 'UNKNOWN_LEGACY',
        visitCycle: null, nextStep: 'REVIEW_EARLIER_TIME' },
    ] });
    // Reassign between count and page on a second connection. The next
    // snapshot loses visibility; the in-flight read must not mix versions.
    const replacement = await user('STAFF');
    let changed = false;
    const during = await send(legacyPlans, async (sql, client) => {
      if (!sql.includes('transaction_timestamp() AS instant')) return;
      expect((await client.query('SHOW transaction_read_only')).rows[0].transaction_read_only).toBe('on');
      expect((await db.query('UPDATE job_cards SET assigned_to=$1, version=version+1 WHERE id=$2',
        [replacement, overdue.id])).rowCount).toBe(1);
      changed = true;
    });
    expect(changed).toBe(true);
    expect(during).toEqual({ status: 200, body: visible });
    expect(await ok(legacyPlans)).toMatchObject({ total: 1, items: [{ id: future.id }] });
    expect(await ok({ ...plans, actor: replacement })).toMatchObject({ total: 1, items: [{ id: overdue.id }] });
    const discovery = await ok(plans);
    expect(discovery.items).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: future.id, nextStep: 'REVIEW_EARLIER_TIME' }),
      expect.objectContaining({ id: advanced.followUpJobCardId, nextStep: 'OPEN_JOB', visitCycle: advanced.visitCycle }),
      expect.objectContaining({ id: pairedResult.followUpJobCardId, nextStep: 'OPEN_JOB', visitCycle: pairedResult.visitCycle }),
    ]));
    expect(discovery.items.map((job: { id: string }) => job.id)).not.toContain(child);
    expect(await ok({ ...plans, actor: admin })).toEqual(discovery);
    await db.query(`INSERT INTO job_card_assignment_offers
      (organization_id,job_card_id,assignee_user_id,opened_at,opened_reason,opened_by,acceptance_due_at,state)
      VALUES ($1,$2,$3,now()-interval '2 days','CREATE',$4,now()-interval '1 day','OPEN'),
             ($1,$5,$6,now()-interval '4 days','CREATE',$4,now()-interval '3 days','OPEN')`,
    [organizationId, future.id, legacyStaff, manager, overdue.id, replacement]);
    expect((await send({ ...move, actor: legacyStaff, path: `job-cards/${future.id}/bring-forward`,
      payload: { ...move.payload, clientActionId: randomUUID(), expectedVersion: 1, expectedVisitCycle: null } })).status).toBe(409);
    const review = await ok(plans);
    expect(review.items).toContainEqual(expect.objectContaining({
      id: pendingMember.receipt.followUpJobCardId, source: 'ACTIVE_MEMBER', visitCycle: pendingMember.receipt.visitCycle,
    }));
    expect(review.items).toContainEqual(expect.objectContaining({ id: future.id, nextStep: 'REVIEW_ASSIGNMENT' }));
    // Both the start and the offer deadline have passed. JOB-010 owns
    // intervention for this NEW card, including on the assignee's page.
    for (const page of [review, await ok({ ...plans, actor: replacement })]) {
      expect(page.items).toContainEqual(expect.objectContaining({
        id: overdue.id, status: 'NEW', nextStep: 'REVIEW_ASSIGNMENT',
      }));
    }
    // D03-6: the saved draft drives the preview, before effect confirmation.
    const timing = { actor: visit.details.actor, path: 'job-cards/' + visit.id + timingPath };
    const savedVersion = (await ok(visit.details)).jobCardVersion;
    expect(await send({ ...timing, version: '?expectedVersion=' + savedVersion }))
      .toMatchObject({ status: 409, body: { code: 'FOLLOW_UP_PROPOSAL_INVALID' } });
    const meetingAt = new Date(Date.now() - 60000).toISOString();
    const change = (expectedVersion: number, draft: object) => ok({ ...visit.details, payload: {
      clientActionId: randomUUID(), expectedVersion, meetingAt, draft,
    } });
    const missed = await ok({ ...visit.details, payload: {
      clientActionId: randomUUID(), expectedVersion: savedVersion, meetingAt: null,
      draft: { occurrence: 'NOT_HELD', notHeldReason: 'CONTACT_BUSY', followUpIntent: 'CONFIRM_ROUTINE_PLAN' },
    } });
    const previewQuery = { ...timing, version: '?expectedVersion=' + missed.jobCardVersion };
    const original = await ok(previewQuery);
    const requested = { ...timing, version: '', payload: {
      clientActionId: randomUUID(), expectedVersion: missed.jobCardVersion, contextId: original.contextId,
      selectedAt: '2099-01-13T10:15:00Z', reason: 'CUSTOMER_REQUEST',
    } };
    const priorChoice = await ok(requested);
    expect(priorChoice.preference).toMatchObject({ reason: 'CUSTOMER_REQUEST', explanation: null,
      suggestion: { scheduledAt: '2099-01-12T10:15:00.000Z', targetDays: 7 } });
    await expect(db.query('DELETE FROM draft_time_preferences')).rejects.toMatchObject({ code: '42501' });
    const verifyTransfer = await prepareTransferredHistory();
    async function prepareTransferredHistory() {
      const handedOff = await prepare(transfer, withdraw, false, 'typed', undefined, 'adjusted');
      const inspect = { ...handedOff.details, actor: manager };
      const before = (await ok(inspect)).managerReview;
      // Authentication has captured MANAGER. Commit the downgrade on a
      // second connection before the first SELECT takes the V2 snapshot.
      try {
        const denied = await send(inspect, async sql => {
          if (sql === 'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY') {
            await db.query("UPDATE users SET role='STAFF' WHERE id=$1", [manager]);
          }
        }, false);
        expect(denied.status).toBe(403);
        expect(denied.body.code).toBe('FORBIDDEN');
        expect(denied.body).not.toHaveProperty('managerReview');
      } finally {
        await db.query("UPDATE users SET role='MANAGER' WHERE id=$1", [manager]);
      }
      const paused = await send(inspect, undefined, false);
      expect(paused.status).toBe(200);
      expect(paused.body.managerReview).toEqual(before);
      expect(paused.body).not.toHaveProperty('draftReadiness');
      expect(paused.body).not.toHaveProperty('supportsOptionalUnpairedNote');
      expect((await send(handedOff.details, undefined, false)).body).not.toHaveProperty('managerReview');
      expect(before).toMatchObject({ proposalChanges: 0, submission: {
        id: handedOff.sent.meetingSubmissionId, aProposedAssigneeId: handedOff.details.actor,
        timePreference: { version: 1, ...handedOff.preference },
      } });
      await ok(handedOff.first);
      const checkHandoff = async () => {
        const after = (await ok(inspect)).managerReview;
        expect(after.submission).toEqual(before.submission);
        expect(after.proposalChanges).toBeGreaterThan(0);
        expect(after.currentProposal.proposedAssigneeId).not.toBe(before.currentProposal.proposedAssigneeId);
        expect(after.currentProposal.proposedAt).toBe(before.currentProposal.proposedAt);
        expect(JSON.stringify(after)).not.toContain('receiptId');
      };
      await checkHandoff();
      const original = await prepare(withdraw, withdraw, false, 'typed', undefined, 'adjusted');
      const { id, details } = original;
      const actor = details.actor;
      const path = 'job-cards/' + id;
      const history = (submission: string, reader: string) => ({
        actor: reader, version: '', path: path + '/meeting-submissions/' + submission,
      });
      const firstId = original.sent.meetingSubmissionId;
      const firstChoice = { version: 1, ...original.preference };
      expect((await ok(history(firstId, actor))).timePreference).toEqual(firstChoice);
      await ok(original.first);

      async function resubmit() {
        const read = await ok(details);
        const ready = read.draftReadiness.confirmed ? read : await ok({ ...details, payload: {
          clientActionId: randomUUID(), expectedVersion: read.jobCardVersion,
          draft: { confirmEffect: read.draftReadiness.preview.confirmation },
        } });
        const request = { actor, path: path + '/' + submit, payload: {
          expectedVersion: ready.jobCardVersion, clientActionId: randomUUID(), note: 'New submission',
        } };
        const receipt = await ok(request);
        expect(await ok(request)).toEqual(receipt);
        await ok({ actor, path: path + '/' + withdraw, payload: {
          clientActionId: randomUUID(), expectedVersion: ready.jobCardVersion + 1,
          meetingSubmissionId: receipt.meetingSubmissionId,
        } });
        return receipt.meetingSubmissionId;
      }
      const withoutChoice = await resubmit();
      expect(await ok(history(withoutChoice, manager))).not.toHaveProperty('timePreference');
      async function choose(selectedAt: string, reason: string) {
        const version = (await ok(details)).jobCardVersion;
        const route = { actor, path: path + timingPath };
        const preview = await ok({ ...route, version: '?expectedVersion=' + version });
        return (await ok({ ...route, version: '', payload: {
          clientActionId: randomUUID(), expectedVersion: version, contextId: preview.contextId, selectedAt, reason,
        } })).preference;
      }
      await choose('2099-01-19T12:00:00Z', 'ROUTE_PLAN');
      const last = await choose('2099-01-20T12:00:00Z', 'STAFF_AVAILABILITY');
      const thirdId = await resubmit();
      expect(new Set([firstId, withoutChoice, thirdId]).size).toBe(3);
      expect((await ok(history(thirdId, actor))).timePreference).toEqual({ version: 1, ...last });
      const plan = await ok({ actor: admin, path: `users/${actor}/offboarding/preview`, payload: {} });
      const successor = await user('STAFF');
      await ok({ actor: admin, path: `users/${actor}/${transfer}`, payload: {
        clientActionId: randomUUID(), reasonCode: 'ACCESS_ENDED', planHash: plan.planHash,
        jobDecisions: plan.jobs.map(({ id }: { id: string }) => ({ jobCardId: id, replacementUserId: successor })),
        followUpDecisions: plan.followUps.map(({ jobCardId }: { jobCardId: string }) =>
          ({ jobCardId, replacementUserId: successor })),
        customerDecisions: [], calendarDecisions: [], reminderDecisions: [],
      } });
      return async () => {
        await checkHandoff();
        const inherited = await ok(history(firstId, successor));
        expect(inherited.id).toBe(firstId);
        expect(inherited).not.toHaveProperty('timePreference');
        expect(JSON.stringify(inherited)).not.toContain('Clinic hours');
        expect((await send(history(firstId, actor))).status).toBe(404);
        expect((await ok(history(firstId, manager))).timePreference).toEqual(firstChoice);
        expect(await ok(history(withoutChoice, manager))).not.toHaveProperty('timePreference');
        expect((await ok(history(thirdId, manager))).timePreference).toEqual({ version: 1, ...last });
      };
    }
    for (const restored of [false, true]) {
      if (restored) {
        // Restore while all drafts are unconfirmed, then test the same choices independently.
        const copy = await restoreLedger('copy');
        const approveRoot = await confirmRootInterest();
        const approveMember = await confirmMemberInterest();
        const approveSaleRoot = await confirmSaleRoot();
        const approveSaleMember = await confirmSaleMember();
        // All drafts are confirmed, but no submission has an identity yet.
        const confirmed = await restoreLedger('confirmed');
        const replayRoot = await approveRoot();
        const replayMember = await approveMember();
        const replaySaleRoot = await approveSaleRoot();
        const replaySaleMember = await approveSaleMember();
        const replayDecisions = await exerciseRoutineDecisions();
        const approvedCopy = await restoreLedger('approved');
        const source = db;
        db = confirmed;
        await assertRestoredMeetingHistory(db);
        await assertRestoredVisitCycles(db, 'snapshot-v1');
        await approveRoot();
        await approveMember();
        await approveSaleRoot();
        await approveSaleMember();
        // Only the post-approval archive must retain the source receipts and child IDs.
        db = approvedCopy;
        await assertRestoredMeetingHistory(db);
        await assertRestoredVisitCycles(db, 'snapshot-v1');
        await replayRoot();
        await replayMember();
        await replaySaleRoot();
        await replaySaleMember();
        await replayDecisions();
        db = source;
        // Keep the extra routine roots out of the copy's single-marker corruption checks.
        for (const enabled of [false, true]) await checkEarlyStart(enabled);
        db = copy;
      }
      await assertRestoredMeetingHistory(db);
      await assertRestoredVisitCycles(db, 'snapshot-v1');
      expect(await chain()).toEqual(allChains);
      const currentReview = await new JobCardService(new PostgresJobCardRepository(db, 'ledger'))
        .reviewRoutineStart({ organizationId, id: manager, role: 'MANAGER' }, customer);
      expect(currentReview.plans).toContainEqual(expect.objectContaining({
        id: advanced.followUpJobCardId, source: 'ACTIVE_MEMBER', purpose: 'Race',
      }));
      const baseline = await effects(db, true);
      // A later successful approval must not replace the original failure with
      // a stale-version error or renew the failed intent, even after pg_restore.
      expect(await send(approvalConflict)).toMatchObject({ status: 409, body: { code: 'CALENDAR_CONFLICT' } });
      expect(await approvalIntents()).toEqual(correctedIntents);
      expect(await effects(db, true)).toEqual(baseline);
      await manual.verifyReplays();
      await pendingRoot.verify();
      await pendingMember.verify();
      for (const pair of pairs) await pair.verifyReplays();
      await verifyTransfer();
      expect(await ok(pairedMove)).toEqual(pairedMoved);
      expect((await db.query(`SELECT scheduled_at,scheduled_ends_at FROM job_cards WHERE id=$1`,
        [pairedResult.followUpJobCardId])).rows).toEqual([{
        scheduled_at: new Date(pairedMoved.scheduledAt), scheduled_ends_at: new Date(pairedMoved.scheduledEndsAt),
      }]);
      expect(await ok({ actor: manager, version: '',
        path: `job-cards/${first.id}/meeting-submissions/${first.sent.meetingSubmissionId}` }))
        .not.toHaveProperty('timePreference');
      for (const fixture of [second, next, latest]) {
        const detailPath = `job-cards/${fixture.id}/meeting-submissions/${fixture.sent.meetingSubmissionId}`;
        const snapshot = await ok({ actor: manager, version: '?includeSaleCapability=true', path: detailPath });
        expect(snapshot.timePreference).toEqual({ version: 1, ...fixture.preference });
        expect(snapshot).toMatchObject({ aProposedAt: fixture.preference!.selectedAt,
          aOrigin: fixture === second ? 'SYSTEM' : 'STAFF_ADJUSTED', customerConfirmedAt: null });
        expect((await ok({ actor: fixture.details.actor, version: '', path: detailPath })).timePreference)
          .toEqual(snapshot.timePreference);
        expect((await send({ actor: other, version: '', path: detailPath })).status).toBe(404);
        if (fixture !== latest) {
          const automatic = fixture === second;
          const receipt = automatic ? pairedResult : advanced;
          const created = automatic ? untouched : refreshed.items.find(
            (item: { id: string }) => item.id === receipt.followUpJobCardId);
          expect(created.scheduledAt).not.toBe(fixture.preference!.selectedAt);
          expect(snapshot.resolution).toMatchObject({
            resolutionKind: 'APPROVE', followUpJobCardId: receipt.followUpJobCardId,
            decisionKind: automatic ? 'ROUTINE_CONTINUE' : 'ROUTINE_CONTINUE_RESCHEDULED',
            bProposedAt: fixture.preference!.selectedAt, bOrigin: snapshot.aOrigin,
            preapprovalOperationalChange: false, proposalPreserved: false,
            managerAdjusted: !automatic, systemRescheduled: automatic,
            cScheduledAt: created.scheduledAt, cScheduledEndsAt: created.scheduledEndsAt,
            cAssigneeId: fixture.details.actor,
          });
        }
        if (fixture === second) {
          expect(snapshot.saleJobCardId).toBe(second.sale.id);
          // The real child moved, but the completed parent's V2 decision must
          // keep C (the clock at creation), on both the source and restored DB.
          expect(untouched.scheduledAt).not.toBe(pairedMoved.scheduledAt);
          for (const actor of [manager, fixture.details.actor]) {
            const completed = await ok({ ...fixture.details, actor });
            expect(completed.approvedPlan).toEqual({
              decision: 'ROUTINE_CONTINUE', assignedTo: fixture.details.actor,
              proposedAt: fixture.preference!.selectedAt, reviewedAt: fixture.preference!.selectedAt,
              scheduledAt: untouched.scheduledAt, managerAdjusted: false,
              preapprovalOperationalChange: false, systemRescheduled: true,
            });
          }
        }
        expect((await ok(fixture.submission)).meetingSubmissionId).toBe(fixture.sent.meetingSubmissionId);
      }
      expect(await ok(requested)).toEqual(priorChoice);
      expect((await ok({ ...timing, version: '?expectedVersion=' + priorChoice.jobCardVersion })).lastPreference)
        .toEqual(priorChoice.preference);
      expect(await ok(move)).toEqual(moved);
      expect(await ok(plans)).toEqual(review);
      expect(await ok(legacyPlans)).toMatchObject({ total: 1, items: [
        { id: future.id, nextStep: 'REVIEW_ASSIGNMENT' },
      ] });
      for (const [request, original] of [[first.first, approved], [paired, pairedResult], [next.first, advanced]] as const) {
        expect(await ok(request)).toMatchObject({ visitCycle: original.visitCycle,
          meetingSubmissionId: original.meetingSubmissionId, meetingResolutionId: original.meetingResolutionId,
          followUpJobCardId: original.followUpJobCardId,
          ...(request === paired && { deliveryJobCardId: original.deliveryJobCardId, linkedSaleJobCardId: second.sale.id }) });
      }
      expect(await approvalIntents()).toEqual(correctedIntents);
      expect((await db.query(`SELECT id FROM job_cards WHERE source_job_card_id=$1`, [next.id])).rows)
        .toEqual([{ id: advanced.followUpJobCardId }]);
      for (const version of ['', '?meetingContractVersion=1']) {
        const legacy = await ok({ ...first.first, version });
        expect(legacy.followUpJobCardId).toBe(child);
        expect(legacy).not.toHaveProperty('meetingResolutionId');
        expect(legacy).not.toHaveProperty('visitCycle');
      }
      for (const expectedVisitCycle of [pairedResult.visitCycle, advanced.visitCycle]) {
        expect(await send({ ...next.first, payload: { ...next.first.payload, expectedVisitCycle } }))
          .toMatchObject({ status: 409, body: { code: 'CLIENT_ACTION_REUSED' } });
      }
      expect(await effects(db, true)).toEqual(baseline);
      if (restored) {
        // Confirm only after the restored read-only checks against the pre-PATCH versions.
        await confirmRootInterest();
        await confirmMemberInterest();
        await confirmSaleRoot();
        await confirmSaleMember();
      }
      expect(await chain()).toEqual(allChains);
    }
    // A working-hour UTC source clock leaves only Sunday to advance G7/G14.
    async function pinRoutineClock(id: string) {
      await db.query(`UPDATE job_cards SET scheduled_at='2026-01-05 10:15Z',
        scheduled_ends_at='2026-01-05 11:15Z' WHERE id=$1`, [id]);
      await meetingFixture(db, organizationId).recordSchedule([id]);
    }

    // D03-1: first a flexible routine root, then an explicit appointment on its active child.
    async function approvePending(previous?: { followUpJobCardId: string; visitCycle: { id: string; version: number } }) {
      const { job, path, details } = await startVisit(previous ? 'follow-up-root' : 'typed', previous?.followUpJobCardId);
      if (!previous) await pinRoutineClock(job.id);
      const fixed = previous ? '2099-01-20T12:00:00.000Z' : null;
      const saved = await ok({ ...details, payload: {
        expectedVersion: 3, clientActionId: randomUUID(), meetingSummary: 'Awaiting clinic decision',
        meetingAt: new Date(Date.now() - 60000).toISOString(),
        draft: { occurrence: 'HELD', typedOutcome: 'DECISION_PENDING', requestedChannel: 'ON_SITE',
          ...(fixed && { followUpIntent: 'REQUEST_FOLLOW_UP', customerConfirmedAt: fixed }) },
      } });
      const read = await ok(details);
      expect(read.draftReadiness).toMatchObject({ confirmed: false, ready: false,
        preview: { plan: { fixedAt: fixed, flexibleDays: fixed ? null : 7 } } });
      if (!fixed) {
        const beforePreview = await effects(db, true);
        expect(await send({ actor: details.actor, path: 'job-cards/' + job.id + timingPath,
          version: '?expectedVersion=' + saved.jobCardVersion }))
          .toMatchObject({ status: 409, body: { code: 'FOLLOW_UP_PROPOSAL_INVALID' } });
        expect(await effects(db, true)).toEqual(beforePreview);
      }
      const submission = { actor: details.actor, path: path + submit, calendarEnabled: true, payload: {
        expectedVersion: saved.jobCardVersion, clientActionId: randomUUID(), note: 'Pending decision',
      } };
      expect(await send(submission)).toMatchObject({ status: 400, body: { code: 'MEETING_NOT_READY' } });
      const confirmed = await ok({ ...details, payload: { expectedVersion: saved.jobCardVersion,
        clientActionId: randomUUID(), draft: { confirmEffect: read.draftReadiness.preview.confirmation,
          ...(!fixed && { followUpIntent: 'CONFIRM_ROUTINE_PLAN' }) } } });
      expect(confirmed.draftReadiness).toMatchObject({ cell: 'G7', confirmed: true, ready: true });
      if (!fixed) expect(await ok({ actor: details.actor, path: 'job-cards/' + job.id + timingPath,
        version: '?expectedVersion=' + confirmed.jobCardVersion })).toMatchObject({ targetDays: 7, scheduledAt: '2099-01-12T10:15:00.000Z' });
      const ready = { ...submission, payload: { ...submission.payload,
        clientActionId: randomUUID(), expectedVersion: confirmed.jobCardVersion } };
      expect(await send({ ...ready, version: '?meetingContractVersion=1',
        payload: { ...ready.payload, clientActionId: randomUUID() } }))
        .toMatchObject({ status: 409, body: { code: 'MEETING_CONTRACT_UPGRADE_REQUIRED' } });
      const sent = await ok(ready);
      // SUBMIT uses the real 049 reservation date, independent of the frozen preview.
      const { rows: [snapshot] } = await db.query(`SELECT s.a_proposed_at, i.reserved_at
        FROM job_card_meeting_submissions s JOIN job_card_lifecycle_intents i ON i.id=s.submit_intent_id
        WHERE s.id=$1`, [sent.meetingSubmissionId]);
      const target = new Date(snapshot.reserved_at);
      target.setUTCDate(target.getUTCDate() + 7);
      if (target.getUTCDay() === 0) target.setUTCDate(target.getUTCDate() + 1);
      target.setUTCHours(10, 15, 0, 0);
      const selected = fixed ?? target.toISOString();
      expect(snapshot.a_proposed_at.toISOString()).toBe(selected);
      const children = async () => (await db.query('SELECT id FROM job_cards WHERE source_job_card_id=$1', [job.id])).rows;
      expect(await children()).toEqual([]);
      const approval = { actor: manager, path: path + 'approve', calendarEnabled: true, payload: {
        expectedVersion: confirmed.jobCardVersion + 1, clientActionId: randomUUID(),
        meetingSubmissionId: sent.meetingSubmissionId, meetingDecision: 'ROUTINE_CONTINUE',
        ...(previous && { expectedVisitCycle: previous.visitCycle }),
      } };
      const receipt = await ok(approval);
      expect(receipt.visitCycle).toEqual({ id: previous?.visitCycle.id ?? expect.any(String), version: previous ? 2 : 1 });
      return { id: job.id, receipt, async verify() {
        // The card view advances after approval. Replay keeps the original receipt identities.
        expect(await ok(ready)).toMatchObject({ meetingSubmissionId: sent.meetingSubmissionId, status: 'COMPLETED' });
        expect(await ok(approval)).toMatchObject({ meetingSubmissionId: sent.meetingSubmissionId,
          meetingResolutionId: receipt.meetingResolutionId, visitCycle: receipt.visitCycle,
          followUpJobCardId: receipt.followUpJobCardId });
        expect(await children()).toEqual([{ id: receipt.followUpJobCardId }]);
        expect(await ok({ actor: manager, path: path + 'meeting-submissions/' + sent.meetingSubmissionId, version: '' }))
          .toMatchObject({ typedOutcome: 'DECISION_PENDING', legacyOutcome: 'NO_DECISION',
            customerConfirmedAt: fixed, aProposedAt: selected, aOrigin: fixed ? 'STAFF_ADJUSTED' : 'SYSTEM',
            resolution: { bProposedAt: selected, cScheduledAt: selected, followUpJobCardId: receipt.followUpJobCardId } });
      } };
    }

    // Missing intent and invalid sale versions fail reservation preflight, before 049 can persist even a FAILED row.
    async function checkUnreserved(key: string) {
      expect((await db.query(`SELECT client_action_id FROM job_card_lifecycle_intents WHERE client_action_id=$1
        UNION ALL SELECT client_action_id FROM processed_actions WHERE client_action_id=$1`, [key])).rows).toEqual([]);
    }

    async function exerciseRoutineDecisions() {
      const noExtra = 'NO_ADDITIONAL_FOLLOW_UP';
      const end = 'REQUEST_ROUTINE_END';
      const reason = 'Clinic discontinued this product line';
      const manual = '2099-02-12T10:15:00.000Z';
      const replays: (() => Promise<void>)[] = [];
      async function checkLegacySuggestion(actor: string, path: string) {
        expect(await send({ actor, path: path + 'follow-up-suggestion', version: '' }))
          .toMatchObject({ status: 409, body: { code: 'MEETING_CONTRACT_UPGRADE_REQUIRED' } });
      }
      async function decide(intent: string, decision: string, paired: boolean,
        member?: { followUpJobCardId: string; visitCycle: { id: string; version: number } },
        outcome?: 'OTHER' | 'INTERESTED' | 'NOT_INTERESTED' | 'DECISION_PENDING') {
        const { job, path, staff, details } = await startVisit(member ? 'follow-up-root' : 'typed', member?.followUpJobCardId);
        if (!member) await pinRoutineClock(job.id);
        const sale = paired ? await meetingFixture(db, organizationId).prepareSale(job, 3, 'IN_PROGRESS', true) : null;
        const saved = await ok({ ...details, payload: { expectedVersion: 3, clientActionId: randomUUID(),
          meetingSummary: 'Review clinic needs', ...(outcome && { meetingAt: new Date(Date.now() - 60000).toISOString() }),
          draft: { ...(outcome ? { occurrence: 'HELD', typedOutcome: outcome } : { occurrence: 'NOT_HELD', notHeldReason: 'OTHER' }),
            ...((!outcome || outcome === 'OTHER') && { otherExplanation: 'Clinic relocating' }), followUpIntent: intent, ...(intent === end && { endRequestReason: reason }) },
        } });
        expect(saved.draftReadiness).toMatchObject({ cell: 'GY', ready: true, preview: null });
        await checkLegacySuggestion(staff, path);
        const submitRequest = { actor: staff, path: path + submit, payload: {
          expectedVersion: saved.jobCardVersion, clientActionId: randomUUID(), note: 'Review routine',
          ...(sale && { expectedSaleVersion: sale.version }),
        } };
        expect(await send({ ...submitRequest, version: '?meetingContractVersion=1',
          payload: { ...submitRequest.payload, clientActionId: randomUUID() } }))
          .toMatchObject({ status: 409, body: { code: 'MEETING_CONTRACT_UPGRADE_REQUIRED' } });
        const sent = await ok(submitRequest);
        const read = { actor: manager, path: path + patch };
        const inspected = await ok(read);
        expect(inspected.visitCycle).toEqual(member?.visitCycle);
        expect(inspected.managerReview).toMatchObject({
          source: member ? 'ACTIVE_MEMBER' : 'ROUTINE_ROOT', currentProposal: null, proposalChanges: 0,
          targetDays: intent !== end && outcome === 'INTERESTED' ? 14 : 7,
          submission: { id: sent.meetingSubmissionId, submittedBy: staff, followUpIntent: intent,
            resolution: null, meetingSummary: 'Review clinic needs' },
        });
        expect(inspected.managerReview.submission).not.toHaveProperty('saleJobCardId');
        expect(await ok({ ...read, actor: staff })).not.toHaveProperty('managerReview');
        const children = async () => (await db.query('SELECT id,scheduled_at FROM job_cards WHERE source_job_card_id=$1',
          [job.id])).rows;
        expect(await children()).toEqual([]);
        const target = { expectedVersion: saved.jobCardVersion + 1, meetingSubmissionId: sent.meetingSubmissionId,
          ...(sale && { expectedSaleVersion: sale.version + 1 }) };
        const revise = decision === 'REVISION';
        const fullCalendar = !!member && decision === 'ROUTINE_END_REJECTED';
        const explicitDate = fullCalendar || decision === 'ROUTINE_CONTINUE_RESCHEDULED';
        if (fullCalendar) {
          await db.query(`INSERT INTO calendar_events
            (organization_id,assigned_user_id,title,starts_at,ends_at,timezone,created_by,updated_by)
            VALUES ($1,$2,'No automatic openings',now(),now()+interval '45 days','UTC',$3,$3)`,
          [organizationId, staff, manager]);
        }
        const request = { actor: manager, ...(fullCalendar && { calendarEnabled: true }), path: path + (revise ? revision : 'approve'), payload: {
          ...target, clientActionId: randomUUID(),
          ...(revise ? { revisionReason: 'Please clarify scope' } : { meetingDecision: decision,
            ...(member && { expectedVisitCycle: member.visitCycle }),
            ...(explicitDate && { followUp: { type: 'SALES_MEETING',
              scheduledAt: manual, assignedTo: staff, followUpInstructions: 'Manager date' } }) }),
        } };
        const wrong = intent === end ? 'ROUTINE_CONTINUE' : 'ROUTINE_END_ACCEPTED';
        const before = await effects(db, true);
        expect(await send({ actor: manager, path: path + 'approve', payload: {
          ...target, clientActionId: randomUUID(), meetingDecision: wrong,
          ...(member && { expectedVisitCycle: member.visitCycle }),
        } })).toMatchObject({ status: 409, body: { code: 'VERSION_CONFLICT' } });
        expect(await effects(db, true)).toEqual(before);
        if (member && !revise) {
          expect(await send({ ...request, payload: { ...request.payload, clientActionId: randomUUID(),
            expectedVisitCycle: { ...member.visitCycle, version: member.visitCycle.version + 1 } } }))
            .toMatchObject({ status: 409, body: { code: 'VERSION_CONFLICT' } });
          expect(await effects(db, true)).toEqual(before);
        }
        if (!member) {
          expect(await send({ ...request, version: '?meetingContractVersion=1',
            payload: { ...request.payload, clientActionId: randomUUID() } })).toMatchObject({ status: 409 });
          expect(await effects(db, true)).toEqual(before);
        }
        if (decision === 'ROUTINE_END_ACCEPTED') {
          const contradictory = randomUUID();
          expect(await send({ ...request, payload: { ...request.payload, clientActionId: contradictory,
            followUp: { type: 'SALES_MEETING', scheduledAt: manual, assignedTo: staff, followUpInstructions: 'Contradiction' } } }))
            .toMatchObject({ status: 400, body: { code: 'VALIDATION_ERROR' } });
          await checkUnreserved(contradictory);
          expect(await effects(db, true)).toEqual(before);
        }
        if (fullCalendar) {
          const { followUp, ...automatic } = request.payload;
          expect(followUp?.scheduledAt).toBe(manual);
          expect(await send({ ...request, payload: { ...automatic, clientActionId: randomUUID() } }))
            .toMatchObject({ status: 409, body: { code: 'FOLLOW_UP_PROPOSAL_INVALID' } });
          expect(await effects(db, true)).toEqual(before);
          expect(await children()).toEqual([]);
        }
        const result = await ok(request);
        const ended = decision === 'ROUTINE_END_ACCEPTED';
        const child = !ended && !revise;
        for (const actor of [manager, staff]) {
          const after = await ok({ ...read, actor });
          expect(after).not.toHaveProperty('managerReview');
          if (revise) expect(after).not.toHaveProperty('approvedPlan');
          else expect(after.approvedPlan).toEqual({ decision, assignedTo: child ? staff : null,
            scheduledAt: child ? explicitDate ? manual : expect.any(String) : null,
            proposedAt: null, reviewedAt: null, managerAdjusted: explicitDate,
            systemRescheduled: false, preapprovalOperationalChange: false });
        }
        expect(result.status).toBe(revise ? 'REVISION_REQUESTED' : 'COMPLETED');
        if (child) expect(result.followUpJobCardId).toEqual(expect.any(String));
        else expect(result.followUpJobCardId ?? null).toBeNull();
        if (!revise) expect(result.visitCycle).toEqual({ id: member?.visitCycle.id ?? expect.any(String),
          version: (member?.visitCycle.version ?? 0) + 1 });
        const verify = async () => {
          const rows = await children();
          expect(rows).toEqual(child ? [{ id: result.followUpJobCardId,
            scheduled_at: explicitDate ? new Date(manual) : expect.any(Date) }] : []);
          const evidence = await db.query(`SELECT s.follow_up_intent,s.end_request_reason,s.a_proposed_at,
            s.other_explanation,r.decision_kind,r.follow_up_job_card_id,r.reason,r.sale_job_card_id,
            r.proposal_preserved,r.system_rescheduled,r.manager_adjusted,r.preapproval_operational_change
            FROM job_card_meeting_submissions s JOIN job_card_meeting_submission_resolutions r ON r.submission_id=s.id
            WHERE s.id=$1`, [sent.meetingSubmissionId]);
          expect(evidence.rows).toMatchObject([{ follow_up_intent: intent, end_request_reason: intent === end ? reason : null,
            other_explanation: !outcome || outcome === 'OTHER' ? 'Clinic relocating' : null,
            a_proposed_at: null, decision_kind: revise ? null : decision,
            proposal_preserved: revise ? null : false, system_rescheduled: revise ? null : false,
            manager_adjusted: revise ? null : explicitDate, preapproval_operational_change: revise ? null : false,
            follow_up_job_card_id: result.followUpJobCardId ?? null, sale_job_card_id: sale?.id ?? null,
            ...(revise && { reason: 'Please clarify scope' }) }]);
          if (sale) {
            expect((await db.query('SELECT id FROM job_cards WHERE source_job_card_id=$1', [sale.id])).rows).toEqual([]);
            expect((await db.query('SELECT status FROM job_cards WHERE id=$1', [sale.id])).rows)
              .toEqual([{ status: revise ? 'REVISION_REQUESTED' : 'COMPLETED' }]);
          }
          if (child && !member && decision !== 'ROUTINE_CONTINUE_RESCHEDULED') {
            const days = outcome === 'INTERESTED' && intent !== end ? 14 : 7;
            const target = (await db.query(`SELECT (i.reserved_at AT TIME ZONE 'UTC')::date + $2::int AS day
              FROM job_card_lifecycle_intents i WHERE i.client_action_id=$1 AND i.job_card_id=$3`,
            [request.payload.clientActionId, days, job.id])).rows[0].day as Date;
            const expected = new Date(Date.UTC(target.getFullYear(), target.getMonth(), target.getDate(), 10, 15));
            if (expected.getUTCDay() === 0) expected.setUTCDate(expected.getUTCDate() + 1);
            expect(rows[0].scheduled_at).toEqual(expected);
          }
          const history = await ok({ actor: manager, path: path + 'meeting-submissions/' + sent.meetingSubmissionId });
          expect(history).toMatchObject({ followUpIntent: intent, endRequestReason: intent === end ? reason : null,
            resolution: {
              decisionKind: revise ? null : decision,
              proposalPreserved: revise ? null : false,
              systemRescheduled: revise ? null : false,
              managerAdjusted: revise ? null : explicitDate,
              preapprovalOperationalChange: revise ? null : false,
            } });
          if (ended) {
            const card = await new PostgresJobCardRepository(db, 'ledger').findJobCard(organizationId, job.id);
            expect((await readVisitSource(db, card!, false)).source).toBe('HISTORICAL_MEMBER');
          }
          const cycle = revise ? member?.visitCycle : result.visitCycle;
          if (cycle) expect((await db.query('SELECT state,current_id,version FROM visit_cycles WHERE id=$1',
            [cycle.id])).rows).toEqual([{ state: ended ? 'ENDED' : 'ACTIVE', version: cycle.version,
              current_id: ended ? null : revise ? job.id : result.followUpJobCardId }]);
        };
        await verify();
        replays.push(async () => {
          await verify();
          expect(await ok(request)).toEqual(result);
          await verify();
        });
        return result;
      }
      for (const typedOutcome of ['NOT_INTERESTED', 'OTHER']) {
        const { job, path, staff, details } = await startVisit('typed');
        await pinRoutineClock(job.id);
        const saved = await ok({ ...details, payload: { expectedVersion: 3, clientActionId: randomUUID(),
          meetingSummary: 'Continue visit', meetingAt: new Date(Date.now() - 60000).toISOString(),
          draft: { occurrence: 'HELD', typedOutcome, followUpIntent: 'CONFIRM_ROUTINE_PLAN',
            ...(typedOutcome === 'OTHER' && { otherExplanation: 'New office' }) } } });
        expect(saved.draftReadiness).toMatchObject({ cell: 'G7', confirmed: false, preview: { plan: { flexibleDays: 7 } } });
        const ready = await ok({ ...details, payload: { expectedVersion: saved.jobCardVersion, clientActionId: randomUUID(),
          draft: { confirmEffect: saved.draftReadiness.preview.confirmation } } });
        expect(ready.draftReadiness).toMatchObject({ ready: true, confirmed: true });
        await checkLegacySuggestion(staff, path);
        const sent = await ok({ actor: staff, path: path + submit, payload: {
          expectedVersion: ready.jobCardVersion, clientActionId: randomUUID(), note: 'Regular plan' } });
        const receipt = await ok({ actor: manager, path: path + 'approve', payload: { expectedVersion: ready.jobCardVersion + 1,
          clientActionId: randomUUID(), meetingSubmissionId: sent.meetingSubmissionId, meetingDecision: 'ROUTINE_CONTINUE' } });
        expect(receipt.followUpJobCardId).toEqual(expect.any(String));
        const history = await ok({ actor: manager, path: path + 'meeting-submissions/' + sent.meetingSubmissionId });
        expect(history).toMatchObject({ typedOutcome, legacyOutcome: typedOutcome === 'OTHER' ? null : 'NOT_INTERESTED' });
      }

      // Two valid but incompatible commands must serialize on the same active tip.
      const parent = await approvePending();
      const { job, details, path, staff } = await startVisit('follow-up-root', parent.receipt.followUpJobCardId);
      const draft = await ok({ ...details, payload: { expectedVersion: 3, clientActionId: randomUUID(),
        meetingSummary: 'End requested', draft: { occurrence: 'NOT_HELD', notHeldReason: 'CONTACT_BUSY',
          followUpIntent: end, endRequestReason: reason } } });
      const sent = await ok({ actor: staff, path: path + submit, payload: {
        expectedVersion: draft.jobCardVersion, clientActionId: randomUUID(), note: 'Review request' } });
      const choices = ['ROUTINE_END_ACCEPTED', 'ROUTINE_END_REJECTED'].map(meetingDecision => ({
        actor: manager, path: path + 'approve', payload: { meetingDecision, expectedVersion: draft.jobCardVersion + 1,
          clientActionId: randomUUID(), meetingSubmissionId: sent.meetingSubmissionId, expectedVisitCycle: parent.receipt.visitCycle },
      }));
      const results = await Promise.all(choices.map(choice => send(choice)));
      expect(results.map(r => r.status).sort()).toEqual([200, 409]);
      const winner = results.findIndex(r => r.status === 200);
      const verifyRace = async () => {
        expect(await ok(choices[winner])).toEqual(results[winner].body);
        const children = await db.query('SELECT id FROM job_cards WHERE source_job_card_id=$1', [job.id]);
        expect(children.rows).toEqual(winner === 0 ? [] : [{ id: results[winner].body.followUpJobCardId }]);
        expect((await db.query('SELECT state,version FROM visit_cycles WHERE id=$1', [parent.receipt.visitCycle.id])).rows)
          .toEqual([{ state: winner === 0 ? 'ENDED' : 'ACTIVE', version: 2 }]);
      };
      replays.push(verifyRace);
      const independent = await approvePending();
      const active = await approvePending();
      await decide(noExtra, 'REVISION', false, independent.receipt);
      await decide(end, 'ROUTINE_END_ACCEPTED', true, active.receipt);
      await decide(end, 'ROUTINE_END_ACCEPTED', false);
      await decide(end, 'ROUTINE_END_REJECTED', true);
      await decide(end, 'ROUTINE_END_REJECTED', true, (await approvePending()).receipt);
      await decide(noExtra, 'ROUTINE_CONTINUE', false);
      await decide(noExtra, 'ROUTINE_CONTINUE_RESCHEDULED', true);
      await decide(noExtra, 'ROUTINE_CONTINUE', false, undefined, 'INTERESTED');
      await decide(noExtra, 'ROUTINE_CONTINUE', true, undefined, 'OTHER');
      await decide(end, 'ROUTINE_END_REJECTED', false, undefined, 'INTERESTED');
      await decide(end, 'ROUTINE_END_ACCEPTED', false, undefined, 'NOT_INTERESTED');
      await decide(noExtra, 'REVISION', false, undefined, 'DECISION_PENDING');
      const replay = async () => {
        const before = await effects(db, true);
        for (const check of replays) await check();
        expect(await effects(db, true)).toEqual(before);
      };
      await replay();
      return replay;
    }

    async function prepareInterestPreview(
      member?: { followUpJobCardId: string; visitCycle: { id: string; version: number } }, paired = false,
    ) {
      const { job, staff, details, path } = await startVisit(member ? 'follow-up-root' : 'typed', member?.followUpJobCardId);
      if (!member) await pinRoutineClock(job.id);
      const sale = paired ? await meetingFixture(db, organizationId).prepareSale(job, 3, 'IN_PROGRESS', true) : null;
      const timing = { actor: staff, path: 'job-cards/' + job.id + timingPath };
      const stored = async () => (await db.query(`SELECT j.version, d.follow_up_intent, d.outcome,
        d.customer_confirmed_at, d.confirmed_effect_version, d.confirmed_effect_policy_version, d.confirmed_effect_signature
        FROM job_cards j JOIN job_card_meeting_details d ON d.job_card_id=j.id WHERE j.id=$1`, [job.id])).rows;
      const choose = (expectedVersion: number, confirmEffect: object) => ({ ...details, payload: {
        expectedVersion, clientActionId: randomUUID(), draft: { followUpIntent: 'CONFIRM_ROUTINE_PLAN', confirmEffect },
      } });
      async function checkBlank(expectedVersion: number, fixedAt: string | null) {
        const read = await ok(details);
        expect(read).toMatchObject({ jobCardVersion: expectedVersion, effectConfirmation: null,
          declaration: { followUpIntent: null },
          draftReadiness: { cell: 'T', fields: ['followUpIntent'], ready: false, confirmed: false,
            preview: { plan: { fixedAt, flexibleDays: fixedAt ? null : 14 }, confirmation: { version: expectedVersion } } } });
        if (member) expect(read.visitCycle).toEqual(member.visitCycle);
        expect(await stored()).toEqual([{ version: expectedVersion, follow_up_intent: null, outcome: null,
          customer_confirmed_at: fixedAt ? new Date(fixedAt) : null, confirmed_effect_version: null,
          confirmed_effect_policy_version: null, confirmed_effect_signature: null }]);
        return read.draftReadiness.preview;
      }
      async function checkConfirmed(version: number, confirmation: Confirmation) {
        const read = await ok(details);
        expect(read.jobCardVersion).toBe(version + 1);
        expect(read.declaration.followUpIntent).toBe('CONFIRM_ROUTINE_PLAN');
        expect(read.effectConfirmation).toStrictEqual({
          version, policyVersion: confirmation.policyVersion, signature: confirmation.signature,
        });
        return read;
      }
      async function blocked(expectedVersion: number, fixedAt: string | null) {
        const before = await effects(db, true);
        const preview = await checkBlank(expectedVersion, fixedAt);
        expect(await send({ ...timing, version: '?expectedVersion=' + expectedVersion }))
          .toMatchObject({ status: 409, body: { code: 'FOLLOW_UP_PROPOSAL_INVALID' } });
        expect(await effects(db, true)).toEqual(before);
        const key = randomUUID();
        expect(await send({ actor: staff, path: path + submit, payload: {
          expectedVersion, clientActionId: key, note: 'Missing intent', ...(sale && { expectedSaleVersion: sale.version }),
        } })).toMatchObject({ status: 400, body: { code: 'MEETING_NOT_READY' } });
        expect(await checkBlank(expectedVersion, fixedAt)).toEqual(preview);
        expect(await effects(db, true)).toEqual(before);
        await checkUnreserved(key);
        return { preview, key };
      }
      const saved = await ok({ ...details, payload: {
        expectedVersion: 3, clientActionId: randomUUID(), meetingSummary: 'Interested in samples',
        meetingAt: new Date(Date.now() - 60000).toISOString(),
        draft: { occurrence: 'HELD', typedOutcome: 'INTERESTED', requestedChannel: 'ON_SITE' },
      } });
      expect(saved.draft.followUpIntent).toBeNull();
      expect(saved.draftReadiness).toMatchObject({ cell: 'T', fields: ['followUpIntent'], ready: false, confirmed: false });
      const initial = await blocked(saved.jobCardVersion, null);
      expect(initial.preview).toEqual(saved.draftReadiness.preview);
      const old = initial.preview.confirmation;
      const confirmed = await ok(choose(saved.jobCardVersion, old));
      expect(confirmed.draft.followUpIntent).toBe('CONFIRM_ROUTINE_PLAN');
      await checkConfirmed(saved.jobCardVersion, old);
      expect(confirmed.draftReadiness).toMatchObject({ cell: 'G14', confirmed: true, ready: true });
      expect(await stored()).toMatchObject([{ outcome: 'POSITIVE', confirmed_effect_signature: old.signature }]);
      expect(await ok({ ...timing, version: '?expectedVersion=' + confirmed.jobCardVersion }))
        .toMatchObject({ targetDays: 14 });
      const fixedAt = member ? '2099-01-22T12:00:00.000Z' : null;
      const cleared = await ok({ ...details, payload: {
        expectedVersion: confirmed.jobCardVersion, clientActionId: randomUUID(),
        draft: { followUpIntent: null, ...(fixedAt && { customerConfirmedAt: fixedAt }) },
      } });
      expect(cleared.draft.followUpIntent).toBeNull();
      const version = cleared.jobCardVersion;
      const clearedState = await blocked(version, fixedAt);
      const fresh = clearedState.preview.confirmation;
      expect(fresh.version).toBeGreaterThan(old.version);
      // Isolate the version check on the root and the signature check on the active member.
      if (member) expect(fresh.signature).not.toBe(old.signature);
      else expect(fresh.signature).toBe(old.signature);
      return async () => {
        const before = await effects(db, true);
        const { preview: current } = await blocked(version, fixedAt);
        expect(current).toEqual(clearedState.preview);
        const stale = member ? { ...fresh, signature: old.signature } : old;
        expect(await send(choose(version, stale))).toMatchObject({ status: 400, body: {
          code: 'VALIDATION_ERROR', details: { fieldErrors: { confirmEffect: expect.any(String) } },
        } });
        expect(await checkBlank(version, fixedAt)).toEqual(clearedState.preview);
        expect(await effects(db, true)).toEqual(before);
        const result = await ok(choose(version, current.confirmation));
        expect(result.draft.followUpIntent).toBe('CONFIRM_ROUTINE_PLAN');
        expect(result.draftReadiness).toMatchObject({ cell: 'G14', ready: true, confirmed: true,
          preview: { plan: clearedState.preview.plan } });
        const confirmedRows = await stored();
        expect(confirmedRows).toEqual([{ version: version + 1, follow_up_intent: 'CONFIRM_ROUTINE_PLAN',
          outcome: 'POSITIVE', customer_confirmed_at: fixedAt ? new Date(fixedAt) : null,
          confirmed_effect_version: version, confirmed_effect_policy_version: fresh.policyVersion,
          confirmed_effect_signature: fresh.signature }]);
        const reread = await checkConfirmed(version, fresh);
        expect(reread.draftReadiness).toMatchObject({ cell: 'G14', confirmed: true, ready: true,
          preview: { plan: current.plan } });
        for (const attempt of [initial, clearedState]) await checkUnreserved(attempt.key);
        return async () => {
          expect(await stored()).toEqual(confirmedRows);
          const draft = await checkConfirmed(version, fresh);
          expect(draft.draftReadiness).toEqual(reread.draftReadiness);
          if (member) expect(draft.visitCycle).toEqual(member.visitCycle);
          return approveInterest(job.id, staff, path, draft.jobCardVersion, fresh, fixedAt, member?.visitCycle, sale);
        };
      };
    }

    async function approveInterest(id: string, staff: string, path: string, version: number, confirmation: Confirmation,
      fixedAt: string | null, cycle?: { id: string; version: number }, sale?: { id: string; version: number } | null) {
      const children = async () => (await db.query(`SELECT id, engagement_kind, assigned_to, scheduled_at, scheduled_ends_at
        FROM job_cards WHERE source_job_card_id=$1`, [id])).rows;
      const snapshots = async () => (await db.query(`SELECT s.*, to_jsonb(p) AS receipt,
          ((i.reserved_at AT TIME ZONE 'UTC')::date + 14)::timestamp AT TIME ZONE 'UTC' AS target_day
        FROM job_card_meeting_submissions s JOIN processed_actions p ON p.id=s.submit_receipt_id
        JOIN job_card_lifecycle_intents i ON i.id=s.submit_intent_id WHERE s.job_card_id=$1`, [id])).rows;
      expect(await snapshots()).toEqual([]);
      expect(await children()).toEqual([]);
      const submission = { actor: staff, path: path + submit, payload: {
        expectedVersion: version, clientActionId: randomUUID(), note: 'Confirmed sample interest',
        ...(sale && { expectedSaleVersion: sale.version }),
      } };
      async function rejectSaleVersions(request: Request, expected: number) {
        const before = await effects(db, true);
        for (const expectedSaleVersion of [undefined, expected - 1]) {
          const clientActionId = randomUUID();
          const response = await send({ ...request, payload: { ...request.payload, clientActionId, expectedSaleVersion } });
          expect(response).toMatchObject(expectedSaleVersion === undefined
            ? { status: 400, body: { code: 'VALIDATION_ERROR', details: { fieldErrors: { expectedSaleVersion: expect.any(String) } } } }
            : { status: 409, body: { code: 'VERSION_CONFLICT' } });
          await checkUnreserved(clientActionId);
          expect(await effects(db, true)).toEqual(before);
        }
      }
      async function checkPair(status: 'WAITING_APPROVAL' | 'COMPLETED') {
        if (!sale) return;
        const delta = status === 'COMPLETED' ? 2 : 1;
        expect((await db.query(`SELECT id,status,version,follow_up_proposed_at FROM job_cards
          WHERE id IN ($1,$2) ORDER BY id=$2`, [id, sale.id])).rows).toMatchObject([
          { id, version: version + delta, status },
          { id: sale.id, version: sale.version + delta, status, follow_up_proposed_at: null },
        ]);
        expect((await db.query('SELECT id FROM job_cards WHERE source_job_card_id=$1', [sale.id])).rows).toEqual([]);
      }
      if (sale) await rejectSaleVersions(submission, sale.version);
      const sent = await ok(submission);
      expect(sent.status).toBe('WAITING_APPROVAL');
      await checkPair('WAITING_APPROVAL');
      const original = await snapshots();
      expect(original).toMatchObject([{ id: sent.meetingSubmissionId, typed_outcome: 'INTERESTED',
        legacy_outcome: 'POSITIVE', follow_up_intent: 'CONFIRM_ROUTINE_PLAN',
        confirmed_effect_version: confirmation.version, confirmed_effect_policy_version: confirmation.policyVersion,
        confirmed_effect_signature: confirmation.signature, customer_confirmed_at: fixedAt ? new Date(fixedAt) : null,
        receipt: { status: 'completed', client_action_id: submission.payload.clientActionId } }]);
      const submitEvidence = () => sale && transactionEvidence(id, sale.id, submission.payload.clientActionId,
        original[0].submit_intent_id, original[0].sale_submit_intent_id, original[0].submit_receipt_id);
      const submitted = await submitEvidence();
      if (sale) {
        expect(sent).toMatchObject({ linkedSaleJobCardId: sale.id, meetingSaleId: sale.id });
        expect(original[0].sale_job_card_id).toBe(sale.id);
      }
      // The fixture uses UTC and a 10:15 source clock. Sunday rolls forward to Monday.
      const start = new Date(original[0].target_day);
      if (start.getUTCDay() === 0) start.setUTCDate(start.getUTCDate() + 1);
      start.setUTCHours(10, 15, 0, 0);
      const expected = fixedAt ? new Date(fixedAt) : start;
      const end = new Date(expected.getTime() + 3_600_000);
      expect(original[0].a_proposed_at).toEqual(expected);
      expect(await children()).toEqual([]);
      const approval = { actor: manager, path: path + 'approve', payload: {
        expectedVersion: version + 1, clientActionId: randomUUID(), meetingSubmissionId: sent.meetingSubmissionId,
        meetingDecision: 'ROUTINE_CONTINUE', ...(cycle && { expectedVisitCycle: cycle }),
        ...(sale && { expectedSaleVersion: sale.version + 1 }),
      } };
      if (sale) await rejectSaleVersions(approval, sale.version + 1);
      const receipt = await ok(approval);
      expect(receipt.visitCycle).toEqual({ id: cycle?.id ?? expect.any(String), version: (cycle?.version ?? 0) + 1 });
      const decisions = async () => (await db.query(`SELECT r.*, to_jsonb(p) AS receipt, v.cycle_id, v.current_id
        FROM job_card_meeting_submission_resolutions r
        JOIN processed_actions p ON p.id=r.resolution_receipt_id
        JOIN visit_cycle_evidence v ON v.job_card_id=r.follow_up_job_card_id WHERE r.submission_id=$1`,
      [sent.meetingSubmissionId])).rows;
      const resolved = await decisions();
      expect(resolved).toMatchObject([{ id: receipt.meetingResolutionId,
        receipt: { status: 'completed', client_action_id: approval.payload.clientActionId },
        b_proposed_at: expected, c_scheduled_at: expected, c_scheduled_ends_at: end, system_rescheduled: false,
        follow_up_job_card_id: receipt.followUpJobCardId, cycle_id: receipt.visitCycle.id, current_id: receipt.followUpJobCardId }]);
      const approvalEvidence = () => sale && transactionEvidence(id, sale.id, approval.payload.clientActionId,
        resolved[0].resolution_intent_id, resolved[0].sale_resolution_intent_id, resolved[0].resolution_receipt_id);
      const approved = await approvalEvidence();
      if (sale) {
        expect(receipt.linkedSaleJobCardId).toBe(sale.id);
        expect(resolved[0].sale_job_card_id).toBe(sale.id);
      }
      async function verify() {
        await checkPair('COMPLETED');
        if (sale) {
          expect(await submitEvidence()).toEqual(submitted);
          expect(await approvalEvidence()).toEqual(approved);
        }
        expect(await snapshots()).toEqual(original);
        expect(await decisions()).toEqual(resolved);
        expect(await children()).toEqual([{ id: receipt.followUpJobCardId, engagement_kind: 'FOLLOW_UP',
          assigned_to: staff, scheduled_at: expected, scheduled_ends_at: end }]);
      }
      async function replay() {
        await verify();
        const before = await effects(db, true);
        expect(await ok(submission)).toMatchObject({ status: 'COMPLETED', meetingSubmissionId: sent.meetingSubmissionId,
          ...(sale && { linkedSaleJobCardId: sale.id, meetingSaleId: sale.id }) });
        await verify();
        expect(await ok(approval)).toEqual(receipt);
        await verify();
        expect(await effects(db, true)).toEqual(before);
      }
      await replay();
      return replay;
    }

    async function transactionEvidence(visitId: string, saleId: string, key: string,
      visitIntent: string, saleIntent: string, receiptId: string) {
      const intents = (await db.query(`SELECT * FROM job_card_lifecycle_intents
        WHERE client_action_id=$1 ORDER BY job_card_id=$2`, [key, saleId])).rows;
      expect(intents).toMatchObject([
        { id: visitIntent, job_card_id: visitId, state: 'COMPLETED' },
        { id: saleIntent, job_card_id: saleId, state: 'COMPLETED' },
      ]);
      const receipts = (await db.query('SELECT * FROM processed_actions WHERE client_action_id=$1', [key])).rows;
      expect(receipts).toMatchObject([{ id: receiptId, status: 'completed' }]);
      return { intents, receipts };
    }

    async function approvePendingPair(timezone: 'Europe/Istanbul' | 'Europe/Berlin') {
      const { job, staff, details, path } = await startVisit('typed');
      const istanbul = timezone === 'Europe/Istanbul';
      // Istanbul has crossed midnight. Berlin changes from CET to CEST during G7.
      const at = istanbul ? '2099-01-05T22:07:00.000Z' : '2099-03-23T10:07:00.000Z';
      const slot = istanbul ? '2099-01-13T07:15:00.000Z' : '2099-03-30T06:15:00.000Z';
      await db.query('UPDATE organizations SET timezone=$2 WHERE id=$1', [organizationId, timezone]);
      // 07:15 UTC is inside both local working windows but before the UTC opening time.
      await db.query(`UPDATE job_cards SET scheduled_at='2026-01-05 07:15Z',
        scheduled_ends_at='2026-01-05 08:15Z' WHERE id=$1`, [job.id]);
      const saved = await ok({ ...details, payload: {
        expectedVersion: 3, clientActionId: randomUUID(), meetingSummary: 'Pending with sale',
        meetingAt: new Date(Date.now() - 60000).toISOString(),
        draft: { occurrence: 'HELD', typedOutcome: 'DECISION_PENDING',
          requestedChannel: 'ON_SITE', followUpIntent: 'REQUEST_FOLLOW_UP' },
      } });
      const read = await ok(details);
      expect(read.draftReadiness).toMatchObject({ cell: 'G7', confirmed: false, ready: false,
        preview: { plan: { timezone, flexibleDays: 7 } } });
      const prior = await effects(db, true);
      expect(await ok({ actor: staff, path: 'job-cards/' + job.id + timingPath, previewAt: new Date(at),
        version: '?expectedVersion=' + saved.jobCardVersion })).toMatchObject({
        targetDays: 7, timezone, evaluatedAt: at, scheduledAt: slot,
      });
      expect(await effects(db, true)).toEqual(prior);
      const confirmed = await ok({ ...details, payload: { expectedVersion: saved.jobCardVersion,
        clientActionId: randomUUID(), draft: { confirmEffect: read.draftReadiness.preview.confirmation } } });
      const version = confirmed.jobCardVersion;
      const sale = await meetingFixture(db, organizationId).prepareSale(job, version, 'IN_PROGRESS');
      const submission = { actor: staff, path: path + submit, payload: { clientActionId: randomUUID(),
        expectedVersion: version, expectedSaleVersion: sale.version, note: 'Pending with sale' } };
      const before = await effects(db, true);
      expect(await send({ ...submission, version: '?meetingContractVersion=1',
        payload: { ...submission.payload, clientActionId: randomUUID() } }))
        .toMatchObject({ status: 409, body: { code: 'MEETING_CONTRACT_UPGRADE_REQUIRED' } });
      expect(await effects(db, true)).toEqual(before);
      const sent = await ok(submission);
      expect(sent).toMatchObject({ linkedSaleJobCardId: sale.id, meetingSaleId: sale.id });
      const cards = async () => (await db.query(`SELECT id,status,version,follow_up_proposed_at
        FROM job_cards WHERE id IN ($1,$2) ORDER BY id=$2`, [job.id, sale.id])).rows;
      // PostgreSQL independently computes the organization-local target from the actual
      // 049 instant and the winter source clock. Only Sunday can move this working hour.
      const { rows: snapshots } = await db.query(`WITH target AS (
          SELECT s.*, (i.reserved_at AT TIME ZONE $2)::date + 7 AS day
          FROM job_card_meeting_submissions s JOIN job_card_lifecycle_intents i ON i.id=s.submit_intent_id
          WHERE s.job_card_id=$1)
        SELECT id, sale_job_card_id, submit_intent_id, sale_submit_intent_id, submit_receipt_id, a_proposed_at,
          (day + (extract(isodow FROM day)=7)::int + $3::time) AT TIME ZONE $2 AS expected
        FROM target`, [job.id, timezone, istanbul ? '10:15' : '08:15']);
      expect(snapshots).toMatchObject([{ id: sent.meetingSubmissionId, sale_job_card_id: sale.id }]);
      const [snapshot] = snapshots;
      const submitted = await transactionEvidence(job.id, sale.id, submission.payload.clientActionId, snapshot.submit_intent_id,
        snapshot.sale_submit_intent_id, snapshot.submit_receipt_id);
      expect(snapshot.a_proposed_at).toEqual(snapshot.expected);
      expect(await cards()).toMatchObject([
        { id: job.id, version: version + 1, status: 'WAITING_APPROVAL', follow_up_proposed_at: snapshot.expected },
        { id: sale.id, version: sale.version + 1, status: 'WAITING_APPROVAL', follow_up_proposed_at: null },
      ]);
      const children = async () => (await db.query('SELECT id FROM job_cards WHERE source_job_card_id=$1', [job.id])).rows;
      expect(await children()).toEqual([]);
      const approval = { actor: manager, path: path + 'approve', payload: {
        expectedVersion: version + 1, clientActionId: randomUUID(), meetingDecision: 'ROUTINE_CONTINUE',
        meetingSubmissionId: sent.meetingSubmissionId, expectedSaleVersion: sale.version + 1,
      } };
      const receipt = await ok(approval);
      expect(receipt).toMatchObject({ linkedSaleJobCardId: sale.id, visitCycle: { id: expect.any(String), version: 1 } });
      expect(await cards()).toMatchObject([
        { id: job.id, version: version + 2, status: 'COMPLETED' },
        { id: sale.id, version: sale.version + 2, status: 'COMPLETED' },
      ]);
      const expectedStart = snapshot.expected;
      const expectedEnd = new Date(expectedStart.getTime() + 60 * 60_000);
      async function evidence() {
        const { rows } = await db.query(`SELECT s.id, s.sale_job_card_id, s.a_proposed_at,
          s.submit_intent_id, s.sale_submit_intent_id, s.submit_receipt_id,
          r.id AS resolution_id, r.follow_up_job_card_id, r.sale_job_card_id AS approved_sale,
          r.resolution_intent_id, r.sale_resolution_intent_id, r.resolution_receipt_id,
          r.b_proposed_at, r.c_scheduled_at, r.c_scheduled_ends_at, r.system_rescheduled,
          child.scheduled_at AS child_start, child.scheduled_ends_at AS child_end,
          rev.source AS initial_source, rev.scheduled_at AS initial_start, rev.scheduled_ends_at AS initial_end
          FROM job_card_meeting_submissions s
          JOIN job_card_meeting_submission_resolutions r ON r.submission_id=s.id
          JOIN job_cards child ON child.organization_id=r.organization_id
            AND child.id=r.follow_up_job_card_id AND child.source_job_card_id=s.job_card_id
          JOIN job_card_schedule_revisions rev ON rev.organization_id=child.organization_id
            AND rev.job_card_id=child.id AND rev.revision_no=1
          WHERE s.job_card_id=$1`, [job.id]);
        expect(rows).toMatchObject([{
          a_proposed_at: expectedStart, b_proposed_at: expectedStart, system_rescheduled: false,
          c_scheduled_at: expectedStart, c_scheduled_ends_at: expectedEnd,
          child_start: expectedStart, child_end: expectedEnd,
          initial_source: 'FOLLOW_UP_CREATE', initial_start: expectedStart, initial_end: expectedEnd,
        }]);
        return rows;
      }
      const original = await evidence();
      expect(original).toMatchObject([{ id: sent.meetingSubmissionId, sale_job_card_id: sale.id,
        resolution_id: receipt.meetingResolutionId, approved_sale: sale.id, follow_up_job_card_id: receipt.followUpJobCardId }]);
      const approved = await transactionEvidence(job.id, sale.id, approval.payload.clientActionId, original[0].resolution_intent_id,
        original[0].sale_resolution_intent_id, original[0].resolution_receipt_id);
      async function verify() {
        expect(await evidence()).toEqual(original);
        expect(await children()).toEqual([{ id: receipt.followUpJobCardId }]);
        expect(await transactionEvidence(job.id, sale.id, submission.payload.clientActionId, snapshot.submit_intent_id,
          snapshot.sale_submit_intent_id, snapshot.submit_receipt_id)).toEqual(submitted);
        expect(await transactionEvidence(job.id, sale.id, approval.payload.clientActionId, original[0].resolution_intent_id,
          original[0].sale_resolution_intent_id, original[0].resolution_receipt_id)).toEqual(approved);
      }
      await verify();
      return { id: job.id, receipt, async verifyReplays() {
        const baseline = await effects(db, true);
        await verify();
        expect(await ok(submission)).toMatchObject({ meetingSubmissionId: sent.meetingSubmissionId,
          meetingSaleId: sale.id, linkedSaleJobCardId: sale.id });
        await verify();
        expect(await effects(db, true)).toEqual(baseline);
        // The current card view uses the restored organization setting. Compare the stored receipt separately.
        expect(await ok(approval)).toEqual({ ...receipt, organizationTimezone: 'UTC' });
        await verify();
        expect(await effects(db, true)).toEqual(baseline);
      } };
    }

    async function prepareManualEventApproval() {
      const visit = await prepare('approve', 'approve', false, 'typed', undefined, 'adjusted', 14);
      const staff = visit.details.actor;
      const start = new Date('2099-01-15T12:00:00.000Z');
      const end = new Date('2099-01-15T13:00:00.000Z');
      expect(visit.preference!.selectedAt).toBe(start.toISOString());
      // Only this manual event is added after SUBMIT. No other job can block this staff member.
      expect((await db.query('SELECT id FROM job_cards WHERE assigned_to=$1', [staff])).rows)
        .toEqual([{ id: visit.id }]);
      const { rows: [event] } = await db.query(`INSERT INTO calendar_events
        (organization_id,assigned_user_id,title,starts_at,ends_at,timezone,created_by,updated_by)
        VALUES ($1,$2,'Manual appointment',$3,$4,'UTC',$5,$5) RETURNING *`,
      [organizationId, staff, start, end, manager]);
      expect(event.status).toBe('ACTIVE');
      const events = async () => (await db.query('SELECT * FROM calendar_events WHERE assigned_user_id=$1', [staff])).rows;
      const lifecycleTrace: LifecycleTrace = { finalizers: [], work: [] };
      const blocked = { ...visit.first, calendarEnabled: true, lifecycleTrace };
      const allowed = { ...visit.second, calendarEnabled: false, lifecycleTrace };
      const intents = approvalIntentReader(blocked, allowed);
      const conflict = { status: 409, body: { code: 'CALENDAR_CONFLICT' } };
      expect(await intents()).toEqual([]);
      const before = await effects(db, true);
      expect(await send(blocked)).toMatchObject(conflict);
      const rejected = await intents();
      expect(rejected).toMatchObject([{
        job_card_id: visit.id, user_id: manager, command: 'APPROVE', client_action_id: blocked.payload!.clientActionId,
        state: 'FAILED', failure_code: 'CALENDAR_CONFLICT', failed_at: expect.any(Date), completed_at: null, receipts: 0,
      }]);
      async function verifyRejection() {
        expect(lifecycleTrace).toEqual({ finalizers: [rejected[0].id], work: [rejected[0].id] });
        expect(await intents()).toEqual(rejected);
        expect(await effects(db, true)).toEqual(before);
        expect(await events()).toEqual([event]);
        expect((await db.query('SELECT id FROM job_cards WHERE source_job_card_id=$1', [visit.id])).rows).toEqual([]);
      }
      await verifyRejection();
      // A fresh approval would now succeed. The failed key must still return its original conflict.
      expect(await send({ ...blocked, calendarEnabled: false })).toMatchObject(conflict);
      await verifyRejection();

      // Use a fresh key because the rejected reservation is terminal. Keep the event and clock fixed.
      const approved = await ok(allowed);
      expect(approved.meetingSubmissionId).toBe(visit.sent.meetingSubmissionId);
      const terminal = await intents();
      expect(terminal).toEqual([rejected[0], expect.objectContaining({
        job_card_id: visit.id, user_id: manager, command: 'APPROVE', client_action_id: allowed.payload!.clientActionId,
        state: 'COMPLETED', failure_code: null, completed_at: expect.any(Date), failed_at: null, receipts: 1,
      })]);
      // Only the two original requests may enter finalization and invoke business work.
      const executed = [rejected[0].id, terminal[1].id];
      async function verifyState() {
        expect(lifecycleTrace).toEqual({ finalizers: executed, work: executed });
        expect(await intents()).toEqual(terminal);
        expect(await events()).toEqual([event]);
        expect((await db.query(`SELECT id, assigned_to, scheduled_at, scheduled_ends_at FROM job_cards
          WHERE source_job_card_id=$1`, [visit.id])).rows).toEqual([{
          id: approved.followUpJobCardId, assigned_to: staff, scheduled_at: start, scheduled_ends_at: end,
        }]);
      }
      await verifyState();
      return { rootId: visit.id, childId: approved.followUpJobCardId, async verifyReplays() {
        const baseline = await effects(db, true);
        await verifyState();
        for (const calendarEnabled of [true, false]) {
          expect(await ok({ ...allowed, calendarEnabled })).toEqual(approved);
          await verifyState();
          expect(await effects(db, true)).toEqual(baseline);
          expect(await send({ ...blocked, calendarEnabled })).toMatchObject(conflict);
          await verifyState();
          expect(await effects(db, true)).toEqual(baseline);
        }
      } };
    }

    async function checkEarlyStart(calendarEnabled: boolean) {
      const staff = await user('STAFF');
      const startsAt = '2099-01-12T10:00:00.000Z';
      const endsAt = '2099-01-12T11:00:00.000Z';
      const { rows: [source] } = await db.query(`INSERT INTO job_cards
        (organization_id,type,title,customer_id,assigned_to,created_by,engagement_kind,
         status,accepted_at,accepted_by,scheduled_at,scheduled_ends_at,version)
        VALUES ($1,'SALES_MEETING','Early visit',$2,$3,$4,'CUSTOMER_VISIT',
          'ACCEPTED',now(),$3,$5,$6,2) RETURNING id`,
      [organizationId, customer, staff, manager, startsAt, endsAt]);
      const id = source.id;
      await db.query(`INSERT INTO job_card_schedule_revisions
        (organization_id,job_card_id,revision_no,scheduled_at,scheduled_ends_at,organization_timezone,source,created_by)
        VALUES ($1,$2,1,$3,$4,'UTC','CREATE',$5)`, [organizationId, id, startsAt, endsAt, manager]);
      await db.query(`INSERT INTO job_card_activity_logs
        (organization_id,job_card_id,actor_id,event_type,metadata,client_action_id)
        VALUES ($1,$2,$3,'JOB_CREATED',$4,$5)`, [organizationId, id, manager,
        visitOrigin('ROUTINE_START', customer, 'CUSTOMER_VISIT'), randomUUID()]);
      await db.query('INSERT INTO job_card_meeting_details(organization_id,job_card_id) VALUES ($1,$2)',
        [organizationId, id]);
      const base = 'job-cards/' + id;
      const command = (actor: string, action: string, expectedVersion: number) => ({
        actor, path: base + '/' + action, calendarEnabled, version: '',
        payload: { clientActionId: randomUUID(), expectedVersion },
      });
      expect(await send(command(staff, 'start', 2)))
        .toMatchObject({ status: 409, body: { code: 'INVALID_TRANSITION' } });
      expect(await ok(command(manager, 'early-start-authorization', 2)))
        .toMatchObject({ jobCardId: id, authorizationId: expect.any(String) });
      expect(await ok(command(staff, 'start', 3))).toMatchObject({ status: 'IN_PROGRESS', version: 4 });
      const draft = await ok({ actor: staff, path: base + '/meeting-details', calendarEnabled, payload: {
        clientActionId: randomUUID(), expectedVersion: 4, meetingSummary: 'Early visit', meetingAt: null,
        draft: { occurrence: 'NOT_HELD', notHeldReason: 'CONTACT_BUSY', followUpIntent: 'CONFIRM_ROUTINE_PLAN' },
      } });
      expect(draft.jobCardVersion).toBe(5);
      const route = { actor: staff, path: base + timingPath, calendarEnabled };
      const before = await effects(db, true);
      const suggestion = await ok({ ...route, version: '?expectedVersion=5' });
      expect(suggestion).toMatchObject({ jobCardVersion: 5, targetDays: 7, lastPreference: null,
        evaluatedAt: previewNow.toISOString(), scheduledAt: endsAt, scheduledEndsAt: '2099-01-12T12:00:00.000Z' });
      expect(await effects(db, true)).toEqual(before);
      const select = (selectedAt: string, reason?: string) => ({ ...route, version: '', payload: {
        clientActionId: randomUUID(), expectedVersion: 5, contextId: suggestion.contextId,
        selectedAt, ...(reason ? { reason } : {}),
      } });
      expect(await send(select('2099-01-12T10:30:00Z', 'CUSTOMER_REQUEST')))
        .toMatchObject({ status: 409, body: { code: 'CALENDAR_CONFLICT' } });
      expect(await effects(db, true)).toEqual(before);
      const accepted = await ok(select(suggestion.scheduledAt));
      expect(accepted).toMatchObject({ jobCardVersion: 6, preference: { selectedAt: endsAt, reason: null,
        suggestion: { contextId: suggestion.contextId, scheduledAt: endsAt } } });
      expect((await db.query(`SELECT status,version,scheduled_at,scheduled_ends_at FROM job_cards WHERE id=$1`,
        [id])).rows).toEqual([{ status: 'IN_PROGRESS', version: 6,
        scheduled_at: new Date(startsAt), scheduled_ends_at: new Date(endsAt) }]);
      expect((await ok({ ...route, version: '?expectedVersion=6' })).lastPreference).toEqual(accepted.preference);

      // Confirmation alone may advance the card version. Changing an effect
      // input requires a new choice, even when the G7 target stays identical.
      const details = { actor: staff, path: base + '/meeting-details', calendarEnabled };
      if (calendarEnabled) await ok({ ...details, payload: { clientActionId: randomUUID(), expectedVersion: 6,
        draft: { notHeldReason: 'CONTACT_NOT_AVAILABLE' } } });
      const currentDraft = await ok(details);
      const confirmed = await ok({ ...details, payload: {
        clientActionId: randomUUID(), expectedVersion: currentDraft.jobCardVersion,
        draft: { confirmEffect: currentDraft.draftReadiness.preview.confirmation },
      } });
      if (!calendarEnabled) {
        // A competing job takes the exact selected slot between save and submit.
        await db.query(`INSERT INTO job_cards
          (organization_id,type,title,customer_id,assigned_to,created_by,engagement_kind,scheduled_at,scheduled_ends_at)
          VALUES ($1,'SALES_MEETING','Late blocker',$2,$3,$4,'FOLLOW_UP',$5,$6)`,
        [organizationId, customer, staff, manager, endsAt, suggestion.scheduledEndsAt]);
      }
      const beforeRejected = await effects(db, true);
      expect(await send({ actor: staff, path: base + '/' + submit, calendarEnabled, payload: {
        clientActionId: randomUUID(), expectedVersion: confirmed.jobCardVersion, note: 'Blocked submission',
      } })).toMatchObject({ status: 409, body: {
        code: calendarEnabled ? 'VERSION_CONFLICT' : 'CALENDAR_CONFLICT',
      } });
      expect(await effects(db, true)).toEqual(beforeRejected);
    }

    // Repeatable legacy scheduling checks on the restored runtime.
    const mover = await user('STAFF');
    const day = (days: number) => new Date(Date.now() + days * 86400000).toISOString();
    const { rows: [target, busy] } = await db.query(`INSERT INTO job_cards
      (organization_id,type,title,customer_id,assigned_to,created_by,engagement_kind,scheduled_at,scheduled_ends_at)
      SELECT $1,'SALES_MEETING','Legacy move',$2,$3,$4,'FOLLOW_UP',t,t+interval '1 hour'
      FROM (VALUES ($5::timestamptz),($6::timestamptz)) slots(t) RETURNING id,scheduled_at`,
    [organizationId, customer, mover, manager, day(20), day(10)]);
    await db.query(`INSERT INTO job_card_assignment_offers
      (organization_id,job_card_id,assignee_user_id,opened_at,opened_reason,opened_by,acceptance_due_at,state)
      VALUES ($1,$2,$3,now(),'CREATE',$4,now()+interval '19 days','OPEN')`,
    [organizationId, target.id, mover, manager]);
    const reschedule = { actor: mover, path: `job-cards/${target.id}/bring-forward`, version: '',
      payload: { ...move.payload, clientActionId: randomUUID(), expectedVersion: 1,
        expectedVisitCycle: null, scheduledAt: day(15) } };
    const conflict = { ...reschedule, payload: { ...reschedule.payload, scheduledAt: busy.scheduled_at.toISOString() } };
    expect(await send(conflict)).toMatchObject({ status: 409, body: { code: 'CUSTOMER_VISIT_DUPLICATE' } });
    // Keep the slot occupied while separating the customer duplicate guard.
    await db.query(`WITH other AS (INSERT INTO customers(organization_id,name,customer_type,status)
      VALUES ($1,'Other clinic','clinic','active') RETURNING id)
      UPDATE job_cards SET customer_id=other.id FROM other WHERE job_cards.id=$2`, [organizationId, busy.id]);
    const unchanged = await effects(db, true);
    expect(await send(conflict))
      .toMatchObject({ status: 409, body: { code: 'CALENDAR_CONFLICT' } });
    expect(await effects(db, true)).toEqual(unchanged);
    const competing = [reschedule, { ...reschedule, payload: {
      ...reschedule.payload, scheduledAt: day(14), clientActionId: randomUUID() } }];
    // Both transactions must reach the same version before either locks the assignee.
    const contenders = new Set<number>();
    const answers = await Promise.all(competing.map(input => send(input, async (sql, client) => {
      if (!sql.startsWith('INSERT INTO processed_actions')) return;
      contenders.add((await client.query('SELECT pg_backend_pid() AS pid')).rows[0].pid);
      await waitFor(async () => contenders.size === 2, 5000, 'concurrent bring-forward claims');
    })));
    expect(contenders.size).toBe(2);
    expect(answers.map(result => result.status).sort(), JSON.stringify(answers)).toEqual([200, 409]);
    const winnerIndex = answers.findIndex(result => result.status === 200);
    expect(answers[1 - winnerIndex]).toMatchObject({ status: 409, body: { code: 'VERSION_CONFLICT' } });
    expect((await db.query(`SELECT client_action_id FROM processed_actions
      WHERE client_action_id IN ($1,$2)`, competing.map(c => c.payload.clientActionId))).rows)
      .toEqual([{ client_action_id: competing[winnerIndex].payload.clientActionId }]);
    const receipt = answers[winnerIndex].body;
    expect(receipt).toMatchObject({ jobCardId: target.id, jobCardVersion: 2, visitCycle: null,
      previousScheduledAt: target.scheduled_at.toISOString(), scheduledAt: competing[winnerIndex].payload.scheduledAt });
    expect((await db.query(`SELECT state,close_reason FROM job_card_assignment_offers
      WHERE job_card_id=$1 ORDER BY opened_at`, [target.id])).rows).toEqual([
      { state: 'WITHDRAWN', close_reason: 'RESCHEDULED' }, { state: 'OPEN', close_reason: null },
    ]);
    expect((await db.query(`SELECT status,version,scheduled_at FROM job_cards WHERE id=$1`, [target.id])).rows)
      .toEqual([{ status: 'NEW', version: 2, scheduled_at: new Date(receipt.scheduledAt) }]);
    expect((await db.query('SELECT scheduled_at FROM job_card_schedule_revisions WHERE job_card_id=$1',
      [target.id])).rows).toEqual([{ scheduled_at: new Date(receipt.scheduledAt) }]);
    const afterRace = await effects(db, true);
    expect(await send(competing[1 - winnerIndex])).toMatchObject({ status: 409, body: { code: 'VERSION_CONFLICT' } });
    expect(await ok(competing[winnerIndex])).toEqual(receipt);
    expect(await effects(db, true)).toEqual(afterRace);

    const worker = new PostgresCalendarReminderWorkerRepository(db);
    let providerPid = 0;
    const pushes = new PostgresWebPushRepository(instrument(db, 'READ COMMITTED', async (sql, client) => {
      if (sql === 'BEGIN') providerPid = (await client.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
    }));
    async function subscribe() {
      await db.query(`WITH s AS (
        INSERT INTO sessions(user_id,token_hash,expires_at)
        VALUES ($2,md5(random()::text)||md5(random()::text),now()+interval '1 day') RETURNING id)
        INSERT INTO web_push_subscriptions
          (organization_id,recipient_user_id,session_id,endpoint,endpoint_hash,p256dh,auth,vapid_public_key_fingerprint)
        SELECT $1,$2,s.id,'https://example.invalid/push',md5(random()::text)||md5(random()::text),
          'test-key','test-auth',repeat('a',64) FROM s`, [organizationId, mover]);
    }
    async function projectPush() {
      // Make just this source due without advancing the provider's 24-hour expiry clock.
      await db.query(`UPDATE calendar_reminders SET remind_at=now(),next_attempt_at=now()
        WHERE job_card_id=$1 AND state='PENDING'`, [target.id]);
      const at = new Date(Date.now() + 1000);
      const claim = (await worker.claimDue(at, randomUUID(), new Date(+at + 60000), 100))
        .find(item => item.jobCardId === target.id)!;
      expect(await worker.project(claim, at, true)).not.toBeNull();
      const [push] = await pushes.claimDueDeliveries({ limit: 1, at });
      expect(push.notification).toMatchObject({ kind: 'calendar.reminder', entityId: target.id });
      return { push, at };
    }
    // Provider wins. The competing move must wait until delivery is recorded.
    await subscribe();
    const firstPush = await projectPush();
    let pendingMove!: ReturnType<typeof send>;
    await pushes.withDeliveryLifecycleLock(firstPush.push, firstPush.at, async guard => {
      expect(guard.eligible).toBe(true);
      let writerPid = 0;
      pendingMove = send({ ...reschedule, actor: manager, payload: { ...reschedule.payload, expectedVersion: 2,
        clientActionId: randomUUID(), scheduledAt: day(12) } }, async (sql, client) => {
        if (sql.startsWith('INSERT INTO processed_actions')) {
          writerPid = (await client.query('SELECT pg_backend_pid() AS pid')).rows[0].pid;
        }
      });
      await waitFor(async () => writerPid !== 0 && (await db.query(
        'SELECT $1 = ANY(pg_blocking_pids($2)) AS blocked', [providerPid, writerPid])).rows[0].blocked,
        5000, 'move blocked by protected delivery');
      expect(await guard.recordDelivered({ deliveryId: firstPush.push.deliveryId,
        leaseToken: firstPush.push.leaseToken, subscriptionId: firstPush.push.subscription.id, at: firstPush.at })).toBe(true);
    });
    expect(await pendingMove).toMatchObject({ status: 200, body: { jobCardId: target.id, jobCardVersion: 3 } });
    await subscribe();
    const secondPush = await projectPush();
    await db.query(`UPDATE job_cards SET status='ACCEPTED',accepted_by=assigned_to,accepted_at=now(),
      version=version+1 WHERE id=$1`, [target.id]);
    await db.query(`UPDATE job_card_assignment_offers SET state='ACCEPTED',closed_at=now(),closed_by=assignee_user_id
      WHERE job_card_id=$1 AND state='OPEN'`, [target.id]);
    const finalMove = { ...reschedule, payload: { ...reschedule.payload, expectedVersion: 4,
      clientActionId: randomUUID(), scheduledAt: day(11) } };
    const beforeFailure = await effects(db, true);
    let cancelledInsideTransaction = false;
    const rolledBack = await send(finalMove, async (sql, client) => {
      if (!sql.startsWith('UPDATE processed_actions')) return;
      const rows = await client.query(`SELECT state FROM web_push_deliveries WHERE notification_id=$1`,
        [secondPush.push.notification.id]);
      cancelledInsideTransaction = rows.rowCount === 2 && rows.rows.every(row => row.state === 'ABANDONED');
      throw new AppError('VERSION_CONFLICT', 409, 'Injected failure after push cancellation');
    });
    expect(rolledBack.status).toBe(409);
    expect(cancelledInsideTransaction).toBe(true);
    expect(await effects(db, true)).toEqual(beforeFailure);

    // Move wins. The final eligibility check must observe the revoked lease,
    // including when the worker already claimed the push before the move.
    let delivery!: Promise<boolean>;
    const result = await send(finalMove, async (sql, client) => {
      if (!sql.startsWith('UPDATE processed_actions')) return;
      providerPid = 0;
      delivery = pushes.withDeliveryLifecycleLock(secondPush.push, secondPush.at, async guard => guard.eligible);
      await waitFor(async () => providerPid !== 0 && (await client.query(
        'SELECT pg_backend_pid() = ANY(pg_blocking_pids($1)) AS blocked', [providerPid])).rows[0].blocked,
        5000, 'delivery blocked by move');
    });
    expect(result.status, JSON.stringify(result.body)).toBe(200);
    expect(await delivery).toBe(false);
    expect((await db.query(`SELECT state, last_error_code, lease_token FROM web_push_deliveries
      WHERE notification_id IN ($1,$2) ORDER BY state`,
    [firstPush.push.notification.id, secondPush.push.notification.id])).rows).toEqual([
      ...Array(2).fill({ state: 'ABANDONED', last_error_code: 'SCHEDULE_CHANGED', lease_token: null }),
      { state: 'DELIVERED', last_error_code: null, lease_token: null },
    ]);
    const accepted = result.body;
    expect(accepted).toMatchObject({ jobCardId: target.id, jobCardVersion: 5, visitCycle: null });
    expect((await db.query('SELECT status,started_at,accepted_by FROM job_cards WHERE id=$1', [target.id])).rows)
      .toEqual([{ status: 'ACCEPTED', started_at: null, accepted_by: mover }]);
    const beforeReplay = await effects(db, true);
    expect(await ok(competing[winnerIndex])).toEqual(receipt);
    expect(await effects(db, true)).toEqual(beforeReplay);
    expect((await db.query('SELECT version,scheduled_at FROM job_cards WHERE id=$1', [target.id])).rows)
      .toEqual([{ version: 5, scheduled_at: new Date(accepted.scheduledAt) }]);

    // An open accepted card is genuinely late by the superseded deadline.
    // Only the current revision may own the incident, even on repeated scans.
    const liveScanner = new PostgresOverdueBreachScannerRepository(new PostgresJobCardRepository(db, 'ledger'));
    const scan = (scanTime: Date) => liveScanner.scanCandidate({ delayType: 'LATE_START',
      candidate: { organizationId, jobCardId: target.id }, scanTime });
    expect(await scan(new Date(Date.parse(accepted.scheduledEndsAt) - 1))).toEqual({ kind: 'skipped-not-breached' });
    expect(await scan(new Date(accepted.previousScheduledEndsAt))).toEqual({ kind: 'inserted' });
    await scan(new Date(receipt.scheduledEndsAt));
    expect((await db.query(`SELECT schedule_revision_no, deadline_at FROM job_card_overdue_incidents
      WHERE job_card_id=$1 AND delay_type='LATE_START'`, [target.id])).rows)
      .toEqual([{ schedule_revision_no: 3, deadline_at: new Date(accepted.scheduledEndsAt) }]);
    expect(await chain()).toEqual(allChains);
    await checkSlots({ ...timing, version: '?expectedVersion=' + priorChoice.jobCardVersion }, 7, '2099-01-12');

    const interested = {
      occurrence: 'HELD', typedOutcome: 'INTERESTED', notHeldReason: null,
      requestedChannel: 'ON_SITE', followUpIntent: 'CONFIRM_ROUTINE_PLAN',
    };
    const held = await change(priorChoice.jobCardVersion, interested);
    const request = { ...timing, version: '?expectedVersion=' + held.jobCardVersion };
    const unchangedTiming = await effects(db, true);
    expect((await send({ ...request, actor: manager })).status).toBe(403);
    expect((await send({ ...request, actor: mover })).status).toBe(404);
    for (const version of ['', '?expectedVersion=0', request.version + '&assignedTo=' + mover]) {
      expect((await send({ ...timing, version })).status).toBe(400);
    }
    expect(await effects(db, true)).toEqual(unchangedTiming);
    const refreshedTime = await checkSlots(request, 14, '2099-01-19');

    // No source schedule: 10:07 rounds up to 10:15. Both dates are Mondays.
    // Expected UTC boundaries are independent of the production scheduler.
    async function checkSlots(query: Request, targetDays: number, date: string) {
      const beforePreview = await effects(db, true);
      const suggested = await ok(query);
      expect(suggested).toMatchObject({
        targetDays, timezone: 'UTC', evaluatedAt: previewNow.toISOString(), visitCycle: null,
        contextId: expect.stringMatching(/^[a-f0-9]{64}$/),
        scheduledAt: date + 'T10:15:00.000Z', scheduledEndsAt: date + 'T11:15:00.000Z',
      });
      expect(await effects(db, true)).toEqual(beforePreview);
      // Commit a blocker after the snapshot starts. Only the next GET may see it.
      let blocked = false;
      const previous = await send(query, async (sql, reader) => {
        if (blocked || !sql.includes('visit_cycle_evidence')) return;
        blocked = true;
        expect((await reader.query('SHOW transaction_read_only')).rows[0].transaction_read_only).toBe('on');
        await db.query(`INSERT INTO job_cards
          (organization_id,type,title,customer_id,assigned_to,created_by,engagement_kind,scheduled_at,scheduled_ends_at)
          VALUES ($1,'SALES_MEETING','Busy',$2,$3,$4,'FOLLOW_UP',$5,$6)`,
        [organizationId, customer, timing.actor, manager, suggested.scheduledAt, suggested.scheduledEndsAt]);
      });
      expect(blocked).toBe(true);
      expect(previous).toEqual({ status: 200, body: suggested });
      const refreshedTime = await ok(query);
      expect(refreshedTime).toMatchObject({
        jobCardVersion: suggested.jobCardVersion, targetDays,
        scheduledAt: date + 'T11:15:00.000Z', scheduledEndsAt: date + 'T12:15:00.000Z',
      });
      expect(refreshedTime.contextId).not.toBe(suggested.contextId);
      expect(refreshedTime.lastPreference).toEqual(priorChoice.preference);
      expect(await send({ ...timing, version: '', payload: {
        clientActionId: randomUUID(), expectedVersion: suggested.jobCardVersion,
        contextId: suggested.contextId, selectedAt: suggested.scheduledAt,
      } })).toMatchObject({ status: 409, body: { code: 'VERSION_CONFLICT' } });
      return refreshedTime;
    }

    // D03-5 rejects the routine choice on a one-off before it can produce
    // a preview. Legacy may still preview G14. Neither can book a routine slot.
    for (const excluded of [oneOffVisit, legacyVisit]) {
      let version = (await ok(excluded.details)).jobCardVersion;
      const patch = { ...excluded.details, payload: {
        clientActionId: randomUUID(), expectedVersion: version, meetingAt, draft: interested,
      } };
      if (excluded === oneOffVisit) {
        const before = await effects(db, true);
        expect(await send(patch)).toMatchObject({ status: 400, body: { code: 'VALIDATION_ERROR' } });
        expect(await effects(db, true)).toEqual(before);
      } else {
        const saved = await ok(patch);
        expect(saved.draftReadiness).toMatchObject({ cell: 'G14', preview: { plan: { targetForm: 'FLEXIBLE' } } });
        version = saved.jobCardVersion;
      }
      const denied = await send({ actor: excluded.details.actor, path: 'job-cards/' + excluded.id + timingPath,
        version: '?expectedVersion=' + version });
      expect(denied).toMatchObject({ status: 409, body: { code: 'FOLLOW_UP_PROPOSAL_INVALID' } });
      for (const key of ['scheduledAt', 'scheduledEndsAt', 'contextId']) expect(denied.body).not.toHaveProperty(key);
    }
    const choice = { ...timing, version: '', payload: {
      clientActionId: randomUUID(), expectedVersion: held.jobCardVersion, contextId: refreshedTime.contextId,
      selectedAt: '2099-01-20T13:15:00+03:00', reason: 'OTHER', explanation: '  Klinik kapalı  ',
    } };
    const baseline = await effects(db, true);
    for (const [patch, status] of [
      [{ reason: null, explanation: null }, 400], [{ reason: 'OTHER', explanation: '  ' }, 400],
      [{ explanation: 'x'.repeat(241) }, 400], [{ reason: 'INVALID', explanation: null }, 400],
      [{ selectedAt: refreshedTime.scheduledAt }, 400], [{ selectedAt: previewNow.toISOString() }, 400],
      [{ customerConfirmedAt: refreshedTime.scheduledAt }, 400], [{ contextId: '0'.repeat(64) }, 409],
      [{ selectedAt: '2099-01-19T10:15:00Z' }, 409],
    ] as const) {
      expect((await send({ ...choice, payload: { ...choice.payload, ...patch } })).status, JSON.stringify(patch)).toBe(status);
    }
    expect((await send({ ...choice, actor: manager })).status).toBe(403);
    expect((await send({ ...choice, actor: mover })).status).toBe(404);
    expect((await send(choice, async sql => {
      if (sql.includes('INSERT INTO draft_time_preferences')) throw new Error('rollback');
    })).status).toBe(500);
    expect(await effects(db, true)).toEqual(baseline);
    const receiptPath = timing.path + '/receipts/';
    const receiptRequest = { actor: timing.actor, path: receiptPath + choice.payload.clientActionId, version: '' };
    expect(await ok(receiptRequest)).toMatchObject({ jobCardVersion: held.jobCardVersion, preference: null });
    // Commit the pending POST between the card and receipt SELECTs. The GET
    // must see the old pair even though a second connection can see the write.
    let releaseChoice!: () => void;
    const pauseChoice = new Promise<void>(resolve => { releaseChoice = resolve; });
    let pendingChoice = false;
    const saving = send(choice, async sql => {
      if (sql === 'before commit') {
        pendingChoice = true;
        await pauseChoice;
      }
    });
    let crossed = false;
    let committedEffects: Awaited<ReturnType<typeof effects>> | undefined;
    try {
      await waitFor(async () => pendingChoice, 5000, 'pending time preference');
      const during = await send(receiptRequest, async sql => {
        if (crossed || !sql.includes('FROM job_cards WHERE organization_id')) return;
        crossed = true;
        releaseChoice();
        await saving;
        committedEffects = await effects(db, true);
      });
      expect(crossed).toBe(true);
      expect(during).toMatchObject({ status: 200, body: { jobCardVersion: held.jobCardVersion, preference: null } });
    } finally {
      releaseChoice();
      await saving;
    }
    const { body: saved, status: saveStatus } = await saving;
    expect(saveStatus).toBe(200);
    expect(await ok(receiptRequest)).toMatchObject({
      jobCardVersion: held.jobCardVersion + 1, preference: { savedVersion: held.jobCardVersion + 1,
        contextId: refreshedTime.contextId, selectedAt: '2099-01-20T10:15:00.000Z' },
    });
    expect(await effects(db, true)).toEqual(committedEffects);
    expect(saved.preference).toMatchObject({
      savedVersion: held.jobCardVersion + 1, suggestion: { contextId: refreshedTime.contextId,
        jobCardVersion: held.jobCardVersion, scheduledAt: refreshedTime.scheduledAt, targetDays: 14 },
      selectedAt: '2099-01-20T10:15:00.000Z', reason: 'OTHER', explanation: 'Klinik kapalı',
    });
    const reread = (version: number) => ok({ ...timing, version: '?expectedVersion=' + version });
    const nextTime = await reread(saved.jobCardVersion);
    expect(nextTime.lastPreference).toEqual(saved.preference);
    expect(nextTime.contextId).not.toBe(refreshedTime.contextId);
    const reset = { ...timing, version: '', payload: { expectedVersion: saved.jobCardVersion,
      contextId: nextTime.contextId, selectedAt: nextTime.scheduledAt } };
    const preferenceRace = await Promise.all([1, 2].map(() => send({ ...reset, payload: {
      ...reset.payload, clientActionId: randomUUID(),
    } })));
    expect(preferenceRace.map(r => r.status).sort()).toEqual([200, 409]);
    expect(preferenceRace.find(r => r.status === 409)?.body.code).toBe('VERSION_CONFLICT');
    const reverted = preferenceRace.find(r => r.status === 200)!.body;
    expect(reverted.preference).toMatchObject({ reason: null, explanation: null, selectedAt: nextTime.scheduledAt });
    expect(await ok(choice)).toEqual(saved);
    expect(await send({ ...choice, payload: { ...choice.payload, explanation: 'Different reason' } }))
      .toMatchObject({ status: 409, body: { code: 'CLIENT_ACTION_REUSED' } });
    expect((await reread(reverted.jobCardVersion)).lastPreference).toEqual(reverted.preference);
    expect((await db.query('SELECT reason FROM draft_time_preferences WHERE job_card_id=$1 ORDER BY saved_version',
      [visit.id])).rows).toEqual([{ reason: 'CUSTOMER_REQUEST' }, { reason: 'OTHER' }, { reason: null }]);
    const fixed = await change(reverted.jobCardVersion, { customerConfirmedAt: refreshedTime.scheduledAt });
    expect(await send({ ...timing, version: '?expectedVersion=' + fixed.jobCardVersion }))
      .toMatchObject({ status: 409, body: { code: 'FOLLOW_UP_PROPOSAL_INVALID' } });
    // A later choice and a fixed plan cannot change this earlier operation's outcome.
    const beforeChecks = await effects(db, true);
    expect(await ok(receiptRequest)).toEqual({
      jobCardId: visit.id, jobCardVersion: fixed.jobCardVersion, clientActionId: choice.payload.clientActionId,
      preference: { savedVersion: saved.jobCardVersion, contextId: refreshedTime.contextId,
        selectedAt: '2099-01-20T10:15:00.000Z', reason: 'OTHER', explanation: 'Klinik kapalı' },
    });
    const absent = randomUUID();
    expect(await ok({ ...receiptRequest, path: receiptPath + absent })).toEqual({
      jobCardId: visit.id, clientActionId: absent, jobCardVersion: fixed.jobCardVersion, preference: null,
    });
    expect((await send({ ...receiptRequest, actor: manager })).status).toBe(403);
    expect((await send({ ...receiptRequest, actor: mover })).status).toBe(404);
    expect(await effects(db, true)).toEqual(beforeChecks);
    const phone = await change(fixed.jobCardVersion, { requestedChannel: 'PHONE', customerConfirmedAt: null });
    expect(await send(request)).toMatchObject({ status: 409, body: { code: 'VERSION_CONFLICT' } });
    expect(await send({ ...timing, version: '?expectedVersion=' + phone.jobCardVersion }))
      .toMatchObject({ status: 409, body: { code: 'FOLLOW_UP_PROPOSAL_INVALID' } });

    await checkTransferredPreference();
    async function checkTransferredPreference() {
      // Only this visit and the two synthetic calendar blockers belong to this Staff member.
      const flexible = await change(phone.jobCardVersion, { requestedChannel: 'ON_SITE' });
      const successor = await user('STAFF');
      const plan = await ok({ actor: admin, path: `users/${timing.actor}/offboarding/preview`, payload: {} });
      expect(plan.jobs.map((job: { id: string }) => job.id)).toContain(visit.id);
      await ok({ actor: admin, path: `users/${timing.actor}/${transfer}`, payload: {
        clientActionId: randomUUID(), reasonCode: 'ACCESS_ENDED', planHash: plan.planHash,
        jobDecisions: plan.jobs.map(({ id }: { id: string }) => ({ jobCardId: id, replacementUserId: successor })),
        followUpDecisions: [], customerDecisions: [], calendarDecisions: [], reminderDecisions: [],
      } });
      const inherited = { ...timing, actor: successor };
      const transferredVersion = flexible.jobCardVersion + 1;
      const afterTransfer = await effects(db, true);
      const inheritedTime = await ok({ ...inherited, version: '?expectedVersion=' + transferredVersion });
      expect(inheritedTime).toMatchObject({ assignedTo: successor, lastPreference: null });
      expect(await send(choice)).toMatchObject({ status: 404, body: { code: 'JOB_CARD_NOT_FOUND' } });
      expect((await send(receiptRequest)).status).toBe(404);
      expect((await ok({ ...receiptRequest, actor: successor })).preference).toBeNull();
      expect(await effects(db, true)).toEqual(afterTransfer);

      // The source itself is the only overlapping reservation. Core occupancy
      // also applies with Calendar disabled. The end of the interval is free.
      const { rows: [scheduled] } = await db.query(`UPDATE job_cards SET
        scheduled_at='2099-01-05T10:00:00Z', scheduled_ends_at='2099-01-05T11:00:00Z',
        version=version+1 WHERE id=$1 AND version=$2 RETURNING version`, [visit.id, transferredVersion]);
      let version = scheduled.version;
      for (const calendarEnabled of [false, true]) {
        const current = await ok({ ...inherited, calendarEnabled, version: '?expectedVersion=' + version });
        const select = (selectedAt: string) => ({ ...inherited, calendarEnabled, version: '', payload: {
          expectedVersion: version, contextId: current.contextId, clientActionId: randomUUID(),
          selectedAt, reason: 'EARLIER_ATTENTION',
        } });
        const beforeOverlap = await effects(db, true);
        expect(await send(select('2099-01-05T10:30:00Z')))
          .toMatchObject({ status: 409, body: { code: 'CALENDAR_CONFLICT' } });
        expect(await effects(db, true)).toEqual(beforeOverlap);
        const boundary = await ok(select('2099-01-05T11:00:00Z'));
        expect(boundary.jobCardVersion).toBe(version + 1);
        version = boundary.jobCardVersion;
        expect(boundary.preference).toMatchObject({ selectedAt: '2099-01-05T11:00:00.000Z',
          reason: 'EARLIER_ATTENTION', suggestion: { assignedTo: successor } });
        expect((await ok({ ...inherited, calendarEnabled, version: '?expectedVersion=' + version })).lastPreference)
          .toEqual(boundary.preference);
      }
      const afterSuccessor = await effects(db, true);
      expect((await send(choice)).status).toBe(404);
      expect((await db.query(`SELECT staff_id, reason, explanation FROM draft_time_preferences
        WHERE job_card_id=$1 ORDER BY saved_version`, [visit.id])).rows).toEqual([
        { staff_id: timing.actor, reason: 'CUSTOMER_REQUEST', explanation: null },
        { staff_id: timing.actor, reason: 'OTHER', explanation: 'Klinik kapalı' },
        { staff_id: timing.actor, reason: null, explanation: null },
        ...[false, true].map(() => ({ staff_id: successor, reason: 'EARLIER_ATTENTION', explanation: null })),
      ]);
      expect(await effects(db, true)).toEqual(afterSuccessor);
    }
    return;
  }

  // A reader alone cannot authorize the first routine effect. Try the
  // original key again and verify that neither participant advances.
  for (const paired of [false, true]) {
    const { first, sale, details, id } = await prepare('approve', 'approve', paired);
    if (paired) await attachDelivery(first, sale, details.actor);
    const before = await effects(db);
    for (let attempt = 0; attempt < 2; attempt++) {
      expect(await send(first)).toMatchObject({ status: 409, body: { code: 'VERSION_CONFLICT' } });
      expect(await effects(db)).toEqual(before);
    }
    expect((await db.query('SELECT id FROM job_cards WHERE source_job_card_id=$1', [id])).rows).toEqual([]);
  }

  writer = startFixtureCycle;
  // Exercise the same customer's FOLLOW_UP cards through the handlers.
  // The test writer joins the actual resolution and child on this database.
  const linked = await prepare('approve', 'approve', false, 'follow-up-root');
  const accepted = await ok(linked.first);
  const { rows: [link] } = await db.query(`SELECT c.*, j.status, j.version, root.version AS root_version,
      r.resolution_activity_id, a.id AS creation_activity_id
    FROM eng_fixture_cycles c JOIN job_cards j ON j.id=c.child_id
    JOIN job_cards root ON root.id=c.root_id
    JOIN job_card_meeting_submission_resolutions r ON r.id=c.resolution_id
    JOIN job_card_activity_logs a ON a.job_card_id=j.id AND a.event_type='JOB_CREATED'
    WHERE c.root_id=$1`, [linked.id]);
  expect(link).toMatchObject({ child_id: accepted.followUpJobCardId, resolution_id: accepted.meetingResolutionId });
  const rootRecord = records.get(linked.id);
  if (!rootRecord?.creation) throw new Error('Missing root creation');
  const child = { ...rootRecord.creation, id: link.child_id, activityId: link.creation_activity_id,
    sourceJobCardId: linked.id, kind: 'APPROVAL_CHILD' as const };
  const cycle = { id: link.id, organizationId, customerId: rootRecord.creation.customerId!,
    state: 'ACTIVE' as const, currentId: child.id, currentStatus: link.status, endActivityId: null,
    rootId: linked.id, version: 1, members: [
      { cycleId: link.id, creation: rootRecord.creation, previousId: null, transition: null },
      { cycleId: link.id, creation: child, previousId: linked.id, transition: {
        kind: 'APPROVE' as const, activityId: link.resolution_activity_id, from: linked.id, to: child.id } },
    ] };
  for (const creation of [rootRecord.creation, child]) {
    records.set(creation.id, { origin: 'MARKED', creation, cycleId: link.id, cycle });
  }
  const unchangedChain = await effects(db);
  expect(await ok(linked.first)).toMatchObject({ meetingResolutionId: link.resolution_id, followUpJobCardId: child.id });
  expect(await send({ ...linked.second, payload: { ...linked.second.payload, expectedVersion: link.root_version } }))
    .toMatchObject({ status: 409, body: { code: 'INVALID_TRANSITION' } });
  const invalidateCard = (id: string, expectedVersion: number, version: string) => send({
    actor: admin, path: `job-cards/${id}/invalidate`, version, payload: {
      clientActionId: randomUUID(), expectedVersion, reasonCode: 'DUPLICATE', note: null,
    },
  });
  // Both views must reject inconsistent evidence before any mutation.
  const currentStatus = cycle.currentStatus;
  cycle.currentStatus = 'CANCELLED';
  try {
    for (const [id, version] of [[linked.id, link.root_version], [child.id, link.version]]) {
      expect(await invalidateCard(id, version, '')).toMatchObject({
        status: 500, body: { code: 'MEETING_SOURCE_INTEGRITY_VIOLATION' },
      });
    }
  } finally { cycle.currentStatus = currentStatus; }
  for (const version of ['', '?meetingContractVersion=1', '?meetingContractVersion=2']) {
    expect(await invalidateCard(child.id, link.version, version))
      .toMatchObject({ status: 409, body: { code: 'VERSION_CONFLICT' } });
    // A valid historical member reaches the existing active-child rule.
    expect(await invalidateCard(linked.id, link.root_version, version))
      .toMatchObject({ status: 409, body: { code: 'JOB_HAS_ACTIVE_FOLLOW_UPS' } });
  }
  expect(await effects(db)).toEqual(unchangedChain);
  const independent = await prepare(submit, patch, false, 'legacy-follow-up');
  expect(await invalidateCard(independent.id, Number(independent.first.payload!.expectedVersion), ''))
    .toMatchObject({ status: 200, body: { status: 'INVALIDATED' } });
  expect((await db.query('SELECT id,root_id,child_id FROM eng_fixture_cycles')).rows)
    .toEqual([{ id: link.id, root_id: linked.id, child_id: child.id }]);

  const pairs = [[patch, submit], ['approve', 'approve'], ['approve', withdraw], ['approve', revision],
    ['invalidate', 'approve'], [transfer, 'approve'], [transfer, withdraw], [transfer, submit]];
  for (level of ['READ COMMITTED', 'REPEATABLE READ'] as const) {
    for (const pair of pairs) for (const [a, b] of [pair, [...pair].reverse()]) {
      const { first, second, id, sent } = await prepare(a, b);
      let release!: () => void;
      const held = new Promise<void>(resolve => { release = resolve; });
      let locked = false;
      let expected: Record<string, unknown> | undefined;
      const winner = send(first, async (sql, client) => {
        if (/^UPDATE (public\.)?job_card(s|_meeting_details)\b/i.test(sql) && !locked) {
          locked = true;
          await held;
        }
        if (locked && sql === 'before commit') expected = await effects(client);
      });
      let loser: ReturnType<typeof send>;
      try {
        await Promise.race([
          waitFor(async () => locked, 5000, a),
          winner.then(r => { throw new Error(`${a} ended before lock: ${r.status} ${r.body.code}`); }),
        ]);
        loser = send(second);
        await waitFor(async () => (await db.query(`SELECT EXISTS (
          SELECT FROM pg_stat_activity WHERE datname=current_database() AND usename=current_user
          AND wait_event_type='Lock' AND cardinality(pg_blocking_pids(pid))>0) AS blocked`)).rows[0].blocked,
        5000, a+' vs '+b);
      } finally { release(); }
      const result = await winner;
      const rejected = await loser;
      const code = b === transfer ? a === 'approve' ? 'OFFBOARDING_TERMINAL_FOLLOW_UP_REQUIRES_REVIEW' : 'STALE_PLAN'
        : level === 'REPEATABLE READ' ? 'ACTION_IN_PROGRESS' : 'VERSION_CONFLICT';
      expect(rejected, [level, a, b].join(' ')).toMatchObject({ status: 409, body: { code } });
      expect(result.status).toBe(200);
      const receipt = await db.query(`SELECT client_action_id, id FROM processed_actions
        WHERE client_action_id IN ($1,$2) AND status='completed'`,
      [first.payload!.clientActionId, second.payload!.clientActionId]);
      expect(receipt.rows).toEqual([{ client_action_id: first.payload!.clientActionId, id: expect.any(String) }]);
      if (a === transfer && sent) {
        const link = await db.query(`SELECT a.meeting_proposal_receipt_id FROM job_card_activity_logs a
          JOIN job_card_meeting_details d ON d.current_proposal_activity_id=a.id
          WHERE d.job_card_id=$1 AND d.open_submission_id=$2`, [id, sent.meetingSubmissionId]);
        expect(link.rows).toEqual([{ meeting_proposal_receipt_id: receipt.rows[0].id }]);
      }
      expect(await effects(db)).toEqual(expected);
      const state = (await db.query(`SELECT d.open_submission_id,r.id AS resolution,
        (SELECT count(*)::int FROM job_cards WHERE source_job_card_id=d.job_card_id) AS children
        FROM job_card_meeting_details d LEFT JOIN job_card_meeting_submission_resolutions r
        ON r.job_card_id=d.job_card_id WHERE d.job_card_id=$1`, [id])).rows;
      expect(state).toEqual([{ open_submission_id: a === submit ? result.body.meetingSubmissionId
        : a === transfer && sent ? sent.meetingSubmissionId : null, resolution: result.body.meetingResolutionId ?? null,
        children: a === 'approve' ? 1 : 0 }]);
    }
  }

  level = 'READ COMMITTED';
  // Each index is a distinct negative case. Fail AFTER dispatch, including
  // both 049 reservation rows, participant transitions and receipt completion.
  const covered = new Set<string>();
  async function atomic(request: Request) {
    const baseline = await effects(db);
    for (let position = 1; position <= 80; ++position) {
      let writes = 0;
      let injected = false;
      const attempt = { ...request, payload: { ...request.payload, clientActionId: randomUUID() } };
      const response = await send(attempt, async sql => {
        const mutation = /\b(?:INSERT INTO|UPDATE|DELETE FROM)\s+(?:public\.)?(\w+)/i.exec(sql);
        if (!mutation || /^(SELECT|BEGIN)/i.test(sql) || injected || ++writes !== position) return;
        covered.add(mutation[1]!);
        injected = true;
        throw new AppError('VERSION_CONFLICT', 409, 'Injected after write');
      });
      if (injected) {
        expect(response).toMatchObject({ status: 409, body: { code: 'VERSION_CONFLICT' } });
        expect(await effects(db), request.path + ' write ' + position).toEqual(baseline);
        expect((await db.query(`SELECT state FROM job_card_lifecycle_intents
          WHERE client_action_id=$1 AND state <> 'FAILED'`, [attempt.payload.clientActionId])).rows).toEqual([]);
        continue;
      }
      expect(response.status, request.path + ' ' + response.body.code).toBe(200);
      expect(writes).toBeGreaterThan(0);
      const after = await effects(db);
      if (response.body.meetingResolutionId) {
        for (const version of ['', '?meetingContractVersion=1']) {
          const legacy = await ok({ ...attempt, version });
          expect(legacy).not.toHaveProperty('meetingSubmissionId');
          expect(legacy).not.toHaveProperty('meetingResolutionId');
        }
      }
      const replay = await ok(attempt);
      for (const field of ['meetingSubmissionId', 'meetingResolutionId']) {
        expect(replay[field]).toBe(response.body[field]);
      }
      expect(await effects(db)).toEqual(after);
      return { attempt, result: response.body };
    }
    throw new Error('No successful control after write faults');
  }

  // An aborted reservation can use the same key. A durable reservation
  // followed by a definite abort must instead report a stable terminal result.
  for (const stage of ['reservation', 'finalization']) {
    const { first } = await prepare(submit, patch, true);
    const baseline = await effects(db);
    let injected = false;
    const interrupted = await send(first, async sql => {
      const marker = stage === 'reservation' ? 'job_card_lifecycle_intents' : 'job_card_meeting_submissions';
      if (!injected && sql.includes('INSERT INTO ' + marker)) {
        injected = true;
        throw Object.assign(new Error('Synthetic serialization failure'), { code: '40001' });
      }
    });
    expect(injected).toBe(true);
    expect(await effects(db)).toEqual(baseline);
    const retry = await send(first);
    if (stage === 'reservation') {
      expect(interrupted).toMatchObject({ status: 409, body: { code: 'ACTION_IN_PROGRESS' } });
      expect(retry).toMatchObject({ status: 200, body: { meetingSubmissionId: expect.any(String) } });
      expect((await ok(first)).meetingSubmissionId).toBe(retry.body.meetingSubmissionId);
    } else {
      for (const result of [interrupted, retry]) {
        expect(result).toMatchObject({ status: 409, body: { code: 'LIFECYCLE_INTENT_FAILED' } });
      }
      expect((await db.query(`SELECT state FROM job_card_lifecycle_intents WHERE client_action_id=$1`,
        [first.payload!.clientActionId])).rows).toEqual([{ state: 'FAILED' }, { state: 'FAILED' }]);
      expect(await effects(db)).toEqual(baseline);
    }
  }

  const interruptedPair = await prepare(submit, patch, true);
  const unchanged = await effects(db);
  let cleanupAttempted = false;
  const incomplete = await send(interruptedPair.first, async sql => {
    if (sql.includes('INSERT INTO job_card_meeting_submissions')) {
      throw Object.assign(new Error('Serialization failure'), { code: '40001' });
    }
    if (sql.includes("UPDATE job_card_lifecycle_intents SET state='FAILED'")) {
      cleanupAttempted = true;
      throw new Error('Recovery write failed');
    }
  });
  expect(cleanupAttempted).toBe(true);
  for (const response of [incomplete, await send(interruptedPair.first)]) {
    expect(response).toMatchObject({ status: 409, body: { code: 'ACTION_IN_PROGRESS' } });
  }
  expect(await effects(db)).toEqual(unchanged);
  expect((await db.query(`SELECT state FROM job_card_lifecycle_intents WHERE client_action_id=$1`,
    [interruptedPair.first.payload!.clientActionId])).rows).toEqual([{ state: 'PENDING' }, { state: 'PENDING' }]);

  const pair = await prepare(submit, patch, true);
  const submitted = await atomic(pair.first);
  const approval = { actor: manager, path: `job-cards/${pair.id}/approve`, payload: {
    expectedVersion: Number(pair.first.payload!.expectedVersion) + 1, expectedSaleVersion: pair.sale.version + 1,
    meetingSubmissionId: submitted.result.meetingSubmissionId, meetingDecision: 'ROUTINE_CONTINUE',
    delivery: { assignedTo: pair.first.actor, scheduledAt: new Date(Date.now()+864000000).toISOString(),
      items: (await db.query('SELECT product_id AS "productId", quantity::int AS quantity FROM job_card_sale_items WHERE job_card_id=$1',
        [pair.sale.id])).rows } } };
  const approved = await atomic(approval);
  // atomic() has already replayed the same key and compared every row,
  // including the fixture cycle UUID, after the replay.
  expect((await db.query(`SELECT id, child_id, resolution_id FROM eng_fixture_cycles
    WHERE root_id=$1`, [pair.id])).rows).toEqual([{ id: expect.any(String),
    child_id: approved.result.followUpJobCardId, resolution_id: approved.result.meetingResolutionId }]);
  for (const name of [patch, withdraw, revision, 'invalidate', 'cancel', transfer]) {
    const fixture = await prepare(name, name === patch ? submit : name);
    await atomic(fixture.first);
  }
  for (const name of ['eng_fixture_cycles', 'job_cards', 'job_card_meeting_submissions', 'job_card_meeting_submission_resolutions',
    'job_card_delivery_items', 'processed_actions', 'job_card_lifecycle_intents', 'job_card_activity_logs', 'realtime_events']) {
    expect(covered.has(name), name).toBe(true);
  }
  const snapshot = { actor: manager, path: `job-cards/${pair.id}/meeting-submissions/${submitted.result.meetingSubmissionId}`,
    version: '?includeSaleCapability=true' };
  const frozen = (await ok(snapshot)).resolution;
  expect(frozen).toMatchObject({ id: approved.result.meetingResolutionId,
    followUpJobCardId: expect.any(String), cScheduledAt: expect.any(String), cScheduledEndsAt: expect.any(String) });
  // The later schedule and organization settings are not historical evidence.
  expect((await db.query(`UPDATE job_cards SET scheduled_at=scheduled_at+interval '1 hour',
    scheduled_ends_at=scheduled_ends_at+interval '1 hour', version=version+1
    WHERE id=(SELECT follow_up_job_card_id FROM job_card_meeting_submission_resolutions WHERE job_card_id=$1)`,
  [pair.id])).rowCount).toBe(1);
  await db.query("UPDATE organizations SET timezone='Europe/Istanbul'");
  expect((await ok(snapshot)).resolution).toEqual(frozen);
  const beforeReplay = await effects(db);
  for (const { attempt, result } of [submitted, approved]) {
    for (const version of ['', '?meetingContractVersion=1']) {
      const legacy = await ok({ ...attempt, version });
      expect(legacy).not.toHaveProperty('meetingSubmissionId');
      expect(legacy).not.toHaveProperty('meetingResolutionId');
    }
    for (const version of ['=', '=3', '=1&meetingContractVersion=2']) {
      expect(await send({ ...attempt, version: '?meetingContractVersion'+version }))
        .toMatchObject({ status: 400, body: { code: 'MEETING_CONTRACT_VERSION_UNSUPPORTED' } });
    }
    const replay = await ok(attempt);
    expect(replay.meetingSubmissionId).toBe(submitted.result.meetingSubmissionId);
    expect(replay.meetingResolutionId).toBe(result.meetingResolutionId);
  }
  expect(await effects(db)).toEqual(beforeReplay);

  // An unmarked approval from a pre-writer client must not turn a
  // classified routine into a completed visit without a successor.
  for (const paired of [false, true]) for (const marked of [true, false]) {
    const visit = await prepare(submit, patch, paired, marked ? 'prewriter-root' : 'legacy');
    const old = new JobCardService(new PostgresJobCardRepository(db));
    const staff = { id: visit.first.actor, organizationId, role: 'STAFF' as const };
    const saved = await old.patchMeetingDetails(staff, visit.id, {
      expectedVersion: Number(visit.first.payload!.expectedVersion), clientActionId: randomUUID(), outcome: 'NO_DECISION',
    });
    await old.submitForApproval(staff, visit.id, {
      clientActionId: randomUUID(), expectedVersion: saved.jobCardVersion, note: 'Before history writer',
      ...(paired ? { expectedSaleVersion: visit.sale.version } : {}),
    });
    const delivery = paired ? { assignedTo: staff.id, scheduledAt: new Date(Date.now()+864000000).toISOString(),
      items: (await db.query('SELECT product_id AS "productId", quantity::int AS quantity FROM job_card_sale_items WHERE job_card_id=$1',
        [visit.sale.id])).rows } : undefined;
    const approve = { actor: manager, path: `job-cards/${visit.id}/approve`, version: '', payload: {
      clientActionId: randomUUID(), expectedVersion: saved.jobCardVersion + 1,
      ...(paired ? { expectedSaleVersion: visit.sale.version + 1, delivery } : {}),
    } };
    const baseline = await effects(db);
    if (marked) {
      expect(await send(approve)).toMatchObject({ status: 409, body: { code: 'VERSION_CONFLICT' } });
      expect(await effects(db)).toEqual(baseline);
    } else {
      expect(await ok(approve)).not.toHaveProperty('meetingSubmissionId');
    }
  }

  // Before the first cycle effect there is no membership row to protect
  // the root. Its original customer and purpose are still authoritative.
  const root = await prepare(submit, patch, false, 'prewriter-root');
  const editor = new JobCardService(new PostgresJobCardRepository(db, readSource));
  const supervisor = { id: manager, organizationId, role: 'MANAGER' as const };
  const customer = (await db.query(`INSERT INTO customers(organization_id,name,customer_type,status)
    VALUES ($1,'Other clinic','clinic','active') RETURNING id`, [organizationId])).rows[0].id;
  const expectedVersion = Number(root.first.payload!.expectedVersion);
  const unchangedRoot = await effects(db);
  for (const change of [{ engagementKind: 'TRAINING' as const }, { customerId: customer }]) {
    await expect(editor.patch(supervisor, root.id, { expectedVersion, ...change }))
      .rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
    expect(await effects(db)).toEqual(unchangedRoot);
  }
  await editor.patch(supervisor, root.id, { expectedVersion, title: 'Updated title' });

  // Identical FOLLOW_UP/POSITIVE inputs, different server creation evidence.
  // A one-off cannot inherit the JOB-008 proposal or JOB-009 end semantics.
  for (const paired of [false, true]) {
    const oneOff = await prepare(submit, patch, paired, 'one-off');
    const baseline = await effects(db);
    expect(await send(oneOff.first)).toMatchObject({ status: 400, body: { code: 'MEETING_NOT_READY' } });
    expect(await effects(db)).toEqual(baseline);
  }
  for (const mode of ['one-off', 'legacy-follow-up'] as const) {
    const visit = await prepare(submit, patch, false, mode);
    const cancel = { actor: manager, path: `job-cards/${visit.id}/cancel`, version: '', payload: {
      clientActionId: randomUUID(), expectedVersion: visit.first.payload!.expectedVersion,
      cancelReason: 'Visit cancelled', followUpContinuity: { decision: 'END_CYCLE', endReason: 'NOT_INTERESTED' },
    } };
    const baseline = await effects(db);
    if (mode === 'one-off') {
      expect(await send(cancel)).toMatchObject({ status: 409, body: { code: 'VERSION_CONFLICT' } });
      expect(await effects(db)).toEqual(baseline);
    } else {
      expect((await ok(cancel)).status).toBe('CANCELLED');
    }
  }

  const uncertain = await prepare('approve', 'approve');
  let closed = false;
  let lost = 0;
  const reconciled = await send(uncertain.first, async sql => {
    if (/INSERT INTO job_card_meeting_submission_resolutions/i.test(sql)) closed = true;
    if (closed && sql === 'COMMIT') {
      lost++;
      throw new Error('Lost approval COMMIT acknowledgement');
    }
  });
  expect(lost).toBe(1);
  expect(reconciled).toMatchObject({ status: 200, body: { meetingSubmissionId: uncertain.sent.meetingSubmissionId,
    meetingResolutionId: expect.any(String) } });
  const committed = await effects(db);
  expect((await ok(uncertain.first)).meetingResolutionId).toBe(reconciled.body.meetingResolutionId);
  expect(await effects(db)).toEqual(committed);

  for (const version of ['', '?meetingContractVersion=1']) for (const name of ['approve', revision, withdraw, 'invalidate', 'cancel']) {
    const { first, sent } = await prepare(name, name);
    const legacy = await ok({ ...first, version });
    expect(legacy).not.toHaveProperty('meetingSubmissionId');
    expect(legacy).not.toHaveProperty('meetingResolutionId');
    const after = await effects(db);
    expect(await ok(first)).toMatchObject({ meetingSubmissionId: sent.meetingSubmissionId,
      meetingResolutionId: expect.any(String) });
    expect(await effects(db)).toEqual(after);
  }

  // Lose the reply after the real COMMIT, then pause writes before the
  // client repeats the frozen PATCH. Exercise both versions of the same card.
  const { job, staff, details } = await startVisit('typed');
  const version = '?meetingContractVersion=2&meetingWriteCapability=true&includeMetContactCapability=true';
  const draftRequest = { ...details, version, payload: {
    expectedVersion: 3, clientActionId: randomUUID(), meetingSummary: 'Clinic closed',
    draft: { occurrence: 'NOT_HELD', notHeldReason: 'CONTACT_BUSY', followUpIntent: 'CONFIRM_ROUTINE_PLAN' },
  } };
  async function lostPatch(request: Request) {
    let commits = 0;
    const lost = await send(request, async sql => {
      if (sql === 'COMMIT') {
        commits++;
        throw new Error('Lost meeting PATCH acknowledgement');
      }
    });
    expect(commits).toBe(1);
    expect(lost.status).toBe(500);
    const receipts = await db.query(`SELECT response_body FROM processed_actions
      WHERE organization_id=$1 AND user_id=$2 AND client_action_id=$3 AND operation_key=$4
        AND status='completed' AND status_code=200`,
    [organizationId, staff, request.payload!.clientActionId, 'MEETING_DETAILS_UPDATE:' + job.id]);
    expect(receipts.rows).toHaveLength(1);
    return receipts.rows[0].response_body;
  }
  async function pausedReplay(request: Request, receipt: unknown) {
    const before = await effects(db);
    expect(await send(request, undefined, false)).toEqual({ status: 200, body: receipt });
    expect(await send({ ...request, payload: { ...request.payload, meetingSummary: 'Different' } }, undefined, false))
      .toMatchObject({ status: 409, body: { code: 'CLIENT_ACTION_REUSED' } });
    expect(await send({ ...request, payload: { ...request.payload, clientActionId: randomUUID() } }, undefined, false))
      .toMatchObject({ status: 400, body: { code: 'VALIDATION_ERROR' } });
    expect(await send({ ...request, actor: manager }, undefined, false)).toMatchObject({ status: 400 });
    expect(await effects(db)).toEqual(before);
    expect((await db.query('SELECT id FROM job_card_lifecycle_intents WHERE job_card_id=$1', [job.id])).rows).toEqual([]);
  }
  const draftReceipt = await lostPatch(draftRequest);
  expect(draftReceipt).toMatchObject({ jobCardVersion: 4, draftReadiness: { confirmed: false } });
  await pausedReplay(draftRequest, draftReceipt);
  const confirmRequest = { ...details, version, payload: { expectedVersion: 4, clientActionId: randomUUID(),
    draft: { confirmEffect: draftReceipt.draftReadiness.preview.confirmation } } };
  const confirmReceipt = await lostPatch(confirmRequest);
  expect(confirmReceipt).toMatchObject({ jobCardVersion: 5, draftReadiness: { confirmed: true } });
  await pausedReplay(confirmRequest, confirmReceipt);
  // A newer confirmation must not replace the original draft receipt.
  await pausedReplay(draftRequest, draftReceipt);
  const projected = await send({ ...draftRequest, version: undefined }, undefined, false);
  expect(projected.status).toBe(200);
  expect(projected.body).not.toHaveProperty('metContactId');
  expect(projected.body).not.toHaveProperty('metContact');
  await db.query('UPDATE job_cards SET assigned_to=$1, version=version+1 WHERE id=$2', [await user('STAFF'), job.id]);
  for (const request of [draftRequest, confirmRequest]) {
    expect(await send(request, undefined, false)).toMatchObject({ status: 404, body: { code: 'JOB_CARD_NOT_FOUND' } });
  }

  for (const paired of [false, true]) for (const legacySource of [false, true]) {
    const paused = await prepare(patch, submit, paired, legacySource ? 'legacy' : 'typed');
    const beforeStop = await effects(db);
    expect(await send(paused.first, undefined, false)).toMatchObject({ status: 400, body: { code: 'VALIDATION_ERROR' } });
    expect(await send(paused.second, undefined, false)).toMatchObject({ status: 409, body: { code: 'MEETING_NOT_READY' } });
    expect((await send(paused.details, undefined, false)).status).toBe(200);
    expect(await effects(db)).toEqual(beforeStop);
  }
  const open = await prepare('cancel', 'cancel');
  expect(await send(open.first, undefined, false)).toMatchObject({ status: 200, body: {
    meetingSubmissionId: open.sent.meetingSubmissionId, meetingResolutionId: expect.any(String) } });
  await assertRestoredMeetingHistory(db);
}
