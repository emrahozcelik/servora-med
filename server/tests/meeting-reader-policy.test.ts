import { describe, expect, it } from 'vitest';

import { AppError } from '../src/errors/index.js';
import {
  classifyCurrentMeeting,
  classifySnapshot,
  k3LegacyProjection,
} from '../src/modules/job-cards/meeting-reader-policy.js';

/**
 * ENG-2a §4.1.1 K3 lossless rule and §4.3 K2 classification.
 * Owning contract: docs/backlog/2026-12-01-flow-001a-eng-a/ENG-2-uygulama-baslangic-plani.md.
 */

type K3Input = Parameters<typeof k3LegacyProjection>[0];

const R_GROUPS = ['CUSTOMER_VISIT', 'FOLLOW_UP'] as const;
const E_GROUPS = ['PRODUCT_DEMO', 'TRAINING'] as const;
const N_GROUPS = ['SALES_MEETING', 'OTHER'] as const;
const G0_GROUPS = [...E_GROUPS, ...N_GROUPS] as const;
const ALL_GROUPS = [...R_GROUPS, ...E_GROUPS, ...N_GROUPS] as const;
const NOT_HELD_REASONS = [
  'CONTACT_NOT_AVAILABLE', 'CONTACT_BUSY', 'CUSTOMER_UNREACHABLE', 'REQUESTED_LATER', 'OTHER',
] as const;

function k3(overrides: Partial<K3Input> = {}): K3Input {
  return {
    engagementKind: 'PRODUCT_DEMO',
    occurrence: 'HELD',
    typedOutcome: 'INTERESTED',
    notHeldReason: null,
    otherExplanation: null,
    followUpIntent: null,
    requestedChannel: null,
    endRequestReason: null,
    preferredAt: null,
    customerConfirmedAt: null,
    legacyOutcome: 'POSITIVE',
    legacyUnsuccessfulReason: null,
    ...overrides,
  };
}

function expectIntegrityViolation(run: () => unknown) {
  let caught: unknown;
  try {
    run();
  } catch (error) {
    caught = error;
  }
  expect(caught).toBeInstanceOf(AppError);
  expect(caught).toMatchObject({
    code: 'MEETING_HISTORY_INTEGRITY_VIOLATION',
    statusCode: 500,
  });
}

