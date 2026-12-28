import { requiresMandatoryFollowUpProposal } from '../src/modules/job-cards/follow-up-policy.js';
import { describe, expect, it } from 'vitest';
import { UNSUCCESSFUL_VISIT_REASON_CODES } from '../src/modules/job-cards/types.js';
import { type DraftPatch, effectPreview, emptyDraft, evaluateDraft, prepareDraft } from '../src/modules/job-cards/meeting-draft.js';
import { parseMeetingDetailsPatch } from '../src/modules/job-cards/meeting-details-input.js';
import { meetingDetailsUpdateRequestHash } from '../src/modules/job-cards/critical-action-request-hash.js';

const job = { engagementKind: 'FOLLOW_UP', version: 3,
  customerId: '11111111-1111-4111-8111-111111111111', assignedTo: '22222222-2222-4222-8222-222222222222' };
const meetingAt = '2026-12-03T10:30:00+03:00';
const meeting = { meetingAt, meetingSummary: 'Visit', nextFollowUpAt: null, outcome: null };
const now = new Date('2026-12-03T10:35:00+03:00');
const tz = 'Europe/Istanbul';
const held = { ...emptyDraft, occurrence: 'HELD', typedOutcome: 'INTERESTED',
  requestedChannel: 'ON_SITE', followUpIntent: 'CONFIRM_ROUTINE_PLAN' };
const command = { expectedVersion: 3, clientActionId: job.customerId };

describe('First typed declaration over a legacy unsuccessful visit', () => {
  const legacy = { ...meeting, meetingAt: null, outcome: 'FOLLOW_UP_REQUIRED' as const,
    unsuccessfulReason: 'CONTACT_BUSY' as const };

  it.each(UNSUCCESSFUL_VISIT_REASON_CODES)('preserves omitted %s without inventing a projection', reason => {
    const current = { ...legacy, unsuccessfulReason: reason };
    const input = parseMeetingDetailsPatch({ ...command, draft: { occurrence: 'NOT_HELD' } }, true);
    const saved = prepareDraft(job, current, current, input, tz, now);
    expect(saved.draft.notHeldReason).toBe(reason);
    expect(saved.fields).toContain('notHeldReason');
    expect(saved).toMatchObject({ outcome: null, unsuccessfulReason: null, readiness: { cell: 'T' } });
    if (reason === 'OTHER') expect(saved.readiness.fields).toContain('otherExplanation');
  });

  it('respects explicit clearing and replacement and never restores a cleared typed reason', () => {
    for (const notHeldReason of [null, 'REQUESTED_LATER']) {
      const input = { ...command, draft: { occurrence: 'NOT_HELD', notHeldReason } };
      expect(prepareDraft(job, legacy, legacy, input, tz, now).draft.notHeldReason).toBe(notHeldReason);
    }
    const typed = { ...legacy, draft: { ...emptyDraft, occurrence: 'NOT_HELD' } };
    expect(prepareDraft(job, typed, legacy, { ...command, draft: {} }, tz, now).draft.notHeldReason).toBeNull();
  });

  it('requires an explicit clear when changing an unsuccessful visit to HELD', () => {
    const input = { ...command, draft: { occurrence: 'HELD', typedOutcome: 'INTERESTED' } };
    expect(() => prepareDraft(job, legacy, meeting, input, tz, now)).toThrow('notHeldReason');
    expect(prepareDraft(job, legacy, meeting, { ...command, draft: { ...held, notHeldReason: null } },
      tz, now).draft.notHeldReason).toBeNull();
  });
});

