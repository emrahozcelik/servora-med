import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { hasWithdrawnDeliveryOffer } from './job-workflow-presentation';
import { keepOutcomeFocusVisible } from './outcome-focus';
import { samePathname, useUnsavedChanges } from '../navigation/unsaved-changes';
import { ApiError, items, json, nullableString, number, object, request, string } from '../services/api';
import { ResponsiveFormDrawer } from '../ui/antd/ResponsiveFormDrawer';
import { useRealtimeInvalidation } from '../realtime/RealtimeProvider';
import { deliveryQuantityLabel } from './job-labels';
import { WheelDateTimeField } from '../ui/WheelDateTimeField';
import type { JobCard } from './jobs-api';
import { isoInstantToLocalDateTime, isoInstantToLocalDateTimeCeilMinute, localDateTimeToIso } from './scheduling';

import { actions, outcomeWording, type Action } from './outcome-review-presentation';

export function parseReview(value: unknown) {
  const v = object(value);
  const prior = v.withdrawnAnswer == null ? null : object(v.withdrawnAnswer);
  if (
    !Array.isArray(v.actions) ||
    v.actions.some(
      (a) => a === 'REPORT_ELSEWHERE' || typeof a !== 'string' || !actions.some((action) => action === a),
    )
  ) {
    throw new Error('Geçersiz karar.');
  }
  return {
    phase: nullableString(v.phase ?? null, 'phase'),
    slotState: nullableString(v.slotState ?? null, 'slotState'),
    resetCheck: v.resetCheck === true,
    elsewhere: v.elsewhere === true,
    actions: (v.actions as Action[]).flatMap((a): Action[] =>
      a === 'RESULT_REPORTED' ? [a, 'REPORT_ELSEWHERE'] : [a],
    ),
    jobVersion: number(v.jobVersion, 'jobVersion'),
    reviewId: nullableString(v.reviewId, 'reviewId'),
    reviewVersion: number(v.reviewVersion, 'reviewVersion'),
    proof: string(v.proof, 'proof'),
    reason: nullableString(v.reason, 'reason'),
    actual: nullableString(v.actual ?? null, 'actual'),
    kind: nullableString(v.kind ?? null, 'kind'),
    responseAt: nullableString(v.responseAt ?? null, 'responseAt'),
    withdrawalKeepsReview: v.withdrawalKeepsReview === true,
    deliveryResult: nullableString(v.deliveryResult ?? prior?.deliveryResult ?? null, 'deliveryResult'),
    withdrawnAnswer: prior && {
      reason: string(prior.reason, 'withdrawnAnswer.reason'),
      recordedAt: string(prior.recordedAt, 'withdrawnAnswer.recordedAt'),
    },
    lastAction: nullableString(v.lastAction ?? null, 'lastAction'),
    purpose: nullableString(v.purpose ?? null, 'purpose'),
    independentTitle: nullableString(v.independentTitle ?? null, 'independentTitle'),
    plan: nullableString(v.plan ?? null, 'plan'),
    evidence: nullableString(v.evidence ?? null, 'evidence'),
    items: items(v).map((item) => {
      const line = object(item);
      return {
        id: string(line.id, 'id'),
        name: string(line.name, 'name'),
        unit: string(line.unit, 'unit'),
        quantity: string(line.quantity, 'quantity'),
      };
    }),
  };
}
type View = ReturnType<typeof parseReview>;
const viewKey = (v: View) => `${v.jobVersion}:${v.reviewId}:${v.reviewVersion}:${v.proof}`;

export type OutcomeReviewProps = {
  holdRevision?: number;
  onReloadJob?: () => Promise<void>;
  jobReloadPending?: boolean;
  onHold?: (version: number | null, state?: 'ELAPSED' | 'EXPIRED') => void;
  onEditingChange?: (editing: boolean) => void;
  job: JobCard;
  disabled: boolean;
  setBusy: (pending: boolean) => void;
  onCommitted: (message: string) => Promise<void>;
  onUnknown: (message: string) => void;
};
export function canReadOutcome(job: JobCard) {
  return (
    job.outcomeReader === true &&
    (job.type === 'PRODUCT_DELIVERY' || job.type === 'SALES_MEETING') &&
    (job.status === 'NEW' ||
      job.status === 'ACCEPTED' ||
      job.status === 'IN_PROGRESS' ||
      job.status === 'REVISION_REQUESTED' ||
      job.status === 'WAITING_APPROVAL')
  );
}

