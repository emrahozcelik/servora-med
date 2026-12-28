export const reportClock = '2026-12-02T09:00:00.000Z';
export const updatedClock = '2026-12-02T09:05:00.000Z';
export const timeZone = 'Europe/Istanbul';
export const reportRange = {
  fromDate: '2026-11-26', toDate: '2026-12-02', timeZone,
  startAt: '2026-11-25T21:00:00.000Z', endExclusiveAt: '2026-12-02T21:00:00.000Z',
};
export const reportJobId = index => `10000000-0000-4000-8000-${String(index).padStart(12, '0')}`;

const olderOffer = {
  metric: 'REPEAT', sourceId: 'repeat-older', jobCardId: reportJobId(2),
  jobType: 'GENERAL_TASK', at: '2026-11-28T10:00:00.000Z', outcome: 'OFFER_EXPIRED', inLiveQueue: false,
};
const activeOffer = {
  metric: 'REPEAT', sourceId: 'repeat-active', jobCardId: reportJobId(1),
  jobType: 'SALES_MEETING', at: '2026-12-02T08:00:00.000Z', outcome: 'OFFER_DECLINED', inLiveQueue: true,
};
const newlyReleasedOffer = {
  metric: 'REPEAT', sourceId: 'repeat-released', jobCardId: reportJobId(3),
  jobType: 'PRODUCT_DELIVERY', at: '2026-12-02T09:03:00.000Z', outcome: 'OFFER_RELEASED', inLiveQueue: false,
};

export function interventionReportFixture({
  metric = null, step = 'first', fromDate = reportRange.fromDate, toDate = reportRange.toDate,
} = {}) {
  const updated = step === 'fresh';
  const evaluatedAt = updated ? updatedClock : reportClock;
  const age = { medianSeconds: 3600, longestSeconds: 7200, unknownStart: 1 };
  const summary = {
    reasons: {
      totalCases: 8, totalJobs: 6, invalidatedCases: 1,
      groups: [
        { sourceKind: 'ASSIGNMENT_OFFER', outcomeCode: 'OFFER_DECLINED', reasonCode: 'SCHEDULE_CONFLICT', count: 3, denominator: 5 },
        { sourceKind: 'ASSIGNMENT_OFFER', outcomeCode: 'OFFER_RELEASED', reasonCode: 'ON_LEAVE', count: 1, denominator: 5 },
        { sourceKind: 'ASSIGNMENT_OFFER', outcomeCode: 'OFFER_EXPIRED', reasonCode: null, count: 1, denominator: 5 },
        { sourceKind: 'CHANGE_REQUEST', outcomeCode: 'REQUEST_RESCHEDULE_RECORDED', reasonCode: 'CUSTOMER_POSTPONED', count: 2, denominator: 3 },
        { sourceKind: 'CHANGE_REQUEST', outcomeCode: 'REQUEST_ACKNOWLEDGED', reasonCode: 'legacy-reason', count: 1, denominator: 3 },
      ],
    },
    decisions: {
      totalCases: 7, measurableCases: 5, totalDecisions: 4,
      actions: [{ action: 'REASSIGN', count: 2 }, { action: 'RESCHEDULED', count: 2 }],
      medianSeconds: 2700, meanSeconds: 4000,
      notMeasurable: { noVerifiedDecision: 1, inconsistentTime: 1 },
    },
    acceptance: {
      totalOffers: 6, numerator: 2, denominator: 4, rate: 0.5,
      declined: 1, expired: 1, open: 1, withdrawn: 0,
      unknownOutcome: 1, unverifiedCandidates: 2, released: updated ? 1 : 0, proposalAccepted: 1,
    },
    repeat: {
      totalOffers: updated ? 3 : 2, declined: 1,
      released: updated ? 1 : 0, expired: 1, liveReenteredJobs: 3,
    },
    waiting: {
      totalCases: 4, totalJobs: 3, appointmentRiskJobs: 1, cases: age, jobs: age,
    },
    tracking: { ...age, totalOffers: 2 },
    continuity: {
      actions: [{ action: 'STAFF_CHANGED', count: 2 }, { action: 'PROPOSAL_ACCEPTED', count: 1 }],
      heldVisits: 1,
    },
  };
  let detail = metric ? { metric, total: 0, items: [], nextCursor: null } : null;
  if (metric === 'REPEAT') detail = {
    metric, total: summary.repeat.totalOffers,
    items: updated ? [newlyReleasedOffer] : step === 'more' ? [olderOffer] : [activeOffer],
    nextCursor: updated ? 'fresh-cursor' : step === 'more' ? null : 'repeat-cursor',
  };
  return {
    evaluatedAt,
    range: {
      ...reportRange, fromDate, toDate,
      startAt: new Date(Date.parse(`${fromDate}T00:00:00+03:00`)).toISOString(),
      endExclusiveAt: new Date(Date.parse(`${toDate}T00:00:00+03:00`) + 86400000).toISOString(),
    },
    summary, detail,
  };
}
