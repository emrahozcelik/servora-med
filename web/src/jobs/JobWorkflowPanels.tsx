import type { ReactNode } from 'react';

import { SignalGlyph, type SignalGlyphName } from '../ui/signal-icons';
import type { JobWorkflowPresentation } from './job-workflow-presentation';
import type { SubmissionRequirement } from './jobs-api';
import { jobCardInvalidationReasonLabel } from './job-labels';

const REQUIREMENT_STATE_TEXT: Record<SubmissionRequirement['state'], string> = {
  met: 'Tamam',
  missing: 'Eksik',
  invalid: 'Geçersiz',
};

const REQUIREMENT_STATE_GLYPH: Record<SubmissionRequirement['state'], SignalGlyphName> = {
  met: 'check',
  missing: 'circle',
  invalid: 'exclamation',
};

function formatInstant(value: string | null): string {
  if (value === null) return 'Bilgi kaydedilmemiş';
  return new Intl.DateTimeFormat('tr-TR', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value));
}

export function RequirementsReadySummary(props: {
  requirements: JobWorkflowPresentation['requirements'];
}): ReactNode {
  const { requirements } = props;
  const total = requirements.length;
  if (total === 0 || requirements.some((item) => item.state !== 'met')) return null;
  return (
    <span
      className="workflow-requirements-progress workflow-requirements-ready"
      data-requirements-ready="true"
    >
      <SignalGlyph name="check" className="workflow-requirements-ready-glyph" size={14} />
      {total} / {total} hazır
    </span>
  );
}

export function CurrentResponsibilityPanel(props: {
  presentation: JobWorkflowPresentation;
  assigneeName: string;
  hideSubmission?: boolean;
  /** Task context (customer, plan, people) shown before the next-step copy. */
  context?: ReactNode;
  readyToSubmit?: boolean;
  readySummary?: ReactNode;
}): ReactNode {
  const { presentation, assigneeName, hideSubmission = false, context, readySummary } = props;
  const { responsibility } = presentation;
  const count = readySummary && (
    <span className="workflow-responsibility-ready">{readySummary}</span>
  );
  return (
    <section
      className="workflow-responsibility surface job-workflow-panel"
      aria-labelledby="workflow-responsibility-title"
      data-job-workflow-panel="responsibility"
    >
      {context && (
        <div className="workflow-responsibility-context" data-responsibility-context="true">
          {context}
        </div>
      )}
      <div className="workflow-responsibility-next">
        <div className="workflow-responsibility-heading">
          <h2 id="workflow-responsibility-title">{responsibility.title}</h2>
          {!props.readyToSubmit && count}
        </div>
        {props.readyToSubmit ? (
          <div className="workflow-submit-ready">
            {count}
            <strong>Yönetici kontrolüne gönderin</strong>
          </div>
        ) : <p>{responsibility.description}</p>}
        {responsibility.role === 'STAFF' && !context && (
          <p className="workflow-responsibility-assignee">
            Sorumlu personel: <strong>{assigneeName}</strong>
          </p>
        )}
        {!hideSubmission && responsibility.submission && (
          <dl className="workflow-responsibility-submission">
            <div>
              <dt>Kontrole gönderen</dt>
              <dd>{responsibility.submission.actorName ?? 'Bilgi kaydedilmemiş'}</dd>
            </div>
            <div>
              <dt>Gönderim zamanı</dt>
              <dd>{formatInstant(responsibility.submission.at)}</dd>
            </div>
          </dl>
        )}
        {responsibility.consequence && (
          <p className="workflow-responsibility-consequence">{responsibility.consequence}</p>
        )}
      </div>
    </section>
  );
}

export function RequirementsList(props: {
  requirements: JobWorkflowPresentation['requirements'];
  listClassName?: string;
}): ReactNode {
  const { requirements, listClassName } = props;
  if (requirements.length === 0) return null;
  const listClass = listClassName
    ? `workflow-requirements-list ${listClassName}`
    : 'workflow-requirements-list';
  return (
    <ul className={listClass}>
      {requirements.map((item) => (
        <li
          key={item.code}
          className={`workflow-requirement workflow-requirement-${item.state}`}
        >
          <span className="workflow-requirement-icon" aria-hidden="true">
            <SignalGlyph
              name={REQUIREMENT_STATE_GLYPH[item.state]}
              className="workflow-requirement-glyph"
              size={13}
            />
          </span>
          <span className="workflow-requirement-label">{item.label}</span>
          <span className="workflow-requirement-state">{item.code === 'TYPED_SUBMISSION_DISABLED'
            && (item.field === 'followUpIntent' || item.field === 'confirmEffect')
            ? item.field === 'followUpIntent' ? 'Karar bekliyor' : 'Teyit bekliyor'
            : REQUIREMENT_STATE_TEXT[item.state]}</span>
        </li>
      ))}
    </ul>
  );
}