export function useOutcomeReview(
  job: JobCard, enabled: boolean, onHold?: OutcomeReviewProps['onHold'], requireAcceptanceRead = false, holdRevision = 0,
) {
  // Keep the previous view mounted during a refresh. A settled 404 has no view.
  const [loaded, setView] = useState<{ key: string; version: number; revision: number; view?: View }>();
  const [selection, setSelection] = useState<{ view: View; action: Action }>();
  const [failed, setFailed] = useState(false);
  const [newerJob, setNewerJob] = useState<{ id: string; version: number }>();
  const [revision, reload] = useState(0);
  const path = `/api/job-cards/${job.id}/outcome-review?includeSaleCapability=true`;
  // Early reporting can withdraw an offer without incrementing the job version.
  const readKey = JSON.stringify([path, job.assignmentOffer?.id, job.assignmentOffer?.state, holdRevision]);
  const relevant = enabled && canReadOutcome(job);
  const requireReviewRead = hasWithdrawnDeliveryOffer(job) || requireAcceptanceRead;
  useEffect(() => {
    // A reservation belongs only to a successful read of the current snapshot.
    // Do not reset it on every realtime refresh; the read below sets the held
    // version (or clears it) from the canonical answer.
    if (!relevant) {
      setNewerJob(undefined);
      setView(undefined);
      setSelection(undefined);
      setFailed(false);
      onHold?.(null);
      return;
    }
    let current = true;
    const read = { key: readKey, version: job.version, revision };
    // Keep the last canonical view while a refresh is in flight. Clearing it
    // here would unmount an open form and silently discard the user's draft on
    // an SSE reconnect. A changed job version is already fenced below and by
    // the derived `view`.
    setFailed(false);
    void request(path)
      .then(parseReview)
      .then((v) => {
        if (!current) return;
        if (v.jobVersion !== job.version) {
          // A review read cannot advance the canonical job. Remember the newest
          // observed version even if a later focus read is slow or fails.
          if (v.jobVersion > job.version) {
            setNewerJob(old => old?.id === job.id && old.version >= v.jobVersion
              ? old : { id: job.id, version: v.jobVersion });
          }
          setFailed(true);
          return;
        }
        // Once a reply is superseded, do not reopen its selection if eligibility returns.
        setSelection(previous => previous?.view.phase === 'AWAITING_STAFF'
          && (viewKey(previous.view) !== viewKey(v) || !v.actions.includes(previous.action))
          ? undefined : previous);
        setView({ ...read, view: v });
        if (v.plan !== 'FOLLOW_UP_HOLD') onHold?.(null);
        else if (v.slotState === 'EXPIRED') onHold?.(v.jobVersion, 'EXPIRED');
        else if (v.actions.includes('EXPIRE_HOLD')) onHold?.(v.jobVersion, 'ELAPSED');
        else onHold?.(v.jobVersion);
      })
      .catch((error) => {
        if (!current) return;
        // An access change must also invalidate the draft in an open drawer.
        if (error instanceof ApiError && [401, 403, 404].includes(error.status)) {
          setNewerJob(undefined);
          setView(error.status === 404 ? read : undefined);
          setSelection(undefined);
        }
        if (requireReviewRead || !(error instanceof ApiError) || error.status !== 404) setFailed(true);
        onHold?.(null);
      });
    return () => {
      current = false;
    };
  }, [path, readKey, job.version, relevant, revision, onHold, requireReviewRead]);
  // V3-FIX-01: an already-open job detail must pick up a new request/answer
  // without a manual reload. The refresh is a canonical read; an open form
  // keeps its own draft because its key is the review proof and version.
  const refresh = () => reload((i) => i + 1);
  useRealtimeInvalidation(['outcome-reviews'], refresh);
  const snapshot = relevant && loaded?.key === readKey && loaded.version === job.version ? loaded : undefined;
  const view = snapshot?.view;
  const refreshing = relevant && !failed && snapshot?.revision !== revision;
  // A canonical refresh returns a new parsed object even when the review did
  // not change. Compare the review identity, not the object reference, so an
  // open form and its draft survive a reconnect.
  const action = view && selection && viewKey(selection.view) === viewKey(view)
    ? selection.action : undefined;
  const choose = (next?: Action) => setSelection(view && next ? { view, action: next } : undefined);
  const jobChanged = relevant && newerJob?.id === job.id && newerJob.version > job.version;
  return { view, action, choose, path, failed: relevant && failed, refresh, refreshing, jobChanged };
}
type Review = ReturnType<typeof useOutcomeReview>;

export function OutcomeChoices({
  job,
  review,
  name,
  onSelect,
  choiceRef,
  disabled,
}: {
  job: JobCard;
  review: Review;
  name: string;
  onSelect?: (action: Action) => void;
  choiceRef?: React.RefCallback<HTMLInputElement>;
  disabled: boolean;
}) {
  const { view, action, choose } = review;
  if (!view) return null;
  return (
    <>
      {view.actions.map((a) => {
        const [label, description] = outcomeWording(job, view, a);
        return (
          <label
            key={a}
            className={
              'manager-recovery-decision-row' + (action === a ? ' manager-recovery-decision-row--selected' : '')
            }
          >
            <input
              type="radio"
              name={name}
              value={a}
              ref={choiceRef}
              data-outcome-choice={a}
              checked={action === a}
              disabled={disabled}
              onChange={() => {
                onSelect?.(a);
                choose(a);
              }}
            />
            <span className="manager-recovery-decision-body">
              <span className="manager-recovery-decision-title">{label}</span>
              <span className="manager-recovery-decision-desc">{description}</span>
            </span>
          </label>
        );
      })}
    </>
  );
}

