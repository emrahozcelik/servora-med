import { createRoot } from 'react-dom/client';

import { AssignmentTransferAction } from '../src/jobs/AssignmentTransferForm';
import { ManagementChangeRequestPanel } from '../src/jobs/ChangeRequests';
import {
  patchJobCard,
  type JobCard,
  type JobChangeRequest,
  type JobLifecycleFacts,
  type JobWorkflowContext,
} from '../src/jobs/jobs-api';
import { ServoraAntProvider } from '../src/ui/antd';

/**
 * Rendered-evidence fixture for the F38 change-request closure footer and the
 * F39 assignment-transfer footer.
 *
 * The routed app cannot reach either drawer with a deterministic job, so this
 * fixture mounts the real components with production CSS and the real API
 * clients. Playwright owns every `/api/**` response via `page.route`, drives the
 * real controls and records what it measures. The fixture never asserts a
 * layout; it only reports component callbacks through
 * `window.__P01_FOOTER_EVIDENCE__`.
 *
 * `?surface=f38|f39` selects the surface. `?state=` is echoed into the bridge so
 * a captured page says which case it belonged to.
 */

type FooterEvidenceBridge = {
  surface: 'f38' | 'f39';
  caseState: string;
  onChangedCalls: number;
  transferCalls: number;
  refreshCalls: number;
  committedReceipts: string[];
  lastPatchInput: Record<string, unknown> | null;
  mountedAt: string;
};

declare global {
  interface Window {
    __P01_FOOTER_EVIDENCE__: FooterEvidenceBridge;
  }
}

const params = new URLSearchParams(window.location.search);
const surface: 'f38' | 'f39' = params.get('surface') === 'f39' ? 'f39' : 'f38';
const caseState = params.get('state') ?? '';
const FIXED_NOW = new Date('2026-11-26T08:00:00.000Z'); // 11:00 Europe/Istanbul

const lifecycle: JobLifecycleFacts = {
  createdAt: '2026-11-20T06:00:00.000Z',
  acceptedAt: null,
  acceptedBy: null,
  startedAt: null,
  submittedAt: null,
  submittedBy: null,
  submissionNote: null,
  approvedAt: null,
  approvedBy: null,
  approvalNote: null,
  revisionRequestedAt: null,
  revisionRequestedBy: null,
  revisionReason: null,
  cancelledAt: null,
  cancelledBy: null,
  cancelReason: null,
  cancelledFromStatus: null,
  followUpCycleEndReason: null,
  invalidatedAt: null,
  invalidatedBy: null,
  invalidationReasonCode: null,
  invalidatedFromStatus: null,
};

function workflowContext(
  allowedActions: JobWorkflowContext['allowedActions'],
): JobWorkflowContext {
  return {
    allowedCommands: ['CANCEL'],
    allowedActions,
    startLocationCaptureEnabled: false,
    submitLocationCaptureEnabled: false,
    lifecycle,
    submissionReadiness: null,
  };
}

/** F38: the manager decision panel with one open Staff request. */
const f38Requester = { id: 'f38-staff-1', name: 'Ayşe Personel' };

const f38ChangeRequest: JobChangeRequest = {
  id: 'f38-request-1',
  reasonCode: 'CUSTOMER_POSTPONED',
  reasonText: 'Müşteri kliniği bugün kapalı, teslim yapılamadı.',
  requestedAt: '2026-11-20T09:15:00.000Z',
  requestedBy: f38Requester,
};

const pastMeetingFlagOff = {
  retrospectiveRecordedAt: null,
  pastMeetingRecordAvailable: false,
  pastMeetingResultPending: false,
  meetingHeldDecisionAvailable: false,
  meetingHeldDeclaration: null,
} as const;

