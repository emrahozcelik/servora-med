import { randomUUID } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { AppError } from '../../errors/index.js';
import type { RealtimeEventPublisher } from '../realtime/event-bus.js';
import type { RealtimeEventRecord } from '../realtime/types.js';
import { PostgresAssignmentOfferExpiryRepository } from './assignment-offer-expiry-worker.js';
import { PostgresJobCardTransaction, type JobCardRepository } from './repository.js';
import type { JobCardService } from './service.js';
import { LIFECYCLE_INTENT_TTL_MS_DEFAULT, type JobCardActor } from './types.js';
import { uuidString, validation } from './validation.js';
import { conflict, loadOutcomeFacts } from './outcome-repository.js';
import { digest, outcomePolicy, parseOutcome } from './outcome-policy.js';

type Input = ReturnType<typeof parseOutcome>;
type Facts = Awaited<ReturnType<typeof loadOutcomeFacts>>;
import { outcomeWriterGeneration as generation } from './outcome-generation.js';

export class OutcomeService {
  private readonly expiry: PostgresAssignmentOfferExpiryRepository;
  constructor(private readonly pool: Pool, private readonly prerequisitesReady: boolean,
    repository: JobCardRepository, private readonly service: JobCardService,
    private readonly publisher?: RealtimeEventPublisher, webPush = false,
    private readonly ttlMs = LIFECYCLE_INTENT_TTL_MS_DEFAULT) {
    this.expiry = new PostgresAssignmentOfferExpiryRepository(repository, webPush);
  }