function isStaffReply(view: View | undefined, action: Action | undefined) {
  return view?.phase === 'AWAITING_STAFF'
    && (action === 'APPLY' || action === 'DECLARE' || action === 'REPORT_NOT_DELIVERED');
}

type PanelProps = OutcomeReviewProps & {
  headingRef?: React.RefObject<HTMLDivElement | null>;
  review: Review;
  directTrigger?: React.RefObject<HTMLButtonElement | null>;
};

type ReplyOrigin = number | 'cancelled' | null;

export function OutcomeReview(props: PanelProps) {
  const [replyVersion, setReplyVersion] = useState<ReplyOrigin>(null);
  const notice = useRef<HTMLParagraphElement>(null);
  const lastFocus = useRef<HTMLElement | null>(null);
  const closed = replyVersion !== null && !props.review.action;

  // Renew the ref on each render so cleanup sees focus before React disables
  // or removes a radio. The choice group is outside the editor fieldset.
  function trackFocus(node: HTMLElement | null) {
    if (!node) return;
    return () => {
      const active = document.activeElement;
      if (active instanceof HTMLElement && node.contains(active)) lastFocus.current = active;
    };
  }
  useLayoutEffect(() => {
    const previous = lastFocus.current;
    lastFocus.current = null;
    if (!previous || (document.activeElement !== previous && document.activeElement !== document.body)) return;
    const choice = previous.matches('[data-outcome-choice]');
    if (closed && (!previous.isConnected || (choice && replyVersion !== 'cancelled'))) {
      const target = notice.current;
      target?.focus({ preventScroll: true });
      // Let WebKit finish anchoring the old radio through the first paint.
      if (target?.scrollIntoView) requestAnimationFrame(() => requestAnimationFrame(() => {
        if (document.activeElement === target) target.scrollIntoView({ block: 'center', behavior: 'instant' });
      }));
    } else if (!previous.isConnected && previous.matches('[data-outcome-reload-options]')) {
      // A review-only retry can remove the last control without reloading the card.
      props.headingRef?.current?.focus();
    } else if (choice && previous.matches(':disabled')) {
      previous.closest('[data-outcome-review]')?.querySelector<HTMLButtonElement>('[data-outcome-retry]')?.focus();
    }
  });

  return (
    <>
      {closed && (
        <p className="detail-feedback" role="status" tabIndex={-1} ref={notice}>
          {replyVersion === 'cancelled'
            ? 'Yanıt formunu kapattınız. Yanıt gönderilmedi.'
            : props.job.version !== replyVersion
              ? 'İş kartı güncellendi. Önceki yanıt formu kapatıldı.'
              : 'Sonuç talebi değişti veya artık erişilemiyor. Önceki yanıt formu kapatıldı.'}
        </p>
      )}
      <OutcomePanel {...props} trackFocus={trackFocus} setReplyVersion={setReplyVersion} />
    </>
  );
}