const f38Job: JobCard = {
  id: 'f38-job-1',
  organizationId: 'org-p01',
  organizationTimezone: 'Europe/Istanbul',
  type: 'PRODUCT_DELIVERY',
  status: 'ACCEPTED',
  version: 4,
  title: 'Klinik teslimi',
  description: null,
  customerId: 'f38-customer-1',
  contactId: null,
  assignedTo: f38Requester.id,
  createdBy: 'f38-manager-1',
  priority: 'normal',
  dueDate: null,
  scheduledAt: '2026-11-21T10:00:00.000Z',
  scheduledEndsAt: '2026-11-21T11:00:00.000Z',
  engagementKind: null,
  invalidatedAt: null,
  invalidatedBy: null,
  invalidationReasonCode: null,
  assignee: f38Requester,
  customer: { id: 'f38-customer-1', name: 'DentArt Ağız ve Diş Sağlığı' },
  contact: null,
  workflowContext: workflowContext(['RESOLVE_CHANGE_REQUEST']),
  followUpContext: null,
  followUpProposal: null,
  earlyStartAuthorization: null,
  submitLocationComparison: null,
  changeRequest: f38ChangeRequest,
  assignmentOffer: null,
  hasOpenOverdueIncident: false,
  correctionDueAt: null,
  ...pastMeetingFlagOff,
};

/** F39: the combined transfer + reschedule action on a pre-start interval job. */
const f39CurrentAssignee = { id: 'staff-1', name: 'Ayşe Personel' };

const f39Job: JobCard = {
  id: 'f39-job-1',
  organizationId: 'org-p01',
  organizationTimezone: 'Europe/Istanbul',
  type: 'PRODUCT_DELIVERY',
  status: 'NEW',
  version: 4,
  title: 'Klinik ürün teslimi',
  description: null,
  customerId: 'f39-customer-1',
  contactId: null,
  assignedTo: f39CurrentAssignee.id,
  createdBy: 'manager-1',
  priority: 'normal',
  dueDate: null,
  scheduledAt: '2026-11-21T10:00:00.000Z',
  scheduledEndsAt: '2026-11-21T11:00:00.000Z',
  engagementKind: null,
  invalidatedAt: null,
  invalidatedBy: null,
  invalidationReasonCode: null,
  assignee: f39CurrentAssignee,
  customer: { id: 'f39-customer-1', name: 'ABC Klinik' },
  contact: null,
  workflowContext: workflowContext(['EDIT_JOB_FIELDS', 'VIEW_NOTES']),
  followUpContext: null,
  followUpProposal: null,
  earlyStartAuthorization: null,
  submitLocationComparison: null,
  changeRequest: null,
  assignmentOffer: null,
  hasOpenOverdueIncident: false,
  correctionDueAt: null,
  ...pastMeetingFlagOff,
};

const bridge: FooterEvidenceBridge = {
  surface,
  caseState,
  onChangedCalls: 0,
  transferCalls: 0,
  refreshCalls: 0,
  committedReceipts: [],
  lastPatchInput: null,
  mountedAt: FIXED_NOW.toISOString(),
};
window.__P01_FOOTER_EVIDENCE__ = bridge;

function ChangeRequestSurface() {
  return (
    <ManagementChangeRequestPanel
      job={f38Job}
      onChanged={() => { bridge.onChangedCalls += 1; }}
    />
  );
}

function TransferSurface() {
  return (
    <AssignmentTransferAction
      job={f39Job}
      disabled={false}
      primary
      onTransfer={async (input, onConfirmed) => {
        bridge.transferCalls += 1;
        bridge.lastPatchInput = input as unknown as Record<string, unknown>;
        const patched = await patchJobCard(f39Job.id, input);
        bridge.committedReceipts.push(onConfirmed(patched));
      }}
      onRefresh={async () => {
        bridge.refreshCalls += 1;
        return true;
      }}
    />
  );
}

const root = document.getElementById('p01-footer-fixture-root');
if (!root) throw new Error('missing p01 footer fixture mount');
root.setAttribute('data-p01-surface', surface);
root.setAttribute('data-p01-state', caseState);

createRoot(root).render(
  <ServoraAntProvider>
    {surface === 'f39' ? <TransferSurface /> : <ChangeRequestSurface />}
  </ServoraAntProvider>,
);