describe('k3LegacyProjection — V1 lossless rule (§4.1.1)', () => {
  it('returns LOSSLESS when every meaningful typed declaration field is null', () => {
    expect(k3LegacyProjection(k3({
      occurrence: null,
      typedOutcome: null,
      notHeldReason: null,
      otherExplanation: null,
      followUpIntent: null,
      requestedChannel: null,
      endRequestReason: null,
      preferredAt: null,
      customerConfirmedAt: null,
      legacyOutcome: 'POSITIVE',
      legacyUnsuccessfulReason: null,
    }))).toBe('LOSSLESS');
    expect(k3LegacyProjection(k3({
      engagementKind: null,
      occurrence: null,
      typedOutcome: null,
      notHeldReason: null,
      otherExplanation: null,
      followUpIntent: null,
      requestedChannel: null,
      endRequestReason: null,
      preferredAt: null,
      customerConfirmedAt: null,
      legacyOutcome: null,
      legacyUnsuccessfulReason: null,
    }))).toBe('LOSSLESS');
  });

  describe('allowed legacy mapping for HELD outcomes across R/E/N groups', () => {
    const rows = [
      { typedOutcome: 'INTERESTED', legacyOutcome: 'POSITIVE' },
      { typedOutcome: 'DECISION_PENDING', legacyOutcome: 'NO_DECISION' },
      { typedOutcome: 'NOT_INTERESTED', legacyOutcome: 'NOT_INTERESTED' },
    ] as const;

    for (const row of rows) {
      it.each(ALL_GROUPS)(`HELD/%s → %s with matching legacy outcome is LOSSLESS`, (engagementKind) => {
        expect(k3LegacyProjection(k3({
          engagementKind,
          occurrence: 'HELD',
          typedOutcome: row.typedOutcome,
          legacyOutcome: row.legacyOutcome,
        }))).toBe('LOSSLESS');
      });

      it.each(G0_GROUPS)(`G0 cell: E/N %s ${row.typedOutcome} + NO_ADDITIONAL_FOLLOW_UP is LOSSLESS`, (engagementKind) => {
        expect(k3LegacyProjection(k3({
          engagementKind,
          occurrence: 'HELD',
          typedOutcome: row.typedOutcome,
          followUpIntent: 'NO_ADDITIONAL_FOLLOW_UP',
          legacyOutcome: row.legacyOutcome,
        }))).toBe('LOSSLESS');
      });

      it.each(R_GROUPS)(`R group %s ${row.typedOutcome} + NO_ADDITIONAL_FOLLOW_UP requires upgrade`, (engagementKind) => {
        expect(k3LegacyProjection(k3({
          engagementKind,
          occurrence: 'HELD',
          typedOutcome: row.typedOutcome,
          followUpIntent: 'NO_ADDITIONAL_FOLLOW_UP',
          legacyOutcome: row.legacyOutcome,
        }))).toBe('UPGRADE_REQUIRED');
      });
    }
  });

  describe('allowed legacy mapping for NOT_HELD reasons', () => {
    for (const reason of NOT_HELD_REASONS) {
      if (reason === 'OTHER') {
        it('NOT_HELD/OTHER always requires upgrade because V1 cannot carry other_explanation', () => {
          expect(k3LegacyProjection(k3({
            engagementKind: 'PRODUCT_DEMO',
            occurrence: 'NOT_HELD',
            typedOutcome: null,
            notHeldReason: 'OTHER',
            otherExplanation: 'Açıklama',
            legacyOutcome: 'FOLLOW_UP_REQUIRED',
            legacyUnsuccessfulReason: 'OTHER',
          }))).toBe('UPGRADE_REQUIRED');
          expect(k3LegacyProjection(k3({
            engagementKind: 'PRODUCT_DEMO',
            occurrence: 'NOT_HELD',
            typedOutcome: null,
            notHeldReason: 'OTHER',
            otherExplanation: null,
            legacyOutcome: 'FOLLOW_UP_REQUIRED',
            legacyUnsuccessfulReason: 'OTHER',
          }))).toBe('UPGRADE_REQUIRED');
        });
        continue;
      }
      it.each(ALL_GROUPS)(`NOT_HELD/%s + ${reason} stored as FOLLOW_UP_REQUIRED/${reason} is LOSSLESS`, (engagementKind) => {
        expect(k3LegacyProjection(k3({
          engagementKind,
          occurrence: 'NOT_HELD',
          typedOutcome: null,
          notHeldReason: reason,
          legacyOutcome: 'FOLLOW_UP_REQUIRED',
          legacyUnsuccessfulReason: reason,
        }))).toBe('LOSSLESS');
      });
      it.each(G0_GROUPS)(`G0 cell: E/N NOT_HELD/${reason} + NO_ADDITIONAL_FOLLOW_UP is LOSSLESS`, (engagementKind) => {
        expect(k3LegacyProjection(k3({
          engagementKind,
          occurrence: 'NOT_HELD',
          typedOutcome: null,
          notHeldReason: reason,
          followUpIntent: 'NO_ADDITIONAL_FOLLOW_UP',
          legacyOutcome: 'FOLLOW_UP_REQUIRED',
          legacyUnsuccessfulReason: reason,
        }))).toBe('LOSSLESS');
      });
      it.each(R_GROUPS)(`R group NOT_HELD/${reason} + NO_ADDITIONAL_FOLLOW_UP requires upgrade`, (engagementKind) => {
        expect(k3LegacyProjection(k3({
          engagementKind,
          occurrence: 'NOT_HELD',
          typedOutcome: null,
          notHeldReason: reason,
          followUpIntent: 'NO_ADDITIONAL_FOLLOW_UP',
          legacyOutcome: 'FOLLOW_UP_REQUIRED',
          legacyUnsuccessfulReason: reason,
        }))).toBe('UPGRADE_REQUIRED');
      });
    }
  });

  it('requires upgrade for NONCOMMERCIAL_COMPLETED and HELD/OTHER (no equivalent legacy outcome)', () => {
    for (const engagementKind of ALL_GROUPS) {
      expect(k3LegacyProjection(k3({
        engagementKind,
        occurrence: 'HELD',
        typedOutcome: 'NONCOMMERCIAL_COMPLETED',
        legacyOutcome: null,
        legacyUnsuccessfulReason: null,
      }))).toBe('UPGRADE_REQUIRED');
      expect(k3LegacyProjection(k3({
        engagementKind,
        occurrence: 'HELD',
        typedOutcome: 'NONCOMMERCIAL_COMPLETED',
        followUpIntent: 'NO_ADDITIONAL_FOLLOW_UP',
        legacyOutcome: null,
      }))).toBe('UPGRADE_REQUIRED');
      expect(k3LegacyProjection(k3({
        engagementKind,
        occurrence: 'HELD',
        typedOutcome: 'OTHER',
        otherExplanation: 'Diğer sonuç açıklaması',
        legacyOutcome: null,
      }))).toBe('UPGRADE_REQUIRED');
    }
  });

  it('requires upgrade when the stored legacy outcome is empty for a mapped typed row', () => {
    expect(k3LegacyProjection(k3({
      engagementKind: 'PRODUCT_DEMO',
      occurrence: 'HELD',
      typedOutcome: 'INTERESTED',
      legacyOutcome: null,
      legacyUnsuccessfulReason: null,
    }))).toBe('UPGRADE_REQUIRED');
    expect(k3LegacyProjection(k3({
      engagementKind: 'PRODUCT_DEMO',
      occurrence: 'NOT_HELD',
      typedOutcome: null,
      notHeldReason: 'CONTACT_BUSY',
      legacyOutcome: null,
      legacyUnsuccessfulReason: null,
    }))).toBe('UPGRADE_REQUIRED');
  });

  it('requires upgrade for incomplete typed rows', () => {
    expect(k3LegacyProjection(k3({
      occurrence: 'NOT_HELD',
      typedOutcome: null,
      notHeldReason: null,
      legacyOutcome: null,
    }))).toBe('UPGRADE_REQUIRED');
    expect(k3LegacyProjection(k3({
      occurrence: 'HELD',
      typedOutcome: null,
      legacyOutcome: null,
    }))).toBe('UPGRADE_REQUIRED');
    expect(k3LegacyProjection(k3({
      occurrence: null,
      typedOutcome: 'INTERESTED',
      legacyOutcome: 'POSITIVE',
    }))).toBe('UPGRADE_REQUIRED');
  });

  it('requires upgrade for follow-up intents V1 cannot represent', () => {
    for (const followUpIntent of ['REQUEST_FOLLOW_UP', 'CONFIRM_ROUTINE_PLAN', 'REQUEST_ROUTINE_END']) {
      expect(k3LegacyProjection(k3({
        engagementKind: 'PRODUCT_DEMO',
        occurrence: 'HELD',
        typedOutcome: 'INTERESTED',
        followUpIntent,
        legacyOutcome: 'POSITIVE',
      }))).toBe('UPGRADE_REQUIRED');
    }
    expect(k3LegacyProjection(k3({
      engagementKind: 'PRODUCT_DEMO',
      occurrence: 'HELD',
      typedOutcome: 'INTERESTED',
      followUpIntent: 'REQUEST_ROUTINE_END',
      endRequestReason: 'Rutin sonlandırma gerekçesi',
      legacyOutcome: 'POSITIVE',
    }))).toBe('UPGRADE_REQUIRED');
  });

  it('requires upgrade for NO_ADDITIONAL_FOLLOW_UP outside G0 cells', () => {
    for (const engagementKind of ALL_GROUPS) {
      expect(k3LegacyProjection(k3({
        engagementKind,
        occurrence: 'HELD',
        typedOutcome: 'NONCOMMERCIAL_COMPLETED',
        followUpIntent: 'NO_ADDITIONAL_FOLLOW_UP',
        legacyOutcome: null,
      }))).toBe('UPGRADE_REQUIRED');
      expect(k3LegacyProjection(k3({
        engagementKind,
        occurrence: 'HELD',
        typedOutcome: 'OTHER',
        otherExplanation: 'Diğer sonuç açıklaması',
        followUpIntent: 'NO_ADDITIONAL_FOLLOW_UP',
        legacyOutcome: null,
      }))).toBe('UPGRADE_REQUIRED');
    }
    for (const engagementKind of R_GROUPS) {
      expect(k3LegacyProjection(k3({
        engagementKind,
        occurrence: 'HELD',
        typedOutcome: 'DECISION_PENDING',
        followUpIntent: 'NO_ADDITIONAL_FOLLOW_UP',
        legacyOutcome: 'NO_DECISION',
      }))).toBe('UPGRADE_REQUIRED');
    }
  });

  it('requires upgrade when V1 cannot carry an extra declaration field', () => {
    const extras: Array<Partial<K3Input>> = [
      { requestedChannel: 'PHONE' },
      { preferredAt: new Date('2026-12-05T09:00:00.000Z') },
      { customerConfirmedAt: new Date('2026-12-05T09:00:00.000Z') },
      { endRequestReason: 'Rutin sonlandırma gerekçesi' },
      { otherExplanation: 'Açıklama' },
    ];
    for (const extra of extras) {
      expect(k3LegacyProjection(k3({
        engagementKind: 'PRODUCT_DEMO',
        occurrence: 'HELD',
        typedOutcome: 'INTERESTED',
        followUpIntent: 'NO_ADDITIONAL_FOLLOW_UP',
        legacyOutcome: 'POSITIVE',
        ...extra,
      }))).toBe('UPGRADE_REQUIRED');
    }
  });

  it('returns INTEGRITY_VIOLATION when the stored legacy value conflicts with the K3 row', () => {
    expect(k3LegacyProjection(k3({
      engagementKind: 'PRODUCT_DEMO',
      occurrence: 'HELD',
      typedOutcome: 'DECISION_PENDING',
      legacyOutcome: 'NOT_INTERESTED',
    }))).toBe('INTEGRITY_VIOLATION');
    expect(k3LegacyProjection(k3({
      engagementKind: 'PRODUCT_DEMO',
      occurrence: 'HELD',
      typedOutcome: 'INTERESTED',
      legacyOutcome: 'FOLLOW_UP_REQUIRED',
      legacyUnsuccessfulReason: 'CONTACT_BUSY',
    }))).toBe('INTEGRITY_VIOLATION');
    expect(k3LegacyProjection(k3({
      engagementKind: 'PRODUCT_DEMO',
      occurrence: 'HELD',
      typedOutcome: 'INTERESTED',
      legacyOutcome: 'POSITIVE',
      legacyUnsuccessfulReason: 'CONTACT_BUSY',
    }))).toBe('INTEGRITY_VIOLATION');
    expect(k3LegacyProjection(k3({
      engagementKind: 'PRODUCT_DEMO',
      occurrence: 'NOT_HELD',
      typedOutcome: null,
      notHeldReason: 'CONTACT_BUSY',
      legacyOutcome: 'FOLLOW_UP_REQUIRED',
      legacyUnsuccessfulReason: 'CONTACT_NOT_AVAILABLE',
    }))).toBe('INTEGRITY_VIOLATION');
  });

  it('maps every R/E/N group consistently when the declaration kind is null in the caller', () => {
    // The pure policy receives the resolved engagement kind; the caller falls back
    // from declaration_engagement_kind to the card engagement_kind before calling.
    for (const engagementKind of ALL_GROUPS) {
      expect(k3LegacyProjection(k3({
        engagementKind,
        occurrence: 'HELD',
        typedOutcome: 'INTERESTED',
        legacyOutcome: 'POSITIVE',
      }))).toBe('LOSSLESS');
    }
  });
});