function OutcomePanel(props: PanelProps & {
  trackFocus: React.RefCallback<HTMLElement>;
  setReplyVersion: (version: ReplyOrigin) => void;
}) {
  const { review, directTrigger } = props;
  const name = useId();
  const { view, action } = review;
  const focusReload = useRef(false);
  const group = useRef<HTMLFieldSetElement>(null);
  const pendingMessage = useRef<HTMLParagraphElement>(null);
  const { headingRef } = props;
  // A recovery action can replace this whole panel on a successful read.
  useLayoutEffect(() => () => {
    if (pendingMessage.current === document.activeElement) headingRef?.current?.focus();
  }, [headingRef]);
  const reloadButton = useRef<HTMLButtonElement>(null);
  const { onEditingChange } = props;
  useEffect(() => {
    if (!action) return;
    onEditingChange?.(true);
    return () => onEditingChange?.(false);
  }, [action, onEditingChange]);
  // Only a previously opened staff reply can stay editable on a failed read.
  // Access loss clears the view/selection in useOutcomeReview.
  const staffReply = isStaffReply(view, action);
  const reloadJob = review.jobChanged ? props.onReloadJob : undefined;
  const blocked = review.failed || !!reloadJob;
  useLayoutEffect(() => {
    if (!focusReload.current) return;
    const pending = pendingMessage.current;
    if (pending && document.activeElement === pending) return;
    const target = pending ?? reloadButton.current ?? group.current?.querySelector<HTMLInputElement>('input');
    focusReload.current = !!pending;
    if (target && !target.matches(':disabled')) target.focus();
    else if (document.activeElement === document.body) props.headingRef?.current?.focus();
  });
  if (blocked && !staffReply && props.jobReloadPending) {
    return <p role="status" tabIndex={-1} ref={pendingMessage}
      onBlur={event => { if (event.relatedTarget) focusReload.current = false; }}>İş kartı yenileniyor…</p>;
  }
  if (blocked && !staffReply)
    return (
      <button
        type="button" className="secondary-button" disabled={props.disabled || props.jobReloadPending}
        data-outcome-reload-options={reloadJob ? undefined : ''}
        onClick={reloadJob ? event => {
          focusReload.current = event.currentTarget === document.activeElement;
          void reloadJob();
        } : review.refresh}
        ref={button => {
          if (!button) return;
          reloadButton.current = button;
          const capture = props.trackFocus(button);
          return () => {
            if (typeof capture === 'function') capture();
            reloadButton.current = null;
          };
        }}
      >
        {reloadJob ? 'İş kartını yenile' : 'Sonuç seçeneklerini yeniden yükle'}
      </button>
    );
  if (!view || (!view.actions.length && !view.actual && !view.reviewId)) return null;
  if (view.actions.includes('DIRECT_REPORT') && directTrigger) {
    // PM has precedence if an older projection also advertises the direct path.
    if (props.job.pastMeetingRecordAvailable) return null;
    const close = () => review.choose();
    return (
      <ResponsiveFormDrawer
        open={action === 'DIRECT_REPORT'}
        title="Görüşmeyi yaptım"
        onDismiss={close}
        returnFocusRef={directTrigger}
        dismissDisabled={props.disabled}
        rootClassName="past-meeting-record-drawer"
      >
        {action === 'DIRECT_REPORT' && (
          <div ref={keepOutcomeFocusVisible} className="outcome-panel" data-outcome-review="">
            <div className="meeting-result-context">
              <strong>{props.job.title}</strong>
              <span>{props.job.customer?.name}</span>
              <span>Gerçek görüşme zamanını girin. Yeni bir erteleme talebi açmanız gerekmez.</span>
            </div>
            <OutcomeFields
              {...props}
              review={review}
              cancel={close}
              onUnknown={(message) => {
                close();
                props.onUnknown(message);
              }}
              onCommitted={async (message) => {
                close();
                await props.onCommitted(message);
              }}
            />
          </div>
        )}
      </ResponsiveFormDrawer>
    );
  }
  const delivery = props.job.type === 'PRODUCT_DELIVERY';
  const question =
    delivery && view.actions.includes('APPLY')
      ? 'Ürünlerin tamamını teslim ettiniz mi?'
      : view.actions.includes('RESULT_REPORTED')
        ? 'İş daha önce mi yapıldı?'
        : view.actions.includes('DIRECT_REPORT')
          ? 'Görüşmeyi zaten yaptınız mı?'
          : delivery
            ? 'Teslimat bilgileri'
            : 'Görüşme bilgileri';
  return (
    <section ref={keepOutcomeFocusVisible} className="card outcome-panel" data-outcome-review="" aria-label={question}>
      <OutcomeContext view={view} delivery={delivery} assignee={props.job.assignee.name} />
      {view.actions.length > 0 && (
        <fieldset ref={group} className="manager-recovery-decisions" disabled={props.disabled || review.failed || !!reloadJob}>
          <legend>{question}</legend>
          <div className="manager-recovery-decision-list">
            <OutcomeChoices job={props.job} review={review} name={name} disabled={props.disabled}
              choiceRef={staffReply ? props.trackFocus : undefined}
              onSelect={next => props.setReplyVersion(isStaffReply(view, next) ? props.job.version : null)} />
          </div>
        </fieldset>
      )}
      {action && (
        <OutcomeFields
          key={action + view.proof + view.reviewVersion}
          replyBlocked={staffReply && (review.refreshing || review.failed || !!reloadJob || !!props.jobReloadPending)}
          editorRef={staffReply ? props.trackFocus : undefined}
          {...props}
          review={review}
          onCommitted={message => {
            props.setReplyVersion(null);
            return props.onCommitted(message);
          }}
          onUnknown={message => {
            props.setReplyVersion(null);
            props.onUnknown(message);
          }}
          cancel={() => {
            const checking = review.refreshing || props.jobReloadPending;
            props.setReplyVersion(staffReply && (checking || review.failed || reloadJob) ? 'cancelled' : null);
            if (props.jobReloadPending && reloadJob) focusReload.current = true;
            else if (!checking || !staffReply) {
              if (review.failed || reloadJob) focusReload.current = true;
              else group.current?.querySelector<HTMLInputElement>('input:checked')?.focus();
            }
            review.choose();
          }}
        />
      )}
    </section>
  );
}

// Only free text can be restored after explicit adoption. New evidence needs a new decision.
export type ReviewText = { reason: string; purpose: string };