export function RequirementsChecklist(props: {
  summarize?: boolean;
  requirements: JobWorkflowPresentation['requirements'];
  submitted?: boolean;
}): ReactNode {
  const { requirements, submitted = false } = props;
  if (requirements.length === 0) return null;
  const metCount = requirements.filter((item) => item.state === 'met').length;
  const title = submitted ? 'Gönderilen kayıt özeti' : 'Kontrole hazırlık';
  const help = submitted
    ? 'İş yönetici kontrolünde; kayıtlar kontrol sonuçlanana kadar salt okunurdur.'
    : 'Eksik maddeleri tamamladığınızda iş yöneticinin kontrolüne gönderilebilir.';
  const allMet = metCount === requirements.length;
  if (allMet && props.summarize !== false) {
    return (
      <section
        className="workflow-requirements surface-flat job-workflow-panel workflow-requirements--ready"
        aria-labelledby="workflow-requirements-title"
        data-job-workflow-panel="requirements"
        data-requirements-all-met="true"
      >
        <details className="workflow-requirements-disclosure">
          <summary>
            <span id="workflow-requirements-title" className="workflow-requirements-summary-title">
              {title}
            </span>
            <RequirementsReadySummary requirements={requirements} />
          </summary>
          <p className="workflow-requirements-help">{help}</p>
          <RequirementsList requirements={requirements} />
        </details>
      </section>
    );
  }
  return (
    <section
      className="workflow-requirements surface-flat job-workflow-panel"
      aria-labelledby="workflow-requirements-title"
      data-job-workflow-panel="requirements"
    >
      <div className="workflow-requirements-header">
        <h2 id="workflow-requirements-title">{title}</h2>
        <span className="workflow-requirements-progress">
          {metCount} / {requirements.length} hazır
        </span>
      </div>
      <p className="workflow-requirements-help">{help}</p>
      <RequirementsList requirements={requirements} />
    </section>
  );
}

export function RevisionLoopPanel(props: {
  loop: NonNullable<JobWorkflowPresentation['revisionLoop']>;
  resumed?: boolean;
  /** The assigned Staff member reading their own card (second-person copy). */
  viewerIsAssignee?: boolean;
}): ReactNode {
  const { loop, resumed = false, viewerIsAssignee = false } = props;
  const expectedRole = resumed
    ? (viewerIsAssignee ? 'Düzeltme üzerinde çalışıyorsunuz.' : 'Düzeltme üzerinde çalışılıyor.')
    : (viewerIsAssignee ? 'Düzeltmeye başlamanız bekleniyor.' : 'Personelin düzeltmeyi başlatması bekleniyor.');
  const nextAction = viewerIsAssignee
    ? (resumed
      ? 'Yönetici notunu giderip kayıtları güncelledikten sonra yeniden kontrole gönderin.'
      : 'Önce düzeltmeye başlayın; tamamladığınızda yeniden kontrole gönderin.')
    : 'Personel kayıtları güncelleyip işi yeniden kontrole gönderecek.';
  return (
    <section
      className="revision-loop surface job-workflow-panel"
      aria-labelledby="revision-loop-title"
      data-job-workflow-panel="revision"
    >
      <h2 id="revision-loop-title">Düzeltme notu</h2>
      <p className="revision-description">
        <span className="revision-hook" data-revision-context="lifecycle">
          Yönetici kontrolünden uygulamaya geri gönderildi.
        </span>
        {' '}
        <span className="revision-hook" data-revision-context="expected-role">
          {expectedRole}
        </span>
      </p>
      <p className="revision-next-action-hook" data-revision-context="next-action">
        {nextAction}
      </p>
      <p className="revision-loop-reason">
        <span className="revision-loop-reason-label">Düzeltme nedeni</span>
        <span className="revision-loop-reason-value">{loop.reason?.trim() ? loop.reason : 'Bilgi kaydedilmemiş'}</span>
      </p>
      <dl className="revision-loop-facts">
        <div><dt>Düzeltme isteyen</dt><dd>{loop.actorName ?? 'Bilgi kaydedilmemiş'}</dd></div>
        <div><dt>İstek zamanı</dt><dd>{loop.at
          ? <time dateTime={loop.at}>{formatInstant(loop.at)}</time>
          : 'Bilgi kaydedilmemiş'}</dd></div>
      </dl>
    </section>
  );
}

