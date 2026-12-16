import type { JobCardStatus } from '../jobs/jobs-api';
import { jobStatusLabels } from '../jobs/job-labels';
import { StatusSignalIcon } from './signal-icons';

export function StatusChip({ status, stage }: {
  status: JobCardStatus;
  stage?: { ordinal: number; total: number };
}) {
  const key = status.toLowerCase();
  return (
    <span className={`status-chip status-chip--${key}`} data-status={status}>
      <span className="status-chip-shape" aria-hidden="true">
        <StatusSignalIcon status={status} className="status-chip-icon" />
      </span>
      {jobStatusLabels[status]}
      {stage && (
        <>
          <span aria-hidden="true" className="status-chip-stage">{stage.ordinal} / {stage.total}</span>
          <span className="sr-only">, {stage.total} aşamanın {stage.ordinal}. aşaması</span>
        </>
      )}
    </span>
  );
}