export function OutcomeFields({
  job,
  disabled,
  setBusy,
  onCommitted,
  onUnknown,
  review,
  cancel,
  replyBlocked = false,
  onReloadJob,
  jobReloadPending,
  editorRef,
  onConflict,
  savedText,
  onTextChange,
}: OutcomeReviewProps & {
  review: Review;
  cancel: () => void;
  replyBlocked?: boolean;
  editorRef?: React.RefCallback<HTMLFieldSetElement>;
  onConflict?: () => void;
  savedText?: ReviewText;
  onTextChange?: (draft: ReviewText) => void;
}) {
  const { view, action, path, refresh } = review;
  const [reason, setReason] = useState(savedText?.reason ?? '');
  const [times, setTimes] = useState<Record<string, string>>({});
  const [deliveryResult, setDeliveryResult] = useState('UNKNOWN');
  const [physical, setPhysical] = useState(false);
  const [contact, setContact] = useState('');
  const [channel, setChannel] = useState('');
  const [plan, setPlan] = useState('');
  const [purpose, setPurpose] = useState(view?.independentTitle ?? savedText?.purpose ?? '');
  const [now, setNow] = useState(() => isoInstantToLocalDateTime(new Date().toISOString()));
  const [error, setError] = useState('');
  const lock = useRef(false);
  const blockedPointer = useRef(false);
  const prefix = useId();
  const [busy, setPending] = useState(false);
  const titleRef = useRef<HTMLLegendElement>(null);
  useEffect(() => {
    if (titleRef.current?.closest('[data-manager-recovery-form]')) titleRef.current.focus();
  }, []);
  const previewRef = useRef<HTMLHeadingElement>(null);
  const retryRef = useCallback((button: HTMLButtonElement | null) => {
    if (!button) return;
    return () => {
      if (document.activeElement !== button) return;
      // Strict Mode can reattach the same button. Transfer focus only after
      // an actual removal, and only if the user has not moved elsewhere.
      queueMicrotask(() => {
        if (!button.isConnected && document.activeElement === document.body) previewRef.current?.focus();
      });
    };
  }, []);
  const invalid = useRef<HTMLParagraphElement>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (attempt) invalid.current?.focus();
  }, [attempt]);
  // Unlike the recovery drawer, the inline staff reply owns its only copy of the reason.
  const unsavedReason = isStaffReply(view, action) && reason.trim() !== '';
  const localEdits = unsavedReason || Object.values(times).some(Boolean) || deliveryResult !== 'UNKNOWN'
    || physical || contact || channel || plan;
  useUnsavedChanges(
    action && view && localEdits ? (busy ? 'saving' : 'dirty') : null,
    'Müdahale kararı',
    { sameRecord: samePathname },
  );
  if (!action || !view) return null;
  const [title, , command, reasonLabel, preview] = outcomeWording(job, view, action);
  const delivery = job.type === 'PRODUCT_DELIVERY';
  const lines = action === 'APPLY' && delivery;
  const meeting = action === 'DECLARE' || action === 'DIRECT_REPORT';
  const direct = action === 'DIRECT_REPORT';
  const accepted = direct && job.workflowContext?.lifecycle.acceptedAt;
  const prior = action === 'CONFIRM' && view.kind === 'PRIOR_CYCLE';
  function planChoice(value: string, label: string, description: string) {
    return (
      <label
        className={
          'manager-recovery-decision-row' + (plan === value ? ' manager-recovery-decision-row--selected' : '')
        }
      >
        <input
          type="radio"
          name={prefix}
          value={value}
          disabled={!!view?.independentTitle && value !== 'INDEPENDENT'}
          checked={plan === value}
          onChange={() => setPlan(value)}
        />
        <span className="manager-recovery-decision-body">
          <span className="manager-recovery-decision-title">{label}</span>
          <span className="manager-recovery-decision-desc">{description}</span>
        </span>
      </label>
    );
  }
  function time(id: string, title: string) {
    return (
      <div className="field-group" key={id}>
        <span>{title}</span>
        <div className={direct ? 'meeting-actual-at-row' : undefined}>
          <WheelDateTimeField
            mode="datetime"
            id={prefix + id}
            min={accepted ? isoInstantToLocalDateTimeCeilMinute(accepted) : undefined}
            max={direct ? now : undefined}
            value={times[id] ?? ''}
            required
            disabled={disabled || busy}
            ariaLabel={title}
            onChange={(t) => setTimes((old) => ({ ...old, [id]: t }))}
          />
          {direct && (
            <button className="secondary-button compact-button" type="button" onClick={() => {
              const current = isoInstantToLocalDateTime(new Date().toISOString());
              setNow(current);
              setTimes({ [id]: current });
            }}>Şimdi</button>
          )}
        </div>
      </div>
    );
  }
  async function submit() {
    if (disabled || replyBlocked || lock.current || !action || !view || !view.actions.includes(action)) return;
    setAttempt((n) => n + 1);
    if (!reason.trim()) return setError('Dayanağınızı veya gerekçenizi yazın.');
    if (lines && (!physical || !view.items.length))
      return setError('Yalnız eksiksiz fiziksel teslimi onaya gönderebilirsiniz.');
    if (meeting && (!channel || !contact.trim()))
      return setError('Görüşme biçimini ve görüştüğünüz kişiyi belirtin.');
    if (prior && plan === 'INDEPENDENT' && purpose.trim().length < 3)
      return setError('Ziyaretin ayrı amacını belirtin.');
    if (prior && !plan) return setError('Gelecek randevunun amacını doğrulamadan ilerleyemezsiniz.');
    const { jobVersion, reviewId, reviewVersion, proof } = view;
    if (jobVersion !== job.version)
      return setError('Kart güncellendi. Göndermeden önce bilgileri yeniden inceleyin.');
    let body;
    try {
      body = {
        jobVersion,
        reviewId,
        reviewVersion,
        proof,
        ...(action === 'REPORT_ELSEWHERE' ? { action: 'RESULT_REPORTED', elsewhere: true } : { action }),
        ...(action === 'REPORT_NOT_DELIVERED' && view.kind === 'DELIVERY' ? { deliveryResult } : {}),
        reason: reason.trim(),
        clientActionId: crypto.randomUUID(),
        ...(lines
          ? {
              physicalDelivery: true,
              lines: view.items.map(({ id, quantity }) => ({
                id,
                quantity,
                deliveredAt: localDateTimeToIso(times[id]),
              })),
            }
          : {}),
        ...(meeting ? { meetingAt: localDateTimeToIso(times.meeting), channel, contact: contact.trim() } : {}),
        ...(prior ? { plan, ...(plan === 'INDEPENDENT' ? { purpose: purpose.trim() } : {}) } : {}),
      };
    } catch {
      return setError('Gerçekleşme zamanını eksiksiz girin.');
    }
    lock.current = true;
    setPending(true);
    setBusy(true);
    setError('');
    try {
      const receipt = object(await request(path, json('POST', body)));
      const phase = string(receipt.phase, 'phase');
      refresh();
      await onCommitted(
        phase === 'EXPIRED'
          ? 'Rezervasyonun süresi doldu. Onay için yeni randevu kararı gerekli.'
          : phase === 'APPLIED'
            ? delivery
              ? 'Teslim yönetici onayına gönderildi.'
              : 'Görüşme kaydedildi. Sonucu aynı kartta tamamlayın.'
            : phase === 'AWAITING_STAFF'
              ? 'Personelin sonuç kaydı bekleniyor.'
              : phase === 'AWAITING_MANAGER'
                ? 'Yönetici kararı bekleniyor.'
                : 'İnceleme kapatıldı. İşin durumu korundu.',
      );
    } catch (e) {
      if (e instanceof ApiError && e.status >= 400 && e.status < 500) {
        if (onConflict && e.status === 409 && e.code === 'VERSION_CONFLICT') {
          onConflict();
          return;
        }
        setError(e.message);
        setAttempt((n) => n + 1);
      } else onUnknown('Sonuç doğrulanamadı. Tekrar işlem yapmadan önce kartı yenileyin.');
    } finally {
      setPending(false);
      setBusy(false);
      lock.current = false;
    }
  }
  return (
    <fieldset
      className="manager-recovery-fieldset outcome-fields"
      disabled={disabled || busy}
      ref={editorRef}
      data-outcome-fields={action}
    >
      <legend tabIndex={-1} ref={titleRef}>
        {lines ? 'Teslimat bilgileri' : direct ? 'Görüşme bilgileri' : title}
      </legend>
      {lines && (
        <>
          {view.items.map((l) =>
            time(l.id, `${l.name} · ${deliveryQuantityLabel(l.quantity)} ${l.unit} · Teslim zamanı`),
          )}
          <label>
            <input type="checkbox" checked={physical} onChange={(e) => setPhysical(e.target.checked)} /> Tüm
            kalemleri belirtilen miktarlarda teslim ettim.
          </label>
        </>
      )}
      {meeting && (
        <>
          {time('meeting', 'Gerçek görüşme zamanı')}
          <label className="field-group">
            Görüşme biçimi
            <select value={channel} onChange={(e) => setChannel(e.target.value)}>
              <option value="">Seçin</option>
              <option value="IN_PERSON">Yüz yüze</option>
            </select>
          </label>
          <label className="field-group">
            Görüştüğünüz kişi veya açıklama
            <input value={contact} maxLength={255} onChange={(e) => setContact(e.target.value)} />
          </label>
        </>
      )}
      {(lines || meeting) && (
        <p className="form-help">Saat dilimi · {Intl.DateTimeFormat().resolvedOptions().timeZone}</p>
      )}
      {prior && (
        <fieldset className="manager-recovery-fieldset">
          <legend>Gelecek randevu ne için?</legend>
          {job.scheduledAt && (
            <p>
              {new Date(job.scheduledAt).toLocaleString('tr-TR', { timeZone: job.organizationTimezone })} ·{' '}
              {job.organizationTimezone}
            </p>
          )}
          <div className="manager-recovery-decision-list">
            {planChoice(
              'INDEPENDENT',
              'Ayrı bir müşteri ziyareti',
              view.independentTitle
                ? 'Mevcut ziyareti bağla · ' + view.independentTitle
                : 'Aynı saatte ayrı bir ziyaret oluşturulur. Aynı personele yeni teklif gider.',
            )}
            {planChoice(
              'FOLLOW_UP_HOLD',
              'Bu görüşmenin takibi',
              'Saat ayrılır. Takip kartı yalnız yönetici onayıyla oluşur.',
            )}
            {planChoice('RELEASE', 'Bu saate artık ihtiyaç yok', 'Personel kayda geçtiğinde saat serbest kalır.')}
          </div>
          {plan === 'INDEPENDENT' && !view.independentTitle && (
            <label className="field-group">
              Ayrı ziyaretin amacı
              <input maxLength={120} value={purpose} onChange={(e) => {
                setPurpose(e.target.value);
                onTextChange?.({ reason, purpose: e.target.value });
              }} />
            </label>
          )}
          <p className="form-help">Amaç belirsizse bu adımı onaylamayın. Mevcut plan korunur.</p>
        </fieldset>
      )}
      {action === 'REPORT_NOT_DELIVERED' && view.kind === 'DELIVERY' && (
        <label className="field-group">
          Teslimat durumu
          <select value={deliveryResult} disabled={disabled || busy} onChange={e => setDeliveryResult(e.target.value)}>
            <option value="UNKNOWN">Emin değilim</option>
            <option value="ZERO">Hiç teslim etmedim</option>
            <option value="PARTIAL">Bir kısmını teslim ettim</option>
          </select>
        </label>
      )}
      <label className="field-group">
        {reasonLabel}
        <textarea required maxLength={2000} value={reason} onChange={(e) => {
          setReason(e.target.value);
          onTextChange?.({ reason: e.target.value, purpose });
        }} />
      </label>
      <section
        className="manager-recovery-preview manager-recovery-preview--info"
        aria-label="İşlem sonucu önizlemesi"
      >
        <h3 ref={previewRef} tabIndex={-1}>İşlem sonucu</h3>
        <p>{preview}</p>
        {prior && plan && (
          <p>
            {plan === 'RELEASE'
              ? 'Personel kayda geçtiğinde saat serbest kalır.'
              : plan === 'FOLLOW_UP_HOLD'
                ? 'Saat takip için ayrılır. Takip kartı yalnız son onayda oluşur.'
                : view.independentTitle
                  ? 'Mevcut ayrı ziyaret korunur.'
                  : 'Ayrı ziyaret için personele yeni teklif gider.'}
          </p>
        )}
      </section>
      {error && (
        <p ref={invalid} tabIndex={-1} role="alert" className="field-error">
          {error}
        </p>
      )}
      {replyBlocked && (jobReloadPending ? (
        <p className="form-help" role="status">İş kartı yenileniyor…</p>
      ) : review.jobChanged && onReloadJob ? (
        <div>
          <p className="field-error" role="alert">
            İş kartı değişti. Kartı yenilediğinizde bu taslak kapanacak. Yeni bilgileri inceleyip tekrar yanıtlayın.
          </p>
          <button ref={retryRef} data-outcome-retry="" type="button" className="secondary-button" onClick={onReloadJob}>
            İş kartını yenile
          </button>
        </div>
      ) : review.failed ? (
        <div>
          <p className="field-error" role="alert">
            Talep doğrulanamadı. Taslağınız korunuyor. Göndermeden önce talebi tekrar kontrol edin.
          </p>
          <button ref={retryRef} data-outcome-retry="" type="button" className="secondary-button" onClick={refresh}>
            Tekrar dene
          </button>
        </div>
      ) : (
        <p className="form-help" role="status">Talep kontrol ediliyor…</p>
      ))}
      <div className="form-actions">
        <button className="secondary-button" type="button" onClick={cancel}>
          Vazgeç
        </button>
        <button className="primary-button" type="button" data-outcome-submit=""
          aria-disabled={replyBlocked || undefined}
          onKeyDown={event => {
            // Verification can finish before an Enter repeat or Space keyup.
            if ((event.key === 'Enter' || event.key === ' ') && isStaffReply(view, action)
              && (replyBlocked || event.repeat)) {
              event.preventDefault();
            }
          }}
          onPointerDown={event => {
            if (event.isPrimary) blockedPointer.current = replyBlocked;
          }}
          onClick={event => {
            // A release after a refresh still belongs to the original press.
            // Keyboard and assistive activations do not have a click count.
            if (event.detail > 0 && blockedPointer.current) return;
            void submit();
          }}>
          {busy ? 'Gönderiliyor…' : command}
        </button>
      </div>
    </fieldset>
  );
}

