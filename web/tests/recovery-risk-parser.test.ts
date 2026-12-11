import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  getJobCard,
  parseRecoveryRisk,
  type JobRecoveryRisk,
  type RecoveryRiskOfferFacts,
  type RecoveryRiskScheduleFacts,
} from '../src/jobs/jobs-api';
import { workflowContext } from './fixtures/job-workflow';

afterEach(() => vi.unstubAllGlobals());

const JOB_ID = 'job-1';
const OFFER_ID = 'offer-1';
const REQUEST_ID = 'request-1';
const EVALUATED_AT = '2026-11-29T13:00:00.000Z';
const START = '2026-11-29T15:00:00.000Z';
const END = '2026-11-29T16:00:00.000Z';
const DUE_AT = '2026-11-29T14:00:00.000Z';
const CLOSED_AT = '2026-11-29T13:30:00.000Z';
const REQUESTED_AT = '2026-11-29T12:30:00.000Z';

const related = (id: string, name: string) => ({ id, name });

const baseJob = {
  id: JOB_ID,
  organizationId: 'org-1',
  organizationTimezone: 'Europe/Istanbul',
  type: 'PRODUCT_DELIVERY',
  status: 'NEW',
  version: 7,
  engagementKind: null,
  title: 'Klinik teslimi',
  description: null,
  customerId: 'c1',
  contactId: 'ct1',
  assignedTo: 'staff-1',
  createdBy: 'manager-1',
  priority: 'normal',
  dueDate: null,
  invalidatedAt: null,
  invalidatedBy: null,
  invalidationReasonCode: null,
  scheduledAt: START,
  scheduledEndsAt: END,
  assignee: related('staff-1', 'Ayşe Personel'),
  customer: related('c1', 'ABC Klinik'),
  contact: related('ct1', 'Dr. Deniz'),
  workflowContext,
  followUpContext: null,
  followUpProposal: null,
  earlyStartAuthorization: null,
  submitLocationComparison: null,
  changeRequest: null,
  assignmentOffer: null,
  hasOpenOverdueIncident: false,
  correctionDueAt: null,
  retrospectiveRecordedAt: null,
  pastMeetingRecordAvailable: false,
  pastMeetingResultPending: false,
  meetingHeldDecisionAvailable: false,
  meetingHeldDeclaration: null,
};

const timing = {
  evaluatedAt: EVALUATED_AT,
  proposalStatus: 'NONE',
  scheduledStartPassed: false,
  scheduledEndPassed: false,
};
const offer = {
  id: OFFER_ID,
  state: 'DECLINED',
  openedAt: '2026-11-29T12:00:00.000Z',
  acceptanceDueAt: DUE_AT,
  urgentReason: null,
  assignee: related('staff-1', 'Ayşe Personel'),
  closedAt: CLOSED_AT,
  closeReason: 'SCHEDULE_CONFLICT',
  closeText: null,
  suggestedSolution: 'RESCHEDULE_SELF',
  proposedScheduledAt: null,
  proposedScheduledEndsAt: null,
  proposalAcceptedAt: null,
};
const changeRequest = {
  id: REQUEST_ID,
  reasonCode: 'OTHER',
  reasonText: 'Klinik saatini değiştirdi',
  requestedAt: REQUESTED_AT,
  requestedBy: related('staff-1', 'Ayşe Personel'),
};

function json(body: unknown) {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
}

