import { describe, expect, it, vi } from 'vitest';

import { presentActivity } from '../src/modules/job-cards/activity-presenter.js';
import { PostgresJobCardRepository } from '../src/modules/job-cards/repository.js';
import type { ActivityRecord } from '../src/modules/job-cards/repository.js';
import { JobCardService } from '../src/modules/job-cards/service.js';
import {
  JOB_CARD_ACTIVITY_EVENTS,
  type JobCard,
  type JobCardActivityEvent,
  type JobCardActor,
} from '../src/modules/job-cards/types.js';

const createdAt = new Date('2026-07-13T12:00:00.000Z');
const baseRecord = (eventType: JobCardActivityEvent, values: Partial<ActivityRecord> = {}): ActivityRecord => ({
  id: `activity-${eventType}`, jobCardId: 'job-1', actorId: 'staff-1', actorName: 'Ayşe Personel',
  eventType, oldValue: { secret: 'old-secret' }, newValue: { secret: 'new-secret' },
  metadata: { note: 'çok gizli not', secret: 'metadata-secret' }, clientActionId: 'action-secret',
  createdAt, startLocation: null, ...values,
});

const lifecycleCases = [
  ['JOB_PLANNED', 'NEW', 'PLANNED'],
  ['JOB_ACCEPTED', 'NEW', 'ACCEPTED'],
  ['JOB_STARTED', 'ACCEPTED', 'IN_PROGRESS'],
  ['JOB_STARTED', 'PLANNED', 'IN_PROGRESS'],
  ['JOB_SUBMITTED_FOR_APPROVAL', 'IN_PROGRESS', 'WAITING_APPROVAL'],
  ['JOB_APPROVED', 'WAITING_APPROVAL', 'COMPLETED'],
  ['JOB_REVISION_REQUESTED', 'WAITING_APPROVAL', 'REVISION_REQUESTED'],
  ['JOB_APPROVAL_WITHDRAWN', 'WAITING_APPROVAL', 'IN_PROGRESS'],
  ['JOB_RESUMED', 'REVISION_REQUESTED', 'IN_PROGRESS'],
  ['JOB_CANCELLED', 'NEW', 'CANCELLED'],
  ['JOB_CANCELLED', 'ACCEPTED', 'CANCELLED'],
  ['JOB_CANCELLED', 'PLANNED', 'CANCELLED'],
  ['JOB_CANCELLED', 'IN_PROGRESS', 'CANCELLED'],
  ['JOB_CANCELLED', 'REVISION_REQUESTED', 'CANCELLED'],
  ['JOB_CANCELLED', 'WAITING_APPROVAL', 'CANCELLED'],
] as const;