describe('ENG-A2.2-B', () => {
  it.each([
    [null, '816cda9379cc24578a4667da8ea6b48953c61334d2f1faaa44a9aed2abed18e3'],
    ['2026-12-10T11:00:00+03:00', '2bd1169601bfe46ebb80d52f39cdc866ccdb84edf0bb564867535234f15e69e6'],
    ['2026-12-10T11:15:00+03:00', 'd3b49846f67a45d7697f728cdf652e6371d97b73dead509123a27e67cb264ca5'],
  ])('reproduces §6.2 from normalized inputs %s', (customerConfirmedAt, signature) => {
    const draft = { ...held, typedOutcome: 'DECISION_PENDING', customerConfirmedAt,
      followUpIntent: customerConfirmedAt ? 'REQUEST_FOLLOW_UP' : 'CONFIRM_ROUTINE_PLAN' };
    expect(effectPreview(job, draft, meetingAt, tz, 7).confirmation.signature).toBe(signature);
    expect(evaluateDraft(job, meeting, draft, tz, now).cell).toBe('T');
  });

  it('binds effect inputs independently of version and text', () => {
    const state = evaluateDraft(job, meeting, held, tz, now);
    expect(state.cell).toBe('G14');
    const saved = state.preview!.confirmation;
    expect(evaluateDraft({ ...job, version: 9 }, { ...meeting, meetingSummary: 'edited' },
      held, tz, now, saved).confirmed).toBe(true);
    expect(evaluateDraft({ ...job, assignedTo: job.customerId }, meeting, held, tz, now, saved).confirmed).toBe(false);
    expect(evaluateDraft(job, meeting, held, 'UTC', now, saved).confirmed).toBe(false);
    expect(evaluateDraft(job, meeting, held, tz, now, { ...saved, policyVersion: 2 }).confirmed).toBe(false);
    expect(effectPreview(job, held, meetingAt, tz, 14, 90).confirmation.signature).not.toBe(saved.signature);
    expect(evaluateDraft(job, meeting, { ...held, customerConfirmedAt: '2026-12-10T08:00:00Z' },
      tz, now, saved).confirmed).toBe(false);
  });

  it('rejects every residual HELD field and allows an incomplete OTHER reason', () => {
    const draft = { ...held, occurrence: 'NOT_HELD', typedOutcome: null, notHeldReason: 'OTHER' };
    const cleared = { ...meeting, meetingAt: null };
    for (const extra of [{ meetingAt }, { metContactId: job.customerId }, { nextFollowUpAt: meetingAt }]) {
      expect(() => evaluateDraft(job, { ...cleared, ...extra }, draft, tz, now)).toThrow();
    }
    expect(() => evaluateDraft(job, cleared, { ...draft, typedOutcome: 'OTHER' }, tz, now)).toThrow();
    expect(evaluateDraft(job, cleared, draft, tz, now)).toMatchObject({ cell: 'T', projection: null, fields: ['otherExplanation'] });
    expect(evaluateDraft(job, cleared, { ...draft, otherExplanation: 'closed' }, tz, now))
      .toMatchObject({ cell: 'G7', projection: { outcome: 'FOLLOW_UP_REQUIRED', unsuccessfulReason: 'OTHER' } });
  });

  it('only stores a routine POSITIVE after explicit confirmation of the saved preview', () => {
    const first = prepareDraft(job, meeting, meeting, { ...command, draft: held }, tz, now);
    expect(first.outcome).toBeNull();
    const confirmEffect = first.readiness.preview!.confirmation;
    const input = { ...command, expectedVersion: 4, draft: { confirmEffect } };
    const next = { ...job, version: 4 };
    const current = { ...meeting, draft: held };
    expect(prepareDraft(next, current, meeting, input, tz, now).outcome).toBe('POSITIVE');
    expect(() => prepareDraft(next, current, meeting, {
      ...input, draft: { confirmEffect, requestedChannel: null },
    }, tz, now)).toThrow();
  });

  it('prevents lossy or contradictory writes', () => {
    const demo = { ...job, engagementKind: 'PRODUCT_DEMO' };
    const noFollow = { ...held, requestedChannel: null, followUpIntent: 'NO_ADDITIONAL_FOLLOW_UP' };
    expect(evaluateDraft(demo, meeting, noFollow, tz, now).cell).toBe('G0');
    expect(() => evaluateDraft(demo, meeting, held, tz, now)).toThrow();
    expect(() => evaluateDraft(job, meeting, { ...held, typedOutcome: 'NONCOMMERCIAL_COMPLETED' }, tz, now)).toThrow();
    expect(evaluateDraft(job, meeting, { ...held, requestedChannel: 'PHONE' }, tz, now).cell).toBe('T');
    expect(() => prepareDraft(job, meeting, meeting, { ...command, draft: held, outcome: 'NO_DECISION' }, tz, now)).toThrow();
  });

  it('negotiates typed writes and binds omitted versus cleared fields to the receipt', () => {
    const body = { ...command, draft: { occurrence: 'HELD', preferredAt: null } };
    expect(() => parseMeetingDetailsPatch(body)).toThrow();
    expect(() => parseMeetingDetailsPatch({ ...body, draft: { detailFormat: 1 } }, true)).toThrow();
    const hash = (draft: object) => meetingDetailsUpdateRequestHash(job.customerId,
      parseMeetingDetailsPatch({ ...command, draft }, true));
    expect(hash(body.draft)).toBe(hash({ preferredAt: null, occurrence: 'HELD' }));
    expect(hash(body.draft)).not.toBe(hash({ occurrence: 'HELD' }));
  });
});