type Danger = Record<string, unknown>;
const risk = (overrides: Danger = {}): JobRecoveryRisk => ({
  policyVersion: 1,
  evaluatedAt: EVALUATED_AT,
  nextEvaluationAt: null,
  overallLevel: 'NORMAL',
  reasons: [],
  ...overrides,
} as JobRecoveryRisk);
const scheduleFacts = (
  overrides: Partial<RecoveryRiskScheduleFacts> = {},
): RecoveryRiskScheduleFacts => ({
  scheduledAt: START,
  scheduledEndsAt: END,
  boundaryAt: END,
  ...overrides,
});
const offerFacts = (
  overrides: Partial<RecoveryRiskOfferFacts> = {},
): RecoveryRiskOfferFacts => ({
  state: 'OPEN',
  urgentReason: null,
  acceptanceDueAt: DUE_AT,
  decisionSinceAt: null,
  boundaryAt: DUE_AT,
  ...overrides,
});
const scheduleReason = (
  code: string,
  level: string,
  facts: RecoveryRiskScheduleFacts,
  sourceId = JOB_ID,
): Danger => ({ code, level, source: 'SCHEDULE', sourceId, facts });
const offerReason = (
  code: string,
  level: string,
  sourceId: string | null,
  facts: RecoveryRiskOfferFacts,
): Danger => ({ code, level, source: 'OFFER', sourceId, facts });
const changeRequestReason = (
  facts: { requestedAt: string; boundaryAt: string | null } = {
    requestedAt: REQUESTED_AT,
    boundaryAt: START,
  },
  sourceId = REQUEST_ID,
): Danger => ({
  code: 'OPEN_CHANGE_REQUEST',
  level: 'WATCH',
  source: 'CHANGE_REQUEST',
  sourceId,
  facts,
});
const missingOffer = (): Danger => offerReason('MISSING_OFFER', 'UNKNOWN', null, {
  state: null,
  urgentReason: null,
  acceptanceDueAt: null,
  decisionSinceAt: null,
  boundaryAt: START,
});
const validUnknownRisk = (): JobRecoveryRisk => risk({
  nextEvaluationAt: '2026-11-29T14:00:00.000Z',
  overallLevel: 'UNKNOWN',
  reasons: [missingOffer()],
}) as JobRecoveryRisk;