  private async transaction<T>(write: boolean, run: (c: PoolClient) => Promise<T>) {
    const c = await this.pool.connect();
    let discard = false;
    try {
      await c.query(write ? 'BEGIN' : 'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
      await c.query("SET LOCAL TIME ZONE 'UTC'");
      await c.query("SET LOCAL lock_timeout='4s'");
      const result = await run(c);
      await c.query('COMMIT');
      return result;
    } catch (error) {
      await c.query('ROLLBACK').catch(()=>{ discard = true; });
      throw error;
    } finally { c.release(discard); }
  }

  async pending(actor: JobCardActor, offset: unknown) {
    if (typeof offset!=='string' || !/^(0|[1-9][0-9]{0,6})$/.test(offset)) throw validation('offset');
    return this.transaction(false,async c=>{
      // Existing reviews and future holds must remain visible with writers disabled.
      const {rows}=await c.query(`SELECT j.id,j.title,
        CASE WHEN p.state IN ('HELD','EXPIRED') THEN p.state ELSE r.phase END AS phase,
        (r.phase='AWAITING_MANAGER' AND EXISTS (
          SELECT 1 FROM job_outcome_events e
          WHERE (e.organization_id,e.job_card_id,e.review_id)=(r.organization_id,r.job_card_id,r.review_id)
            AND e.event_no=r.version AND e.action='WITHDRAW')) AS retracted
        FROM users u JOIN job_outcome_reviews r ON r.organization_id=u.organization_id
        JOIN job_cards j ON j.organization_id=r.organization_id AND j.id=r.job_card_id
        LEFT JOIN job_outcome_plans p ON p.organization_id=r.organization_id
          AND p.job_card_id=r.job_card_id AND p.review_id=r.review_id AND p.state IN ('HELD','EXPIRED')
            AND NOT EXISTS (SELECT FROM job_outcome_plans later WHERE later.review_id=p.review_id
              AND later.organization_id=p.organization_id AND later.job_card_id=p.job_card_id AND later.generation>p.generation)
        WHERE u.organization_id=$1 AND u.id=$2 AND u.role=$3 AND u.is_active
          AND (u.role IN ('ADMIN','MANAGER') OR (u.role='STAFF' AND u.id=r.staff_id AND j.assigned_to=u.id))
          AND (r.closed_at IS NULL OR p.state IN ('HELD','EXPIRED'))
        ORDER BY r.opened_at,r.review_id LIMIT 6 OFFSET $4`,[actor.organizationId,actor.id,actor.role,Number(offset)]);
      return {items:rows.slice(0,5).map(({retracted,...row})=>retracted ? {...row, retracted:true} : row),more:rows.length>5};
    });
  }

  read(actor: JobCardActor, id: string) {
    uuidString(id,'id');
    return this.transaction(false, async c => {
      const facts = await loadOutcomeFacts(c, actor, id, false);
      return outcomePolicy(facts, actor, this.prerequisitesReady);
    });
  }

  async execute(actor: JobCardActor, id: string, raw: unknown) {
    uuidString(id,'id');
    const input = parseOutcome(raw);
    const hash = digest([id,input]);
    const key = [actor.organizationId,actor.id,input.clientActionId,'JOB_OUTCOME_REVIEW'];
    const events: RealtimeEventRecord[] = [];
    const check = (f: Facts) => {
      const policy = outcomePolicy(f, actor, this.prerequisitesReady);
      if (!policy.actions.includes(input.action) || policy.jobVersion !== input.jobVersion ||
        policy.reviewId !== input.reviewId || policy.reviewVersion !== input.reviewVersion || policy.proof !== input.proof) conflict();
    };
    // A successful receipt always wins, even if prerequisites are unavailable. A reservation
    // is bound to the original writer and never extends its configured 049 deadline.
    const apply=input.action==='APPLY'||input.action==='DIRECT_REPORT';
    const early=input.action==='RESULT_REPORTED';
    const reserved = apply || early ? await this.transaction(true,async c=>{
      const f=await loadOutcomeFacts(c,actor,id,true);
      const previous=await c.query(`SELECT request_hash,status,response_body FROM processed_actions
        WHERE organization_id=$1 AND user_id=$2 AND client_action_id=$3 AND operation_key=$4`,key);
      if (previous.rowCount) {
        const old=previous.rows[0];
        if (old.request_hash!==hash || old.status!=='completed') conflict();
        return {replay:old.response_body};
      }
      check(f);
      const {rows:[intent]}=await c.query(`INSERT INTO job_card_lifecycle_intents
        (organization_id,user_id,client_action_id,operation_key,job_card_id,command,request_hash,expected_version,
         state,reserved_at,expires_at,writer_generation_id)
        VALUES ($1,$2,$3,$4,$5,$10,$6,$7,'PENDING',$8,$8::timestamptz+$11::bigint*interval '1 millisecond',$9)
        ON CONFLICT DO NOTHING RETURNING id`,[...key,id,hash,f.version,f.now,generation,early?'REPORT_OUTCOME':'APPLY_OUTCOME',this.ttlMs]);
      if (!intent) conflict();
      return {id:intent.id as string,at:f.now};
    }) : null;
    if (reserved && 'replay' in reserved) return reserved.replay;
    const receipt = await this.transaction(true, async c => {
      const f = await loadOutcomeFacts(c,actor,id,true,reserved?.id);
      if (reserved) {
        const locked=await c.query(`SELECT 1 FROM job_card_lifecycle_intents WHERE id=$1 AND writer_generation_id=$2
          AND request_hash=$3 AND state='PENDING' AND expires_at>clock_timestamp() FOR UPDATE`,[reserved.id,generation,hash]);
        if (!locked.rowCount) conflict();
      }
      const previous = (await c.query(`SELECT request_hash,status,response_body FROM processed_actions
        WHERE organization_id=$1 AND user_id=$2 AND client_action_id=$3 AND operation_key=$4`,key)).rows[0];
      if (previous) {
        if (previous.request_hash !== hash || previous.status !== 'completed') conflict();
        return previous.response_body;
      }
      check(f);
      // Independent transition. A failed approval cannot roll expiry back.
      if (input.action==='EXPIRE_HOLD') {
        if (!f.applied || !f.slot) conflict();
        const result={reviewId:f.applied.id,reviewVersion:f.applied.version,phase:'EXPIRED',jobVersion:f.version+1};
        const {rows:[saved]}=await c.query(`INSERT INTO processed_actions
          (organization_id,user_id,client_action_id,operation_key,status,request_hash,response_body,status_code,completed_at,writer_generation_id)
          VALUES ($1,$2,$3,$4,'completed',$5,$6,200,$7,$8) ON CONFLICT DO NOTHING RETURNING id`,
          [...key,hash,result,f.now,generation]);
        if (!saved) conflict();
        const expiry=await c.query(`UPDATE job_outcome_plans SET state='EXPIRED',version=version+1,
          expired_at=$4,expiry_receipt_id=$5,expiry_reason=$6,expired_job_version=$7
          WHERE organization_id=$1 AND job_card_id=$2 AND review_id=$3 AND state='HELD'
          AND starts_at<$4::timestamptz+interval '15 minutes' AND generation=$8 AND version=$9`,
          [actor.organizationId,id,f.applied.id,f.now,saved.id,input.reason,result.jobVersion,f.slot.generation,f.slot.version]);
        if (expiry.rowCount!==1) conflict();
        const changed=await c.query(`UPDATE job_cards SET version=version+1,updated_at=$4
          WHERE organization_id=$1 AND id=$2 AND version=$3`,[actor.organizationId,id,f.version,f.now]);
        if (changed.rowCount!==1) conflict();
        return result;
      }
      const tx = new PostgresJobCardTransaction(c);
      if (input.action==='REQUEST' && f.state==='OPEN' && f.expired) {
        const offer = await tx.getLatestAssignmentOffer(actor.organizationId,id);
        if (!offer || offer.id!==f.offer) conflict();
        const expired = await this.expiry.expire(tx,new Date(f.now),{
          organizationId:actor.organizationId, jobCardId:id, offerId:offer.id,openedReason:offer.openedReason,
          acceptanceDueAt:offer.acceptanceDueAt,urgentReason:offer.urgentReason,assignedTo:f.staff,
        });
        if (expired.outcome.kind!=='expired') conflict();
        events.push(...expired.realtimeEvents);
      }
      const review = f.review?.id ?? randomUUID();
      const seq = input.reviewVersion+1;
      // WITHDRAW retracts the statement, not the manager's outstanding decision.
      // Keep the one open row and its version fence, including in compatibility mode.
      // A delivery CONFIRM asks again. It never resolves the earlier uncertainty.
      const retractNegative = input.action==='WITHDRAW' && (f.review?.action==='REPORT_NOT_DELIVERED'
        || (f.review?.action==='CONFIRM' && !!f.review.priorNegative));
      const phase = ({DECLARE:'AWAITING_MANAGER',RESULT_REPORTED:'AWAITING_MANAGER',CONFIRM:'AWAITING_STAFF',
        DIRECT_REPORT:'APPLIED',REQUEST:'AWAITING_STAFF',APPLY:'APPLIED',RETURN:'RETURNED',WITHDRAW:retractNegative?'AWAITING_MANAGER':'WITHDRAWN',
        REPORT_NOT_DELIVERED:'AWAITING_MANAGER'} as const)[input.action];
      const ref = [actor.organizationId,id,review];
      const kind=f.review?.kind ?? (f.type==='PRODUCT_DELIVERY'?'DELIVERY':f.window?.kind);
      const opening=!f.review;
      const close=phase==='APPLIED'||phase==='RETURNED'||phase==='WITHDRAWN';
      if (input.action==='CONFIRM' && (kind==='PRIOR_CYCLE')!==(input.plan!==null)) conflict();
      if (input.action==='CONFIRM' && f.window?.target &&
          (input.plan!=='INDEPENDENT' || input.purpose!==f.window.target.title)) conflict();
      // loadOutcomeFacts holds the customer lock. Check a proposed new
      // visit before handing it to staff. An exact target is linked, not created.
      if (input.action==='CONFIRM' && kind==='PRIOR_CYCLE' && input.plan==='INDEPENDENT' && !f.window?.target) {
        if (!input.purpose || !f.window) conflict();
        if (await tx.hasOpenRoutinePurpose(actor,f.customer,input.purpose)) {
          throw new AppError('CUSTOMER_VISIT_DUPLICATE',409,
            'Bu amaçla açık bir takip var. Mevcut planı inceleyin.',{ conflicts: [] });
        }
      }
      if (input.lines.length && kind!=='DELIVERY') conflict();
      if (input.deliveryResult && kind!=='DELIVERY') throw validation('deliveryResult');
      if (opening) {
        await c.query(`INSERT INTO job_outcome_reviews
          (organization_id,job_card_id,review_id,kind,source,staff_id,opened_by,opened_at,base_job_version,revision_no,offer_id,phase,version,proof_hash,request_id,closed_at)
          VALUES($1,$2,$3,$11,$12,$4,$5,$6,$7,$8,$9,$13,1,$10,$14,$15)`,
          [...ref,f.staff,actor.id,f.now,f.version,f.revision,f.offer,input.proof,kind,
            early?'EARLY_REPORT':apply?'DIRECT_REPORT':'REQUEST',phase,f.window?.request??null,close?f.now:null]);
      } else {
        const changed = await c.query(`UPDATE job_outcome_reviews SET phase=$4,version=version+1,closed_at=$5
          WHERE organization_id=$1 AND job_card_id=$2 AND review_id=$3 AND version=$6 AND closed_at IS NULL`,
          [...ref,phase,close?f.now:null,input.reviewVersion]);
        if (changed.rowCount!==1) conflict();
      }
      const result={reviewId:review,reviewVersion:seq,phase,jobVersion:f.version+Number(apply)};
      const { rows:[saved] }=await c.query(`INSERT INTO processed_actions
        (organization_id,user_id,client_action_id,operation_key,status,request_hash,response_body,status_code,completed_at,writer_generation_id)
        VALUES($1,$2,$3,$4,'completed',$5,$6,200,$7,$8) ON CONFLICT DO NOTHING RETURNING id`,
        [...key,hash,result,f.now,generation]);
      if (!saved) conflict();
      const actual = input.meetingAt ?? input.lines.map(l=>l.deliveredAt).sort().at(-1) ?? f.review?.actual ?? null;
      if (input.meetingAt) {
        const ok=await c.query(`SELECT 1 WHERE $1::timestamptz BETWEEN $2 AND $3
          AND ($4::timestamptz IS NULL OR $1::timestamptz<$4)`,
          [actual,f.window?.lower,reserved?.at??f.now,f.window?.reset]);
        if (!ok.rowCount) conflict();
      }
      const evidence=input.meetingAt?[input.channel,input.contact,input.reason].join(' · '):f.review?.evidence??null;
      const payload={deliveryResult:input.deliveryResult,lines:input.lines,evidence,channel:input.channel,elsewhere:input.elsewhere??f.review?.elsewhere,purpose:input.purpose??f.review?.purpose,plan:input.plan??f.review?.plan,window:f.window,intent:reserved?.id};
      await c.query(`INSERT INTO job_outcome_events
        (organization_id,job_card_id,review_id,event_no,actor_id,action,reason,actual_at,recorded_at,payload,receipt_id,request_hash,writer_generation_id)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
        [...ref,seq,actor.id,input.action,input.reason,actual,f.now,payload,saved.id,hash,generation]);
      if (early || (apply && kind==='PRIOR_CYCLE' && f.state==='OPEN')) {
        const withdrawn=await c.query(`UPDATE job_card_assignment_offers SET state='WITHDRAWN',
          closed_at=$4,closed_by=$5,close_reason='OUTCOME_REVIEW'
          WHERE organization_id=$1 AND job_card_id=$2 AND id=$3 AND state='OPEN' AND acceptance_due_at>$6`,
          [actor.organizationId,id,f.offer,f.now,early?actor.id:f.review?.manager,reserved!.at]);
        if (withdrawn.rowCount!==1) conflict();
      }
      if (apply && reserved) {
        if (input.action==='APPLY') {
          const manager=await c.query(`SELECT id FROM users WHERE organization_id=$1 AND id=$2
            AND is_active AND role IN ('MANAGER','ADMIN') AND id<>$3 FOR SHARE`,[actor.organizationId,f.review?.manager,actor.id]);
          if (!manager.rowCount) conflict();
        }
        events.push(...(kind==='DELIVERY'
          ? await this.applyDelivery(c,tx,actor,f,input,review,seq,reserved)
          : await this.applyMeeting(c,tx,actor,f,input,review,seq,reserved,actual)));
      }
      events.push(...await this.appendOutcomeContinuity(tx,actor,f,input,phase));
      if (reserved) {
        const completed=await c.query(`UPDATE job_card_lifecycle_intents SET state='COMPLETED',completed_at=clock_timestamp()
          WHERE id=$1 AND state='PENDING' AND expires_at>clock_timestamp()`,[reserved.id]);
        if (completed.rowCount!==1) conflict();
      }
      return result;
    }).catch(async error=>{
      if (reserved) await this.pool.query(`UPDATE job_card_lifecycle_intents SET state='FAILED',
        failed_at=clock_timestamp(),failure_code='OUTCOME_ABORTED'
        WHERE id=$1 AND writer_generation_id=$2 AND state='PENDING'`,[reserved.id,generation]).catch(()=>undefined);
      throw error;
    });
    for (const event of events) this.publisher?.publish(event);
    return receipt;
  }

  /**
   * V3-FIX-01/02 — the review conversation must reach the person who has to act
   * next, through the accepted activity-backed notification and realtime
   * transport. This runs in the same transaction as the review event, so a
   * rolled-back review leaves no notification and a successful receipt can
   * never produce a second one.
   *
   * A request is addressed to the assignee; a negative answer is addressed to
   * management because a human must decide it. Neither fact changes the job:
   * the activity records the conversation, not a lifecycle transition.
   */
  private async appendOutcomeContinuity(
    tx: PostgresJobCardTransaction, actor: JobCardActor, f: Facts, input: Input, phase: string,
  ): Promise<RealtimeEventRecord[]> {
    const event = input.action==='REQUEST' || input.action==='CONFIRM'
      ? 'JOB_OUTCOME_REVIEW_REQUESTED'
      : (input.action==='WITHDRAW' && phase==='AWAITING_MANAGER')
        || input.action==='REPORT_NOT_DELIVERED' || input.action==='DECLARE' || input.action==='RESULT_REPORTED'
        ? 'JOB_OUTCOME_REVIEW_ANSWERED'
        : 'JOB_OUTCOME_REVIEW_CHANGED';
    const activity = await tx.appendActivity({
      organizationId:actor.organizationId, jobCardId:f.id, actorId:actor.id, event,
      clientActionId:input.clientActionId,
      oldValue:{ phase:f.review?.phase ?? null, version:f.review?.version ?? 0 },
      newValue:{ phase, action:input.action },
      metadata:{ action:input.action },
    });
    return this.service.appendRealtimeForActivity(tx,{
      organizationId:actor.organizationId, jobCardId:f.id, actorUserId:actor.id, activity, event,
      jobType:f.type as 'PRODUCT_DELIVERY'|'SALES_MEETING',
      beforeAssigneeId:f.staff, afterAssigneeId:f.staff, customerId:f.customer,
    });
  }

  private async applyDelivery(c: PoolClient,tx: PostgresJobCardTransaction, actor: JobCardActor, f: Facts,
    input: Input, review: string, seq: number, intent: {id:string;at:string}) {
    const ref=[actor.organizationId,f.id,review];
    if (input.lines.length!==f.items.length || f.items.some((l,i)=>
      l.id!==input.lines[i].id || l.quantity!==input.lines[i].quantity)) conflict();

    for (const line of input.lines) {
      const applied=await c.query(`WITH changed AS (
        UPDATE job_card_delivery_items SET delivered_at=$6,updated_at=$7
        WHERE organization_id=$1 AND job_card_id=$2 AND id=$5 AND delivered_at IS NULL
          AND $6::timestamptz BETWEEN $8::timestamptz AND $7::timestamptz
        RETURNING id,product_id,quantity,delivered_at
      ) INSERT INTO job_outcome_delivery_lines
        SELECT $1,$2,$3,$4,id,product_id,quantity,delivered_at FROM changed`,
        [...ref,seq,line.id,line.deliveredAt,intent.at,f.assignedSince]);
      if (applied.rowCount!==1) conflict();
    }
    const changed=await c.query(`UPDATE job_cards SET status='WAITING_APPROVAL',version=version+1,
      staff_completed_at=$4,staff_completed_by=$5,staff_completion_note=$6,outcome_origin_id=$3,updated_at=$4
      WHERE organization_id=$1 AND id=$2 AND version=$7 AND status='NEW'`,
      [...ref,f.now,actor.id,input.reason,f.version]);
    if (changed.rowCount!==1) conflict();
    const anchor = {organizationId:actor.organizationId,jobCardId:f.id};
    if (!await tx.markDeliveryEvidence({...anchor,evidence:'DECLARED',source:'SUBMITTED',
      occurredAt:new Date(f.now),recordedAt:new Date(f.now)})) conflict();
    const event='JOB_SUBMITTED_FOR_APPROVAL';
    const activity=await tx.appendActivity({...anchor,actorId:actor.id,event,clientActionId:input.clientActionId,
      oldValue:{status:'NEW',version:f.version},newValue:{status:'WAITING_APPROVAL',version:f.version+1}});
    await tx.appendAccountabilityFact({...anchor,factType:'SUBMITTED',seqNo:1,occurredAt:new Date(f.now),
      scheduleRevisionNo:f.revision,responsibleUserId:f.staff,actorUserId:actor.id,sourceActivityId:activity.id});
    await c.query(`INSERT INTO job_outcome_origins
      (organization_id,job_card_id,review_id,event_no,intent_id,activity_id,source_sale_id,lower_at,upper_at,applied_at)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,[...ref,seq,intent.id,activity.id,f.sale,f.assignedSince,intent.at,f.now]);
    const events=await this.service.appendRealtimeForActivity(tx,{...anchor,activity,event,actorUserId:actor.id,
      jobType:'PRODUCT_DELIVERY',beforeAssigneeId:f.staff,afterAssigneeId:f.staff,customerId:f.customer});
    return events;
  }

  private async applyMeeting(c:PoolClient,tx:PostgresJobCardTransaction,actor:JobCardActor,f:Facts,
    input:Input,review:string,seq:number,intent:{id:string;at:string},actual:string|null) {
    const window=f.window;
    const extra:RealtimeEventRecord[]=[];
    if (!window || !actual) conflict();
    const ref=[actor.organizationId,f.id,review];
    const anchor={organizationId:actor.organizationId,jobCardId:f.id};
    if (window.kind==='PRIOR_CYCLE') {
      let target:string|null=null;
      if (f.review?.plan==='INDEPENDENT') {
        const purpose=f.review.purpose;
        if (!purpose || !f.review.manager) conflict();
        const {rows:[manager]}=await c.query(`SELECT id,role,organization_id AS "organizationId" FROM users
          WHERE organization_id=$1 AND id=$2 AND role IN ('MANAGER','ADMIN') AND is_active FOR SHARE`,
          [actor.organizationId,f.review.manager]);
        if (!manager || new Date(window.nextStart).getTime()<=new Date(f.now).getTime()+15*60000 ||
          new Date(window.nextEnd).getTime()-new Date(window.nextStart).getTime()!==3600000) conflict();
        if (window.target) {
          const linked=await c.query(`SELECT id FROM job_cards WHERE organization_id=$1 AND id=$2 AND version=$3
            AND title=$4 AND assigned_to=$5 AND customer_id=$6 AND scheduled_at=$7 AND scheduled_ends_at=$8
            AND status IN ('NEW','ACCEPTED') AND engagement_kind='CUSTOMER_VISIT' AND source_job_card_id IS NULL
            AND invalidated_at IS NULL FOR UPDATE`,[actor.organizationId,window.target.id,window.target.version,
              purpose,f.staff,f.customer,window.nextStart,window.nextEnd]);
          if (!linked.rowCount) conflict();
          target=window.target.id;
        } else {
          const created=await this.service.createInTransaction(tx,manager,{
            clientActionId:review,type:'SALES_MEETING',engagementKind:'CUSTOMER_VISIT',customerId:f.customer,
            title:purpose,description:null,priority:'normal',contactId:null,dueDate:null,assignedTo:f.staff,
            scheduledAt:new Date(window.nextStart).toISOString(),
          },new Date(window.nextEnd).toISOString(),new Date(f.now),f.id);
          extra.push(...created.realtimeEvents);
          target=created.response.jobCardId;
        }
      }
      if (f.review?.plan==='FOLLOW_UP_HOLD') {
        const valid=await c.query(`SELECT 1 WHERE $1::timestamptz>clock_timestamp()+interval '15 minutes'
          AND $2::timestamptz=$1::timestamptz+interval '60 minutes'`,[window.nextStart,window.nextEnd]);
        if (!valid.rowCount) conflict();
        await tx.assertCalendarAvailability({...anchor,assignedUserId:f.staff,
          startsAt:window.nextStart,endsAt:window.nextEnd,includeCalendarEvents:true});
      }
      const plan=await c.query(`INSERT INTO job_outcome_plans
        (organization_id,job_card_id,review_id,generation,version,staff_id,starts_at,ends_at,decision_no,kind,state,target_job_id)
        SELECT $1,$2,$3,1,1,$4,$5,$6,event_no,payload->>'plan',
          CASE payload->>'plan' WHEN 'RELEASE' THEN 'RELEASED' WHEN 'INDEPENDENT' THEN 'LINKED' ELSE 'HELD' END,$8 FROM job_outcome_events
        WHERE organization_id=$1 AND job_card_id=$2 AND review_id=$3 AND action='CONFIRM'
          AND event_no=$7 AND payload->>'plan' IN ('RELEASE','FOLLOW_UP_HOLD','INDEPENDENT')`,[...ref,f.staff,window.nextStart,window.nextEnd,seq-1,target]);
      if (plan.rowCount!==1) conflict();
      await tx.synchronizeCalendarReminder({...anchor,assignedUserId:f.staff,active:false,startsAt:null,
        endsAt:null,version:f.version+1,now:new Date(f.now),reminderLeadMinutes:0});
      const closed=await c.query(`UPDATE job_card_change_requests SET state='CLOSED',resolved_at=$4,
        resolved_by=$5,resolution='PREVIOUS_MEETING_RECORDED',resolution_note=$6
        WHERE organization_id=$1 AND job_card_id=$2 AND id=$3 AND state='OPEN'`,
        [actor.organizationId,f.id,window.request,f.now,f.review?.manager,f.review?.reason]);
      if (closed.rowCount!==1) conflict();
    }
    if (window.kind==='CURRENT_CYCLE') {
      await this.service.materializeLateStartIfBreached(tx,{...anchor,scheduledEndsAt:window.nextEnd,
        scheduleRevisionNo:null,revisionEffectiveAt:null,source:'MUTATION',requestTime:new Date(intent.at)});
    }
    if (window.kind!=='NEVER_ACCEPTED') await tx.recoverOverdueIncidentEpisode({...anchor,
      delayType:'LATE_START',episodeNo:1,recoveredAt:new Date(f.now),recoveryActorUserId:actor.id});
    const details=await c.query(`UPDATE job_card_meeting_details SET meeting_at=$3
      WHERE organization_id=$1 AND job_card_id=$2 AND meeting_at IS NULL AND outcome IS NULL`,
      [actor.organizationId,f.id,actual]);
    if (details.rowCount!==1) conflict();
    const changed=await c.query(`UPDATE job_cards SET status='IN_PROGRESS',version=version+1,
      outcome_origin_id=$3,updated_at=$4 WHERE organization_id=$1 AND id=$2 AND version=$5
      AND started_at IS NULL AND status=$6`,[...ref,f.now,f.version,f.status]);
    if (changed.rowCount!==1) conflict();
    const event='JOB_FIELDS_UPDATED';
    const activity=await tx.appendActivity({...anchor,actorId:actor.id,event,clientActionId:input.clientActionId,
      oldValue:{status:f.status,version:f.version},newValue:{status:'IN_PROGRESS',version:f.version+1}});
    await c.query(`INSERT INTO job_outcome_origins
      (organization_id,job_card_id,review_id,event_no,intent_id,activity_id,lower_at,upper_at,applied_at)
      VALUES ($1,$2,$3,$4,$5,$6,$7,least($8::timestamptz,$9::timestamptz-interval '1 microsecond'),$10)`,
      [...ref,seq,intent.id,activity.id,window.lower,intent.at,window.reset,f.now]);
    return [...extra,...await this.service.appendRealtimeForActivity(tx,{...anchor,activity,event,actorUserId:actor.id,
      jobType:'SALES_MEETING',beforeAssigneeId:f.staff,afterAssigneeId:f.staff,customerId:f.customer})];
  }
}
