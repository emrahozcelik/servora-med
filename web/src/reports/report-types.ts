import type {
  ChangeRequestReasonCode,
  DeliveryPurpose,
  JobCardStatus,
  JobCardType,
  MeetingOutcome,
  PersistedJobCardListItem,
  ProductiveJobCardType,
} from '../jobs/jobs-api';

export type RequestedReportRange = { from: string; to: string } | null;
export type ResolvedReportRange = { from: string; to: string; timezone: string };

export type BusinessTrendCounts = { visits: number; followUps: number; sales: number };
export type BusinessTrendReportResponse = {
  range: ResolvedReportRange;
  asOf: string;
  observedThrough: string | null;
  partialDay: boolean;
  totals: BusinessTrendCounts;
  points: Array<BusinessTrendCounts & { date: string }>;
  comparison: { range: ResolvedReportRange; totals: BusinessTrendCounts } | null;
  relationships: { visitsWithFollowUp: number; visitsWithSale: number; followUpsWithSale: number };
};

export type StaffCurrentWorkload = {
  openJobCards: number;
  overdueJobCards: number;
  waitingApproval: number;
  revisionRequested: number;
};

export type StaffHistoricalPerformance = {
  /** Manager-approved completions attributed by the recorded submission actor. */
  completedJobs: number;
  completionDays: number;
  jobsPerCompletionDay: number;
  correctionRequestEvents: number;
  authoredOperationalNotes: number;
};

export type StaffPriorPerformance = {
  available: boolean;
  performance: StaffHistoricalPerformance | null;
};

export type StaffExecutionMetrics = {
  /**
   * Completed work attributed to the Staff member assigned at completion;
   * `staff_completed_at` remains the time basis, not the submitter identity.
   */
  staffCompletedJobs: number;
  staffCompletionDays: number;
  jobsPerStaffCompletionDay: number;
  missingStaffCompletionTimestamp: number;
};

/** Recorded submission-actor evidence (`staff_completed_by`), not work ownership. */
export type StaffSubmissionAttributionMetrics = {
  recordedSubmissionCount: number;
  recordedSubmissionDays: number;
};

export type StaffOnTimeMetrics = {
  eligibleScheduledCompletedJobs: number;
  onTimeCompletedJobs: number;
  lateCompletedJobs: number;
  ineligibleOrNoDeadlineCompletedJobs: number;
  onTimeRate: number | null;
};

export type CompletionWorkType = {
  type: ProductiveJobCardType;
  count: number;
};

export type ActiveStatusDistributionItem = {
  status: JobCardStatus;
  count: number;
};

export type CreatedWorkTypeDistributionItem = {
  type: ProductiveJobCardType;
  count: number;
};

export type DeliveryDayItem = {
  date: string;
  unit: string | null;
  quantity: string;
};

export type DeliveryPurposeItem = {
  purpose: DeliveryPurpose;
  unit: string | null;
  quantity: string;
};

export type DeliveryProductItem = {
  productId: string;
  productNameSnapshot: string;
  productSkuSnapshot: string | null;
  productModelSnapshot: string | null;
  unit: string | null;
  quantity: string;
};

export type DeliveryStaffItem = {
  staff: { userId: string; name: string; isActive: boolean };
  unit: string | null;
  quantity: string;
};

type DeliveryPage<TGroup extends string, TItem> = {
  groupBy: TGroup;
  items: TItem[];
  range: ResolvedReportRange;
  total: number;
  limit: number;
  offset: number;
};

export type DeliveryReportResponse =
  | DeliveryPage<'day', DeliveryDayItem>
  | DeliveryPage<'purpose', DeliveryPurposeItem>
  | DeliveryPage<'product', DeliveryProductItem>
  | DeliveryPage<'staff', DeliveryStaffItem>;

export type DashboardReportResponse = {
  range: ResolvedReportRange;
  counters: {
    activeJobCards: number;
    overdueJobCards: number;
    waitingApproval: number;
    revisionRequested: number;
    completedInPeriod: number;
    cancelledInPeriod: number;
  };
  completedTrend: Array<{ date: string; count: number }>;
  dailyCreatedTrend: Array<{ date: string; count: number }>;
  activeStatusDistribution: ActiveStatusDistributionItem[];
  createdWorkTypeDistribution: CreatedWorkTypeDistributionItem[];
};