describe('classifyCurrentMeeting — K2 current record (§4.3)', () => {
  const base = {
    detailFormat: null,
    hasSubmitActivity: false,
    approvedAfterLastSubmit: false,
    meetingAt: null,
    lastSubmitAt: null,
  } as const;

  it('returns TYPED for detail_format = 1 regardless of activity evidence', () => {
    expect(classifyCurrentMeeting({
      ...base, detailFormat: 1,
    })).toBe('TYPED');
    expect(classifyCurrentMeeting({
      detailFormat: 1, hasSubmitActivity: true, approvedAfterLastSubmit: true,
      meetingAt: new Date('2026-12-01T10:15:00.000Z'),
      lastSubmitAt: new Date('2026-12-01T10:00:00.000Z'),
    })).toBe('TYPED');
  });

  it('returns NOT_ENTERED when there is no JOB_SUBMITTED_FOR_APPROVAL activity', () => {
    expect(classifyCurrentMeeting(base)).toBe('NOT_ENTERED');
    expect(classifyCurrentMeeting({
      ...base,
      meetingAt: new Date('2026-12-01T09:15:00.000Z'),
    })).toBe('NOT_ENTERED');
  });

  it('returns LEGACY_HELD when approved after last submit with meeting_at at or before +15 minutes', () => {
    const lastSubmitAt = new Date('2026-12-01T10:00:00.000Z');
    expect(classifyCurrentMeeting({
      detailFormat: null, hasSubmitActivity: true, approvedAfterLastSubmit: true,
      meetingAt: new Date(lastSubmitAt.getTime() + 15 * 60_000),
      lastSubmitAt,
    })).toBe('LEGACY_HELD');
    expect(classifyCurrentMeeting({
      detailFormat: null, hasSubmitActivity: true, approvedAfterLastSubmit: true,
      meetingAt: new Date(lastSubmitAt.getTime() - 60_000),
      lastSubmitAt,
    })).toBe('LEGACY_HELD');
  });

  it('returns UNKNOWN_LEGACY when meeting_at is 1 ms beyond last submit + 15 minutes', () => {
    const lastSubmitAt = new Date('2026-12-01T10:00:00.000Z');
    expect(classifyCurrentMeeting({
      detailFormat: null, hasSubmitActivity: true, approvedAfterLastSubmit: true,
      meetingAt: new Date(lastSubmitAt.getTime() + 15 * 60_000 + 1),
      lastSubmitAt,
    })).toBe('UNKNOWN_LEGACY');
  });

  it('returns UNKNOWN_LEGACY for pending/revision submit, approval without time, or missing last submit time', () => {
    const lastSubmitAt = new Date('2026-12-01T10:00:00.000Z');
    const meetingAt = new Date('2026-12-01T10:05:00.000Z');
    expect(classifyCurrentMeeting({
      detailFormat: null, hasSubmitActivity: true, approvedAfterLastSubmit: false,
      meetingAt, lastSubmitAt,
    })).toBe('UNKNOWN_LEGACY');
    expect(classifyCurrentMeeting({
      detailFormat: null, hasSubmitActivity: true, approvedAfterLastSubmit: true,
      meetingAt: null, lastSubmitAt,
    })).toBe('UNKNOWN_LEGACY');
    expect(classifyCurrentMeeting({
      detailFormat: null, hasSubmitActivity: true, approvedAfterLastSubmit: true,
      meetingAt, lastSubmitAt: null,
    })).toBe('UNKNOWN_LEGACY');
  });

  it('never produces LEGACY_NOT_HELD_2A for the current legacy record', () => {
    const lastSubmitAt = new Date('2026-12-01T10:00:00.000Z');
    expect(classifyCurrentMeeting({
      detailFormat: null, hasSubmitActivity: true, approvedAfterLastSubmit: true,
      meetingAt: null, lastSubmitAt,
    })).toBe('UNKNOWN_LEGACY');
    expect(classifyCurrentMeeting({
      detailFormat: null, hasSubmitActivity: true, approvedAfterLastSubmit: false,
      meetingAt: null, lastSubmitAt,
    })).toBe('UNKNOWN_LEGACY');
  });
});