export function TerminalJobBanner(props: {
  details: NonNullable<JobWorkflowPresentation['terminalDetails']>;
}): ReactNode {
  const { details } = props;
  if (details.kind === 'COMPLETED') {
    return <section
      className="completed-job-banner surface job-workflow-panel"
      role="status"
      aria-labelledby="completed-job-title"
      data-terminal-state="COMPLETED"
      data-job-workflow-panel="terminal-completed"
    >
      <h2 id="completed-job-title">Tamamlandı</h2>
      <p>İş yönetici kontrolünden geçerek tamamlandı.</p>
      <dl className="completed-job-facts">
        <div><dt>Kontrolü tamamlayan</dt><dd>{details.actorName ?? 'Bilgi kaydedilmemiş'}</dd></div>
        <div><dt>Tamamlanma zamanı</dt><dd>{details.at
          ? <time dateTime={details.at}>{formatInstant(details.at)}</time>
          : 'Bilgi kaydedilmemiş'}</dd></div>
      </dl>
    </section>;
  }

  if (details.kind === 'INVALIDATED') {
    return <section
      className="cancelled-job-banner surface job-workflow-panel"
      role="status"
      aria-labelledby="invalidated-job-title"
      data-terminal-state="INVALIDATED"
      data-job-workflow-panel="terminal-invalidated"
    >
      <h2 id="invalidated-job-title">Geçersiz</h2>
      <p>Bu kayıt artık operasyonel akışta kullanılamaz ve yeniden açılamaz.</p>
      <dl className="cancelled-job-facts">
        <div>
          <dt>Geçersiz kılma öncesi aşama</dt>
          <dd>{details.sourceLabel ?? 'Bilgi kaydedilmemiş'}</dd>
        </div>
        <div>
          <dt>İşlemi yapan</dt>
          <dd>{details.actorName ?? 'Bilgi kaydedilmemiş'}</dd>
        </div>
        <div>
          <dt>İşlem zamanı</dt>
          <dd>{details.at ? <time dateTime={details.at}>{formatInstant(details.at)}</time> : 'Bilgi kaydedilmemiş'}</dd>
        </div>
        <div>
          <dt>Geçersiz kılma nedeni</dt>
          <dd>{jobCardInvalidationReasonLabel(details.reasonCode)}</dd>
        </div>
      </dl>
    </section>;
  }

  return (
    <section
      className="cancelled-job-banner surface job-workflow-panel"
      role="status"
      aria-labelledby="cancelled-job-title"
      data-terminal-state="CANCELLED"
      data-job-workflow-panel="terminal-cancelled"
    >
      <h2 id="cancelled-job-title">İptal edildi</h2>
      <p>İş iptal edildi ve yeniden açılamaz.</p>
      <dl className="cancelled-job-facts">
        <div>
          <dt>İptal öncesi aşama</dt>
          <dd>{details.sourceLabel ?? 'Bilgi kaydedilmemiş'}</dd>
        </div>
        <div>
          <dt>İptal eden</dt>
          <dd>{details.actorName ?? 'Bilgi kaydedilmemiş'}</dd>
        </div>
        <div>
          <dt>İptal zamanı</dt>
          <dd>{details.at ? <time dateTime={details.at}>{formatInstant(details.at)}</time> : 'Bilgi kaydedilmemiş'}</dd>
        </div>
        <div className="cancelled-job-reason">
          <dt>İptal nedeni</dt>
          <dd>{details.reason ?? 'Bilgi kaydedilmemiş'}</dd>
        </div>
        {details.cycleEndReasonLabel && (
          <div>
            <dt>Takip döngüsü</dt>
            <dd>Sonlandırıldı: {details.cycleEndReasonLabel}</dd>
          </div>
        )}
      </dl>
    </section>
  );
}
