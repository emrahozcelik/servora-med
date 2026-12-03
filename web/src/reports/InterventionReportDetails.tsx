import { Link } from 'react-router-dom';

import { jobTypeLabel } from '../jobs/job-labels';
import { RECOVERY_RISK_LEVEL_LABELS } from '../jobs/recovery-risk-presentation';
import { paths } from '../paths';
import type { buildContextState } from '../shell/context-return';
import type { InterventionReportPage, InterventionReportRow } from './intervention-report-api';
import {
  ACCEPTANCE_LABELS, CASE_LABELS, CONTINUITY_LABELS, DECISION_LABELS, HISTORY_OUTCOME_LABELS, NOT_MEASURABLE_LABELS,
  formatReportDuration, reportClock, reportRowKey, reasonLabel,
} from './intervention-report-presentation';

type ReturnState = ReturnType<typeof buildContextState>;

function rowFacts(row: InterventionReportRow, clock: Intl.DateTimeFormat) {
  switch (row.metric) {
    case 'REASONS':
      return [
        CASE_LABELS[row.sourceKind], HISTORY_OUTCOME_LABELS[row.outcomeCode],
        reasonLabel(row.sourceKind, row.reasonCode), row.invalidated ? 'İş geçersiz kılındı' : null,
      ];
    case 'DECISIONS':
      return [
        CASE_LABELS[row.sourceKind], row.decisionAction && DECISION_LABELS[row.decisionAction],
        row.decisionAt && `Karar zamanı ${clock.format(new Date(row.decisionAt))}`, formatReportDuration(row.seconds),
        row.notMeasurable && NOT_MEASURABLE_LABELS[row.notMeasurable],
      ];
    case 'ACCEPTANCE':
      return [ACCEPTANCE_LABELS[row.outcome], row.released ? 'Kabul sonrası geri bırakıldı' : null];
    case 'REPEAT':
      return [HISTORY_OUTCOME_LABELS[row.outcome], row.inLiveQueue ? 'Bu teklif aktif kuyrukta' : null];
    case 'WAITING':
      return [CASE_LABELS[row.sourceKind], formatReportDuration(row.seconds), `Risk: ${RECOVERY_RISK_LEVEL_LABELS[row.riskLevel]}`];
    case 'TRACKING':
      return [formatReportDuration(row.seconds)];
    case 'CONTINUITY':
      return [CONTINUITY_LABELS[row.action], row.visitHeld ? 'Ziyaret gerçekleşti' : null];
  }
}

export function InterventionReportDetails({ page, returnState }: { page: InterventionReportPage; returnState: ReturnState }) {
  const clock = reportClock(page.range.timeZone);
  return <ul className="intervention-report-detail-list" aria-label="Müdahale raporu kayıtları">
    {page.detail?.items.map((row, index) => <li key={reportRowKey(row)}>
      <div className="intervention-report-detail-record" id={`report-record-${index}`}>
        <strong>{jobTypeLabel(row.jobType)}</strong>
        {row.at ? <time dateTime={row.at}>{row.metric === 'DECISIONS' && 'Vaka başlangıcı '}{clock.format(new Date(row.at))}</time> : <span>Başlangıç bilinmiyor</span>}
        <p>{rowFacts(row, clock).filter(Boolean).join(' · ')}</p>
      </div>
      <div className="intervention-report-detail-links">
        <Link className="secondary-button" to={paths.job(row.jobCardId)} state={returnState} aria-describedby={`report-record-${index}`}>İşi incele</Link>
        {row.metric === 'CONTINUITY' && row.visitJobId && row.visitJobId !== row.jobCardId && (
          <Link className="secondary-button" to={paths.job(row.visitJobId)} state={returnState} aria-describedby={`report-record-${index}`}>Ziyareti incele</Link>
        )}
      </div>
    </li>)}
  </ul>;
}