describe('RESCUE-004/D3B recoveryRisk parser', () => {
  it('accepts every level, source and stable identity', () => {
    const normal = risk({ nextEvaluationAt: '2026-11-29T14:00:00.000Z' });
    const watch = risk({
      overallLevel: 'WATCH',
      nextEvaluationAt: START,
      reasons: [changeRequestReason()],
    });
    const high = risk({
      overallLevel: 'HIGH',
      nextEvaluationAt: '2026-11-29T13:50:00.000Z',
      reasons: [offerReason('OFFER_SHORT_NOTICE', 'HIGH', OFFER_ID, offerFacts({
        urgentReason: 'SHORT_NOTICE',
        decisionSinceAt: '2026-11-29T12:00:00.000Z',
      }))],
    });
    const critical = risk({
      overallLevel: 'CRITICAL',
      reasons: [scheduleReason('APPOINTMENT_END_REACHED_UNACCEPTED', 'CRITICAL', scheduleFacts())],
    });
    const unknown = validUnknownRisk();
    const notApplicable = risk({ overallLevel: 'NOT_APPLICABLE' });

    for (const value of [normal, watch, high, critical, unknown, notApplicable]) {
      expect(parseRecoveryRisk(value)).toEqual(value);
    }
  });

  it('retains coexisting offer, request and schedule reasons in catalogue order', () => {
    const value = risk({
      overallLevel: 'WATCH',
      nextEvaluationAt: START,
      reasons: [
        offerReason('OFFER_DECLINED', 'WATCH', OFFER_ID, offerFacts({
          state: 'DECLINED',
          decisionSinceAt: CLOSED_AT,
          boundaryAt: START,
        })),
        changeRequestReason(),
        scheduleReason('MISSING_PLANNED_END', 'UNKNOWN', scheduleFacts({
          scheduledEndsAt: null,
          boundaryAt: null,
        })),
      ],
    });
    const parsed = parseRecoveryRisk(value);
    expect(parsed?.reasons.map((reason) => reason.code)).toEqual([
      'OFFER_DECLINED',
      'OPEN_CHANGE_REQUEST',
      'MISSING_PLANNED_END',
    ]);
    expect(parsed?.reasons.map((reason) => reason.sourceId)).toEqual([
      OFFER_ID,
      REQUEST_ID,
      JOB_ID,
    ]);
  });

  it('treats absent, unsupported and malformed outer payloads as unavailable', () => {
    const malformed = [
      undefined,
      null,
      'risk',
      [],
      {},
      { ...risk(), policyVersion: 2 },
      { ...risk(), policyVersion: '1' },
      { ...risk(), evaluatedAt: '2026-11-29T13:00:00Z' },
      { ...risk(), evaluatedAt: 'not-a-date' },
      { ...risk(), nextEvaluationAt: '2026-11-29T13:00:00Z' },
      {
        ...risk(),
        nextEvaluationAt: EVALUATED_AT,
      },
      {
        ...risk(),
        nextEvaluationAt: '2026-11-29T12:59:59.999Z',
      },
      { ...risk(), overallLevel: 'SEVERE' },
      { ...risk(), reasons: {} },
    ];
    for (const value of malformed) expect(parseRecoveryRisk(value)).toBeUndefined();
    expect(parseRecoveryRisk({ ...risk(), nextEvaluationAt: '2026-11-29T13:00:00.001Z' }))
      .not.toBeUndefined();
  });

  it('does not silently become NORMAL when a reason is malformed', () => {
    expect(parseRecoveryRisk(risk({
      overallLevel: 'NORMAL',
      reasons: [missingOffer()],
    }))).toBeUndefined();
    expect(parseRecoveryRisk(risk({
      overallLevel: 'CRITICAL',
      reasons: [],
    }))).toBeUndefined();
  });

  it('validates code, source and level as one discriminator', () => {
    expect(parseRecoveryRisk(risk({
      overallLevel: 'WATCH',
      reasons: [{
        code: 'OFFER_DECLINED', level: 'WATCH', source: 'SCHEDULE',
        sourceId: JOB_ID, facts: scheduleFacts(),
      }],
    }))).toBeUndefined();
    expect(parseRecoveryRisk(risk({
      overallLevel: 'HIGH',
      reasons: [offerReason('OFFER_DECLINED', 'HIGH', OFFER_ID, offerFacts({
        state: 'DECLINED',
      }))],
    }))).toBeUndefined();
    expect(parseRecoveryRisk(risk({
      overallLevel: 'WATCH',
      reasons: [{
        code: 'OPEN_CHANGE_REQUEST', level: 'WATCH', source: 'SCHEDULE',
        sourceId: JOB_ID, facts: scheduleFacts(),
      }],
    }))).toBeUndefined();
  });

  it('validates exact severity consistency and NOT_APPLICABLE shape', () => {
    expect(parseRecoveryRisk(risk({
      overallLevel: 'WATCH',
      reasons: [scheduleReason('APPOINTMENT_END_REACHED_UNACCEPTED', 'CRITICAL', scheduleFacts())],
    }))).toBeUndefined();
    expect(parseRecoveryRisk(risk({
      overallLevel: 'CRITICAL',
      reasons: [changeRequestReason()],
    }))).toBeUndefined();
    expect(parseRecoveryRisk(risk({
      overallLevel: 'NOT_APPLICABLE',
      reasons: [missingOffer()],
    }))).toBeUndefined();
    expect(parseRecoveryRisk(risk({
      overallLevel: 'NOT_APPLICABLE',
      nextEvaluationAt: START,
    }))).toBeUndefined();
  });

  it('rejects duplicate and out-of-order reason identities', () => {
    expect(parseRecoveryRisk(risk({
      overallLevel: 'UNKNOWN',
      reasons: [missingOffer(), missingOffer()],
    }))).toBeUndefined();
    expect(parseRecoveryRisk(risk({
      overallLevel: 'WATCH',
      reasons: [changeRequestReason(), offerReason('OFFER_DECLINED', 'WATCH', OFFER_ID, offerFacts({
        state: 'DECLINED',
      }))],
    }))).toBeUndefined();
  });

  it('validates schedule facts and independent missing boundaries', () => {
    const acceptable = [
      risk({
        overallLevel: 'UNKNOWN',
        reasons: [
          scheduleReason('MISSING_PLANNED_START', 'UNKNOWN', scheduleFacts({
            scheduledAt: null,
            boundaryAt: null,
          })),
        ],
      }),
      risk({
        overallLevel: 'WATCH',
        reasons: [
          scheduleReason('ACCEPTED_START_NOT_RECORDED', 'WATCH', scheduleFacts({
            scheduledEndsAt: null,
            boundaryAt: null,
          })),
        ],
      }),
      risk({
        overallLevel: 'UNKNOWN',
        reasons: [
          scheduleReason('INVALID_PLANNED_INTERVAL', 'UNKNOWN', scheduleFacts({
            scheduledAt: null,
            scheduledEndsAt: null,
            boundaryAt: null,
          })),
        ],
      }),
    ];
    for (const value of acceptable) expect(parseRecoveryRisk(value)).toEqual(value);

    const rejected = [
      risk({
        overallLevel: 'UNKNOWN',
        reasons: [
          scheduleReason('MISSING_PLANNED_START', 'UNKNOWN', scheduleFacts({
            boundaryAt: null,
          })),
        ],
      }),
      risk({
        overallLevel: 'CRITICAL',
        reasons: [
          scheduleReason('APPOINTMENT_END_REACHED_UNACCEPTED', 'CRITICAL', scheduleFacts({
            boundaryAt: START,
          })),
        ],
      }),
      risk({
        overallLevel: 'UNKNOWN',
        reasons: [
          scheduleReason('MISSING_PLANNED_END', 'UNKNOWN', scheduleFacts({
            scheduledEndsAt: null,
            boundaryAt: END,
          })),
        ],
      }),
      risk({
        overallLevel: 'UNKNOWN',
        reasons: [
          scheduleReason('MISSING_PLANNED_START', 'UNKNOWN', scheduleFacts({
            scheduledAt: null,
            boundaryAt: null,
          }), ''),
        ],
      }),
      risk({
        overallLevel: 'UNKNOWN',
        reasons: [
          scheduleReason('MISSING_PLANNED_START', 'UNKNOWN', scheduleFacts({
            scheduledAt: null,
            boundaryAt: null,
          }), 7 as unknown as string),
        ],
      }),
    ];
    for (const value of rejected) expect(parseRecoveryRisk(value)).toBeUndefined();
  });

  it('validates offer type facts, state and source identity per code', () => {
    const expired = risk({
      overallLevel: 'HIGH',
      reasons: [offerReason('OFFER_EXPIRED', 'HIGH', OFFER_ID, offerFacts({
        state: 'EXPIRED',
        decisionSinceAt: DUE_AT,
      }))],
    });
    expect(parseRecoveryRisk(expired)).toEqual(expired);

    const rejected = [
      risk({
        overallLevel: 'HIGH',
        reasons: [offerReason('OFFER_EXPIRED', 'HIGH', OFFER_ID, offerFacts({
          state: 'EXPIRED',
          decisionSinceAt: CLOSED_AT,
        }))],
      }),
      risk({
        overallLevel: 'WATCH',
        reasons: [offerReason('OFFER_DECLINED', 'WATCH', OFFER_ID, offerFacts({
          state: 'OPEN',
        }))],
      }),
      risk({
        overallLevel: 'HIGH',
        reasons: [offerReason('OFFER_SHORT_NOTICE', 'HIGH', OFFER_ID, offerFacts({
          urgentReason: null,
        }))],
      }),
      risk({
        overallLevel: 'UNKNOWN',
        reasons: [offerReason('MISSING_OFFER', 'UNKNOWN', OFFER_ID, {
          state: null,
          urgentReason: null,
          acceptanceDueAt: null,
          decisionSinceAt: null,
          boundaryAt: null,
        })],
      }),
      risk({
        overallLevel: 'UNKNOWN',
        reasons: [offerReason('OFFER_NOT_ACTIONABLE', 'UNKNOWN', OFFER_ID, offerFacts({
          state: 'DECLINED',
        }))],
      }),
      risk({
        overallLevel: 'HIGH',
        reasons: [offerReason('OFFER_EXPIRED', 'HIGH', '', offerFacts({
          state: 'EXPIRED',
          decisionSinceAt: DUE_AT,
        }))],
      }),
    ];
    for (const value of rejected) expect(parseRecoveryRisk(value)).toBeUndefined();
  });

  it('validates change request facts and identity', () => {
    const valid = risk({
      overallLevel: 'WATCH',
      reasons: [changeRequestReason()],
    });
    expect(parseRecoveryRisk(valid)).toEqual(valid);
    expect(parseRecoveryRisk(risk({
      overallLevel: 'WATCH',
      reasons: [changeRequestReason({ requestedAt: REQUESTED_AT, boundaryAt: START }, '')],
    }))).toBeUndefined();
    expect(parseRecoveryRisk(risk({
      overallLevel: 'WATCH',
      reasons: [{
        code: 'OPEN_CHANGE_REQUEST',
        level: 'WATCH',
        source: 'CHANGE_REQUEST',
        sourceId: REQUEST_ID,
        facts: { requestedAt: null, boundaryAt: START },
      }],
    }))).toBeUndefined();
  });

  it('tolerates additive keys without treating them as validated facts', () => {
    const value = risk({
      futureRootField: true,
      overallLevel: 'WATCH',
      reasons: [{
        ...changeRequestReason(),
        futureReasonField: 'ignored',
        facts: { requestedAt: REQUESTED_AT, boundaryAt: START, futureFactField: 1 },
      }],
    });
    expect(parseRecoveryRisk(value)).toEqual(risk({
      overallLevel: 'WATCH',
      reasons: [changeRequestReason()],
    }));
  });
});