export type StaffReportResponse = {
  staff: { userId: string; name: string; isActive: boolean };
  range: ResolvedReportRange;
  priorRange: ResolvedReportRange;
  performance: StaffHistoricalPerformance;
  priorPerformance: StaffPriorPerformance;
  staffExecution: StaffExecutionMetrics;
  staffSubmissionAttribution: StaffSubmissionAttributionMetrics;
  onTime: StaffOnTimeMetrics;
  /** Selected-period manager-approved completions by the assignee at completion. */
  completionWorkTypes: CompletionWorkType[];
  /** Current active snapshot by current assignee; independent of selected range. */
  currentWorkloadByType: CompletionWorkType[];
  completedTrend: Array<{ date: string; count: number }>;
  deliveriesByPurpose: DeliveryPurposeItem[];
  meetingsByOutcome: Array<{ outcome: MeetingOutcome; count: number }>;
  currentWorkload: StaffCurrentWorkload;
  /** OVR-7: incidents whose accountability at the breach was this Staff member. */
  lateness: StaffLatenessSummary;
};

export type StaffPerformanceItem = {
  staff: { userId: string; avatarVersion?: string; name: string; isActive: boolean };
  performance: StaffHistoricalPerformance;
  priorPerformance: StaffPriorPerformance;
  staffExecution: StaffExecutionMetrics;
  staffSubmissionAttribution: StaffSubmissionAttributionMetrics;
  onTime: StaffOnTimeMetrics;
  /** Selected-period manager-approved completions by the assignee at completion. */
  completionWorkTypes: CompletionWorkType[];
  /** Current active snapshot by current assignee; independent of selected range. */
  currentWorkloadByType: CompletionWorkType[];
  currentWorkload: StaffCurrentWorkload;
};

export type StaffPerformanceResponse = {
  range: ResolvedReportRange;
  priorRange: ResolvedReportRange;
  items: StaffPerformanceItem[];
};

/**
 * OVR-7 lateness reporting. The web renders the server's groups verbatim; no
 * rate, score, ranking or summed duration is derived here.
 */
export type LatenessDelayType = 'LATE_START' | 'LATE_SUBMISSION';
export type LatenessOutcome = 'RECOVERED' | 'EXTENDED' | 'OPEN';
export type LatenessDurationStats = {
  count: number;
  /** Floor of the median; null exactly when `count` is zero. */
  medianSeconds: number | null;
  maxSeconds: number | null;
};
export type LatenessOpenStats = { count: number; maxElapsedSeconds: number | null };
export type LatenessTypeBreakdown = {
  delayType: LatenessDelayType;
  incidentCount: number;
  recovered: LatenessDurationStats;
  extended: LatenessDurationStats;
  open: LatenessOpenStats;
};
export type LatenessGroupCounts = { delayedJobCount: number; incidentCount: number };
export type StaffLatenessSummary = {
  trackingStartedOn: string;
  generatedAt: string;
  staffResponsibility: LatenessGroupCounts & {
    /** Always [LATE_START, LATE_SUBMISSION], fixed order. */
    byType: LatenessTypeBreakdown[];
  };
  operational: LatenessGroupCounts & {
    byReason: Array<{ reasonCode: ChangeRequestReasonCode; incidentCount: number }>;
  };
};
export type OrganizationLatenessSummary = {
  range: ResolvedReportRange;
  trackingStartedOn: string;
  generatedAt: string;
  totalIncidentCount: number;
  staffResponsibility: LatenessGroupCounts;
  operational: LatenessGroupCounts;
  unknownAccountability: LatenessGroupCounts;
  managementApprovalWait: LatenessGroupCounts & {
    recovered: LatenessDurationStats;
    open: LatenessOpenStats;
  };
};
export type LatenessOperationalResolution =
  | 'CANCELLED'
  | 'CORRECTED'
  | 'RESCHEDULED'
  | 'LINKED_JOB_CREATED';
export type StaffLatenessIncidentItem = {
  incidentId: string;
  delayType: LatenessDelayType;
  episodeNo: number;
  scheduleRevisionNo: number;
  deadlineAt: string;
  breachedAt: string;
  outcome: LatenessOutcome;
  /** recovered_at or ended_at; null while the incident is open. */
  closedAt: string | null;
  durationSeconds: number;
  operationalReason: {
    reasonCode: ChangeRequestReasonCode;
    resolution: LatenessOperationalResolution;
    resolvedAt: string;
  } | null;
  /** Null for Staff when the job is no longer assigned to them. */
  job: { id: string; title: string; type: JobCardType; jobPath: string } | null;
};
export type StaffLatenessIncidentListResponse = {
  range: ResolvedReportRange;
  items: StaffLatenessIncidentItem[];
  total: number;
  limit: number;
  offset: number;
};