describe('ENG-B.1 D03-1 pending decisions', () => {
  const pending = { ...held, typedOutcome: 'DECISION_PENDING' };
  const root = { ...job, meetingSource: 'ROUTINE_ROOT' as const };
  it('previews a blank intent without selecting it and requires explicit confirmation', () => {
    const draft = { ...pending, followUpIntent: null };
    const state = evaluateDraft(root, meeting, draft, tz, now);
    expect(state).toMatchObject({ cell: 'T', fields: ['followUpIntent'], confirmed: false,
      projection: null, preview: { plan: { flexibleDays: 7 } } });
    const confirmEffect = state.preview!.confirmation;
    const current = { ...meeting, draft };
    expect(() => prepareDraft(root, current, meeting, { ...command, draft: { confirmEffect } }, tz, now)).toThrow();
    const result = prepareDraft(root, current, meeting, { ...command, draft: {
      followUpIntent: 'CONFIRM_ROUTINE_PLAN', confirmEffect,
    } }, tz, now);
    expect(result).toMatchObject({ outcome: 'NO_DECISION', readiness: { cell: 'G7', confirmed: true } });
    const visit = { type: 'SALES_MEETING' as const, engagementKind: 'FOLLOW_UP' as const, outcome: 'NO_DECISION' as const };
    expect(requiresMandatoryFollowUpProposal(visit)).toBe(false);
    expect(requiresMandatoryFollowUpProposal({ ...visit, draft: pending })).toBe(false);
    expect(requiresMandatoryFollowUpProposal({ ...visit, draft: pending, confirmation: result.confirmation })).toBe(true);
  });

  it('keeps unsupported sources, phone and distinct decisions out of routine continuation', () => {
    for (const meetingSource of ['UNKNOWN_LEGACY', 'NON_ROUTINE', 'HISTORICAL_MEMBER'] as const) {
      expect(evaluateDraft({ ...job, meetingSource }, meeting, pending, tz, now).preview).toBeNull();
    }
    for (const change of [{ requestedChannel: 'PHONE' }, { typedOutcome: 'NOT_INTERESTED' },
      { requestedChannel: null, followUpIntent: 'NO_ADDITIONAL_FOLLOW_UP' },
      { requestedChannel: null, followUpIntent: 'REQUEST_ROUTINE_END', endRequestReason: 'Closed' }]) {
      expect(evaluateDraft(root, meeting, { ...pending, ...change }, tz, now).preview).toBeNull();
    }
  });
});

