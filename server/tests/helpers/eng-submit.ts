import { gatePoolStatements, sabotageDispatchedStatements } from '../support/lifecycle-intent-harness.js';
import { AppError } from '../../src/errors/index.js';
import { randomUUID } from 'node:crypto';
import type { Pool } from 'pg';
import { expect } from 'vitest';
import type { JobCardActor } from '../../src/modules/job-cards/types.js';
import { JobCardService } from '../../src/modules/job-cards/service.js';
import type { PostgresJobCardRepository } from '../../src/modules/job-cards/repository.js';
import type { MeetingSource } from '../../src/modules/job-cards/meeting-submission.js';
import { assertRestoredMeetingHistory } from '../../src/modules/job-cards/meeting-history-restore.js';

export async function exerciseMeetingSubmissions(db: Pool, actor: JobCardActor,
  open: (source: MeetingSource, pool?: Pool) => Promise<PostgresJobCardRepository>) {
  const sources = new Map<string, ReturnType<MeetingSource>>();
  const source: MeetingSource = job => sources.get([job.organizationId, job.id, job.customerId,
    job.engagementKind].join('/')) ?? 'UNKNOWN_LEGACY';
  const repo = await open(source);
  const service = new JobCardService(repo);
  const v2 = { meetingContractVersion: '2' };
  for (const [cell, saleStatus] of [
    ['G0', null], ['G7', 'IN_PROGRESS'], ['G14', 'WAITING_APPROVAL'], ['G7', null], ['G14', null],
  ] as const) {
    const kind = cell === 'G0' ? 'TRAINING' : 'CUSTOMER_VISIT';
    const { rows: [visit] } = await db.query(`INSERT INTO job_cards
      (organization_id,type,title,customer_id,assigned_to,created_by,engagement_kind,status,
       started_at,accepted_at,accepted_by,version)
      SELECT organization_id,'SALES_MEETING','ENG visit',id,$1,$1,$2,'IN_PROGRESS',
        now()-interval '2 hours',now()-interval '3 hours',$1,10 FROM customers
      RETURNING id,version,customer_id`, [actor.id, kind]);
    await db.query('INSERT INTO job_card_meeting_details(organization_id,job_card_id) VALUES ($1,$2)',
      [actor.organizationId, visit.id]);
    const committed = cell === 'G14' && !!saleStatus;
    const fixed = new Date(Date.now() + 20 * 86400000);
    fixed.setUTCHours(12, 0, 0, 0);
    const saved = await service.patchMeetingDetails(actor, visit.id, {
      expectedVersion: visit.version, clientActionId: randomUUID(), meetingSummary: 'Meeting details',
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
        VALUES ($1,$2,now(),$3,'Visit','Customer')`, [actor.organizationId, sale.id, ready.jobCardVersion]);
      await db.query(`WITH product AS (INSERT INTO products(organization_id,name) VALUES ($1,'Product') RETURNING id)
        INSERT INTO job_card_sale_items(organization_id,job_card_id,product_id,quantity,product_name_snapshot,sort_order)
        SELECT $1,$2,id,1,'Product',0 FROM product`, [actor.organizationId, sale.id]);
    }
    await db.query(`INSERT INTO job_card_schedule_revisions
      (organization_id,job_card_id,revision_no,scheduled_at,scheduled_ends_at,organization_timezone,source,created_by,created_at)
      SELECT organization_id,id,1,scheduled_at,scheduled_ends_at,'UTC','CREATE',created_by,created_at
      FROM job_cards WHERE id=ANY($1::uuid[])`, [[visit.id, sale?.id ?? null]]);
    const body = { expectedVersion: ready.jobCardVersion, note: 'Meeting completed', clientActionId: randomUUID(),
      ...(sale ? { expectedSaleVersion: sale.version } : {}) };
    const submit = () => service.submitForApproval(actor, visit.id, body, v2);
    await expect(service.submitForApproval(actor, visit.id, { ...body, clientActionId: randomUUID() }))
      .rejects.toMatchObject({ code: 'MEETING_NOT_READY' });
    sources.set([actor.organizationId, visit.id, visit.customer_id, kind].join('/'),
      cell === 'G0' ? 'NON_ROUTINE' : 'ROUTINE_ROOT');
    expect(await service.getMeetingDetails(actor, visit.id, v2)).toMatchObject({
      draftReadiness: { cell, ready: true, blocker: null },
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
    const result = saleStatus === 'WAITING_APPROVAL'
      ? await new JobCardService(await open(source, loseAck.pool)).submitForApproval(actor, visit.id, body, v2)
      : cell === 'G7' && !sale ? await race() : await submit();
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
