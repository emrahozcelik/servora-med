import type { MeetingDraft, MeetingEffect } from '../../src/jobs/jobs-api';

export const savedDeclaration: MeetingDraft = {
  occurrence: 'HELD', typedOutcome: 'DECISION_PENDING', notHeldReason: null, otherExplanation: null,
  followUpIntent: 'CONFIRM_ROUTINE_PLAN', requestedChannel: null, endRequestReason: null,
  preferredAt: null, customerConfirmedAt: null,
};

export function meetingEffect(version: number, assigneeId: string, flexibleDays: 7 | 14) {
  return {
    plan: { type: 'SALES_MEETING', targetForm: 'FLEXIBLE', fixedAt: null, flexibleDays, assigneeId,
      timezone: 'Europe/Istanbul', durationMinutes: 30 },
    confirmation: { version, policyVersion: 1, signature: 'a'.repeat(64) },
  } as const satisfies MeetingEffect;
}