describe('ENG-B.1 D03-2 interest without a follow-up intent', () => {
  const draft = { ...held, followUpIntent: null };
  it.each([
    { engagementKind: 'CUSTOMER_VISIT', meetingSource: 'ROUTINE_ROOT' as const },
    { engagementKind: 'FOLLOW_UP', meetingSource: 'ACTIVE_MEMBER' as const },
  ])('requires an explicit choice and matching confirmation on $meetingSource', context => {
    const visit = { ...job, ...context };
    const current = { ...meeting, draft };
    const state = evaluateDraft(visit, meeting, draft, tz, now);
    expect(state).toMatchObject({ cell: 'T', projection: null, confirmed: false, ready: false,
      fields: ['followUpIntent'], preview: { plan: { flexibleDays: 14, fixedAt: null } } });
    const confirmEffect = state.preview!.confirmation;
    const patch = (changes: DraftPatch) =>
      prepareDraft(visit, current, meeting, { ...command, draft: changes }, tz, now);
    expect(() => patch({ confirmEffect })).toThrow();
    expect(() => patch({ followUpIntent: 'REQUEST_FOLLOW_UP', confirmEffect })).toThrow();
    expect(() => patch({ followUpIntent: 'CONFIRM_ROUTINE_PLAN', typedOutcome: 'DECISION_PENDING', confirmEffect })).toThrow();
    expect(patch({ followUpIntent: 'CONFIRM_ROUTINE_PLAN' })).toMatchObject({
      outcome: null, confirmation: null, readiness: { confirmed: false, fields: ['confirmEffect'] },
    });
    expect(patch({ followUpIntent: 'CONFIRM_ROUTINE_PLAN', confirmEffect })).toMatchObject({
      outcome: 'POSITIVE', readiness: { cell: 'G14', confirmed: true },
    });
    const fixedAt = '2099-01-20T12:00:00.000Z';
    expect(evaluateDraft(visit, meeting, { ...draft, customerConfirmedAt: fixedAt }, tz, now).preview?.plan)
      .toMatchObject({ targetForm: 'FIXED', fixedAt, flexibleDays: null });
  });

  it('excludes unverified sources, incomplete details, phone and explicit alternative decisions', () => {
    for (const meetingSource of [undefined, 'UNKNOWN_LEGACY', 'NON_ROUTINE', 'HISTORICAL_MEMBER'] as const) {
      expect(evaluateDraft({ ...job, meetingSource }, meeting, draft, tz, now).preview).toBeNull();
    }
    const member = { ...job, meetingSource: 'ACTIVE_MEMBER' as const };
    expect(evaluateDraft(member, { ...meeting, meetingAt: null }, draft, tz, now).preview).toBeNull();
    for (const change of [{ requestedChannel: 'PHONE' },
      { requestedChannel: null, followUpIntent: 'NO_ADDITIONAL_FOLLOW_UP' },
      { requestedChannel: null, followUpIntent: 'REQUEST_ROUTINE_END', endRequestReason: 'Closed' }]) {
      expect(evaluateDraft(member, meeting, { ...draft, ...change }, tz, now).preview).toBeNull();
    }
  });
});