describe('RESCUE-004/D3B detail integration', () => {
  it('attaches a well-formed manager risk when D1/D2 and detail identity agree', async () => {
    const expected = validUnknownRisk();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(json({
      ...baseJob,
      recoveryTiming: timing,
      recoveryRisk: expected,
    })));

    const job = await getJobCard(JOB_ID);
    expect(job.recoveryRisk).toEqual(expected);
    expect(job.recoveryTiming).toEqual(timing);
    expect(job.id).toBe(JOB_ID);
  });

  it('omits a risk-only payload without the accepted D1 instant but keeps the detail', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(json({
      ...baseJob,
      recoveryRisk: validUnknownRisk(),
    })));

    const job = await getJobCard(JOB_ID);
    expect('recoveryRisk' in job).toBe(false);
    expect(job.recoveryTiming).toBeUndefined();
    expect(job.id).toBe(JOB_ID);
    expect(job.scheduledAt).toBe(START);
  });

  it('omits inconsistent risk without dropping the detail or D1/D2 timing', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(json({
      ...baseJob,
      recoveryTiming: timing,
      recoveryRisk: {
        ...validUnknownRisk(),
        evaluatedAt: '2026-11-29T13:00:00.500Z',
      },
    })));

    const job = await getJobCard(JOB_ID);
    expect('recoveryRisk' in job).toBe(false);
    expect(job.recoveryTiming).toEqual(timing);
    expect(job.id).toBe(JOB_ID);
    expect(job.status).toBe('NEW');
  });

  it('omits risk whose schedule reason does not name the actual job', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(json({
      ...baseJob,
      recoveryTiming: timing,
      recoveryRisk: risk({
        overallLevel: 'UNKNOWN',
        reasons: [scheduleReason('MISSING_PLANNED_END', 'UNKNOWN', scheduleFacts({
          scheduledEndsAt: null,
          boundaryAt: null,
        }), 'another-job')],
      }),
    })));

    expect((await getJobCard(JOB_ID)).recoveryRisk).toBeUndefined();
  });

  it('requires the open change request reason to match the detail request identity', async () => {
    const withRequest = { ...baseJob, changeRequest };
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(json({
        ...withRequest,
        recoveryTiming: timing,
        recoveryRisk: risk({
          overallLevel: 'UNKNOWN',
          reasons: [scheduleReason('MISSING_PLANNED_END', 'UNKNOWN', scheduleFacts({
            scheduledEndsAt: null,
            boundaryAt: null,
          }))],
        }),
      }))
      .mockResolvedValueOnce(json({
        ...withRequest,
        recoveryTiming: timing,
        recoveryRisk: risk({
          overallLevel: 'WATCH',
          reasons: [changeRequestReason(undefined, 'another-request')],
        }),
      }))
      .mockResolvedValueOnce(json({
        ...withRequest,
        recoveryTiming: timing,
        recoveryRisk: risk({
          overallLevel: 'WATCH',
          reasons: [changeRequestReason()],
        }),
      })));

    expect((await getJobCard(JOB_ID)).recoveryRisk).toBeUndefined();
    expect((await getJobCard(JOB_ID)).recoveryRisk).toBeUndefined();
    expect((await getJobCard(JOB_ID)).recoveryRisk?.reasons[0]?.sourceId).toBe(REQUEST_ID);
  });

  it('trusts the explicit invalid interval to null both projected boundaries', async () => {
    const invalidJob = {
      ...baseJob,
      scheduledEndsAt: '2026-11-29T14:30:00.000Z',
      changeRequest,
      assignmentOffer: offer,
    };
    const expected = risk({
      overallLevel: 'WATCH',
      reasons: [
        offerReason('OFFER_DECLINED', 'WATCH', OFFER_ID, offerFacts({
          state: 'DECLINED',
          decisionSinceAt: CLOSED_AT,
          boundaryAt: null,
        })),
        changeRequestReason({ requestedAt: REQUESTED_AT, boundaryAt: null }),
        scheduleReason('INVALID_PLANNED_INTERVAL', 'UNKNOWN', scheduleFacts({
          scheduledAt: null,
          scheduledEndsAt: null,
          boundaryAt: null,
        })),
      ],
    }) as JobRecoveryRisk;
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(json({
        ...invalidJob,
        recoveryTiming: timing,
        recoveryRisk: expected,
      }))
      .mockResolvedValueOnce(json({
        ...invalidJob,
        recoveryTiming: timing,
        recoveryRisk: risk({
          overallLevel: 'WATCH',
          reasons: [
            offerReason('OFFER_DECLINED', 'WATCH', OFFER_ID, offerFacts({
              state: 'DECLINED',
              decisionSinceAt: CLOSED_AT,
              boundaryAt: START,
            })),
            scheduleReason('INVALID_PLANNED_INTERVAL', 'UNKNOWN', scheduleFacts({
              scheduledAt: null,
              scheduledEndsAt: null,
              boundaryAt: null,
            })),
          ],
        }),
      }))
      .mockResolvedValueOnce(json({
        ...baseJob,
        assignmentOffer: offer,
        recoveryTiming: timing,
        recoveryRisk: risk({
          overallLevel: 'UNKNOWN',
          reasons: [
            scheduleReason('INVALID_PLANNED_INTERVAL', 'UNKNOWN', scheduleFacts({
              scheduledAt: null,
              scheduledEndsAt: null,
              boundaryAt: null,
            })),
          ],
        }),
      })));

    const accepted = await getJobCard(JOB_ID);
    expect(accepted.recoveryRisk).toEqual(expected);
    expect(accepted.recoveryTiming).toEqual(timing);
    // A raw start boundary is not the projected boundary while the interval is invalid.
    expect((await getJobCard(JOB_ID)).recoveryRisk).toBeUndefined();
    // The explicit reason cannot fabricate suppression on a valid interval.
    expect((await getJobCard(JOB_ID)).recoveryRisk).toBeUndefined();
  });

  it('never treats a former assignee offer as the current offer identity', async () => {
    const priorOffer = {
      ...offer,
      assignee: related('former-staff', 'Eski Personel'),
    };
    const withPriorOffer = { ...baseJob, assignmentOffer: priorOffer };
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(json({
        ...withPriorOffer,
        recoveryTiming: timing,
        recoveryRisk: validUnknownRisk(),
      }))
      .mockResolvedValueOnce(json({
        ...withPriorOffer,
        recoveryTiming: timing,
        recoveryRisk: risk({
          overallLevel: 'WATCH',
          reasons: [offerReason('OFFER_DECLINED', 'WATCH', OFFER_ID, offerFacts({
            state: 'DECLINED',
            decisionSinceAt: CLOSED_AT,
            boundaryAt: START,
          }))],
        }),
      }))
      .mockResolvedValueOnce(json({
        ...baseJob,
        assignmentOffer: offer,
        recoveryTiming: timing,
        recoveryRisk: validUnknownRisk(),
      })));

    expect((await getJobCard(JOB_ID)).recoveryRisk).toEqual(validUnknownRisk());
    expect((await getJobCard(JOB_ID)).recoveryRisk).toBeUndefined();
    expect((await getJobCard(JOB_ID)).recoveryRisk).toBeUndefined();
  });

  it('matches NOT_APPLICABLE only to a non-applicable detail', async () => {
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(json({
        ...baseJob,
        recoveryTiming: timing,
        recoveryRisk: risk({ overallLevel: 'NOT_APPLICABLE' }),
      }))
      .mockResolvedValueOnce(json({
        ...baseJob,
        type: 'SALE',
        changeRequest,
        recoveryTiming: timing,
        recoveryRisk: risk({ overallLevel: 'NOT_APPLICABLE' }),
      }))
      .mockResolvedValueOnce(json({
        ...baseJob,
        status: 'COMPLETED',
        changeRequest,
        recoveryTiming: timing,
        recoveryRisk: risk({ overallLevel: 'NOT_APPLICABLE' }),
      })));

    expect((await getJobCard(JOB_ID)).recoveryRisk).toBeUndefined();
    expect((await getJobCard(JOB_ID)).recoveryRisk).toEqual(risk({
      overallLevel: 'NOT_APPLICABLE',
    }));
    expect((await getJobCard(JOB_ID)).recoveryRisk).toEqual(risk({
      overallLevel: 'NOT_APPLICABLE',
    }));
  });

  it('keeps legacy details without the risk member and never throws on malformed risk', async () => {
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(json({ ...baseJob, recoveryTiming: timing }))
      .mockResolvedValueOnce(json({
        ...baseJob,
        recoveryTiming: timing,
        recoveryRisk: { overallLevel: 'NORMAL' },
      })));

    const legacy = await getJobCard(JOB_ID);
    expect('recoveryRisk' in legacy).toBe(false);
    expect(legacy.recoveryTiming).toEqual(timing);

    const malformed = await getJobCard(JOB_ID);
    expect('recoveryRisk' in malformed).toBe(false);
    expect(malformed.recoveryTiming).toEqual(timing);
  });
});