describe('safe JobCard activity presenter', () => {
  it('keeps the canonical activity vocabulary at exactly 45 unique events', () => {
    expect(JOB_CARD_ACTIVITY_EVENTS).toHaveLength(45);
    expect(new Set(JOB_CARD_ACTIVITY_EVENTS).size).toBe(45);
    expect(new Set(JOB_CARD_ACTIVITY_EVENTS)).toEqual(new Set([
      'WEEKLY_REPORT_REMOVED',
      'JOB_CREATED', 'JOB_ASSIGNED', 'JOB_PLANNED', 'JOB_ACCEPTED', 'JOB_STARTED',
      'JOB_SUBMITTED_FOR_APPROVAL', 'JOB_APPROVED', 'JOB_REVISION_REQUESTED',
      'JOB_RESUMED', 'JOB_CANCELLED', 'JOB_FIELDS_UPDATED',
      'DELIVERY_ITEM_ADDED', 'DELIVERY_ITEM_UPDATED', 'DELIVERY_ITEM_REMOVED',
      'NOTE_ADDED', 'MEETING_DETAILS_UPDATED',
      'JOB_APPROVAL_WITHDRAWN',
      'JOB_INVALIDATED',
      'JOB_SUBMISSION_REMINDER_SENT',
      'JOB_SUBMISSION_AUTO_REMINDER_SENT',
      'JOB_SUBMISSION_AUTO_ESCALATION_SENT',
      'SALE_FROM_VISIT_CREATED', 'SALE_DETAILS_UPDATED', 'SALE_ITEM_ADDED', 'SALE_ITEM_UPDATED', 'SALE_ITEM_REMOVED',
      'JOB_EARLY_START_AUTHORIZED',
      'JOB_CHANGE_REQUESTED', 'JOB_CHANGE_REQUEST_RESOLVED',
      'JOB_ASSIGNMENT_OFFER_OPENED', 'JOB_ASSIGNMENT_REMINDER_SENT',
      'JOB_ASSIGNMENT_DECLINED', 'JOB_ASSIGNMENT_RELEASED',
      'JOB_ASSIGNMENT_OFFER_EXPIRED', 'JOB_ASSIGNMENT_OFFER_WITHDRAWN',
      'JOB_OVERDUE_ENDED_BY_EXTENSION',
      'JOB_START_REMINDER_SENT', 'JOB_APPROVAL_WAIT_ALERT_SENT', 'JOB_PENDING_ACCEPTANCE_ALERT_SENT',
      'SALE_DELIVERY_CREATED',
      'JOB_PAST_MEETING_RECORDED',
      'JOB_OUTCOME_REVIEW_REQUESTED', 'JOB_OUTCOME_REVIEW_ANSWERED', 'JOB_OUTCOME_REVIEW_CHANGED',
    ]));
  });

  it('presents JOB_CREATED with NONE details and only public DTO keys', () => {
    const result = presentActivity(baseRecord('JOB_CREATED'));
    expect(result).toEqual({
      id: 'activity-JOB_CREATED', jobCardId: 'job-1', eventType: 'JOB_CREATED',
      actor: { id: 'staff-1', name: 'Ayşe Personel' }, details: { kind: 'NONE' },
      createdAt: createdAt.toISOString(),
    });
    expect(JSON.stringify(result)).not.toMatch(/oldValue|newValue|metadata|clientActionId|gizli|secret/);
  });

  it.each(lifecycleCases)('presents %s as an allowlisted status transition', (eventType, fromStatus, toStatus) => {
    const result = presentActivity(baseRecord(eventType, {
      oldValue: { status: fromStatus, version: 1, note: 'never expose' },
      newValue: { status: toStatus, version: 2, cancelReason: 'never expose' },
    }));
    expect(result.details).toEqual({
      kind: 'STATUS_TRANSITION', fromStatus, toStatus, reason: null,
    });
    expect(JSON.stringify(result)).not.toContain('never expose');
  });

  it('attaches a safe captured location presentation only to JOB_STARTED', () => {
    const result = presentActivity(baseRecord('JOB_STARTED', {
      oldValue: { status: 'ACCEPTED' },
      newValue: { status: 'IN_PROGRESS' },
      startLocation: {
        outcome: 'CAPTURED',
        approximateLabel: 'Kızılay, Çankaya / Ankara',
        accuracyMeters: 24.5,
        capturedAt: new Date('2026-07-21T06:15:30.123Z'),
        geocodingProvider: 'GOOGLE',
        comparison: null,
      },
    }));

    expect(result.details).toEqual({
      kind: 'STATUS_TRANSITION', fromStatus: 'ACCEPTED', toStatus: 'IN_PROGRESS',
      reason: null,
      startLocation: {
        outcome: 'CAPTURED',
        approximateLabel: 'Kızılay, Çankaya / Ankara',
        accuracyMeters: 24.5,
        capturedAt: '2026-07-21T06:15:30.123Z',
        geocodingProvider: 'GOOGLE',
      },
    });
    expect(JSON.stringify(result)).not.toMatch(/latitude|longitude|39\.|32\./);
  });

  it('presents null geocodingProvider when reverse geocoding was not used', () => {
    const result = presentActivity(baseRecord('JOB_STARTED', {
      oldValue: { status: 'ACCEPTED' },
      newValue: { status: 'IN_PROGRESS' },
      startLocation: {
        outcome: 'CAPTURED',
        approximateLabel: null,
        accuracyMeters: 1200,
        capturedAt: new Date('2026-07-21T06:15:30.123Z'),
        geocodingProvider: null,
        comparison: null,
      },
    }));
    expect(result.details).toMatchObject({
      startLocation: {
        outcome: 'CAPTURED',
        geocodingProvider: null,
        approximateLabel: null,
      },
    });
  });

  it('presents a normalized unavailable start location reason', () => {
    const result = presentActivity(baseRecord('JOB_STARTED', {
      oldValue: { status: 'ACCEPTED' },
      newValue: { status: 'IN_PROGRESS' },
      startLocation: { outcome: 'UNAVAILABLE', reason: 'PERMISSION_DENIED' },
    }));

    expect(result.details).toMatchObject({
      kind: 'STATUS_TRANSITION',
      startLocation: { outcome: 'UNAVAILABLE', reason: 'PERMISSION_DENIED' },
    });
  });

  it('presents the SUBMIT comparison only to opted-in readers', () => {
    const classified = baseRecord('JOB_SUBMITTED_FOR_APPROVAL', {
      oldValue: { status: 'IN_PROGRESS' },
      newValue: { status: 'WAITING_APPROVAL' },
      startLocation: {
        outcome: 'CAPTURED',
        approximateLabel: 'Kızılay, Çankaya / Ankara',
        accuracyMeters: 18,
        capturedAt: new Date('2026-07-21T08:37:00.000Z'),
        geocodingProvider: 'GOOGLE',
        comparison: {
          referenceActivityId: 'activity-JOB_STARTED',
          distanceMeters: 1240.5,
          outcome: 'DIFFERENT',
        },
      },
    });
    const GATE = { includeSubmitLocationCapability: true };

    // Ungated readers keep the Slice-1 shape (previous-bundle contract).
    expect(presentActivity(classified).details).toEqual({
      kind: 'STATUS_TRANSITION', fromStatus: 'IN_PROGRESS', toStatus: 'WAITING_APPROVAL',
      reason: null,
      submitLocation: {
        outcome: 'CAPTURED',
        approximateLabel: 'Kızılay, Çankaya / Ankara',
        accuracyMeters: 18,
        capturedAt: '2026-07-21T08:37:00.000Z',
        geocodingProvider: 'GOOGLE',
      },
    });
    // Gated readers receive outcome + distance only.
    expect(presentActivity(classified, GATE).details).toEqual({
      kind: 'STATUS_TRANSITION', fromStatus: 'IN_PROGRESS', toStatus: 'WAITING_APPROVAL',
      reason: null,
      submitLocation: {
        outcome: 'CAPTURED',
        approximateLabel: 'Kızılay, Çankaya / Ankara',
        accuracyMeters: 18,
        capturedAt: '2026-07-21T08:37:00.000Z',
        geocodingProvider: 'GOOGLE',
      },
      submitComparison: { outcome: 'DIFFERENT', distanceMeters: 1240.5 },
    });
    expect(JSON.stringify(presentActivity(classified, GATE))).not.toMatch(/referenceActivity|latitude|longitude/);

    // Records built without comparison never crash the gated projection.
    const legacy = baseRecord('JOB_SUBMITTED_FOR_APPROVAL', {
      oldValue: { status: 'IN_PROGRESS' },
      newValue: { status: 'WAITING_APPROVAL' },
      startLocation: {
        outcome: 'CAPTURED',
        approximateLabel: 'Kızılay',
        accuracyMeters: 18,
        capturedAt: new Date('2026-07-21T08:37:00.000Z'),
        geocodingProvider: null,
        comparison: null,
      },
    });
    expect(presentActivity(legacy, GATE).details).not.toHaveProperty('submitComparison');
  });

  it('presents the SUBMIT snapshot under submitLocation without touching START', () => {
    const submitted = presentActivity(baseRecord('JOB_SUBMITTED_FOR_APPROVAL', {
      oldValue: { status: 'IN_PROGRESS' },
      newValue: { status: 'WAITING_APPROVAL' },
      startLocation: {
        outcome: 'CAPTURED',
        approximateLabel: 'Kızılay, Çankaya / Ankara',
        accuracyMeters: 18,
        capturedAt: new Date('2026-07-21T08:37:00.000Z'),
        geocodingProvider: 'GOOGLE',
        comparison: null,
      },
    }));

    expect(submitted.details).toEqual({
      kind: 'STATUS_TRANSITION', fromStatus: 'IN_PROGRESS', toStatus: 'WAITING_APPROVAL',
      reason: null,
      submitLocation: {
        outcome: 'CAPTURED',
        approximateLabel: 'Kızılay, Çankaya / Ankara',
        accuracyMeters: 18,
        capturedAt: '2026-07-21T08:37:00.000Z',
        geocodingProvider: 'GOOGLE',
      },
    });
    expect(JSON.stringify(submitted)).not.toMatch(/latitude|longitude|39\.|32\./);

    const unavailableSubmit = presentActivity(baseRecord('JOB_SUBMITTED_FOR_APPROVAL', {
      oldValue: { status: 'IN_PROGRESS' },
      newValue: { status: 'WAITING_APPROVAL' },
      startLocation: { outcome: 'UNAVAILABLE', reason: 'TIMEOUT' },
    }));
    expect(unavailableSubmit.details).toMatchObject({
      kind: 'STATUS_TRANSITION',
      submitLocation: { outcome: 'UNAVAILABLE', reason: 'TIMEOUT' },
    });

    // START events never gain a submitLocation key.
    const started = presentActivity(baseRecord('JOB_STARTED', {
      oldValue: { status: 'ACCEPTED' },
      newValue: { status: 'IN_PROGRESS' },
      startLocation: { outcome: 'UNAVAILABLE', reason: 'TIMEOUT' },
    }));
    expect(started.details).not.toHaveProperty('submitLocation');
    expect(unavailableSubmit.details).not.toHaveProperty('startLocation');
  });

  it('allowlists reasons only for revision and cancellation events', () => {
    const revision = presentActivity(baseRecord('JOB_REVISION_REQUESTED', {
      oldValue: { status: 'WAITING_APPROVAL' },
      newValue: { status: 'REVISION_REQUESTED' },
      metadata: { reason: 'Miktarı düzeltin', secret: 'hidden' },
    }));
    expect(revision.details).toEqual({
      kind: 'STATUS_TRANSITION', fromStatus: 'WAITING_APPROVAL',
      toStatus: 'REVISION_REQUESTED', reason: 'Miktarı düzeltin',
    });
    expect(JSON.stringify(revision)).not.toMatch(/hidden|secret|metadata/);

    expect(presentActivity(baseRecord('JOB_CANCELLED', {
      oldValue: { status: 'IN_PROGRESS' },
      newValue: { status: 'CANCELLED' },
      metadata: { reason: '  Müşteri iptal etti  ', secret: 'hidden' },
    })).details).toEqual({
      kind: 'STATUS_TRANSITION', fromStatus: 'IN_PROGRESS',
      toStatus: 'CANCELLED', reason: 'Müşteri iptal etti',
    });
    expect(presentActivity(baseRecord('JOB_STARTED', {
      oldValue: { status: 'ACCEPTED' }, newValue: { status: 'IN_PROGRESS' },
      metadata: { reason: 'must not leak' },
    })).details).toEqual({
      kind: 'STATUS_TRANSITION', fromStatus: 'ACCEPTED',
      toStatus: 'IN_PROGRESS', reason: null,
    });
  });

  it.each([
    42,
    '   ',
    { text: 'nope' },
  ])('returns null reason for malformed revision/cancel metadata %j', (reason) => {
    expect(presentActivity(baseRecord('JOB_REVISION_REQUESTED', {
      oldValue: { status: 'WAITING_APPROVAL' },
      newValue: { status: 'REVISION_REQUESTED' },
      metadata: { reason },
    })).details).toEqual({
      kind: 'STATUS_TRANSITION',
      fromStatus: 'WAITING_APPROVAL',
      toStatus: 'REVISION_REQUESTED',
      reason: null,
    });
    expect(presentActivity(baseRecord('JOB_CANCELLED', {
      oldValue: { status: 'IN_PROGRESS' },
      newValue: { status: 'CANCELLED' },
      metadata: { reason },
    })).details).toEqual({
      kind: 'STATUS_TRANSITION',
      fromStatus: 'IN_PROGRESS',
      toStatus: 'CANCELLED',
      reason: null,
    });
  });

  it.each([
    ['JOB_PLANNED', 'PLANNED', 'PLANNED'],
    ['JOB_ACCEPTED', 'ACCEPTED', 'ACCEPTED'],
    ['JOB_STARTED', 'IN_PROGRESS', 'IN_PROGRESS'],
    ['JOB_STARTED', 'NEW', 'IN_PROGRESS'],
    ['JOB_SUBMITTED_FOR_APPROVAL', 'NEW', 'WAITING_APPROVAL'],
    ['JOB_APPROVED', 'IN_PROGRESS', 'COMPLETED'],
    ['JOB_REVISION_REQUESTED', 'IN_PROGRESS', 'REVISION_REQUESTED'],
    ['JOB_RESUMED', 'NEW', 'IN_PROGRESS'],
    ['JOB_APPROVAL_WITHDRAWN', 'IN_PROGRESS', 'WAITING_APPROVAL'],
  ] as const)('falls back to NONE for semantically incompatible %s transition %s→%s', (
    eventType, fromStatus, toStatus,
  ) => {
    expect(presentActivity(baseRecord(eventType, {
      oldValue: { status: fromStatus }, newValue: { status: toStatus },
    })).details).toEqual({ kind: 'NONE' });
  });

  it.each([
    ['JOB_ASSIGNED', { assignedTo: 'assignee-old', secret: 'old' }, { assignedTo: 'assignee-new', secret: 'new' }, ['assignee']],
    ['JOB_FIELDS_UPDATED', { title: 'Eski', customerId: 'customer-1', internal: 'old' },
      { title: 'Yeni', customerId: 'customer-2', internal: 'new' }, ['title', 'customer']],
  ] as const)('presents %s with only allowlisted changed field names', (eventType, oldValue, newValue, changedFields) => {
    const result = presentActivity(baseRecord(eventType, { oldValue, newValue }));
    expect(result.details).toEqual({ kind: 'FIELDS_UPDATED', changedFields: [...changedFields] });
    expect(JSON.stringify(result)).not.toMatch(/assignee-old|assignee-new|customer-1|customer-2|internal/);
  });

  it('presents D4 schedule mutations with the canonical public field names', () => {
    const result = presentActivity(baseRecord('JOB_FIELDS_UPDATED', {
      oldValue: {
        scheduledAt: '2026-07-20T09:00:00.000Z',
        scheduledEndsAt: '2026-07-20T09:30:00.000Z',
        privateValue: 'old',
      },
      newValue: {
        scheduledAt: '2026-07-20T10:00:00.000Z',
        scheduledEndsAt: '2026-07-20T10:30:00.000Z',
        privateValue: 'new',
      },
    }));

    expect(result.details).toEqual({
      kind: 'FIELDS_UPDATED', changedFields: ['scheduledAt', 'scheduledEndsAt'],
    });
    expect(JSON.stringify(result)).not.toMatch(/T09:00|T09:30|T10:00|T10:30|privateValue|old|new/);
  });

  it.each([
    ['DELIVERY_ITEM_ADDED', 'ADDED', null, { itemId: 'item-1', deliveryPurpose: 'SALE', quantity: 2, productId: 'private-product' }],
    ['DELIVERY_ITEM_UPDATED', 'UPDATED', null, { itemId: 'item-2', deliveryPurpose: 'SAMPLE', quantity: 3, deliveryNote: 'private-note' }],
    ['DELIVERY_ITEM_REMOVED', 'REMOVED', { itemId: 'item-3', productId: 'private-product', quantity: 4 }, null],
  ] as const)('presents %s with allowlisted delivery details', (eventType, operation, oldValue, newValue) => {
    const result = presentActivity(baseRecord(eventType, { oldValue, newValue }));
    expect(result.details).toEqual({
      kind: 'DELIVERY_ITEM', operation, itemId: `item-${operation === 'ADDED' ? 1 : operation === 'UPDATED' ? 2 : 3}`,
      purpose: operation === 'ADDED' ? 'SALE' : operation === 'UPDATED' ? 'SAMPLE' : null,
      quantity: operation === 'ADDED' ? 2 : operation === 'UPDATED' ? 3 : 4,
    });
    expect(JSON.stringify(result)).not.toMatch(/private-product|private-note|productId|deliveryNote/);
  });

  it('presents NOTE_ADDED from noteId metadata without note text', () => {
    const result = presentActivity(baseRecord('NOTE_ADDED', {
      metadata: { noteId: 'note-1', note: 'Hasta hakkında özel not' },
    }));
    expect(result.details).toEqual({ kind: 'NOTE', noteId: 'note-1' });
    expect(JSON.stringify(result)).not.toMatch(/Hasta|özel not|metadata/);
  });

  it('presents meeting changes in canonical field order without persisted values', () => {
    const result = presentActivity(baseRecord('MEETING_DETAILS_UPDATED', {
      oldValue: { meetingSummary: 'Eski gizli özet', outcome: 'NO_DECISION' },
      newValue: { meetingSummary: 'Yeni gizli özet', outcome: 'POSITIVE' },
      metadata: {
        changedFields: ['nextFollowUpAt', 'meetingSummary', 'outcome'],
        meetingSummary: 'Metadata gizli özet',
      },
    }));

    expect(result.details).toEqual({
      kind: 'MEETING_DETAILS',
      changedFields: ['outcome', 'meetingSummary', 'nextFollowUpAt'],
    });
    expect(JSON.stringify(result)).not.toMatch(/Eski|Yeni|Metadata|NO_DECISION|POSITIVE/);
  });

  it('gates the met-contact chip on meeting changes behind the reader opt-in', () => {
    const record = baseRecord('MEETING_DETAILS_UPDATED', {
      metadata: { changedFields: ['metContactId', 'meetingSummary'] },
    });
    // Previous bundles reject unknown changed-field names, so the chip is
    // stripped while the canonical order of the remaining fields is retained.
    expect(presentActivity(record).details).toEqual({
      kind: 'MEETING_DETAILS', changedFields: ['meetingSummary'],
    });
    expect(presentActivity(record, { includeMetContactCapability: true }).details).toEqual({
      kind: 'MEETING_DETAILS', changedFields: ['meetingSummary', 'metContactId'],
    });

    // An event whose only change was the met contact degrades to a plain fact
    // for previous bundles instead of an unknown field name.
    const onlyMet = baseRecord('MEETING_DETAILS_UPDATED', {
      metadata: { changedFields: ['metContactId'] },
    });
    expect(presentActivity(onlyMet).details).toEqual({ kind: 'NONE' });
    expect(presentActivity(onlyMet, { includeMetContactCapability: true }).details).toEqual({
      kind: 'MEETING_DETAILS', changedFields: ['metContactId'],
    });
  });

  it('projects JOB_CHANGE_REQUEST_RESOLVED only for allowlisted resolution values', () => {
    for (const resolution of [
      'CANCELLED',
      'CORRECTED',
      'RESCHEDULED',
      'LINKED_JOB_CREATED',
      'REJECTED',
      'SUPERSEDED',
      'ACKNOWLEDGED_ONLY',
    ] as const) {
      const result = presentActivity(baseRecord('JOB_CHANGE_REQUEST_RESOLVED', {
        actorId: 'manager-1',
        actorName: 'Müdür',
        metadata: {
          requestId: 'req-1',
          resolution,
          linkedJobCardId: null,
          secret: 'never-leak',
        },
      }));
      expect(result.details).toEqual({
        kind: 'CHANGE_REQUEST_RESOLVED',
        resolution,
      });
      expect(JSON.stringify(result)).not.toMatch(/req-1|never-leak|metadata/);
    }

    for (const metadata of [
      null,
      {},
      { requestId: 'req-1' },
      { requestId: 'req-1', resolution: null },
      { requestId: 'req-1', resolution: 42 },
      { requestId: 'req-1', resolution: 'UNKNOWN_RESOLUTION' },
    ]) {
      expect(presentActivity(baseRecord('JOB_CHANGE_REQUEST_RESOLVED', { metadata })).details)
        .toEqual({ kind: 'NONE' });
    }
  });

  it('keeps the other assignment offer facts as plain facts', () => {
    expect(presentActivity(baseRecord('JOB_ASSIGNMENT_OFFER_OPENED', {
      metadata: { offerId: 'offer-1', reasonCode: 'SCHEDULE_CONFLICT', reasonText: 'x' },
    })).details).toEqual({ kind: 'NONE' });
    expect(presentActivity(baseRecord('JOB_ASSIGNMENT_OFFER_WITHDRAWN', {
      metadata: { offerId: 'offer-1', reasonCode: 'RESCHEDULED', reasonText: 'x' },
    })).details).toEqual({ kind: 'NONE' });
  });

  const MANAGER_VIEW = { viewer: { id: 'manager-1', role: 'MANAGER' as const } };

  it.each([
    ['JOB_ASSIGNMENT_DECLINED', 'DECLINED'],
    ['JOB_ASSIGNMENT_RELEASED', 'RELEASED'],
  ] as const)('projects %s with the assignee reason code and text', (eventType, decision) => {
    const result = presentActivity(baseRecord(eventType, {
      metadata: {
        offerId: 'offer-1',
        reasonCode: 'SCHEDULE_CONFLICT',
        reasonText: '  Onumuzdeki haftaya ziyaret saglanacak  ',
      },
    }), MANAGER_VIEW);
    expect(result.details).toEqual({
      kind: 'ASSIGNMENT_DECISION',
      decision,
      reasonCode: 'SCHEDULE_CONFLICT',
      reasonText: 'Onumuzdeki haftaya ziyaret saglanacak',
      suggestedSolution: null,
      proposedScheduledAt: null,
    });
    // The offer id and any other metadata stay server-side.
    expect(JSON.stringify(result)).not.toMatch(/offer-1|metadata/);
  });

  it('projects the JOB-012 proposed time with the same reason scope', () => {
    const record = baseRecord('JOB_ASSIGNMENT_DECLINED', {
      actorId: 'staff-1',
      metadata: {
        offerId: 'offer-1',
        reasonCode: 'SCHEDULE_CONFLICT',
        reasonText: 'Aynı saatte başka bir teslimim var.',
        proposedScheduledAt: '2026-11-25T09:00:00.000Z',
      },
    });
    expect(presentActivity(record, MANAGER_VIEW).details).toEqual({
      kind: 'ASSIGNMENT_DECISION',
      decision: 'DECLINED',
      reasonCode: 'SCHEDULE_CONFLICT',
      reasonText: 'Aynı saatte başka bir teslimim var.',
      suggestedSolution: null,
      proposedScheduledAt: '2026-11-25T09:00:00.000Z',
    });
    expect(presentActivity(record, { viewer: { id: 'staff-1', role: 'STAFF' } }).details)
      .toMatchObject({ proposedScheduledAt: '2026-11-25T09:00:00.000Z' });
    // A malformed instant degrades to null instead of a raw client string.
    expect(presentActivity(baseRecord('JOB_ASSIGNMENT_DECLINED', {
      metadata: { offerId: 'offer-1', reasonCode: 'SCHEDULE_CONFLICT', proposedScheduledAt: 'later' },
    }), MANAGER_VIEW).details).toMatchObject({ proposedScheduledAt: null });
  });

  it('projects the RESCUE-002 suggestion with the same answer scope', () => {
    const record = baseRecord('JOB_ASSIGNMENT_RELEASED', {
      actorId: 'staff-1',
      metadata: {
        offerId: 'offer-1',
        reasonCode: 'OUT_OF_TOWN',
        reasonText: 'Şehir dışındayım.',
        suggestedSolution: 'RESCHEDULE_SELF',
        proposedScheduledAt: '2026-11-25T09:00:00.000Z',
      },
    });
    expect(presentActivity(record, MANAGER_VIEW).details).toEqual({
      kind: 'ASSIGNMENT_DECISION',
      decision: 'RELEASED',
      reasonCode: 'OUT_OF_TOWN',
      reasonText: 'Şehir dışındayım.',
      suggestedSolution: 'RESCHEDULE_SELF',
      proposedScheduledAt: '2026-11-25T09:00:00.000Z',
    });
    expect(presentActivity(record, { viewer: { id: 'staff-1', role: 'STAFF' } }).details)
      .toMatchObject({ suggestedSolution: 'RESCHEDULE_SELF' });
    expect(presentActivity(record, { viewer: { id: 'staff-2', role: 'STAFF' } }).details)
      .toMatchObject({
        reasonCode: null,
        reasonText: null,
        suggestedSolution: null,
        proposedScheduledAt: null,
      });
    // An unknown stored value degrades to null instead of a raw client string.
    expect(presentActivity(baseRecord('JOB_ASSIGNMENT_RELEASED', {
      metadata: {
        offerId: 'offer-1',
        reasonCode: 'OUT_OF_TOWN',
        suggestedSolution: 'NOT_A_SOLUTION',
      },
    }), MANAGER_VIEW).details).toMatchObject({ suggestedSolution: null });
  });

  it.each([
    ['an unknown reason code', { offerId: 'offer-1', reasonCode: 'NOT_A_CODE', reasonText: 'Depo eksik.' }, 'Depo eksik.'],
    ['a missing reason code', { offerId: 'offer-1', reasonText: 'Depo eksik.' }, 'Depo eksik.'],
    ['a non-string reason code', { offerId: 'offer-1', reasonCode: 42, reasonText: 'Depo eksik.' }, 'Depo eksik.'],
    ['a non-object metadata', null, null],
  ] as const)('projects a null reason code for %s', (_label, metadata, reasonText) => {
    // Each member is parsed on its own: a bad code never discards usable text.
    expect(presentActivity(baseRecord('JOB_ASSIGNMENT_DECLINED', { metadata }), MANAGER_VIEW).details).toEqual({
      kind: 'ASSIGNMENT_DECISION',
      decision: 'DECLINED',
      reasonCode: null,
      reasonText,
      suggestedSolution: null,
      proposedScheduledAt: null,
    });
  });

  it('projects a valid code with no usable text as a null reason text', () => {
    expect(presentActivity(baseRecord('JOB_ASSIGNMENT_RELEASED', {
      metadata: { offerId: 'offer-1', reasonCode: 'ON_LEAVE', reasonText: '   ' },
    }), MANAGER_VIEW).details).toEqual({
      kind: 'ASSIGNMENT_DECISION',
      decision: 'RELEASED',
      reasonCode: 'ON_LEAVE',
      reasonText: null,
      suggestedSolution: null,
      proposedScheduledAt: null,
    });
    expect(presentActivity(baseRecord('JOB_ASSIGNMENT_RELEASED', {
      metadata: { offerId: 'offer-1', reasonCode: 'ON_LEAVE', reasonText: 7 },
    }), MANAGER_VIEW).details).toEqual({
      kind: 'ASSIGNMENT_DECISION',
      decision: 'RELEASED',
      reasonCode: 'ON_LEAVE',
      reasonText: null,
      suggestedSolution: null,
      proposedScheduledAt: null,
    });
  });

  it('shows a Staff decline reason only to management and to the Staff member who declined', () => {
    const record = baseRecord('JOB_ASSIGNMENT_DECLINED', {
      actorId: 'staff-1',
      metadata: { offerId: 'offer-1', reasonCode: 'ON_LEAVE', reasonText: 'Yarın izinliyim' },
    });
    const withReason = {
      kind: 'ASSIGNMENT_DECISION', decision: 'DECLINED', reasonCode: 'ON_LEAVE', reasonText: 'Yarın izinliyim',
      suggestedSolution: null, proposedScheduledAt: null,
    };
    const withoutReason = {
      kind: 'ASSIGNMENT_DECISION', decision: 'DECLINED', reasonCode: null, reasonText: null,
      suggestedSolution: null, proposedScheduledAt: null,
    };
    expect(presentActivity(record, MANAGER_VIEW).details).toEqual(withReason);
    expect(presentActivity(record, { viewer: { id: 'admin-1', role: 'ADMIN' } }).details).toEqual(withReason);
    expect(presentActivity(record, { viewer: { id: 'staff-1', role: 'STAFF' } }).details).toEqual(withReason);
    // A later assignee of the same card does not read the previous Staff member's reason.
    expect(presentActivity(record, { viewer: { id: 'staff-2', role: 'STAFF' } }).details).toEqual(withoutReason);
    // Fail closed without a known reader.
    expect(presentActivity(record).details).toEqual(withoutReason);
  });

  it.each([
    ['JOB_STARTED', { status: 'UNKNOWN' }, { status: 'IN_PROGRESS' }, null],
    ['JOB_ASSIGNED', { assignedTo: 4 }, { assignedTo: 'staff-2' }, null],
    ['JOB_FIELDS_UPDATED', { internal: 'old' }, { internal: 'new' }, null],
    ['DELIVERY_ITEM_ADDED', null, { itemId: '', deliveryPurpose: 'SALE', quantity: 2 }, null],
    ['DELIVERY_ITEM_ADDED', null, { itemId: 'item-1', quantity: 2 }, null],
    ['DELIVERY_ITEM_UPDATED', null, { itemId: 'item-1', deliveryPurpose: 'INVALID', quantity: 2 }, null],
    ['DELIVERY_ITEM_UPDATED', null, { itemId: 'item-1', deliveryPurpose: 'SALE', quantity: 0 }, null],
    ['DELIVERY_ITEM_REMOVED', { itemId: 'item-1', quantity: '2' }, null, null],
    ['NOTE_ADDED', null, null, { noteId: 42, note: 'private' }],
    ['NOTE_ADDED', null, null, { noteId: '   ', note: 'private' }],
  ] as const)('falls back to NONE for malformed %s persisted details', (eventType, oldValue, newValue, metadata) => {
    expect(presentActivity(baseRecord(eventType, { oldValue, newValue, metadata })).details)
      .toEqual({ kind: 'NONE' });
  });

  it('projects a nullable actor without leaking actor persistence fields', () => {
    expect(presentActivity(baseRecord('JOB_CREATED', { actorId: null, actorName: null })).actor).toBeNull();
  });
});

