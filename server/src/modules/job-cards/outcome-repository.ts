import { hasDeliveryMarker } from './repository.js';
import { meetingWindow } from './outcome-meeting.js';
import type { PoolClient } from 'pg';
import { AppError } from '../../errors/index.js';
import { deriveDeliveryEvidenceFromHistory, type DeliveryEvidenceHistoryActivity } from './delivery-evidence.js';
import type { JobCardActor } from './types.js';
import type { OutcomeFacts } from './outcome-policy.js';

export function conflict(): never {
  throw new AppError('VERSION_CONFLICT',409,'İş veya sonuç talebi değişti. Kartı yenileyin.');
}
function forbidden(): never {
  throw new AppError('FORBIDDEN',403,'Bu işlem için yetkiniz bulunmuyor.');
}

export async function loadOutcomeFacts(c: PoolClient, user: JobCardActor, id: string, write: boolean, ownIntent?: string) {
  const scope=[user.organizationId,id];
  const snapshot = (await c.query(`SELECT assigned_to,customer_id,delivery_source_sale_id,version,
    (SELECT opened_by FROM job_outcome_reviews WHERE organization_id=$1 AND job_card_id=$2 AND closed_at IS NULL) AS requester
    FROM job_cards WHERE organization_id=$1 AND id=$2`,scope)).rows[0];
  if (!snapshot || user.role==='STAFF' && user.id!==snapshot.assigned_to) forbidden();
  const users=await c.query(`SELECT id,role,is_active FROM users WHERE organization_id=$1
    AND id=ANY($2::uuid[]) ORDER BY id `+(write?'FOR UPDATE':''),[user.organizationId,[user.id,snapshot.assigned_to,snapshot.requester].filter(Boolean)]);
  if (!users.rows.some(u=>u.id===user.id && u.role===user.role && u.is_active)) forbidden();
  if (write) {
    await c.query('SELECT id FROM customers WHERE organization_id=$1 AND id=$2 FOR UPDATE',[user.organizationId,snapshot.customer_id]);
    await c.query(`SELECT id FROM products WHERE organization_id=$1 AND id IN
      (SELECT product_id FROM job_card_delivery_items WHERE organization_id=$1 AND job_card_id=$2)
      ORDER BY id FOR UPDATE`,scope);
    if (snapshot.delivery_source_sale_id) await c.query(
      'SELECT id FROM job_cards WHERE organization_id=$1 AND id=$2 FOR UPDATE',[user.organizationId,snapshot.delivery_source_sale_id]);
    // Lock pair participants in canonical id order before binding a sale version.
    await c.query(`SELECT id FROM job_cards WHERE organization_id=$1
      AND (id=$2 OR sale_source_visit_id=$2) ORDER BY id FOR UPDATE`,scope);
    const locked=await c.query(`SELECT id FROM job_cards WHERE organization_id=$1 AND id=$2 AND assigned_to=$3
      AND version=$4 AND customer_id IS NOT DISTINCT FROM $5::uuid AND delivery_source_sale_id IS NOT DISTINCT FROM $6::uuid FOR UPDATE`,
      [...scope,snapshot.assigned_to,snapshot.version,snapshot.customer_id,snapshot.delivery_source_sale_id]);
    if (!locked.rowCount) conflict();
    await c.query('SELECT id FROM job_card_delivery_items WHERE organization_id=$1 AND job_card_id=$2 ORDER BY id FOR UPDATE',scope);
    const pending=await c.query(`SELECT 1 FROM job_card_lifecycle_intents WHERE organization_id=$1 AND job_card_id=$2
      AND state='PENDING' AND id IS DISTINCT FROM $3::uuid AND expires_at>clock_timestamp() LIMIT 1`,[...scope,ownIntent??null]);
    if (pending.rowCount) conflict();
  }
  const { rows:[f] }=await c.query<OutcomeFacts & { now:string; rawItems:{id:string;deliveredAt:string|null}[] }>(`
    WITH instant AS MATERIALIZED (SELECT clock_timestamp() AS at)
    SELECT j.id,j.version,j.assigned_to AS staff,j.customer_id AS customer,j.delivery_source_sale_id AS sale,
      j.type,j.status,(j.scheduled_at<=instant.at OR EXISTS (SELECT FROM job_card_change_requests WHERE organization_id=$1 AND job_card_id=$2 AND state='OPEN')) AS "resetRisk",instant.at::text AS now, j.scheduled_ends_at<=instant.at AS past,
      greatest(h.changed_at,j.created_at)::text AS "assignedSince",h.id AS "assignmentId",
      o.id AS offer,CASE WHEN o.state='EXPIRED' AND NOT EXISTS (
        SELECT FROM job_card_assignment_offer_notifications n WHERE n.organization_id=j.organization_id
          AND n.offer_id=o.id AND n.kind='ACCEPTANCE_EXPIRED' AND n.sent_at>=o.acceptance_due_at
      ) THEN NULL ELSE o.state END AS state,o.acceptance_due_at<=instant.at AS expired,r.revision_no AS revision,
      (u.is_active AND u.role='STAFF' AND c.status<>'inactive') AS active,
      (j.started_at IS NULL AND j.accepted_at IS NULL AND j.retrospective_recorded_at IS NULL
       AND j.outcome_origin_id IS NULL AND j.staff_completed_at IS NULL
       AND o.assignee_user_id=j.assigned_to AND h.to_user_id=j.assigned_to AND h.source<>'BASELINE'
       AND r.scheduled_at=j.scheduled_at AND r.scheduled_ends_at=j.scheduled_ends_at
       AND NOT EXISTS(SELECT FROM job_card_change_requests WHERE organization_id=$1 AND job_card_id=$2 AND state='OPEN')
       AND NOT EXISTS(SELECT FROM job_card_activity_logs WHERE organization_id=$1 AND job_card_id=$2
           AND event_type IN ('JOB_STARTED','JOB_SUBMITTED_FOR_APPROVAL','JOB_PAST_MEETING_RECORDED'))) AS clear,
      (s.type='SALE' AND s.status='COMPLETED' AND s.manager_approved_at IS NOT NULL AND s.customer_id=j.customer_id
       AND NOT EXISTS(SELECT FROM job_cards z WHERE z.organization_id=$1 AND z.delivery_source_sale_id=s.id AND z.id<>j.id)
       AND NOT EXISTS(SELECT FROM job_card_delivery_items d JOIN products p ON p.organization_id=$1 AND p.id=d.product_id
          WHERE d.organization_id=$1 AND d.job_card_id=$2 AND (NOT p.is_active OR d.delivered_at IS NOT NULL OR d.delivery_purpose<>'SALE'))
       AND NOT EXISTS((SELECT product_id,quantity FROM job_card_sale_items WHERE organization_id=$1 AND job_card_id=s.id
          EXCEPT ALL SELECT product_id,quantity FROM job_card_delivery_items WHERE organization_id=$1 AND job_card_id=$2)
         UNION ALL (SELECT product_id,quantity FROM job_card_delivery_items WHERE organization_id=$1 AND job_card_id=$2
          EXCEPT ALL SELECT product_id,quantity FROM job_card_sale_items WHERE organization_id=$1 AND job_card_id=s.id))) AS "saleValid",
      coalesce(lines.items,'[]') AS items,coalesce(lines.raw,'[]') AS "rawItems",CASE WHEN v.open THEN v.review END AS review,CASE WHEN NOT v.open THEN v.review END AS applied
    FROM job_cards j CROSS JOIN instant
    JOIN users u ON u.organization_id=$1 AND u.id=j.assigned_to
    LEFT JOIN customers c ON c.organization_id=$1 AND c.id=j.customer_id
    LEFT JOIN job_cards s ON s.organization_id=$1 AND s.id=j.delivery_source_sale_id
    LEFT JOIN LATERAL (SELECT * FROM job_card_assignment_history WHERE organization_id=$1 AND job_card_id=$2 ORDER BY changed_at DESC,id DESC LIMIT 1) h ON true
    LEFT JOIN LATERAL (SELECT * FROM job_card_assignment_offers WHERE organization_id=$1 AND job_card_id=$2 ORDER BY opened_at DESC,id DESC LIMIT 1) o ON true
    LEFT JOIN LATERAL (SELECT * FROM job_card_schedule_revisions WHERE organization_id=$1 AND job_card_id=$2 ORDER BY revision_no DESC LIMIT 1) r ON true
    LEFT JOIN LATERAL (SELECT jsonb_agg(jsonb_build_object('id',id,'quantity',quantity::text,'name',product_name_snapshot,'unit',unit,'productId',product_id) ORDER BY id) items,
      jsonb_agg(jsonb_build_object('id',id,'deliveredAt',delivered_at)) raw
      FROM job_card_delivery_items WHERE organization_id=$1 AND job_card_id=$2) lines ON true
    LEFT JOIN LATERAL (SELECT b.closed_at IS NULL AS open,jsonb_build_object('id',b.review_id,'phase',b.phase,'version',b.version,
       'proof',b.proof_hash,'kind',b.kind,'by',b.opened_by,'reason',e.reason,'source',b.source,'action',e.action,
       'recordedAt',e.recorded_at,
       'deliveryResult',e.payload->>'deliveryResult',
       'priorNegative',CASE WHEN e.action IN ('WITHDRAW','CONFIRM') AND b.closed_at IS NULL THEN
         (SELECT jsonb_build_object('reason',prior.reason,'recordedAt',prior.recorded_at,'deliveryResult',prior.payload->>'deliveryResult')
          FROM job_outcome_events prior
          WHERE (prior.organization_id,prior.job_card_id,prior.review_id)=(b.organization_id,b.job_card_id,b.review_id)
            AND prior.event_no<e.event_no AND prior.actor_id=b.staff_id AND prior.action='REPORT_NOT_DELIVERED'
          ORDER BY prior.event_no DESC LIMIT 1) END,
       'elsewhere',e.payload->'elsewhere','purpose',e.payload->>'purpose','plan',e.payload->>'plan','actual',e.actual_at,'evidence',e.payload->>'evidence','manager',
       (SELECT actor_id FROM job_outcome_events WHERE review_id=b.review_id AND organization_id=$1 AND job_card_id=$2
          AND action IN ('REQUEST','CONFIRM') ORDER BY event_no DESC LIMIT 1)) review
       FROM job_outcome_reviews b JOIN job_outcome_events e USING(organization_id,job_card_id,review_id)
       WHERE b.organization_id=$1 AND b.job_card_id=$2 AND (b.closed_at IS NULL OR b.phase='APPLIED') AND e.event_no=b.version) v ON true
    WHERE j.organization_id=$1 AND j.id=$2`,scope);
  if (!f || f.staff!==snapshot.assigned_to || f.version!==snapshot.version) conflict();
  if (write && f.review && f.review.by!==snapshot.requester) conflict();
  if (f.type==='PRODUCT_DELIVERY' && f.clear && f.saleValid) {
    const {rows:activities}=await c.query<DeliveryEvidenceHistoryActivity>(`SELECT event_type AS "eventType",created_at AS "createdAt",
      old_value AS "oldValue",new_value AS "newValue" FROM job_card_activity_logs WHERE organization_id=$1 AND job_card_id=$2
      AND event_type IN ('DELIVERY_ITEM_ADDED','DELIVERY_ITEM_UPDATED','DELIVERY_ITEM_REMOVED','JOB_SUBMITTED_FOR_APPROVAL')`,scope);
    f.clear=!await hasDeliveryMarker(c,user.organizationId,id) && deriveDeliveryEvidenceFromHistory({status:'NEW',staffCompletedAt:null,
      items:f.rawItems.map(l=>({id:l.id,deliveredAt:l.deliveredAt?new Date(l.deliveredAt):null})),activities})===null;
  }
  if (f.applied?.kind==='PRIOR_CYCLE') {
    const slot=await c.query(`SELECT generation,version,state,starts_at<$4::timestamptz+interval '15 minutes' AS elapsed
      FROM job_outcome_plans WHERE organization_id=$1 AND job_card_id=$2 AND review_id=$3 ORDER BY generation DESC LIMIT 1`
      +(write?' FOR UPDATE':''),[...scope,f.applied.id,f.now]);
    f.slot=slot.rows[0];
  }
  if (f.type==='SALES_MEETING' && !f.applied) f.window=await meetingWindow(c,user,f);
  return f;
}
