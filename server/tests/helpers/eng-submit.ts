import { PostgresStaffOffboardingService } from '../../src/modules/people/offboarding.js';
import { gatePoolStatements, sabotageDispatchedStatements, waitFor } from '../support/lifecycle-intent-harness.js';
import { AppError } from '../../src/errors/index.js';
import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import { expect } from 'vitest';
import type { JobCardActor } from '../../src/modules/job-cards/types.js';
import { JobCardService } from '../../src/modules/job-cards/service.js';
import type { PostgresJobCardRepository } from '../../src/modules/job-cards/repository.js';
import type { MeetingSource } from '../../src/modules/job-cards/meeting-submission.js';
import { assertRestoredMeetingHistory } from '../../src/modules/job-cards/meeting-history-restore.js';

// The fixture has its own database. Wait for the blocked SQL statement, not
// a sleep or a particular interleaving of JavaScript promises.
async function waitForReferenceLock(db: Pool) {
  await waitFor(async () => (await db.query(`SELECT EXISTS (
    SELECT FROM pg_stat_activity WHERE datname=current_database() AND usename=current_user
      AND wait_event_type='Lock' AND cardinality(pg_blocking_pids(pid))>0
  ) AS blocked`)).rows[0].blocked, 5000, 'meeting writer waiting for a row lock');
}

export function meetingFixture(db: Pool, organizationId: string) {
  async function recordSchedule(ids: string[]) {
    await db.query(`INSERT INTO job_card_schedule_revisions
      (organization_id,job_card_id,revision_no,scheduled_at,scheduled_ends_at,organization_timezone,source,created_by,created_at)
      SELECT organization_id,id,1,scheduled_at,scheduled_ends_at,'UTC','CREATE',created_by,created_at
      FROM job_cards WHERE id=ANY($1::uuid[])`, [ids]);
  }

  async function prepareSale(visit: { id: string }, version: number, saleStatus: string | null, visitScheduled = false) {
    const sale = saleStatus && (await db.query(`INSERT INTO job_cards
      (organization_id,type,title,customer_id,assigned_to,created_by,status,started_at,accepted_at,
        accepted_by,sale_source_visit_id,staff_completed_at,staff_completed_by,version)
      SELECT organization_id,'SALE','Sale',customer_id,assigned_to,created_by,$2,started_at,accepted_at,
        accepted_by,id,CASE WHEN $2::varchar='WAITING_APPROVAL' THEN now() END,
        CASE WHEN $2::varchar='WAITING_APPROVAL' THEN assigned_to END,4
      FROM job_cards WHERE id=$1 RETURNING id,version`, [visit.id, saleStatus])).rows[0];
    if (sale) {
      await db.query(`INSERT INTO job_card_sale_details(organization_id,job_card_id,sold_at,
        source_visit_version,source_visit_title_snapshot,source_customer_name_snapshot)
        VALUES ($1,$2,now(),$3,'Visit','Customer')`, [organizationId, sale.id, version]);
      await db.query(`WITH product AS (INSERT INTO products(organization_id,name) VALUES ($1,'Product') RETURNING id)
        INSERT INTO job_card_sale_items(organization_id,job_card_id,product_id,quantity,product_name_snapshot,sort_order)
        SELECT $1,$2,id,1,'Product',0 FROM product`, [organizationId, sale.id]);
    }
    await recordSchedule([...(visitScheduled ? [] : [visit.id]), ...(sale ? [sale.id] : [])]);
    return sale;
  }

  return { recordSchedule, prepareSale };
}