describe('paginated JobCard activity repository', () => {
  it('returns total and newest-first activity rows with actor names', async () => {
    const calls: Array<{ sql: string; values: unknown[] }> = [];
    const pool = { query: async (sql: string, values: unknown[] = []) => {
      calls.push({ sql, values });
      if (sql.includes('COUNT(*)')) return { rows: [{ total: 7 }] };
      return { rows: [{
        id: 'activity-1', job_card_id: 'job-1', actor_id: 'staff-1', actor_name: 'Ayşe Personel',
        event_type: 'JOB_STARTED', old_value: { status: 'PLANNED' },
        new_value: { status: 'IN_PROGRESS' }, metadata: { private: true },
        client_action_id: 'private-action', created_at: createdAt,
      }] };
    } };

    const result = await new PostgresJobCardRepository(pool as never)
      .listActivity('org-1', 'job-1', { limit: 2, offset: 3 });

    expect(result).toMatchObject({ total: 7, limit: 2, offset: 3 });
    expect(result.items[0]).toMatchObject({ actorId: 'staff-1', actorName: 'Ayşe Personel' });
    expect(calls).toHaveLength(2);
    expect(calls[0]!.sql).toContain('organization_id=$1 AND job_card_id=$2');
    expect(calls[0]!.values).toEqual(['org-1', 'job-1']);
    expect(calls[1]!.sql).toContain('LEFT JOIN users u');
    expect(calls[1]!.sql).toContain('LEFT JOIN job_action_locations l');
    expect(calls[1]!.sql).toContain('u.organization_id = a.organization_id AND u.id = a.actor_id');
    expect(calls[1]!.sql).toContain('ORDER BY a.created_at DESC, a.id DESC');
    expect(calls[1]!.sql).toContain('LIMIT $3 OFFSET $4');
    expect(calls[1]!.values).toEqual(['org-1', 'job-1', 2, 3]);
  });
});