export function OutcomeContext({ view, delivery, assignee }: { view: View; delivery: boolean; assignee: string }) {
  const evidence = view.evidence
    ?.replace(/^IN_PERSON · /, 'Yüz yüze · ')
    .replace(/^ONLINE · /, 'Çevrim içi · ')
    .replace(/^PHONE · /, 'Telefon · ');
  // A negative answer is a manager decision, never a completed delivery.
  const negative = view.lastAction === 'REPORT_NOT_DELIVERED';
  const reported = view.deliveryResult === 'PARTIAL' ? 'Bir kısmı teslim edildi'
    : view.deliveryResult === 'ZERO' ? 'Hiç teslim edilmedi' : 'Teslim miktarı belirsiz';
  const retracted = view.phase === 'AWAITING_MANAGER' && view.lastAction === 'WITHDRAW';
  return (
    <div className="outcome-context">
      {view.phase === 'AWAITING_MANAGER' && (
        <strong>
          {view.actions.includes('CONFIRM') || view.actions.includes('RETURN')
            ? 'Kararınız bekleniyor'
            : 'Yönetici kararı bekleniyor'}
        </strong>
      )}
      {retracted && (
        <p role="status" data-outcome-retracted="">
          <strong>{view.actions.includes('RETURN')
            ? 'Personel yanıtını geri çekti.'
            : 'Yanıtınızı geri çektiniz.'}</strong>{' '}
          İş açık kaldı. {view.actions.includes('RETURN')
            ? 'Gerekçeyi inceleyip karar verin.'
            : 'Yöneticinizin değerlendirmesi bekleniyor.'}
        </p>
      )}
      {negative && (
        <p role="status" data-outcome-negative="">
          <strong>
            {delivery
              ? 'Personel beyanı · ' + reported + '.'
              : 'Personel görüşmenin gerçekleşmediğini bildirdi.'}
          </strong>{' '}
          İş açık kaldı ve {delivery ? 'teslim kaydı' : 'görüşme kaydı'} oluşmadı.{' '}
          {view.actions.includes('RETURN') ? 'Açıklamayı inceleyip karar verin.' : 'Yöneticiniz yanıtınızı inceleyecek.'}
        </p>
      )}
      {delivery && retracted && <p>Geri çekilen beyan · {reported}</p>}
      {view.phase === 'AWAITING_STAFF' && (
        <strong>
          {view.actions.includes('APPLY') || view.actions.includes('DECLARE')
            ? 'Yanıtınız bekleniyor'
            : 'Personel yanıtı bekleniyor'}
        </strong>
      )}
      {view.elsewhere && (
        <p>Amaç başka şekilde karşılanmış olabilir. İlgili kaydı kontrol edin. Bu beyanla iş tamamlanamaz.</p>
      )}
      {view.reason && !view.evidence?.endsWith(' · ' + view.reason) && (
        <p>
          <strong>{retracted ? 'Geri çekme gerekçesi' : negative ? 'Güncel yanıt' : 'İnceleme notu'}</strong>
          {(negative || retracted) && <> · {assignee}{view.responseAt && <> · <time dateTime={view.responseAt}>
            {new Date(view.responseAt).toLocaleString('tr-TR', { dateStyle: 'medium', timeStyle: 'short' })}
          </time></>}</>}
          <br />{view.reason}
        </p>
      )}
      {retracted && view.withdrawnAnswer && (
        <p>
          <strong>Geri çekilen yanıt</strong> · {assignee} ·{' '}
          <time dateTime={view.withdrawnAnswer.recordedAt}>
            {new Date(view.withdrawnAnswer.recordedAt).toLocaleString('tr-TR', { dateStyle: 'medium', timeStyle: 'short' })}
          </time>
          <br />{view.withdrawnAnswer.reason}
        </p>
      )}
      {view.slotState === 'EXPIRED' && (
        <p>Takip süresi doldu. Onay için yeni planı seçin ve eski saati bırakma nedenini yazın.</p>
      )}
      {view.actions.includes('EXPIRE_HOLD') && (
        <p>Takibe hazırlık süresi yetersiz. Önce süre dolumunu kaydedin. Randevu kararı ayrıca alınacak.</p>
      )}
      {view.plan === 'FOLLOW_UP_HOLD' && view.slotState !== 'EXPIRED' && !view.actions.includes('EXPIRE_HOLD') && (
        <p>Gelecek saat takip için ayrıldı. Takip kartı yalnız yönetici onayıyla açılır.</p>
      )}
      {view.plan === 'INDEPENDENT' && <p>Ayrı müşteri ziyareti korunur. Ziyaretin amacı · {view.purpose}</p>}
      {view.plan === 'RELEASE' && (
        <p>Gelecek randevu gerekmiyor. Sonuç kaydıyla birlikte bu saat serbest kalır.</p>
      )}
      {evidence && (
        <p>
          <strong>Personel beyanı</strong> · {evidence}
        </p>
      )}
      {view.actual && (
        <p>
          Gerçekleşme zamanı ·{' '}
          <time dateTime={view.actual}>
            {new Date(view.actual).toLocaleString('tr-TR', { dateStyle: 'medium', timeStyle: 'short' })}
          </time>
        </p>
      )}
      {delivery && view.actions.length > 0 && (
        <p className="form-help">Satış ve ödeme fiziksel teslimi kanıtlamaz.</p>
      )}
      {delivery && view.actions.includes('APPLY') && (
        <ul>
          {view.items.map((item) => (
            <li key={item.id}>
              {item.name} · {deliveryQuantityLabel(item.quantity)} {item.unit}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