describe('D03-3/4 controlled manager decisions', () => {
  const member = { ...job, meetingSource: 'ACTIVE_MEMBER' as const, routineReview: true };
  const missing = { ...emptyDraft, occurrence: 'NOT_HELD', notHeldReason: 'OTHER', followUpIntent: 'REQUEST_ROUTINE_END' };
  const absent = { ...meeting, meetingAt: null };
  it('requires separate explanations for absence and termination', () => {
    expect(evaluateDraft(member, absent, missing, tz, now)).toMatchObject({
      cell: 'T', fields: ['otherExplanation', 'endRequestReason'], projection: null });
    const explained = { ...missing, otherExplanation: 'Clinic closed' };
    expect(evaluateDraft(member, absent, explained, tz, now).fields).toEqual(['endRequestReason']);
    expect(evaluateDraft(member, absent, { ...explained, endRequestReason: 'No further visits' }, tz, now))
      .toMatchObject({ cell: 'GY', preview: null, confirmed: false });
    expect(() => evaluateDraft(member, absent, { ...explained, followUpIntent: 'NO_ADDITIONAL_FOLLOW_UP',
      endRequestReason: 'No further visits' }, tz, now)).toThrow();
  });

  it('keeps OTHER distinct from a terminal request and preserves the source gate', () => {
    const draft = { ...emptyDraft, occurrence: 'HELD', typedOutcome: 'OTHER',
      otherExplanation: 'Product line changed', followUpIntent: 'NO_ADDITIONAL_FOLLOW_UP' };
    expect(evaluateDraft(member, meeting, draft, tz, now)).toMatchObject({
      cell: 'GY', preview: null, projection: { outcome: null } });
    for (const meetingSource of ['UNKNOWN_LEGACY', 'NON_ROUTINE', 'HISTORICAL_MEMBER', undefined] as const) {
      expect(evaluateDraft({ ...member, meetingSource }, meeting, draft, tz, now).cell).toBe('T');
    }
    expect(evaluateDraft({ ...member, routineReview: false }, meeting, draft, tz, now).cell).toBe('T');
  });
});

describe('K3 intent columns across all six purposes', () => {
  const intents = ['NO_ADDITIONAL_FOLLOW_UP', 'REQUEST_FOLLOW_UP', 'CONFIRM_ROUTINE_PLAN', 'REQUEST_ROUTINE_END'];
  const outcomes = ['INTERESTED', 'DECISION_PENDING', 'NOT_INTERESTED', 'NONCOMMERCIAL_COMPLETED', 'OTHER', null];
  it.each(['CUSTOMER_VISIT', 'FOLLOW_UP', 'PRODUCT_DEMO', 'TRAINING', 'SALES_MEETING', 'OTHER'])(
    'evaluates the complete matrix for %s', engagementKind => {
      const r = ['CUSTOMER_VISIT', 'FOLLOW_UP'].includes(engagementKind);
      const e = ['PRODUCT_DEMO', 'TRAINING'].includes(engagementKind);
      const expected = r
        ? ['T G14 G14 T', 'T T T T', 'T T T T', 'X X X X', 'T T T T', 'T G7 G7 T']
        : ['G0 T X T', 'G0 T X T', 'G0 T X T', e ? 'T T X T' : 'X X X X', 'T T X T', 'G0 T X T'];
      outcomes.forEach((typedOutcome, row) => intents.forEach((followUpIntent, column) => {
        const detail = { ...meeting, meetingAt: typedOutcome ? meetingAt : null };
        const draft = { ...emptyDraft, typedOutcome, followUpIntent,
          occurrence: typedOutcome ? 'HELD' : 'NOT_HELD',
          notHeldReason: typedOutcome ? null : 'CONTACT_BUSY',
          otherExplanation: typedOutcome === 'OTHER' ? 'other' : null,
          endRequestReason: followUpIntent === 'REQUEST_ROUTINE_END' ? 'reason' : null };
        const evaluate = () => evaluateDraft({ ...job, engagementKind }, detail, draft, tz, now);
        const cell = expected[row].split(' ')[column];
        if (cell === 'X') expect(evaluate).toThrow();
        else expect(evaluate().cell).toBe(cell);
      }));
    },
  );
});

it('uses the later of request and meeting for the 15 minute customer commitment boundary', () => {
  for (const instant of [meetingAt, new Date(now.valueOf() + 300000).toISOString()]) {
    const floor = Math.max(now.valueOf(), Date.parse(instant)) + 900000;
    const state = (ms: number) => evaluateDraft(job, { ...meeting, meetingAt: instant },
      { ...held, customerConfirmedAt: new Date(ms).toISOString() }, tz, now);
    expect(state(floor - 1).fields).toContain('customerConfirmedAt');
    expect(state(floor).cell).toBe('G14');
  }
});
