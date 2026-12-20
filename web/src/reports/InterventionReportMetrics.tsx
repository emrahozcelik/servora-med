import type { ReactNode } from 'react';

import type { InterventionMetric, InterventionReportPage } from './intervention-report-api';
import {
  CASE_LABELS, CONTINUITY_LABELS, DECISION_LABELS, HISTORY_OUTCOME_LABELS, METRIC_LABELS,
  formatReportDuration, formatReportNumber, formatReportRate, reasonLabel,
} from './intervention-report-presentation';

type Values = ReadonlyArray<readonly [string, number | string]>;
type ShowDetails = (metric: InterventionMetric) => void;

export function ReportFacts({ values, className = '' }: { values: Values; className?: string }) {
  return <dl className={`intervention-report-facts ${className}`}>
    {values.map(([label, value]) => <div key={label}>
      <dt>{label}</dt>
      <dd>{typeof value === 'number' ? formatReportNumber(value) : value}</dd>
    </div>)}
  </dl>;
}

function Metric({ title, anchor, metric, onDetails, children }: {
  title?: string;
  anchor: string;
  metric?: InterventionMetric;
  onDetails?: ShowDetails;
  children: ReactNode;
}) {
  const heading = title ?? (metric ? METRIC_LABELS[metric] : '');
  return <article className="intervention-report-metric">
    <div className="intervention-report-metric-heading">
      <div>
        <h3>{heading}</h3>
        <p>{anchor}</p>
      </div>
      {metric && <button type="button" className="secondary-button" onClick={() => onDetails?.(metric)}
        aria-label={`${heading} ayrıntıları`}>Ayrıntılar</button>}
    </div>
    {children}
  </article>;
}

type Age = InterventionReportPage['summary']['waiting']['cases'];
function ageFacts(age: Age, unit: string): Values {
  return [
    [`Ortanca süre (${unit})`, formatReportDuration(age.medianSeconds)],
    [`En uzun süre (${unit})`, formatReportDuration(age.longestSeconds)],
    [`Başlangıcı bilinmeyen ${unit}`, age.unknownStart],
  ];
}

