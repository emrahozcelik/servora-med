import { SignalGlyph } from '../ui/signal-icons';
import { formatRecoveryInstant } from './assignment-transfer-helpers';
import type { JobRecoveryRisk } from './jobs-api';
import {
  recoveryRiskVerificationLabel,
  resolveRecoveryRiskPresentation,
} from './recovery-risk-presentation';

/**
 * JOB-015 risk panel used by the manager recovery section and drawer. The
 * server snapshot is authoritative; this component only presents validated
 * reasons and facts. A stale snapshot keeps its last verified text but is
 * announced as stale and offers the canonical reload path.
 *
 * The panel is a flat continuation of the hosting recovery section: the
 * section heading and the level chip already own the overview, so there is no
 * nested card, second heading or repeated summary here. Each reason keeps its
 * canonical code/source/severity attributes and wording; the source caption is
 * exposed to assistive technology instead of repeating the reason sentence,
 * and a fact printed by an earlier reason (for example one shared boundary
 * instant) is not printed again.
 *
 * The evaluation instant is intentionally not shown here: the D1
 * "Son değerlendirme" fact already owns that server instant. The next boundary
 * is a client read hint, not a promise that the server evaluates then.
 */
export function RecoveryRiskPanel({
  risk,
  stale,
  refreshing,
  onRefresh,
  refreshDisabled = false,
  showRefresh = true,
  variant = 'section',
}: {
  risk: JobRecoveryRisk | undefined;
  stale: boolean;
  refreshing: boolean;
  onRefresh: () => void;
  refreshDisabled?: boolean;
  /** The active drawer reuses its one canonical refresh control. */
  showRefresh?: boolean;
  variant?: 'section' | 'drawer';
}) {
  const presentation = resolveRecoveryRiskPresentation(risk);
  if (presentation === null) return null;
  const verification = recoveryRiskVerificationLabel({
    hasRisk: true,
    stale,
    refreshing,
  });
  const state = stale ? 'stale' : (refreshing ? 'unknown' : 'current');
  // Display-only trim: one instant is printed once per panel, not once per
  // reason. Identity attributes and reason wording stay untouched.
  const printedFacts = new Set<string>();
  return (
    <div
      className={`recovery-risk recovery-risk--${variant}`}
      data-recovery-risk-panel="true"
      data-recovery-risk-level={presentation.level}
      data-recovery-risk-state={state}
      data-recovery-risk-stale={stale ? 'true' : undefined}
      data-recovery-risk-refreshing={refreshing ? 'true' : undefined}
      role="group"
      aria-label="Sunucu risk değerlendirmesi"
    >
      <div className="recovery-risk-head">
        <span
          className={`status-chip recovery-risk-chip recovery-risk-chip--${presentation.toneModifier}`}
          data-recovery-risk-level-chip={presentation.level}
        >
          <span className="status-chip-shape" aria-hidden="true">
            <SignalGlyph name={presentation.glyph} className="status-chip-icon" size={14} />
          </span>
          {presentation.levelLabel}
        </span>
      </div>

      {stale && verification !== null && (
        <p
          className="field-status recovery-risk-stale"
          role="status"
          data-recovery-risk-stale-note="true"
        >
          <SignalGlyph name="exclamation" className="detail-feedback-icon" size={16} />
          <span>
            <strong>Risk bilgisi güncel değil.</strong>{' '}
            {verification}
          </span>
        </p>
      )}
      {!stale && refreshing && (
        <p className="field-hint" data-recovery-risk-verifying="true">
          Risk bilgisi doğrulanıyor…
        </p>
      )}

      {presentation.reasons.length > 0 && (
        <ul className="recovery-risk-reasons" data-recovery-risk-reasons="true">
          {presentation.reasons.map((reason) => {
            const facts = reason.facts.filter((fact) => {
              const key = `${fact.label}|${fact.dateTime ?? fact.value}`;
              if (printedFacts.has(key)) return false;
              printedFacts.add(key);
              return true;
            });
            return (
              <li
                key={reason.key}
                className="recovery-risk-reason"
                data-recovery-risk-reason={reason.code}
                data-recovery-risk-source={reason.source}
                data-recovery-risk-source-id={reason.sourceId ?? ''}
                data-recovery-risk-reason-level={reason.level}
              >
                <p className="recovery-risk-reason-label">
                  {reason.label}
                  <span className="visually-hidden"> — Kaynak: {reason.sourceLabel}</span>
                </p>
                {facts.length > 0 && (
                  <dl className="job-row-facts recovery-risk-facts">
                    {facts.map((fact) => (
                      <div key={`${reason.key}:${fact.label}`}>
                        <dt>{fact.label}</dt>
                        <dd>
                          {fact.dateTime === undefined
                            ? fact.value
                            : <time dateTime={fact.dateTime}>{fact.value}</time>}
                        </dd>
                      </div>
                    ))}
                  </dl>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {(presentation.nextEvaluationAt !== null || (stale && showRefresh)) && (
        <div className="recovery-risk-foot">
          {presentation.nextEvaluationAt !== null && (
            <p className="field-hint" data-recovery-risk-next-check="true">
              Sonraki risk kontrolü:{' '}
              <time
                dateTime={presentation.nextEvaluationAt}
                data-recovery-risk-next-evaluation="true"
              >
                {formatRecoveryInstant(presentation.nextEvaluationAt)}
              </time>
            </p>
          )}
          {stale && showRefresh && (
            <button
              className="secondary-button compact-button"
              type="button"
              data-recovery-risk-refresh="true"
              aria-busy={refreshing ? 'true' : undefined}
              disabled={refreshDisabled || refreshing}
              onClick={onRefresh}
            >
              {refreshing ? 'Risk bilgisi yükleniyor…' : 'Risk bilgisini yenile'}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