describe('JobCard activity service scope', () => {
  const staff: JobCardActor = { id: 'staff-1', organizationId: 'org-1', role: 'STAFF' };
  const ownJob: JobCard = {
    id: 'job-1', organizationId: 'org-1', type: 'PRODUCT_DELIVERY', status: 'NEW', version: 1,
    title: 'Teslim', description: null, customerId: 'customer-1', contactId: null,
    assignedTo: 'staff-1', createdBy: 'staff-1', priority: 'normal', dueDate: null,
    scheduledAt: null,
  };

  it('projects a canonical page after enforcing Staff visibility and organization scope', async () => {
    const findJobCardDetail = vi.fn().mockResolvedValue({
      ...ownJob, assignee: { id: 'staff-1', name: 'Staff One' },
      customer: { id: 'customer-1', name: 'Demo Klinik' }, contact: null,
      lifecycle: {
        createdAt: '2026-07-13T10:00:00.000Z',
        acceptedAt: null, acceptedBy: null, startedAt: null, submittedAt: null, submittedBy: null,
        submissionNote: null, approvedAt: null, approvedBy: null, approvalNote: null,
        revisionRequestedAt: null, revisionRequestedBy: null, revisionReason: null,
        cancelledAt: null, cancelledBy: null, cancelReason: null, cancelledFromStatus: null,
      },
    });
    const listActivity = vi.fn().mockResolvedValue({
      items: [baseRecord('JOB_CREATED')], total: 1, limit: 5, offset: 2,
    });
    const service = new JobCardService({ findJobCardDetail, listActivity } as never);

    const result = await service.listActivity(staff, 'job-1', { limit: 5, offset: 2 });

    expect(findJobCardDetail).toHaveBeenCalledWith('org-1', 'job-1');
    expect(listActivity).toHaveBeenCalledWith('org-1', 'job-1', { limit: 5, offset: 2 });
    expect(result).toEqual({
      items: [expect.objectContaining({ eventType: 'JOB_CREATED', details: { kind: 'NONE' } })],
      total: 1, limit: 5, offset: 2,
    });
    expect(JSON.stringify(result)).not.toMatch(/oldValue|newValue|metadata|clientActionId|secret|gizli/);
  });

  it('hides another Staff user assignment without querying activity', async () => {
    const findJobCardDetail = vi.fn().mockResolvedValue({
      ...ownJob, assignedTo: 'staff-2', assignee: { id: 'staff-2', name: 'Staff Two' },
      customer: { id: 'customer-1', name: 'Demo Klinik' }, contact: null,
    });
    const listActivity = vi.fn();
    const service = new JobCardService({ findJobCardDetail, listActivity } as never);

    await expect(service.listActivity(staff, 'job-1', { limit: 50, offset: 0 }))
      .rejects.toMatchObject({ code: 'JOB_CARD_NOT_FOUND', statusCode: 404 });
    expect(listActivity).not.toHaveBeenCalled();
  });
});