export function InterventionReportMetrics({ summary, onDetails, heading }: {
  heading: string;
  summary: InterventionReportPage['summary'];
  onDetails: ShowDetails;
}) {
  const { waiting, tracking, reasons, decisions, acceptance, repeat, continuity } = summary;
  return <>
    <section className="intervention-report-section">
      <h2>{heading}</h2>
      <p>Sunucunun değerlendirme anındaki kuyruk. Tarih aralığı uygulanmaz.</p>
      <div className="intervention-report-live">
        <Metric metric="WAITING" onDetails={onDetails} anchor="Vakanın karar beklemeye başladığı andan itibaren">
          <ReportFacts values={[
            ['Açık vaka', waiting.totalCases], ['İş', waiting.totalJobs], ['Randevu riski bulunan iş', waiting.appointmentRiskJobs],
            ...ageFacts(waiting.cases, 'vaka'),
          ]} />
          <p className="intervention-report-note">İş bazında, en eski açık vakadan itibaren</p>
          <ReportFacts values={ageFacts(waiting.jobs, 'iş')} />
        </Metric>
        <Metric metric="TRACKING" onDetails={onDetails} anchor="Teklifin açıldığı andan itibaren">
          <ReportFacts values={[[ 'Açık teklif', tracking.totalOffers ], ...ageFacts(tracking, 'teklif')]} />
        </Metric>
        <Metric title="Aktif kuyrukta doğrulanmış tekrar teklifi bulunan işler"
          anchor="Reddedilen, geri bırakılan veya süresi dolan etkin tekrar teklifi">
          <ReportFacts values={[[ 'Farklı iş', repeat.liveReenteredJobs ]]} />
        </Metric>
      </div>
    </section>
    <section className="intervention-report-section">
      <h2>Seçili tarih aralığındaki sonuçlar</h2>
      <div className="intervention-report-history">
        <Metric metric="REASONS" onDetails={onDetails} anchor="Vaka olayının tarihine göre">
          <ReportFacts values={[
            ['Vaka', reasons.totalCases], ['Farklı iş', reasons.totalJobs], ['Geçersiz kılınan işlere ait vaka', reasons.invalidatedCases],
          ]} />
          {reasons.groups.length === 0
            ? <p className="intervention-report-note">Bu tarih aralığında vaka kaydı yok.</p>
            : <ul className="intervention-report-reasons" aria-label="Nedenlerin vaka türlerine göre dağılımı">
                {reasons.groups.map(group => <li key={`${group.sourceKind}:${group.outcomeCode}:${group.reasonCode ?? ''}`}>
                  <div>
                    <small>{CASE_LABELS[group.sourceKind]}</small>
                    <strong>{HISTORY_OUTCOME_LABELS[group.outcomeCode]}</strong>
                    {group.reasonCode !== null && <span>{reasonLabel(group.sourceKind, group.reasonCode)}</span>}
                  </div>
                  <div className="intervention-report-distribution">
                    <strong>{formatReportNumber(group.count)} / {formatReportNumber(group.denominator)}</strong>
                    <span>{formatReportRate(group.denominator > 0 ? group.count / group.denominator : null)}</span>
                  </div>
                </li>)}
              </ul>}
        </Metric>
        <Metric metric="DECISIONS" onDetails={onDetails} anchor="Vakanın başlangıcından ilk doğrulanmış yönetici kararına">
          <ReportFacts values={[
            ['Ortanca', formatReportDuration(decisions.medianSeconds)], ['Ortalama', formatReportDuration(decisions.meanSeconds)],
            ['Ölçülebilen vaka', decisions.measurableCases], ['Toplam vaka', decisions.totalCases],
            ['Doğrulanmış karar', decisions.totalDecisions], ['Doğrulanmış kararı olmayan vaka', decisions.notMeasurable.noVerifiedDecision],
            ['Zamanı tutarsız vaka', decisions.notMeasurable.inconsistentTime],
          ]} />
          {decisions.actions.length > 0 && <ReportFacts className="intervention-report-breakdown"
            values={decisions.actions.map(item => [DECISION_LABELS[item.action], item.count])} />}
        </Metric>
        <Metric metric="ACCEPTANCE" onDetails={onDetails} anchor="Doğrulanmış müdahale sonrası teklifin açılış tarihine göre">
          <div className="intervention-report-rate">
            <strong>{formatReportRate(acceptance.rate)}</strong>
            <span>{formatReportNumber(acceptance.numerator)} kabul / {formatReportNumber(acceptance.denominator)} sonuçlanan teklif</span>
          </div>
          <ReportFacts values={[
            ['Doğrulanmış teklif', acceptance.totalOffers], ['Reddedilen', acceptance.declined], ['Süresi dolan', acceptance.expired],
            ['Açık', acceptance.open], ['Geri çekilen', acceptance.withdrawn], ['Sonucu doğrulanamayan', acceptance.unknownOutcome],
            ['Müdahale ilişkisi doğrulanamayan aday', acceptance.unverifiedCandidates],
            ['Kabul sonrası geri bırakılan', acceptance.released], ['Kabul edilen personel zaman önerisi', acceptance.proposalAccepted],
          ]} />
        </Metric>
        <Metric metric="REPEAT" onDetails={onDetails} anchor="Doğrulanmış tekrar teklifinin olay tarihine göre">
          <ReportFacts values={[
            ['Tekrar teklif', repeat.totalOffers], ['Reddedilen', repeat.declined],
            ['Geri bırakılan', repeat.released], ['Süresi dolan', repeat.expired],
          ]} />
        </Metric>
        <Metric metric="CONTINUITY" onDetails={onDetails} anchor="Teklif açılışı, zaman önerisi onayı veya iptal tarihine göre">
          <ReportFacts values={[
            ...continuity.actions.map(item => [CONTINUITY_LABELS[item.action], item.count] as const),
            ['Gerçekleştiği doğrulanan ziyaret', continuity.heldVisits],
          ]} />
        </Metric>
      </div>
    </section>
  </>;
}
