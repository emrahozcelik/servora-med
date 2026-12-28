import type { MeetingWindow } from './outcome-meeting.js';
import { createHash } from 'node:crypto';
import { isManagementRole } from '../auth/types.js';
import type { JobCardActor } from './types.js';
import { boundedTrimmedString, isoInstant, uuidString, validation } from './validation.js';

export type OutcomeLine = { id: string; productId: string; name: string; quantity: string; unit: string };
export type OutcomeTarget = 'DELIVERY' | 'NEVER_ACCEPTED' | 'PRIOR_CYCLE' | 'CURRENT_CYCLE';
export type OutcomeReview = {
  id: string; version: number; phase: 'AWAITING_MANAGER' | 'AWAITING_STAFF';
  elsewhere:boolean; source:string; action:string; actual:string|null; evidence:string|null; manager:string|null; plan:string|null; purpose:string|null;
  kind: OutcomeTarget; proof: string; by: string; reason: string; recordedAt?: string; deliveryResult?: string | null;
  priorNegative?: { reason: string; recordedAt: string; deliveryResult?: string | null } | null;
};
export type OutcomeFacts = {
  id: string; version: number; staff: string; customer: string; sale: string | null;
  type: string; status: string; resetRisk:boolean; active: boolean; clear: boolean; revision: number;
  offer: string | null; state: string | null; expired: boolean; past: boolean;
  assignedSince: string; assignmentId: string; saleValid: boolean; items: OutcomeLine[];
  slot?:{generation:number;state:string;version:number;elapsed:boolean};
  review: OutcomeReview | null; applied:OutcomeReview|null; window?:MeetingWindow|null;
};
export type OutcomeAction = 'EXPIRE_HOLD' | 'REQUEST' | 'APPLY' | 'DIRECT_REPORT' | 'RESULT_REPORTED' | 'DECLARE' | 'CONFIRM' | 'RETURN' | 'WITHDRAW' | 'REPORT_NOT_DELIVERED';
export function digest(value: unknown) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

export function outcomePolicy(f: OutcomeFacts, actor: JobCardActor, prerequisitesReady: boolean) {
  const manager = isManagementRole(actor.role) && actor.id !== f.staff;
  const performer = actor.role === 'STAFF' && actor.id === f.staff;
  const state = f.state === 'OPEN' && f.expired ? 'EXPIRED' : f.state;
  const review = f.review;
  const early = review?.source==='EARLY_REPORT';
  const kind = f.type==='PRODUCT_DELIVERY' ? 'DELIVERY' : f.window?.kind;
  const proof = digest([f.id, f.version, f.staff, f.customer, f.sale, f.revision, f.assignmentId,
    f.assignedSince, f.offer, early?'OPEN':state, f.items, f.window,...(f.slot?[f.slot]:[])]);
  const actions: OutcomeAction[] = [];
  // An existing plan must remain resolvable when prerequisites are unavailable.
  if (manager && f.applied?.kind==='PRIOR_CYCLE' && f.slot?.state==='HELD' && f.slot.elapsed) {
    actions.push('EXPIRE_HOLD');
  }
  const valid = prerequisitesReady && f.active && !!f.revision && !!f.assignedSince && !!f.assignmentId && !!kind
    && (kind!=='DELIVERY' || (f.clear && f.items.length>0 && !!f.sale && f.saleValid));
  const newJob = valid && f.status==='NEW' && !!f.offer;
  const eligible = newJob && (kind==='PRIOR_CYCLE' ? state==='OPEN' || state==='EXPIRED'
    : early ? state==='WITHDRAWN' : f.past && f.expired && (state==='DECLINED' || state==='EXPIRED'));
  if (!review && eligible && manager) actions.push('REQUEST');
  if (!review && valid && kind==='CURRENT_CYCLE' && performer) actions.push('DIRECT_REPORT');
  if (!review && newJob && kind!=='PRIOR_CYCLE' && state==='OPEN' && performer) actions.push('RESULT_REPORTED');
  if (review) {
    if (!review.elsewhere && eligible && review.proof===proof && kind===review.kind) {
      if (performer && review.phase==='AWAITING_STAFF') {
        actions.push(kind==='DELIVERY' || (review.action==='CONFIRM' && !!review.actual) ? 'APPLY' : 'DECLARE');
        // V3-FIX-02: an explicit negative answer is not a withdrawal. It keeps
        // the review open as a manager decision and creates no delivery record.
        actions.push('REPORT_NOT_DELIVERED');
      }
      // A negative answer is never the positive declaration: CONFIRM would
      // approve it and open result entry. Only a delivery card may use CONFIRM
      // there, and only to ask the assignee for a new result.
      const negative = review.action==='REPORT_NOT_DELIVERED' || review.action==='WITHDRAW';
      if (manager && review.phase==='AWAITING_MANAGER' && (!negative || kind==='DELIVERY')) actions.push('CONFIRM');
    }
    if (manager) actions.push('RETURN');
    // Withdrawal retracts the actor's own statement, so it needs one. While the
    // module is disabled it stays the only staff escape from an open request.
    if (performer && review.action!=='WITHDRAW' && (!prerequisitesReady || review.phase==='AWAITING_MANAGER')) actions.push('WITHDRAW');
  }
  return {
    resetCheck:prerequisitesReady && manager && f.type==='SALES_MEETING' && f.status==='ACCEPTED' && f.resetRisk,
    jobVersion: f.version, reviewId: review?.id ?? null, reviewVersion: review?.version ?? 0,
    actions, proof, phase: review?.phase ?? f.applied?.phase ?? null, reason: review?.reason ?? f.applied?.reason ?? null,
    kind: review?.kind ?? f.applied?.kind ?? kind ?? null, actual: review?.actual ?? f.applied?.actual ?? null,
    // The conversation's last step, so the client can name who is expected to
    // act without re-deriving it from the phase alone.
    responseAt: review?.action === 'REPORT_NOT_DELIVERED' || review?.action === 'WITHDRAW'
      ? review.recordedAt ?? null : null,
    ...(review?.action==='WITHDRAW' && review.priorNegative ? { withdrawnAnswer: review.priorNegative } : {}),
    ...(review?.action==='CONFIRM' && review.priorNegative && actions.includes('WITHDRAW')
      ? { withdrawalKeepsReview: true } : {}),
    ...(review?.deliveryResult ? { deliveryResult: review.deliveryResult } : {}),
    lastAction: review?.action ?? f.applied?.action ?? null,
    elsewhere: review?.elsewhere === true,
    purpose: review?.purpose ?? f.applied?.purpose ?? null,
    independentTitle:f.window?.target?.title ?? null,
    slotState:f.slot?.state??null, slotGeneration:f.slot?.generation??null,
    plan:review?.plan ?? f.applied?.plan ?? null,
    evidence: review?.evidence ?? f.applied?.evidence ?? null,
    items: actions.length || review ? f.items : [],
  };
}

