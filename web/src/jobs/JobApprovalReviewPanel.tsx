import type { ReactNode } from 'react';

import { SignalGlyph } from '../ui/signal-icons';
import { RequirementsList } from './JobWorkflowPanels';
import { jobEngagementLabel, jobTypeLabels } from './job-labels';
import type { JobWorkflowPresentation } from './job-workflow-presentation';
import type { JobCard, JobLifecycleFacts } from './jobs-api';

function formatInstant(value: string): string {
  return new Intl.DateTimeFormat('tr-TR', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value));
}

function typeAwareSummary(job: JobCard): string {
  switch (job.type) {
    case 'SALE':
      return 'Gerçekleşen satış zamanını, ilgili kişiyi ve ürün miktarlarını kontrol edin.';
    case 'PRODUCT_DELIVERY':
      return 'Ürün teslim kalemlerini ve miktarları kontrol edin.';
    case 'SALES_MEETING':
      return 'Görüşme sonucu, özet ve takip bilgilerini kontrol edin.';
    case 'GENERAL_TASK':
      return 'Görev kaydını ve tamamlanma notlarını kontrol edin.';
    case 'WEEKLY_REPORT':
      return 'Rapor bölümlerini, yönetici sorusu yanıtlarını ve otomatik çalışma listesini kontrol edin.';
  }
}

export function JobApprovalReviewPanel(props: {
  summarize?: boolean;
  job: JobCard;
  lifecycle: JobLifecycleFacts;
  requirements: JobWorkflowPresentation['requirements'];
  meetingAt?: string | null;
}): ReactNode {
  const { job, lifecycle, requirements, meetingAt = null } = props;
  const submittedBy = lifecycle.submittedBy?.name?.trim() || null;
  const submittedAt = lifecycle.submittedAt;
  const declaration = job.meetingHeldDeclaration ?? null;
  const declarerName = declaration?.declaredBy?.name?.trim() || null;
  const declarationNote = declaration?.note?.trim() || null;
  const allRequirementsMet = props.summarize !== false && requirements.length > 0
    && requirements.every((item) => item.state === 'met');

  return (
    <section className="approval-review surface-raised" aria-labelledby="approval-review-title">
      <div className="detail-section-heading"><h2 id="approval-review-title">Yönetici kontrolü özeti</h2></div>
      <p className="approval-review-submitter">
        {submittedBy && submittedAt ? (
          <>
            <strong>{submittedBy}</strong>
            {` ${formatInstant(submittedAt)} tarihinde yönetici kontrolüne gönderdi.`}
          </>
        ) : submittedBy ? (
          <>
            <strong>{submittedBy}</strong>
            {' yönetici kontrolüne gönderdi.'}
          </>
        ) : (
          'Gönderim bilgisi kaydedilmemiş.'
        )}
      </p>
      <div className="approval-review-summary">
        <p>
          <span className="approval-review-type">{
            job.type === 'SALES_MEETING' ? jobEngagementLabel(job.engagementKind) : jobTypeLabels[job.type]
          }</span>
          {' · '}
          {typeAwareSummary(job)}
        </p>
        {declaration && (
          <dl className="approval-review-meeting-times" data-approval-review-meeting-times="true">
            <div>
              <dt>Personelin kaydettiği görüşme zamanı</dt>
              <dd>
                {meetingAt
                  ? <time dateTime={meetingAt}>{formatInstant(meetingAt)}</time>
                  : 'Belirtilmedi'}
              </dd>
            </div>
            <div>
              <dt>Yöneticinin beyan ettiği görüşme zamanı</dt>
              <dd>
                <time dateTime={declaration.reportedMeetingAt}>
                  {formatInstant(declaration.reportedMeetingAt)}
                </time>
                {(declarerName || declaration.declaredAt) && (
                  <p className="field-hint">
                    {declarerName ? `${declarerName} · ` : ''}
                    <time dateTime={declaration.declaredAt}>
                      {formatInstant(declaration.declaredAt)}
                    </time>
                  </p>
                )}
                {declarationNote && <p className="field-hint">{declarationNote}</p>}
              </dd>
            </div>
          </dl>
        )}
        {requirements.length > 0 && (allRequirementsMet ? (
          <details className="approval-review-requirements-disclosure" data-requirements-all-met="true">
            <summary>
              <span className="approval-review-requirements-summary">
                <SignalGlyph name="check" className="workflow-requirements-ready-glyph" size={14} />
                {requirements.length} / {requirements.length} {job.retrospectiveRecordedAt || (job.outcomeReader && !lifecycle.startedAt) ? 'gönderim koşulu' : 'koşul'} sağlandı
              </span>
            </summary>
            <RequirementsList
              requirements={requirements}
              listClassName="approval-review-requirements"
            />
          </details>
        ) : (
          <RequirementsList
            requirements={requirements}
            listClassName="approval-review-requirements"
          />
        ))}
      </div>
      <p className="approval-review-instruction">İş kayıtlarını inceleyerek karar verin.</p>
    </section>
  );
}