/** Approval queue rows reuse the persisted list projection, not actor-scoped commands. */
export type ApprovalItem = PersistedJobCardListItem & { waitingMinutes: number };
export type ApprovalSummary = {
  pendingCount: number;
  oldestWaitingMinutes: number | null;
  averageWaitingMinutes: number | null;
  under2Hours: number;
  between2And8Hours: number;
  between8And24Hours: number;
  over24Hours: number;
};
export type ApprovalReportResponse = {
  summary: ApprovalSummary;
  items: ApprovalItem[];
  total: number;
  limit: number;
  offset: number;
};

export type DeliveryReportRequest = {
  groupBy: DeliveryReportResponse['groupBy'];
  staffUserId: string | null;
  requestedRange: RequestedReportRange;
  limit?: number;
  offset?: number;
};

export type CustomerReportSnapshot = {
  active: number;
  actionable: number;
  waitingApproval: number;
  revisionRequested: number;
  overdue: number;
};

export type CustomerReportPeriod = {
  created: number;
  createdWorkTypes: Record<ProductiveJobCardType, number>;
  managerApproved: number;
  followUpChildren: number;
};

export type CustomerReportItem = {
  customer: {
    id: string;
    name: string;
    customerType: 'clinic' | 'hospital' | 'dealer' | 'company' | 'other';
    status: 'prospect' | 'active' | 'inactive';
  };
  activity: { snapshot: CustomerReportSnapshot; period: CustomerReportPeriod };
};

export type CustomerReportUnassigned = {
  snapshot: CustomerReportSnapshot;
  period: CustomerReportPeriod;
};

export type CustomerReportResponse = {
  range: ResolvedReportRange;
  total: number;
  limit: number;
  offset: number;
  items: CustomerReportItem[];
  unassigned: CustomerReportUnassigned;
};

export type CustomerReportRequest = {
  search?: string;
  status?: string | null;
  customerType?: string | null;
  requestedRange: RequestedReportRange;
  limit?: number;
  offset?: number;
};

export type SalesFollowUpStatusDistributionItem = {
  status: JobCardStatus;
  count: number;
};

export type SalesFollowUpTypeDistributionItem = {
  type: ProductiveJobCardType;
  count: number;
};

export type SalesFollowUpReportAssignee = {
  userId: string;
  name: string;
};

export type SalesFollowUpReportCustomer = {
  id: string;
  name: string;
};

export type SalesFollowUpQueueItem = {
  id: string;
  status: JobCardStatus;
  scheduledAt: string | null;
  customer: SalesFollowUpReportCustomer | null;
  assignee: SalesFollowUpReportAssignee;
};

export type SalesFollowUpProposalQueueItem = {
  id: string;
  status: JobCardStatus;
  customer: SalesFollowUpReportCustomer | null;
  assignee: SalesFollowUpReportAssignee;
  followUpProposedType: JobCardType | null;
  followUpProposedAssignee: SalesFollowUpReportAssignee | null;
  followUpProposalInstructions: string | null;
  proposedFollowUpAt: string | null;
  followUpProposalOrigin: 'SYSTEM' | 'STAFF_ADJUSTED' | null;
};

export type SalesFollowUpReportResponse = {
  range: ResolvedReportRange;
  current: {
    salesMeetings: {
      total: number;
      statusDistribution: SalesFollowUpStatusDistributionItem[];
      items: SalesFollowUpQueueItem[];
      limit: number;
      offset: number;
    };
    proposalQueue: {
      total: number;
      limit: number;
      offset: number;
      items: SalesFollowUpProposalQueueItem[];
    };
    followUpChildren: {
      total: number;
      statusDistribution: SalesFollowUpStatusDistributionItem[];
      typeDistribution: SalesFollowUpTypeDistributionItem[];
      overdueDueDatedFollowUpChildren: number;
    };
  };
  period: {
    salesMeetingsCreated: number;
    salesMeetingsManagerApproved: number;
    meetingOutcomeDistribution: Array<{ outcome: MeetingOutcome; count: number }>;
    followUpChildrenCreated: number;
    followUpChildrenCreatedByType: SalesFollowUpTypeDistributionItem[];
  };
  relationships: {
    directFollowUpLinks: number;
    currentCustomerDivergence: number;
  };
};

export type SalesFollowUpReportRequest = {
  requestedRange: RequestedReportRange;
  limit: number;
  offset: number;
  proposalLimit: number;
  proposalOffset: number;
};