export function parseOutcome(raw: unknown) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw validation('input');
  const v = raw as Record<string,unknown>;
  const action = v.action;
  const meeting = action==='DIRECT_REPORT' || action==='DECLARE';
  if (!meeting && action!=='EXPIRE_HOLD' && action!=='RESULT_REPORTED' && action!=='CONFIRM' && action !== 'REQUEST' && action !== 'APPLY' && action !== 'RETURN' && action !== 'WITHDRAW' && action !== 'REPORT_NOT_DELIVERED') throw validation('action');
  const fields = ['action','clientActionId','jobVersion','reviewId','reviewVersion','proof','reason'];
  if (action==='REPORT_NOT_DELIVERED') fields.push('deliveryResult');
  if ('deliveryResult' in v && v.deliveryResult!=='ZERO' && v.deliveryResult!=='PARTIAL' && v.deliveryResult!=='UNKNOWN')
    throw validation('deliveryResult');
  if (meeting) fields.push('meetingAt','contact','channel');
  if (action==='RESULT_REPORTED') fields.push('elsewhere');
  if ('elsewhere' in v && v.elsewhere!==true) throw validation('elsewhere');
  if (action==='CONFIRM') fields.push('plan','purpose');
  if (action === 'APPLY') fields.push('lines','physicalDelivery');
  if (Object.keys(v).some(k=>!fields.includes(k))) throw validation('input');
  if (!Number.isSafeInteger(v.jobVersion) || !Number.isSafeInteger(v.reviewVersion)
    || typeof v.proof !== 'string' || !/^[a-f0-9]{64}$/.test(v.proof)) throw validation('version');
  const lines: { id:string; quantity:string; deliveredAt:string }[] = [];
  if (meeting && v.channel !== 'IN_PERSON') throw validation('channel');
  if (v.plan!==undefined && v.plan!=='RELEASE' && v.plan!=='FOLLOW_UP_HOLD' && v.plan!=='INDEPENDENT') throw validation('plan');
  if ('purpose' in v && v.plan!=='INDEPENDENT') throw validation('purpose');
  if (action === 'APPLY' && ('lines' in v || 'physicalDelivery' in v)) {
    if (v.physicalDelivery !== true || !Array.isArray(v.lines) || !v.lines.length) throw validation('physicalDelivery');
    for (const l of v.lines) {
      if (!l || typeof l.quantity !== 'string' || Object.keys(l).sort().join() !== 'deliveredAt,id,quantity') throw validation('lines');
      lines.push({ id: uuidString(l.id,'id'), quantity:l.quantity, deliveredAt:isoInstant(l.deliveredAt,'deliveredAt') });
    }
    lines.sort((a,b)=>a.id.localeCompare(b.id));
  }
  return { action:action as OutcomeAction, clientActionId:uuidString(v.clientActionId,'clientActionId'),
    jobVersion:v.jobVersion as number, reviewVersion:v.reviewVersion as number,
    reviewId:v.reviewId === null ? null : uuidString(v.reviewId,'reviewId'), proof:v.proof,
    meetingAt:meeting?isoInstant(v.meetingAt,'meetingAt'):null,plan:v.plan??null,
    // Keep the original digest for older requests which have no structured answer.
    ...(v.deliveryResult ? {deliveryResult:v.deliveryResult} : {}),
    ...(v.elsewhere===true?{elsewhere:true}:{}),
    purpose:v.plan==='INDEPENDENT'?boundedTrimmedString(v.purpose,'purpose',3,120):null,
    channel:meeting?boundedTrimmedString(v.channel,'channel',1,20):null,
    contact:meeting?boundedTrimmedString(v.contact,'contact',1,255):null,
    reason:boundedTrimmedString(v.reason,'reason',1,2000), lines };
}
