import { InlineAvatar } from '../ui/InlineAvatar';
import { Link, useLocation } from 'react-router-dom';

import { buildContextState } from '../shell/context-return';
import { paths } from '../paths';
import type { CurrentUser } from '../services/api';
import { PriorityChip } from '../ui/PriorityChip';
import { StatusChip } from '../ui/StatusChip';
import { formatOverdueLateness } from '../ui/duration';
import { JobTypeIcon, SignalGlyph, WorkflowCommandIcon } from '../ui/signal-icons';
import { CompactWorkflowSummary } from './CompactWorkflowSummary';
import { PastMeetingPendingBadge } from './PastMeetingPendingBadge';
import type { JobCardListItem, LifecycleCommand } from './jobs-api';
import { jobEngagementLabel, jobTypeLabels } from './job-labels';
import {
  deriveCompactWorkflowSummary,
  expectedRoleForStatus,
  isLifecycleCommandVisible,
} from './job-workflow-presentation';
import { cardScheduleFact } from './scheduling';

export type JobCommandIntent = {
  name: LifecycleCommand;
  jobId: string;
  expectedVersion: number;
};

const openLabels: Partial<Record<LifecycleCommand, string>> = {
  ACCEPT_ASSIGNMENT: 'Kabul etmek için aç',
  START: 'İşi başlatmak için aç',
  SUBMIT_FOR_APPROVAL: 'Kontrole göndermek için aç',
  RESUME: 'Düzeltmeye başlamak için aç',
  APPROVE: 'Yönetici kontrolünü aç',
  REQUEST_REVISION: 'Düzeltme kararını aç',
};

const OPEN_COMMAND_ORDER = [
  'ACCEPT_ASSIGNMENT',
  'START',
  'SUBMIT_FOR_APPROVAL',
  'RESUME',
  'APPROVE',
  'REQUEST_REVISION',
] as const satisfies readonly LifecycleCommand[];

function preferredPrimaryCommand(status: JobCardListItem['status']): LifecycleCommand | null {
  switch (status) {
    case 'NEW':
      return 'ACCEPT_ASSIGNMENT';
    case 'ACCEPTED':
      return 'START';
    case 'IN_PROGRESS':
      return 'SUBMIT_FOR_APPROVAL';
    case 'REVISION_REQUESTED':
      return 'RESUME';
    case 'WAITING_APPROVAL':
      return 'APPROVE';
    default:
      return null;
  }
}

function viewerOwnsPrimary(user: CurrentUser, job: JobCardListItem): boolean {
  const expected = expectedRoleForStatus(job.status);
  if (expected === 'STAFF') {
    return user.role === 'STAFF' && job.assignee.id === user.id;
  }
  if (expected === 'MANAGEMENT') {
    return user.role === 'MANAGER' || user.role === 'ADMIN';
  }
  return false;
}

function listPrimaryOpenCommand(user: CurrentUser, job: JobCardListItem): LifecycleCommand | null {
  if (!viewerOwnsPrimary(user, job)) return null;
  const preferred = preferredPrimaryCommand(job.status);
  if (!preferred || openLabels[preferred] == null) return null;
  if (!job.allowedCommands.includes(preferred)) return null;
  return preferred;
}

function listOpenCommands(user: CurrentUser, job: JobCardListItem): LifecycleCommand[] {
  const primary = listPrimaryOpenCommand(user, job);
  const presentable = OPEN_COMMAND_ORDER.filter((command) => (
    job.allowedCommands.includes(command)
    && isLifecycleCommandVisible(user, job.status, job.assignee.id, command)
  ));
  const deduped = job.status === 'WAITING_APPROVAL'
    && presentable.includes('APPROVE')
    && presentable.includes('REQUEST_REVISION')
    ? presentable.filter((command) => command !== 'REQUEST_REVISION')
    : presentable;
  if (!primary) return [...deduped];
  return [primary, ...deduped.filter((command) => command !== primary)];
}

function typeLabel(job: JobCardListItem): string {
  return job.type === 'SALES_MEETING'
    ? jobEngagementLabel(job.engagementKind)
    : jobTypeLabels[job.type];
}