export async function exerciseMeetingSubmissions(db: Pool, actor: JobCardActor,
  open: (source: MeetingSource, pool?: Pool) => Promise<PostgresJobCardRepository>) {
  const sources = new Map<string, ReturnType<MeetingSource>>();
  const source: MeetingSource = job => sources.get([job.organizationId, job.id, job.customerId,
    job.engagementKind].join('/')) ?? 'UNKNOWN_LEGACY';
  const repo = await open(source);
  const service = new JobCardService(repo);
  const v2 = { meetingContractVersion: '2' };
  const { recordSchedule, prepareSale } = meetingFixture(db, actor.organizationId);

  // Marked legacy resolves from the locked cycle. No client target is invented.
  const { rows: [legacy] } = await db.query(`INSERT INTO job_cards
    (organization_id,type,title,customer_id,assigned_to,created_by,engagement_kind,status,
     started_at,accepted_at,accepted_by,version)
    SELECT organization_id,'SALES_MEETING','Legacy',id,$1,$1,'CUSTOMER_VISIT','IN_PROGRESS',
      now()-interval '2 hours',now()-interval '3 hours',$1,3 FROM customers RETURNING id,customer_id`, [actor.id]);
  await db.query('INSERT INTO job_card_meeting_details(organization_id,job_card_id) VALUES ($1,$2)',
    [actor.organizationId, legacy.id]);
  await recordSchedule([legacy.id]);
  const savedLegacy = await service.patchMeetingDetails(actor, legacy.id, {
    clientActionId: randomUUID(), expectedVersion: 3, meetingSummary: 'Legacy result',
    outcome: 'POSITIVE', meetingAt: new Date(Date.now() - 3600000).toISOString(),
  });
  const key = [actor.organizationId, legacy.id, legacy.customer_id, 'CUSTOMER_VISIT'].join('/');
  const sendLegacy = () => service.submitForApproval(actor, legacy.id, {
    clientActionId: randomUUID(), expectedVersion: savedLegacy.jobCardVersion, note: 'Complete legacy visit',
  });
  for (const membership of ['ACTIVE_MEMBER', 'ROUTINE_ROOT', 'NON_ROUTINE'] as const) {
    sources.set(key, membership);
    await expect(sendLegacy()).rejects.toMatchObject({ code: 'MEETING_NOT_READY' });
  }
  sources.delete(key);
  await expect(service.submitForApproval(actor, legacy.id, {
    clientActionId: randomUUID(), expectedVersion: savedLegacy.jobCardVersion,
  }, v2)).rejects.toMatchObject({ code: 'SUBMISSION_NOTE_REQUIRED' });
  await sendLegacy();
  const supervisor = { ...actor, role: 'MANAGER' as const, id: (await db.query(`INSERT INTO users
    (organization_id,name,email,password_hash,role) VALUES ($1,'Manager',$2,'synthetic','MANAGER') RETURNING id`,
  [actor.organizationId, randomUUID()+'@eng.invalid'])).rows[0].id };
  const legacyCancel = { clientActionId: randomUUID(), expectedVersion: savedLegacy.jobCardVersion + 1, cancelReason: 'Customer cancelled' };
  expect(await service.cancel(supervisor, legacy.id, legacyCancel)).not.toHaveProperty('meetingResolutionId');
  expect(await service.cancel(supervisor, legacy.id, legacyCancel, v2)).toMatchObject({
    meetingSubmissionId: expect.any(String), meetingResolutionId: expect.any(String),
  });
  expect((await db.query(`SELECT resolution_kind,b_proposed_at,c_scheduled_at
    FROM job_card_meeting_submission_resolutions WHERE job_card_id=$1`, [legacy.id])).rows)
    .toEqual([{ resolution_kind: 'CANCEL', b_proposed_at: null, c_scheduled_at: null }]);
  await assertRestoredMeetingHistory(db);
  await exerciseOffboardingRaces(db, actor.organizationId, service,
    async pool => new JobCardService(await open(source, pool)), sources, recordSchedule);

  for (const paired of [false, true]) {
    for (const deadline of ['none', 'default', 'explicit']) {
      const { rows: [visit] } = await db.query(`INSERT INTO job_cards
        (organization_id,type,title,customer_id,assigned_to,created_by,engagement_kind,status,
         started_at,accepted_at,accepted_by,version,scheduled_at,scheduled_ends_at)
        SELECT organization_id,'SALES_MEETING','Revision',id,$1,$1,'TRAINING','IN_PROGRESS',
          now()-interval '2 hours',now()-interval '3 hours',$1,3,
          CASE WHEN $2 THEN now()-interval '2 hours' END,
          CASE WHEN $2 THEN now()-interval '90 minutes' END FROM customers RETURNING id,customer_id`,
      [actor.id, deadline !== 'none']);
      await db.query('INSERT INTO job_card_meeting_details(organization_id,job_card_id) VALUES ($1,$2)',
        [actor.organizationId, visit.id]);
      const saved = await service.patchMeetingDetails(actor, visit.id, {
        clientActionId: randomUUID(), expectedVersion: 3, meetingSummary: 'Needs clarification',
        meetingAt: new Date(Date.now() - 3600000).toISOString(),
        draft: { occurrence: 'HELD', typedOutcome: 'DECISION_PENDING', followUpIntent: 'NO_ADDITIONAL_FOLLOW_UP' },
      });
      sources.set([actor.organizationId, visit.id, visit.customer_id, 'TRAINING'].join('/'), 'NON_ROUTINE');
      const sale = await prepareSale(visit, saved.jobCardVersion, paired ? 'IN_PROGRESS' : null);
      const sent = await service.submitForApproval(actor, visit.id, {
        expectedVersion: saved.jobCardVersion, clientActionId: randomUUID(), note: 'Revision test',
        ...(sale ? { expectedSaleVersion: sale.version } : {}),
      }, v2);
      const explicit = new Date(Date.now() + 12 * 3600000).toISOString();
      const request = { expectedVersion: saved.jobCardVersion + 1, clientActionId: randomUUID(),
        meetingSubmissionId: sent.meetingSubmissionId, revisionReason: 'Clarify meeting',
        ...(sale ? { expectedSaleVersion: sale.version + 1 } : {}),
        ...(deadline === 'explicit' ? { correctionDueAt: explicit } : {}) };
      const revised = await service.requestRevision(supervisor, visit.id, request, v2);
      const { rows: [proof] } = await db.query(`SELECT r.id, r.revision_correction_due_at AS due,
          a.metadata->>'correctionDueAt' AS recorded, i.reserved_at AS reserved
        FROM job_card_meeting_submission_resolutions r
        JOIN job_card_activity_logs a ON a.id=r.resolution_activity_id
        JOIN job_card_lifecycle_intents i ON i.id=r.resolution_intent_id WHERE r.submission_id=$1`,
      [sent.meetingSubmissionId]);
      expect(revised.meetingResolutionId).toBe(proof.id);
      const expected = deadline === 'none' ? null : deadline === 'explicit' ? explicit
        : new Date(proof.reserved.valueOf() + 86400000).toISOString();
      expect(proof.recorded).toBe(expected);
      expect(proof.due?.toISOString() ?? null).toBe(expected);
    }
  }
  for (const [cell, saleStatus] of [
    ['G0', null], ['G7', 'IN_PROGRESS'], ['G14', 'WAITING_APPROVAL'], ['G7', null], ['G14', null],
  ] as const) {
    const kind = cell === 'G0' ? 'TRAINING' : 'CUSTOMER_VISIT';
    const patchWins = cell === 'G0' || saleStatus === 'WAITING_APPROVAL';
    const submitWins = cell === 'G14' && !saleStatus;
    const original = actor;
    if (submitWins) actor = { ...actor, id: (await db.query(`INSERT INTO users
      (organization_id,name,email,password_hash,role) VALUES ($1,'Leaving',$2,'synthetic','STAFF') RETURNING id`,
    [actor.organizationId, randomUUID()+'@eng.invalid'])).rows[0].id };
    const { rows: [visit] } = await db.query(`INSERT INTO job_cards
      (organization_id,type,title,customer_id,assigned_to,created_by,engagement_kind,status,
       started_at,accepted_at,accepted_by,version)
      SELECT organization_id,'SALES_MEETING','ENG visit',id,$1,$1,$2,'IN_PROGRESS',
        now()-interval '2 hours',now()-interval '3 hours',$1,$3 FROM customers
      RETURNING id,version,customer_id`, [actor.id, kind, patchWins ? 9 : 10]);
    await db.query('INSERT INTO job_card_meeting_details(organization_id,job_card_id) VALUES ($1,$2)',
      [actor.organizationId, visit.id]);
    const committed = cell === 'G14' && !!saleStatus;
    const fixed = new Date(Date.now() + 20 * 86400000);
    fixed.setUTCHours(12, 0, 0, 0);
    const metContactId = patchWins || submitWins ? (await db.query(
      'SELECT id FROM contacts WHERE customer_id=$1 AND is_primary', [visit.customer_id],
    )).rows[0].id : null;
    const saved = await service.patchMeetingDetails(actor, visit.id, {
      expectedVersion: visit.version, clientActionId: randomUUID(), meetingSummary: 'Meeting details', metContactId,
      meetingAt: cell === 'G7' ? null : new Date(Date.now() - 3600000).toISOString(),
      draft: cell === 'G0'
        ? { occurrence: 'HELD', typedOutcome: 'DECISION_PENDING', followUpIntent: 'NO_ADDITIONAL_FOLLOW_UP' }
        : cell === 'G7'
          ? { occurrence: 'NOT_HELD', notHeldReason: 'CONTACT_BUSY', followUpIntent: 'CONFIRM_ROUTINE_PLAN' }
          : { occurrence: 'HELD', typedOutcome: 'INTERESTED', followUpIntent: 'REQUEST_FOLLOW_UP',
            customerConfirmedAt: committed ? fixed.toISOString() : null },
    });
    const read = await service.getMeetingDetails(actor, visit.id, v2);
    if (!('draftReadiness' in read)) throw new Error('V2 expected');
    const confirmEffect = read.draftReadiness!.preview?.confirmation;
    const ready = confirmEffect ? await service.patchMeetingDetails(actor, visit.id, {
      expectedVersion: saved.jobCardVersion, clientActionId: randomUUID(), draft: { confirmEffect },
    }) : saved;
    const sale = await prepareSale(visit, ready.jobCardVersion, saleStatus);
    const body = { expectedVersion: ready.jobCardVersion, note: 'Meeting completed', clientActionId: randomUUID(),
      ...(sale ? { expectedSaleVersion: sale.version } : {}) };
    if (sale) await expect(service.submitForApproval(actor, visit.id,
      { ...body, note: undefined, clientActionId: randomUUID() }, v2))
      .rejects.toMatchObject({ code: 'SUBMISSION_NOTE_REQUIRED' });
    const submit = () => service.submitForApproval(actor, visit.id, body, v2);
    await expect(service.submitForApproval(actor, visit.id, { ...body, clientActionId: randomUUID() }))
      .rejects.toMatchObject({ code: 'MEETING_NOT_READY' });
    sources.set([actor.organizationId, visit.id, visit.customer_id, kind].join('/'),
      cell === 'G0' ? 'NON_ROUTINE' : 'ROUTINE_ROOT');
    expect(await service.getMeetingDetails(actor, visit.id, v2)).toMatchObject({
      supportsOptionalUnpairedNote: true, draftReadiness: { cell, ready: true, blocker: null },
    });
    if (confirmEffect) {
      await expect(service.submitForApproval(actor, visit.id, { ...body, clientActionId: randomUUID() }))
        .rejects.toMatchObject({ code: 'MEETING_CONTRACT_UPGRADE_REQUIRED' });
    }
    await expect(service.submitForApproval(actor, visit.id, { ...body, clientActionId: randomUUID(),
      followUpProposal: { type: 'SALES_MEETING', assignedTo: actor.id, followUpInstructions: 'Mismatch',
        scheduledAt: new Date(fixed.valueOf() + 3600000).toISOString() } }, v2))
      .rejects.toMatchObject({ code: 'FOLLOW_UP_PROPOSAL_INVALID' });
    if (committed) {
      const conflict = await db.query(`INSERT INTO job_cards (organization_id,type,title,customer_id,
        assigned_to,created_by,engagement_kind,status,started_at,accepted_at,accepted_by,scheduled_at,scheduled_ends_at)
        SELECT organization_id,type,'Conflict',customer_id,assigned_to,created_by,engagement_kind,
          status,started_at,accepted_at,accepted_by,$2::timestamptz,$2::timestamptz+interval '1 hour'
        FROM job_cards WHERE id=$1 RETURNING id`, [visit.id, fixed]);
      await expect(service.submitForApproval(actor, visit.id, { ...body, clientActionId: randomUUID() }, v2))
        .rejects.toMatchObject({ code: 'CALENDAR_CONFLICT' });
      await db.query('UPDATE job_cards SET scheduled_at=NULL,scheduled_ends_at=NULL WHERE id=$1',
        [conflict.rows[0].id]);
    }
    if (patchWins) {
      // PG04: pause after reservation and before the PATCH contact lock.
      // Wait for a real database lock wait, not an assumed scheduling delay.
      const refs = gatePoolStatements(db, 'SELECT j.customer_id, j.contact_id');
      const person = gatePoolStatements(db, 'SELECT id, customer_id, is_active, name, title FROM contacts');
      const writer = new JobCardService(await open(source, refs.pool));
      const editor = new JobCardService(await open(source, person.pool));
      const attempt = { ...body, clientActionId: randomUUID() };
      const sending = writer.submitForApproval(actor, visit.id, attempt, v2);
      try {
        await Promise.race([refs.arrived, sending]);
        expect(refs.arrivalCount()).toBe(1);
        const editing = editor.patchMeetingDetails(actor, visit.id, {
          expectedVersion: body.expectedVersion, clientActionId: randomUUID(),
          meetingSummary: 'Updated during submit', draft: {},
        });
        const results = Promise.allSettled([sending, editing]);
        try {
          await Promise.race([person.arrived, editing]);
          expect(person.arrivalCount()).toBe(1);
          refs.release();
          await waitForReferenceLock(db);
        } finally { person.release(); }
        const [sent, edited] = await results;
        expect(sent).toMatchObject({ status: 'rejected', reason: { code: 'VERSION_CONFLICT', statusCode: 409 } });
        expect(edited).toMatchObject({ status: 'fulfilled', value: { jobCardVersion: body.expectedVersion + 1 } });
        const { rows: [state] } = await db.query(`SELECT j.status, d.open_submission_id,
          (SELECT count(*)::int FROM processed_actions WHERE client_action_id=$2) AS receipts,
          (SELECT count(*)::int FROM job_card_lifecycle_intents WHERE client_action_id=$2 AND state='FAILED') AS failed
          FROM job_cards j JOIN job_card_meeting_details d ON j.id=d.job_card_id WHERE j.id=$1`,
        [visit.id, attempt.clientActionId]);
        expect(state).toEqual({ status: 'IN_PROGRESS', open_submission_id: null, receipts: 0, failed: sale ? 2 : 1 });
        body.expectedVersion++;
      } finally {
        refs.release();
        person.release();
      }
    }
    const marker = 'INSERT INTO job_card_meeting_submissions';
    if (cell === 'G0') {
      // Hold the snapshot statement until the DB deadline passes. Only the
      // final fence can detect this, as both earlier checks already succeeded.
      const gate = gatePoolStatements(db, marker);
      const expiring = new JobCardService(await open(source, gate.pool), undefined, undefined,
        undefined, undefined, undefined, { intentTtlMs: 1500 });
      const attempt = { ...body, clientActionId: randomUUID() };
      const pending = expiring.submitForApproval(actor, visit.id, attempt, v2);
      try {
        await Promise.race([gate.arrived, pending]);
        await db.query('SELECT pg_sleep(1.55)');
      } finally { gate.release(); }
      await expect(pending).rejects.toMatchObject({ code: 'LIFECYCLE_INTENT_EXPIRED' });
      expect(gate.arrivalCount()).toBe(1);
    }
    if (saleStatus === 'IN_PROGRESS') {
      // PG06: fail after the real INSERT and its slot trigger, before COMMIT.
      const failed = sabotageDispatchedStatements(db, marker, {
        makeError: () => new AppError('VERSION_CONFLICT', 409, 'Injected after snapshot'),
      });
      const injected = new JobCardService(await open(source, failed.pool));
      const attempt = { ...body, clientActionId: randomUUID() };
      await expect(injected.submitForApproval(actor, visit.id, attempt, v2))
        .rejects.toThrow('Injected after snapshot');
      expect(failed.arrivalCount()).toBe(1);
      const rollback = await db.query(`SELECT
        (SELECT count(*)::int FROM job_cards WHERE id=ANY($1::uuid[]) AND status='IN_PROGRESS'
          AND follow_up_proposed_at IS NULL) AS unchanged,
        (SELECT count(*)::int FROM processed_actions WHERE client_action_id=$2) AS receipts,
        (SELECT count(*)::int FROM job_card_activity_logs WHERE client_action_id=$2) AS logs,
        (SELECT count(*)::int FROM job_card_lifecycle_intents WHERE client_action_id=$2 AND state='FAILED') AS failed,
        (SELECT count(*)::int FROM job_card_meeting_submissions WHERE job_card_id=$3) AS snapshots,
        (SELECT open_submission_id FROM job_card_meeting_details WHERE job_card_id=$3) AS slot`,
      [[visit.id, sale.id], attempt.clientActionId, visit.id]);
      expect(rollback.rows[0]).toEqual({ unchanged: 2, receipts: 0, logs: 0, failed: 2, snapshots: 0, slot: null });
    }
    const loseAck = sabotageDispatchedStatements(db, 'COMMIT', {
      exact: true, after: marker, makeError: () => new Error('Lost final COMMIT acknowledgement'),
    });
    // PG04: two distinct commands compete for the same single open slot.
    async function race() {
      const other = { ...body, clientActionId: randomUUID() };
      const results = await Promise.allSettled([submit(), service.submitForApproval(actor, visit.id, other, v2)]);
      const winners = results.filter(r => r.status === 'fulfilled');
      expect(winners).toHaveLength(1);
      if (results[1].status === 'fulfilled') Object.assign(body, other);
      return winners[0]!.value;
    }
    async function submitDuringEdit() {
      if (saleStatus === 'WAITING_APPROVAL') {
        return new JobCardService(await open(source, loseAck.pool)).submitForApproval(actor, visit.id, body, v2);
      }
      if (cell === 'G7' && !sale) return race();
      if (!submitWins) return submit();

      // Opposite order: a stale PATCH cannot clear the submitted contact.
      const gate = gatePoolStatements(db, marker);
      const writer = new JobCardService(await open(source, gate.pool));
      const sending = writer.submitForApproval(actor, visit.id, body, v2);
      try {
        await Promise.race([gate.arrived, sending]);
        expect(gate.arrivalCount()).toBe(1);
        const editing = service.patchMeetingDetails(actor, visit.id, {
          expectedVersion: body.expectedVersion, clientActionId: randomUUID(), metContactId: null, draft: {},
        });
        const results = Promise.allSettled([sending, editing]);
        try { await waitForReferenceLock(db); } finally { gate.release(); }
        const [sent, edited] = await results;
        expect(edited).toMatchObject({ status: 'rejected', reason: { code: 'VERSION_CONFLICT', statusCode: 409 } });
        if (sent.status === 'rejected') throw sent.reason;
        return sent.value;
      } finally { gate.release(); }
    }
    const result = await submitDuringEdit();
    if (saleStatus === 'WAITING_APPROVAL') expect(loseAck.arrivalCount()).toBe(1);
    expect(result.meetingSubmissionId).toBeTruthy();
    expect(result.meetingSaleId).toBe(sale?.id);
    expect((await submit()).meetingSubmissionId).toBe(result.meetingSubmissionId);
    expect(await service.submitForApproval(actor, visit.id, body)).not.toHaveProperty('meetingSubmissionId');
    await expect(service.submitForApproval(actor, visit.id, { ...body, note: 'Changed' }))
      .rejects.toMatchObject({ statusCode: 409 });
    const { rows } = await db.query(`SELECT s.*,d.open_submission_id FROM job_card_meeting_submissions s
      JOIN job_card_meeting_details d USING (organization_id,job_card_id) WHERE s.job_card_id=$1`, [visit.id]);
    expect(rows).toHaveLength(1);
    const snapshot = rows[0];
    if (submitWins) expect(snapshot.met_contact_id).toBe(metContactId);
    if (patchWins) expect(snapshot).toMatchObject({
      met_contact_id: metContactId, meeting_summary: 'Updated during submit',
    });
    expect(snapshot).toMatchObject({ id: result.meetingSubmissionId, open_submission_id: result.meetingSubmissionId,
      sale_job_card_id: sale?.id ?? null, sale_submitted_version: !sale ? null : saleStatus === 'IN_PROGRESS' ? 5 : 4,
      confirmed_effect_version: confirmEffect?.version ?? null, confirmed_effect_signature: confirmEffect?.signature ?? null });
    if (confirmEffect) {
      expect(JSON.parse(snapshot.confirmed_effect_canonical_input)).toHaveLength(19);
      expect(snapshot.confirmed_effect_version).toBeLessThan(snapshot.previous_version);
      expect(snapshot.a_origin).toBe(committed ? 'STAFF_ADJUSTED' : 'SYSTEM');
      expect(JSON.parse(snapshot.confirmed_effect_canonical_input)[15])
        .toBe(committed ? null : cell === 'G7' ? 7 : 14);
      if (committed) expect(snapshot.a_proposed_at).toEqual(fixed);
    } else {
      expect(snapshot.a_proposed_at).toBeNull();
      expect(snapshot.confirmed_effect_canonical_input).toBeNull();
      expect(snapshot.confirmed_effect_policy_version).toBeNull();
    }
    const counts = await db.query(`SELECT
      (SELECT count(*)::int FROM job_card_lifecycle_intents WHERE client_action_id=$1 AND state='COMPLETED') AS intents,
      (SELECT count(*)::int FROM processed_actions WHERE client_action_id=$1 AND status='completed') AS receipts,
      (SELECT count(*)::int FROM job_card_activity_logs WHERE client_action_id=$1
        AND event_type='JOB_SUBMITTED_FOR_APPROVAL') AS events,
      (SELECT count(*)::int FROM job_cards WHERE source_job_card_id=$2 OR delivery_source_sale_id=$3) AS children`,
    [body.clientActionId, visit.id, sale?.id ?? null]);
    expect(counts.rows[0]).toEqual({ intents: sale ? 2 : 1, receipts: 1,
      events: saleStatus === 'IN_PROGRESS' ? 2 : 1, children: 0 });
    await assertRestoredMeetingHistory(db);
    if (saleStatus === 'WAITING_APPROVAL') {
      expect(snapshot.previous_version).toBe(12);
      expect(snapshot.sale_previous_version).toBe(4);
      const saleAfter = await db.query('SELECT version FROM job_cards WHERE id=$1', [sale.id]);
      expect(saleAfter.rows[0].version).toBe(4);
    }
    const manager = committed ? supervisor : { ...actor, role: 'ADMIN' as const, id: (await db.query(`INSERT INTO users
      (organization_id,name,email,password_hash,role) VALUES ($1,'Admin',$2,'synthetic','ADMIN') RETURNING id`,
    [actor.organizationId, randomUUID()+'@eng.invalid'])).rows[0].id };
    const target = { expectedVersion: snapshot.submitted_version, meetingSubmissionId: snapshot.id,
      clientActionId: randomUUID(), ...(sale ? { expectedSaleVersion: snapshot.sale_submitted_version } : {}) };
    const decision = cell === 'G0' ? { meetingDecision: 'NON_ROUTINE_NO_FOLLOW_UP' as const }
      : committed ? { meetingDecision: 'ROUTINE_CONTINUE_RESCHEDULED' as const,
        followUp: { scheduledAt: new Date(fixed.valueOf() + 3600000).toISOString(),
          type: 'SALES_MEETING' as const, assignedTo: actor.id, followUpInstructions: 'Manager confirmed' } }
        : { meetingDecision: 'ROUTINE_CONTINUE' as const };
    const delivery = saleStatus === 'IN_PROGRESS' ? {
      assignedTo: actor.id, scheduledAt: new Date(fixed.valueOf() + 86400000).toISOString(),
      items: (await db.query('SELECT product_id AS "productId", quantity::int AS quantity FROM job_card_sale_items WHERE job_card_id=$1',
        [sale.id])).rows,
    } : undefined;
    const approve = () => service.approve(manager, visit.id, { ...target, ...decision, delivery }, v2);
    if (committed) {
      await expect(service.approve(manager, visit.id, { ...target, ...decision, clientActionId: randomUUID(),
        followUp: { ...decision.followUp!, scheduledAt: fixed.toISOString() } }, v2))
        .rejects.toMatchObject({ code: 'VERSION_CONFLICT' });
    }
    const stale = (id?: string) => service.approve(manager, visit.id, { ...target, ...decision,
      clientActionId: randomUUID(), meetingSubmissionId: id });
    await expect(stale(randomUUID())).rejects.toMatchObject({ statusCode: 409 });
    await expect(stale()).rejects.toMatchObject({ statusCode: 409 });
    if (cell === 'G0') {
      for (const kind of ['REQUEST_REVISION', 'WITHDRAW_FROM_APPROVAL']) {
        const previous = target.meetingSubmissionId;
        const original = { ...target };
        if (kind === 'REQUEST_REVISION') {
          await service.requestRevision(manager, visit.id, { ...target, revisionReason: 'Clarify notes' });
          await service.resume(actor, visit.id, { clientActionId: randomUUID(), expectedVersion: ++target.expectedVersion });
        } else {
          await service.withdrawFromApproval(actor, visit.id, target);
        }
        const resolution = await db.query('SELECT * FROM job_card_meeting_submission_resolutions WHERE submission_id=$1',
          [previous]);
        expect(resolution.rows[0]).toMatchObject({ resolution_kind: kind, b_proposed_at: null,
          c_scheduled_at: null, follow_up_job_card_id: null });
        const sent = await service.submitForApproval(actor, visit.id, { ...body, clientActionId: randomUUID(),
          expectedVersion: ++target.expectedVersion }, v2);
        expect(sent.meetingSubmissionId).not.toBe(previous);
        if (kind === 'WITHDRAW_FROM_APPROVAL') {
          const replay = await service.withdrawFromApproval(actor, visit.id, original, v2);
          expect(replay).toMatchObject({ meetingSubmissionId: previous, meetingResolutionId: resolution.rows[0].id });
          expect(await service.withdrawFromApproval(actor, visit.id, original)).not.toHaveProperty('meetingResolutionId');
          await db.query('UPDATE job_cards SET assigned_to=$1 WHERE id=$2', [manager.id, visit.id]);
          await expect(service.withdrawFromApproval(actor, visit.id, original, v2))
            .rejects.toMatchObject({ code: 'JOB_CARD_NOT_FOUND' });
          await db.query('UPDATE job_cards SET assigned_to=$1 WHERE id=$2', [actor.id, visit.id]);
        }
        target.meetingSubmissionId = sent.meetingSubmissionId;
        target.expectedVersion++;
        target.clientActionId = randomUUID();
        await expect(stale(previous)).rejects.toMatchObject({ statusCode: 409 });
      }
    }
    if (delivery) {
      const failed = sabotageDispatchedStatements(db, 'INSERT INTO job_card_meeting_submission_resolutions', {
        makeError: () => new AppError('VERSION_CONFLICT', 409, 'Injected after resolution'),
      });
      const injected = new JobCardService(await open(source, failed.pool));
      const attempt = { ...target, ...decision, delivery, clientActionId: randomUUID() };
      await expect(injected.approve(manager, visit.id, attempt)).rejects.toThrow('Injected after resolution');
      const rollback = await db.query(`SELECT
        (SELECT count(*)::int FROM job_cards WHERE source_job_card_id=$1 OR delivery_source_sale_id=$2) AS children,
        (SELECT count(*)::int FROM processed_actions WHERE client_action_id=$3) AS receipts,
        (SELECT count(*)::int FROM job_cards WHERE id IN ($1,$2) AND status='WAITING_APPROVAL') AS waiting,
        (SELECT open_submission_id FROM job_card_meeting_details WHERE job_card_id=$1) AS slot`,
      [visit.id, sale.id, attempt.clientActionId]);
      expect(rollback.rows[0]).toEqual({ children: 0, receipts: 0, waiting: 2, slot: snapshot.id });
    }
    if (submitWins) {
      const admin = { ...manager, name: 'Admin', email: 'admin@eng.invalid', mustChangePassword: false,
        isActive: true, version: 1 };
      const offboarding = new PostgresStaffOffboardingService(db);
      const plan = await offboarding.preview(admin, actor.id);
      const transfer = { jobCardId: visit.id, replacementUserId: original.id };
      const action = { clientActionId: randomUUID(), planHash: plan.planHash, reasonCode: 'ACCESS_ENDED' as const,
        jobDecisions: [transfer], followUpDecisions: [transfer], customerDecisions: [],
        calendarDecisions: [], reminderDecisions: [] };
      const receipt = await offboarding.execute(admin, actor.id, action);
      expect(await offboarding.execute(admin, actor.id, action)).toEqual(receipt);
      target.expectedVersion++;
      await assertRestoredMeetingHistory(db);
    }
    if (cell === 'G7' && !sale) {
      const key = [actor.organizationId, visit.id, visit.customer_id, kind].join('/');
      sources.set(key, 'ACTIVE_MEMBER');
      const invalidate = (options?: typeof v2) => service.invalidate(manager, visit.id,
        { ...target, reasonCode: 'DUPLICATE', note: null }, options);
      await expect(invalidate()).rejects.toMatchObject({ statusCode: 409 });
      sources.set(key, 'ROUTINE_ROOT');
      const invalidated = await invalidate(v2);
      expect(invalidated.meetingSubmissionId).toBe(target.meetingSubmissionId);
      expect(invalidated.meetingResolutionId).toBeTruthy();
      expect((await invalidate(v2)).meetingResolutionId).toBe(invalidated.meetingResolutionId);
      expect(await invalidate()).not.toHaveProperty('meetingResolutionId');
      await db.query('UPDATE users SET is_active=false WHERE id=$1', [manager.id]);
      await expect(invalidate(v2)).rejects.toMatchObject({ code: 'FORBIDDEN' });
      await db.query('UPDATE users SET is_active=true WHERE id=$1', [manager.id]);
      await expect(service.invalidate(manager, visit.id, { ...target, meetingSubmissionId: randomUUID(),
        reasonCode: 'DUPLICATE', note: null })).rejects.toMatchObject({ code: 'CLIENT_ACTION_REUSED' });
    } else {
      await expect(service.approve(manager, visit.id, { ...target, clientActionId: randomUUID() }))
        .rejects.toMatchObject({ statusCode: 409 });
      const approved = await approve();
      await expect(service.approve(manager, visit.id, { ...target, ...decision, delivery,
        meetingSubmissionId: randomUUID() })).rejects.toMatchObject({ code: 'CLIENT_ACTION_REUSED' });
      expect(approved.meetingSubmissionId).toBe(target.meetingSubmissionId);
      expect(approved.meetingResolutionId).toBeTruthy();
      expect((await approve()).meetingResolutionId).toBe(approved.meetingResolutionId);
      expect((await approve()).followUpJobCardId).toBe(approved.followUpJobCardId);
      expect(Boolean(approved.followUpJobCardId)).toBe(cell !== 'G0');
    }
    const closed = await db.query('SELECT * FROM job_card_meeting_submission_resolutions WHERE submission_id=$1',
      [target.meetingSubmissionId]);
    if (committed) expect(closed.rows[0]).toMatchObject({ manager_adjusted: true, system_rescheduled: false,
      b_proposed_at: fixed, c_scheduled_at: new Date(fixed.valueOf() + 3600000) });
    if (delivery) expect(closed.rows[0].sale_delivery_job_card_id).toBeTruthy();
    if (cell === 'G7' && !sale) expect(closed.rows[0]).toMatchObject({
      resolution_kind: 'INVALIDATE', resolution_intent_id: null, invalidation_reason_code: 'DUPLICATE',
      b_proposed_at: null, c_scheduled_at: null, follow_up_job_card_id: null,
    });
    expect(closed.rows).toHaveLength(1);
    const stored = await db.query('SELECT response_body FROM processed_actions WHERE id=$1',
      [closed.rows[0].resolution_receipt_id]);
    expect(stored.rows[0].response_body).toMatchObject({
      meetingSubmissionId: target.meetingSubmissionId, meetingResolutionId: closed.rows[0].id,
    });
    if (submitWins) expect(closed.rows[0]).toMatchObject({ preapproval_operational_change: true,
      b_proposed_assignee_id: original.id, c_assignee_id: original.id });
    await assertRestoredMeetingHistory(db);
    if (saleStatus === 'IN_PROGRESS') {
      const other = await db.query(`INSERT INTO users(organization_id,name,email,password_hash,role)
        VALUES ($1,'Replacement','new@eng.invalid','synthetic','STAFF') RETURNING id`, [actor.organizationId]);
      await db.query('UPDATE job_cards SET assigned_to=$1 WHERE id=$2', [other.rows[0].id, sale.id]);
      const hidden = await submit();
      expect(hidden).not.toHaveProperty('meetingSaleId');
      expect(hidden).not.toHaveProperty('linkedSaleJobCardId');
      await db.query('UPDATE job_cards SET assigned_to=$1 WHERE id=$2', [other.rows[0].id, visit.id]);
      await expect(submit()).rejects.toMatchObject({ code: 'JOB_CARD_NOT_FOUND' });
    }
  }
}