describe('classifySnapshot — K2 snapshot (§4.3)', () => {
  const submittedAt = new Date('2026-12-01T10:00:00.000Z');

  it('returns TYPED for source TYPED in both typed validation branches', () => {
    expect(classifySnapshot({
      source: 'TYPED', validationBranch: 'TYPED_HELD',
      meetingAt: new Date('2026-12-01T09:15:00.000Z'), submittedAt,
    })).toBe('TYPED');
    expect(classifySnapshot({
      source: 'TYPED', validationBranch: 'TYPED_NOT_HELD',
      meetingAt: null, submittedAt,
    })).toBe('TYPED');
  });

  it('returns LEGACY_HELD for LEGACY_WITH_TIME at or before submitted_at + 15 minutes', () => {
    expect(classifySnapshot({
      source: 'LEGACY', validationBranch: 'LEGACY_WITH_TIME',
      meetingAt: new Date(submittedAt.getTime() + 15 * 60_000), submittedAt,
    })).toBe('LEGACY_HELD');
    expect(classifySnapshot({
      source: 'LEGACY', validationBranch: 'LEGACY_WITH_TIME',
      meetingAt: new Date(submittedAt.getTime() - 60_000), submittedAt,
    })).toBe('LEGACY_HELD');
  });

  it('throws MEETING_HISTORY_INTEGRITY_VIOLATION for LEGACY_WITH_TIME 1 ms beyond +15 minutes', () => {
    expectIntegrityViolation(() => classifySnapshot({
      source: 'LEGACY', validationBranch: 'LEGACY_WITH_TIME',
      meetingAt: new Date(submittedAt.getTime() + 15 * 60_000 + 1), submittedAt,
    }));
  });

  it('returns LEGACY_NOT_HELD_2A for LEGACY_JOB010_2A', () => {
    const evidence = {
      source: 'LEGACY' as const, validationBranch: 'LEGACY_JOB010_2A',
      meetingAt: null, submittedAt, metContactId: null, metContactName: null, legacyNextFollowUpAt: null,
      legacyOutcome: 'FOLLOW_UP_REQUIRED', legacyUnsuccessfulReason: 'CONTACT_BUSY', meetingSummary: 'Görüşülemedi.',
    };
    expect(classifySnapshot(evidence)).toBe('LEGACY_NOT_HELD_2A');
    // Contradictory frozen evidence lowers the class instead of asserting NOT_HELD.
    expect(classifySnapshot({ ...evidence, metContactId: '55555555-5555-4555-8555-555555555555',
      metContactName: 'Dr. Ayşe' })).toBe('UNKNOWN_LEGACY');
    expect(classifySnapshot({ ...evidence, legacyUnsuccessfulReason: null })).toBe('UNKNOWN_LEGACY');
  });
});