export function JobRow({ job, user, onCommand }: {
  job: JobCardListItem;
  user: CurrentUser;
  onCommand: (intent: JobCommandIntent) => void;
}) {
  const location = useLocation();
  const summary = deriveCompactWorkflowSummary({ job, user });
  // Both labels derive from job.status. Keep exceptional and terminal summaries intact.
  const stage = summary.ordinal !== null && !summary.attention && job.status !== 'COMPLETED'
    ? { ordinal: summary.ordinal, total: summary.total }
    : undefined;
  const primaryCommand = listPrimaryOpenCommand(user, job);
  const openCommands = listOpenCommands(user, job);
  const schedule = cardScheduleFact(job);
  // The server populates lateness only on the overdue view; a missing value
  // means the surface does not evaluate lateness, never "on time".
  const latenessSeconds = job.latenessSeconds ?? null;
  const overdueSignal = latenessSeconds !== null && latenessSeconds > 0
    ? formatOverdueLateness(latenessSeconds)
    : null;

  return (
    <article
      className="structured-job-row job-list-card"
      data-job-id={job.id}
      data-job-list-card="true"
    >
      <div className="job-row-primary">
        <h2>
          <Link className="job-row-title-link" to={paths.job(job.id)} state={buildContextState(location)}>{job.title}</Link>
        </h2>
        <p className="job-row-type">
          <JobTypeIcon type={job.type} engagementKind={job.engagementKind} />
          {typeLabel(job)}
          {job.type === 'PRODUCT_DELIVERY' && (
            <span className="job-delivery-count">{job.deliveryItemCount} ürün kalemi</span>
          )}
        </p>
        <dl className="job-row-relations">
          <div>
            <dt>Müşteri</dt>
            <dd>{job.customer?.name ?? 'Belirtilmedi'}</dd>
          </div>
          {job.contact && (
            <div>
              <dt>İlgili kişi</dt>
              <dd>{job.contact.name}</dd>
            </div>
          )}
        </dl>
        <div className="job-row-signals" data-job-row-signals="true">
          <StatusChip status={job.status} stage={stage} />
          <PriorityChip priority={job.priority} longLabel />
          <PastMeetingPendingBadge visible={Boolean(job.pastMeetingResultPending)} />
        </div>
        <CompactWorkflowSummary summary={summary} stageInStatus={Boolean(stage)} assigneeName={job.assignee.name} />
      </div>
      <dl className="job-row-facts">
        <div>
          <dt>Sorumlu</dt>
          <dd><InlineAvatar {...job.assignee} />{job.assignee.name}</dd>
        </div>
        <div>
          <dt>{schedule.label}</dt>
          <dd>
            {schedule.dateTime
              ? <time dateTime={schedule.dateTime}>{schedule.text}</time>
              : schedule.text}
            {schedule.signal === 'missing' && (
              <span className="job-schedule-signal"> · Planlanmadı</span>
            )}
            {schedule.signal === 'incomplete' && (
              <span className="job-schedule-signal"> · Bitiş saati eksik</span>
            )}
          </dd>
          {overdueSignal && (
            <dd>
              <span className="job-overdue-signal" data-job-overdue-signal="true">
                <SignalGlyph name="clock" className="job-overdue-signal-icon" />
                {overdueSignal}
              </span>
            </dd>
          )}
        </div>
      </dl>
      {primaryCommand && (
        <div className="job-row-mobile-primary">
          <button
            className="primary-button btn-full job-row-command-primary"
            type="button"
            data-job-command={primaryCommand}
            data-job-command-priority="primary"
            onClick={() => onCommand({
              name: primaryCommand,
              jobId: job.id,
              expectedVersion: job.version,
            })}
          >
            <WorkflowCommandIcon command={primaryCommand} />
            {openLabels[primaryCommand]}
          </button>
        </div>
      )}
      <div className="job-row-commands" data-job-row-commands="true">
        {openCommands.map((command) => {
          const isPrimary = command === primaryCommand;
          return (
            <button
              key={command}
              className={[
                isPrimary ? 'primary-button' : 'secondary-button',
                isPrimary ? 'job-row-command-primary' : 'job-row-command-secondary',
              ].filter(Boolean).join(' ')}
              type="button"
              data-job-command={command}
              data-job-command-priority={isPrimary ? 'primary' : 'secondary'}
              onClick={() => onCommand({
                name: command,
                jobId: job.id,
                expectedVersion: job.version,
              })}
            >
              <WorkflowCommandIcon command={command} />
              {openLabels[command]}
            </button>
          );
        })}
      </div>
    </article>
  );
}