// PG07a/b: both writers use the real split-role runtime. Hold the first
// writer after it owns its locks and observe the second blocked in PostgreSQL.
async function exerciseOffboardingRaces(db: Pool, organizationId: string, service: JobCardService,
  open: (pool: Pool) => Promise<JobCardService>, sources: Map<string, ReturnType<MeetingSource>>,
  recordSchedule: (ids: string[]) => Promise<void>) {
  const v2 = { meetingContractVersion: '2' };
  const user = async (role: string): Promise<string> => (await db.query(`INSERT INTO users
    (organization_id,name,email,password_hash,role) VALUES ($1,'Race',$2,'synthetic',$3) RETURNING id`,
  [organizationId, randomUUID()+'@eng.invalid', role])).rows[0].id;
  const admin = { id: await user('ADMIN'), organizationId, role: 'ADMIN' as const,
    name: 'Race', email: 'race@eng.invalid', mustChangePassword: false, isActive: true, version: 1 };
  const manager = { id: await user('MANAGER'), organizationId, role: 'MANAGER' as const };
  for (const command of ['approve', 'withdraw', 'submit'] as const) {
    for (const transferFirst of [true, false]) {
      const staff = { id: await user('STAFF'), organizationId, role: 'STAFF' as const };
      const replacementUserId = await user('STAFF');
      async function prepare() {
        const { rows: [job] } = await db.query(`INSERT INTO job_cards
          (organization_id,type,title,customer_id,assigned_to,created_by,engagement_kind,status,
           started_at,accepted_at,accepted_by,version)
          SELECT organization_id,'SALES_MEETING','Race',id,$1,$1,'CUSTOMER_VISIT','IN_PROGRESS',
            now()-interval '2 hours',now()-interval '3 hours',$1,3 FROM customers RETURNING id,customer_id`, [staff.id]);
        await db.query('INSERT INTO job_card_meeting_details(organization_id,job_card_id) VALUES ($1,$2)',
          [organizationId, job.id]);
        await recordSchedule([job.id]);
        sources.set([organizationId, job.id, job.customer_id, 'CUSTOMER_VISIT'].join('/'), 'ROUTINE_ROOT');
        const saved = await service.patchMeetingDetails(staff, job.id, { expectedVersion: 3, clientActionId: randomUUID(),
          meetingSummary: 'Race fixture', meetingAt: null,
          draft: { occurrence: 'NOT_HELD', notHeldReason: 'CONTACT_BUSY', followUpIntent: 'CONFIRM_ROUTINE_PLAN' } });
        const read = await service.getMeetingDetails(staff, job.id, v2);
        if (!('draftReadiness' in read)) throw new Error('Expected preview');
        const ready = await service.patchMeetingDetails(staff, job.id, { expectedVersion: saved.jobCardVersion,
          clientActionId: randomUUID(), draft: { confirmEffect: read.draftReadiness!.preview!.confirmation } });
        const body = { clientActionId: randomUUID(), expectedVersion: ready.jobCardVersion, note: 'Race submission' };
        const sent = command === 'submit' ? null : await service.submitForApproval(staff, job.id, body, v2);
        return { id: job.id, body, sent };
      }
      const { id, body, sent } = await prepare();
      const multi = transferFirst && command === 'approve';
      if (multi) await prepare();
      const target = { clientActionId: randomUUID(), expectedVersion: body.expectedVersion + 1,
        meetingSubmissionId: sent?.meetingSubmissionId };
      const gate = gatePoolStatements(db, multi ? 'SELECT id FROM job_cards\n        WHERE organization_id=$1 AND id=ANY'
        : transferFirst ? 'UPDATE job_cards SET\n            status = CASE'
        : 'SET status = $4::varchar(30)');
      const lifecycle = transferFirst ? service : await open(gate.pool);
      const departure = new PostgresStaffOffboardingService(transferFirst ? gate.pool : db);
      const plan = await departure.preview(admin, staff.id);
      const action = { clientActionId: randomUUID(), reasonCode: 'ACCESS_ENDED' as const, planHash: plan.planHash,
        jobDecisions: plan.jobs.map(job => ({ jobCardId: job.id, replacementUserId })),
        followUpDecisions: plan.followUps.map(job => ({ jobCardId: job.jobCardId, replacementUserId })),
        customerDecisions: [], calendarDecisions: [], reminderDecisions: [] };
      const transfer = () => departure.execute(admin, staff.id.toUpperCase(), {
        ...action, jobDecisions: action.jobDecisions.map(item => ({
          jobCardId: item.jobCardId.toUpperCase(), replacementUserId: item.replacementUserId.toUpperCase(),
        })),
      });
      const proposal = (await db.query(`SELECT follow_up_proposed_at AS at, follow_up_proposal_instructions AS instructions
        FROM job_cards WHERE id=$1`, [id])).rows[0];
      const move = () => command === 'submit' ? lifecycle.submitForApproval(staff, id, body, v2)
        : command === 'withdraw' ? lifecycle.withdrawFromApproval(staff, id, target, v2)
          : lifecycle.approve(manager, id, { ...target, meetingDecision: 'ROUTINE_CONTINUE',
            followUp: { type: 'SALES_MEETING', assignedTo: staff.id,
              scheduledAt: proposal.at.toISOString().replace('Z', '+00:00'), followUpInstructions: proposal.instructions } }, v2);
      const first = transferFirst ? transfer() : move();
      const winner = Promise.allSettled([first]);
      let loser;
      try {
        await Promise.race([gate.arrived, first]);
        expect(gate.arrivalCount()).toBe(1);
        if (multi) {
          // The reference is already locked while both card rows remain available.
          const free = await db.query('SELECT customer_id FROM job_cards WHERE id=ANY($1::uuid[]) FOR UPDATE NOWAIT',
            [plan.jobs.map(job => job.id)]);
          expect(free.rowCount).toBe(2);
          await expect(db.query('SELECT id FROM customers WHERE id=$1 FOR UPDATE NOWAIT', [free.rows[0].customer_id]))
            .rejects.toMatchObject({ code: '55P03' });
        }
        loser = Promise.allSettled([transferFirst ? move() : transfer()]);
        await waitForReferenceLock(db);
      } finally { gate.release(); }
      expect((await winner)[0], command).toMatchObject({ status: 'fulfilled' });
      const second = (await loser)[0];
      const code = transferFirst ? 'VERSION_CONFLICT'
        : command === 'approve' ? 'OFFBOARDING_TERMINAL_FOLLOW_UP_REQUIRES_REVIEW' : 'STALE_PLAN';
      expect(second, command).toMatchObject({ status: 'rejected', reason: { statusCode: 409, code } });
      const { rows: [state] } = await db.query(`SELECT j.assigned_to,j.status,d.open_submission_id,
        (SELECT count(*)::int FROM job_card_meeting_submission_resolutions WHERE job_card_id=j.id) AS resolutions,
        (SELECT count(*)::int FROM job_cards WHERE source_job_card_id=j.id) AS children,
        (SELECT count(*)::int FROM processed_actions WHERE client_action_id=$2) AS lost_receipts
        FROM job_cards j JOIN job_card_meeting_details d ON d.job_card_id=j.id WHERE j.id=$1`,
      [id, transferFirst ? command === 'submit' ? body.clientActionId : target.clientActionId : action.clientActionId]);
      expect(state).toMatchObject({ assigned_to: transferFirst ? replacementUserId : staff.id, lost_receipts: 0,
        status: transferFirst ? sent ? 'WAITING_APPROVAL' : 'IN_PROGRESS'
          : command === 'submit' ? 'WAITING_APPROVAL' : command === 'approve' ? 'COMPLETED' : 'IN_PROGRESS',
        children: !transferFirst && command === 'approve' ? 1 : 0, resolutions: !transferFirst && sent ? 1 : 0 });
      const won = (await winner)[0];
      if (won.status !== 'fulfilled') throw won.reason;
      const submitted = won.value as { meetingSubmissionId?: string };
      expect(state.open_submission_id).toBe(transferFirst ? sent?.meetingSubmissionId ?? null
        : command === 'submit' ? submitted.meetingSubmissionId : null);
      if (!transferFirst && command === 'approve') {
        const result = await db.query(`SELECT decision_kind, manager_adjusted, system_rescheduled, proposal_preserved,
          b_proposed_at=c_scheduled_at AS unchanged FROM job_card_meeting_submission_resolutions WHERE job_card_id=$1`, [id]);
        expect(result.rows).toEqual([{ decision_kind: 'ROUTINE_CONTINUE', manager_adjusted: false,
          system_rescheduled: false, proposal_preserved: true, unchanged: true }]);
      }
      if (multi) {
        const links = await db.query(`SELECT DISTINCT a.job_card_id FROM job_card_activity_logs a
          JOIN processed_actions p ON a.meeting_proposal_receipt_id=p.id WHERE p.client_action_id=$1`, [action.clientActionId]);
        expect(links.rows.map(row => row.job_card_id).sort()).toEqual(plan.jobs.map(row => row.id).sort());
        expect(links.rows).toHaveLength(2);
      }
      await assertRestoredMeetingHistory(db);
    }
  }
}
