import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';

import { ApiError, type CurrentUser } from '../services/api';
import {
  createEnrichmentContact, getCustomer, getCustomerEnrichmentScope, type Contact,
} from '../services/crm-api';
import { PhoneInput } from '../ui/PhoneInput';
import { WheelDateTimeField } from '../ui/WheelDateTimeField';
import { ResponsiveFormDrawer } from '../ui/antd/ResponsiveFormDrawer';
import { SignalGlyph } from '../ui/signal-icons';

import './meeting-details.css';
import { isVisitTimeAccessDenied } from './jobs-api';
import type {
  JobCard, MeetingDetailField, MeetingDetails, MeetingDraft, MeetingHeldDeclaration, MeetingOutcome,
  MeetingWrite, PatchMeetingDetailsInput, UnsuccessfulVisitReasonCode,
} from './jobs-api';

import { isDefinitiveMutationError } from './mutation-attempt-error';
import { isoInstantToLocalDateTime } from './scheduling';

import {
  declarationForSave, initialDeclaration, IntentFields, ObservationFields,
  reasonLabels as unsuccessfulReasonLabels, SavedDeclaration, MeetingRevision,
} from './MeetingDeclaration';
import { isRevisionActive } from './job-workflow-presentation';
import { VisitTimePreference } from './VisitTimePreference';
import { requiresTypedMeetingForm } from './meeting-submit-gate';
const outcomeLabels: Record<MeetingOutcome, string> = {
  POSITIVE: 'Olumlu', FOLLOW_UP_REQUIRED: 'Takip gerekli',
  NO_DECISION: 'Karar verilmedi', NOT_INTERESTED: 'İlgilenmiyor',
};

type MeetingFieldErrors = Partial<Record<MeetingDetailField | 'occurrence', string>>;
type MeetingAttempt = { input: MeetingWrite };
type MeetingRequest = 'meeting' | 'contact';
const emptyContact = { name: '', title: '', phone: '', email: '' };
const meetingFields: MeetingDetailField[] = [
  'meetingAt', 'outcome', 'unsuccessfulReason', 'meetingSummary', 'nextFollowUpAt', 'metContactId',
];

type ContactOptionState =
  | { kind: 'loading' }
  | { kind: 'ready'; contacts: Contact[] }
  | { kind: 'error' };

function localValue(value: string | null) {
  if (!value) return '';
  const date = new Date(value); const offset = date.getTimezoneOffset() * 60_000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 16);
}
export function meetingLocalValue(value: string | null, now = new Date()) {
  return localValue(value ?? now.toISOString());
}
function instant(value: string) { return value ? new Date(value).toISOString() : null; }
function timezoneLabel() { return Intl.DateTimeFormat().resolvedOptions().timeZone; }
function formatInstant(value: string | null) {
  return value ? new Intl.DateTimeFormat('tr-TR', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value)) : 'Belirtilmedi';
}
function serverFieldErrors(error: unknown): MeetingFieldErrors {
  if (!(error instanceof ApiError) || error.code !== 'MEETING_NOT_READY') return {};
  const value = error.details?.fieldErrors;
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const source = value as Record<string, unknown>; const result: MeetingFieldErrors = {};
  for (const field of meetingFields) {
    if (typeof source[field] === 'string' && source[field]) result[field] = source[field];
  }
  return result;
}
function describedBy(...ids: Array<string | false | undefined>) {
  return ids.filter(Boolean).join(' ') || undefined;
}

type MeetingFormValues = {
  declaration: MeetingDraft;
  clearLegacyTime: boolean;
  meetingAt: string;
  outcome: MeetingOutcome | '';
  unsuccessfulReason: UnsuccessfulVisitReasonCode | '';
  summary: string;
  metContactId: string;
};

function meetingFormValues(details: MeetingDetails): MeetingFormValues {
  return {
    declaration: initialDeclaration(details),
    clearLegacyTime: false,
    meetingAt: localValue(details.meetingAt),
    outcome: details.outcome ?? '',
    unsuccessfulReason: details.unsuccessfulReason ?? '',
    summary: details.meetingSummary ?? '',
    metContactId: details.metContactId ?? '',
  };
}

function initialForm(saved: MeetingFormValues) {
  return { saved, draft: saved, refreshed: false };
}

function hasDraftChanges(draft: MeetingFormValues, saved: MeetingFormValues) {
  return Object.keys(draft.declaration).some(key =>
    draft.declaration[key as keyof MeetingDraft] !== saved.declaration[key as keyof MeetingDraft])
    || draft.clearLegacyTime !== saved.clearLegacyTime
    || draft.meetingAt !== saved.meetingAt || draft.summary !== saved.summary
    || draft.metContactId !== saved.metContactId || draft.outcome !== saved.outcome
    || draft.unsuccessfulReason !== saved.unsuccessfulReason;
}

function reconcileForm(form: ReturnType<typeof initialForm>, saved: MeetingFormValues) {
  const previous = form.saved;
  const local = form.draft;
  // A reason is meaningful only with its outcome. Refresh them as one choice.
  const keepOutcome = local.outcome !== previous.outcome
    || local.unsuccessfulReason !== previous.unsuccessfulReason;
  const declaration = { ...saved.declaration };
  for (const key of Object.keys(declaration) as (keyof MeetingDraft)[]) {
    if (local.declaration[key] !== previous.declaration[key]) Object.assign(declaration, { [key]: local.declaration[key] });
  }
  const draft = {
    declaration,
    clearLegacyTime: false, // A new card version may carry a different legacy time.
    meetingAt: local.meetingAt === previous.meetingAt ? saved.meetingAt : local.meetingAt,
    summary: local.summary === previous.summary ? saved.summary : local.summary,
    metContactId: local.metContactId === previous.metContactId ? saved.metContactId : local.metContactId,
    outcome: keepOutcome ? local.outcome : saved.outcome,
    unsuccessfulReason: keepOutcome ? local.unsuccessfulReason : saved.unsuccessfulReason,
  };
  return { saved, draft, refreshed: hasDraftChanges(draft, saved) };
}

export function MeetingResultFacts({
  details,
  retrospectiveRecordedAt = null,
  meetingHeldDeclaration = null,
}: {
  details: MeetingDetails;
  retrospectiveRecordedAt?: string | null;
  meetingHeldDeclaration?: MeetingHeldDeclaration | null;
}) {
  const declarerName = meetingHeldDeclaration?.declaredBy?.name?.trim() || null;
  const declarationNote = meetingHeldDeclaration?.note?.trim() || null;
  const hasReason = details.outcome === 'FOLLOW_UP_REQUIRED';
  const hasSummary = Boolean(details.meetingSummary?.trim());
  return <div className="meeting-result-facts">
    <dl className="detail-summary">
      <div><dt>Gerçekleşme zamanı</dt><dd>{formatInstant(details.meetingAt)}</dd></div>
      <div><dt>Sonuç</dt><dd>{details.outcome ? outcomeLabels[details.outcome] : 'Belirtilmedi'}</dd></div>
      <div><dt>Görüşülen kişi</dt><dd>{details.metContact?.name ?? 'Belirtilmedi'}</dd></div>
      <div><dt>Takip zamanı</dt><dd>{formatInstant(details.nextFollowUpAt)}</dd></div>
      {retrospectiveRecordedAt && (
        <div data-meeting-retrospective-recorded-at="true">
          <dt>Geçmiş kayıt zamanı</dt>
          <dd>
            <time dateTime={retrospectiveRecordedAt}>{formatInstant(retrospectiveRecordedAt)}</time>
          </dd>
        </div>
      )}
      {meetingHeldDeclaration && (
        <div data-meeting-held-declaration="true">
          <dt>Yönetici beyanı</dt>
          <dd>
            <time dateTime={meetingHeldDeclaration.reportedMeetingAt}>
              {formatInstant(meetingHeldDeclaration.reportedMeetingAt)}
            </time>
            <p className="field-hint">
              {declarerName ? `${declarerName} · ` : ''}
              <time dateTime={meetingHeldDeclaration.declaredAt}>
                {formatInstant(meetingHeldDeclaration.declaredAt)}
              </time>
            </p>
            {declarationNote && <p className="field-hint">{declarationNote}</p>}
          </dd>
        </div>
      )}
    </dl>
    {(hasReason || hasSummary) && (
      <details className="meeting-result-more">
        <summary>Görüşme özeti ve nedeni</summary>
        <dl className="detail-summary">
          {hasReason && <div><dt>Görüşme nedeni</dt><dd>
            {details.unsuccessfulReason ? unsuccessfulReasonLabels[details.unsuccessfulReason] : 'Belirtilmedi'}
          </dd></div>}
          <div className="detail-summary-wide"><dt>Görüşme özeti</dt><dd>{details.meetingSummary?.trim() || 'Belirtilmedi'}</dd></div>
        </dl>
      </details>
    )}
  </div>;
}

type MeetingDetailsProps = {
  job: JobCard; details: MeetingDetails; user: CurrentUser; mutationPending: boolean;
  canEdit?: boolean;
  hidden?: boolean;
  revisionCurrent?: boolean;
  onRevisionAccessDenied?: (error: ApiError) => void;
  revisionRetryRequired?: boolean;
  submissionError?: ApiError | null;
  onSave: (input: MeetingWrite) => Promise<MeetingDetails>;
  pageOwnsReceipt?: boolean;
  timePreferenceStale?: boolean;
  retainedAttempt?: MeetingWrite | null;
  onDraftChange?: (dirty: boolean) => void;
  /**
   * VISIT-SUBMIT-001: a request from the owner surface (the decision panel's
   * guidance action) to open this existing editor. A new object is a new
   * request; focus returns to `returnFocus` when the drawer closes.
   */
  openRequest?: { returnFocus: HTMLElement | null } | null;
  /** Called once the request is consumed so a remount never replays it. */
  onOpenRequestHandled?: () => void;
  conflictNotice?: ReactNode;
  conflictNoticeShownByPage?: () => boolean;
};

export function MeetingDetailsSection(props: MeetingDetailsProps) {
  const { job, details, user, canEdit } = props;
  const editable = user.isActive && user.organizationId === job.organizationId && (canEdit ?? (
    ['IN_PROGRESS', 'REVISION_REQUESTED'].includes(job.status)
    && (user.role !== 'STAFF' || user.id === job.assignedTo)
  ));
  const scope = JSON.stringify([
    details.jobCardId, user.id, user.organizationId, user.role, job.customerId, job.assignedTo, editable,
  ]);
  return <MeetingDetailsForm key={scope} {...props} canEdit={editable} />;
}

function MeetingDetailsForm({
  job, details, user, canEdit, hidden, mutationPending, submissionError, onSave, pageOwnsReceipt, timePreferenceStale,
  retainedAttempt, onDraftChange, openRequest, onOpenRequestHandled, conflictNotice,
  conflictNoticeShownByPage, revisionCurrent = true, onRevisionAccessDenied, revisionRetryRequired,
}: MeetingDetailsProps) {
  // Keep the editor mounted at the card scope, including while the drawer body is closed.
  const [editingVersion, setEditingVersion] = useState<number | null>(null);
  const [timeRefresh, setTimeRefresh] = useState(0);
  const [timeChanged, setTimeChanged] = useState(false);
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  // Where focus returns when the drawer closes: this section's trigger, or the
  // control that requested the editor (VISIT-SUBMIT-001 guidance action).
  const drawerReturnRef = useRef<HTMLElement | null>(null);
  const contactTriggerRef = useRef<HTMLButtonElement>(null);
  const contactNameRef = useRef<HTMLInputElement>(null);
  const contactPickerRef = useRef<HTMLSelectElement>(null);
  const returnToContactPicker = useRef(false);
  const saveRef = useRef<HTMLButtonElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const hadConflictNotice = useRef(false);
  const requestRef = useRef<MeetingRequest | null>(null);
  const [request, setRequest] = useState<MeetingRequest | null>(null);
  const [contactDraft, setContactDraft] = useState(emptyContact);
  const [savedHere, setSavedHere] = useState(false);
  const contactCreatePending = request === 'contact';
  const hasConflictNotice = Boolean(conflictNotice);
  const controlsLocked = mutationPending || request !== null;

  function beginRequest(kind: MeetingRequest) {
    if (!canEdit || mutationPending || requestRef.current !== null) return false;
    requestRef.current = kind;
    setRequest(kind);
    return true;
  }

  function endRequest() {
    requestRef.current = null;
    setRequest(null);
  }
  const typed = requiresTypedMeetingForm(job.workflowContext.submissionReadiness);
  const [form, setForm] = useState(() => {
    const saved = meetingFormValues(details);
    // Pre-fill only a new result. Reconciliation always uses the recorded time.
    if (!typed && details.meetingAt === null && details.outcome === null && details.meetingSummary === null
      && details.metContactId === null && details.nextFollowUpAt === null
      && (details.unsuccessfulReason ?? null) === null) {
      saved.meetingAt = meetingLocalValue(null);
    }
    return initialForm(saved);
  });
  const { meetingAt, outcome, unsuccessfulReason, summary, metContactId, declaration } = form.draft;
  const lifecycle = job.workflowContext.lifecycle;
  const revision = revisionCurrent && user.role === 'STAFF' && user.isActive && user.organizationId === job.organizationId
    && job.assignedTo === user.id && job.workflowContext.allowedActions.includes('VIEW_MEETING_RESULT')
    && details.jobCardId === job.id && details.jobCardVersion === job.version && !!details.draft
    && (job.status === 'REVISION_REQUESTED' || job.status === 'IN_PROGRESS') && isRevisionActive(lifecycle);
  const showHeld = !typed || declaration.occurrence === 'HELD';
  function changeDeclaration(changes: Partial<MeetingDraft>) {
    editFields({ declaration: { ...declaration, ...changes } });
  }
  function editFields(fields: Partial<MeetingFormValues>) {
    setForm((current) => {
      const draft = { ...current.draft, ...fields };
      return { ...current, draft, refreshed: current.refreshed && hasDraftChanges(draft, current.saved) };
    });
  }
  const [contactsState, setContactsState] = useState<ContactOptionState>({ kind: 'loading' });
  const [canCreateContact, setCanCreateContact] = useState(false);
  const [customerVersion, setCustomerVersion] = useState<number | null>(null);
  const [contactLoadKey, setContactLoadKey] = useState(0);
  const [creatingContact, setCreatingContact] = useState(false);
  const [contactCreateError, setContactCreateError] = useState('');
  const [feedback, setFeedback] = useState(''); const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState<MeetingFieldErrors>({});
  const feedbackRef = useRef<HTMLDivElement>(null);
  const attemptRef = useRef<MeetingAttempt | null>(null);
  const [localAmbiguous, setLocalAmbiguous] = useState(false);
  const ambiguous = retainedAttempt === undefined ? localAmbiguous : retainedAttempt !== null;
  const dirty = Boolean(canEdit) && (hasDraftChanges(form.draft, form.saved)
    || Object.values(contactDraft).some((value) => value !== ''));
  const ready = job.workflowContext.submissionReadiness?.draftReadiness;
  const offerTime = job.engagementKind !== 'PRODUCT_DEMO' && job.engagementKind !== 'TRAINING'
    && !timePreferenceStale && canEdit && details.draft && details.draftWritesEnabled && !dirty
    && user.role === 'STAFF' && job.assignedTo === user.id && job.status === 'IN_PROGRESS'
    && (ready?.cell === 'G7' || ready?.cell === 'G14') && ready.preview?.plan && !ready.preview.plan.fixedAt;
  const editingTime = Boolean(offerTime) && editingVersion === job.version;
  useLayoutEffect(() => {
    if (editingVersion !== null && !editingTime && request !== 'meeting' && !ambiguous) {
      setEditingVersion(null);
      setTimeChanged(true);
    }
  }, [editingVersion, editingTime, request, ambiguous]);
  useLayoutEffect(() => { onDraftChange?.(dirty || editingTime); }, [dirty, editingTime, onDraftChange]);
  useLayoutEffect(() => () => { onDraftChange?.(false); }, [onDraftChange]);
  const showUnknown = ambiguous && request !== 'meeting';
  const seenVersion = useRef(details.jobCardVersion);
  const deferredCanonicalRef = useRef<MeetingDetails | null>(null);
  useEffect(() => {
    if (seenVersion.current === details.jobCardVersion) return;
    seenVersion.current = details.jobCardVersion;
    if (attemptRef.current || retainedAttempt) {
      deferredCanonicalRef.current = details;
      return;
    }
    const saved = meetingFormValues(details);
    setForm((current) => reconcileForm(current, saved));
  }, [details, retainedAttempt]);
  useEffect(() => {
    setFieldErrors(serverFieldErrors(submissionError));
    if (canEdit && submissionError?.code === 'MEETING_NOT_READY') {
      setError(submissionError.message);
      drawerReturnRef.current = triggerRef.current;
      setOpen(true);
    }
  }, [canEdit, submissionError]);
  useEffect(() => {
    if (!openRequest || !canEdit) return;
    drawerReturnRef.current = openRequest.returnFocus ?? triggerRef.current;
    setOpen(true);
    onOpenRequestHandled?.();
  }, [openRequest, canEdit, onOpenRequestHandled]);
  useEffect(() => {
    if (open && creatingContact) contactNameRef.current?.focus();
  }, [open, creatingContact]);
  useEffect(() => {
    if (!open || !(feedback || error || showUnknown)) return;
    const invalid = typed && error && !showUnknown
      ? formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]:not(:disabled)') : null;
    (invalid ?? feedbackRef.current)?.focus();
  }, [feedback, error, open, showUnknown, typed, fieldErrors]);
  useEffect(() => {
    if (open && !controlsLocked && returnToContactPicker.current) {
      returnToContactPicker.current = false;
      contactPickerRef.current?.focus();
    }
  }, [open, controlsLocked]);
  useEffect(() => {
    if (open && hadConflictNotice.current && !hasConflictNotice) saveRef.current?.focus();
    hadConflictNotice.current = hasConflictNotice;
  }, [open, hasConflictNotice]);

  // Görüşülen kişi options: active contacts of the job's customer, loaded only
  // for the editable branch. A persisted selection that is no longer active
  // stays visible through details.metContact without being offered as a new
  // choice. The customer version gates the scoped inline creation, and the
  // server-confirmed enrichment scope gates whether the inline creation is
  // offered at all (STAFF-only capability; MANAGER/ADMIN never see it).
  useEffect(() => {
    if (!canEdit || job.customerId === null) return;
    let cancelled = false;
    setContactsState({ kind: 'loading' });
    setCanCreateContact(false);
    getCustomer(job.customerId)
      .then((customer) => {
        if (cancelled) return;
        setCustomerVersion(customer.version);
        setContactsState({
          kind: 'ready',
          contacts: customer.contacts.filter((contact) => contact.isActive),
        });
      })
      .catch(() => { if (!cancelled) setContactsState({ kind: 'error' }); });
    getCustomerEnrichmentScope(job.customerId)
      .then((scope) => {
        if (cancelled) return;
        setCanCreateContact(scope.canCreateContact);
        if (!scope.canCreateContact) {
          setCreatingContact(false);
          setContactDraft(emptyContact);
        }
      })
      .catch(() => { if (!cancelled) setCanCreateContact(false); });
    return () => { cancelled = true; };
  }, [canEdit, job.customerId, contactLoadKey]);

  function editContact(field: keyof typeof emptyContact, value: string) {
    setContactDraft((current) => ({ ...current, [field]: value }));
  }

  function closeContactForm(returnFocus: 'add' | 'select') {
    setCreatingContact(false);
    setContactDraft(emptyContact);
    setContactCreateError('');
    if (returnFocus === 'add') contactTriggerRef.current?.focus();
    else returnToContactPicker.current = true;
  }

  async function submitNewContact() {
    if (job.customerId === null || customerVersion === null || !canCreateContact || ambiguous
      || mutationPending || requestRef.current !== null) return;
    const name = contactDraft.name.trim();
    const title = contactDraft.title.trim() || null;
    const phone = contactDraft.phone.trim() || null;
    const email = contactDraft.email.trim().toLowerCase() || null;
    if (!name) { setContactCreateError('Ad soyad zorunludur.'); contactNameRef.current?.focus(); return; }
    if (!beginRequest('contact')) return;
    setContactCreateError('');
    try {
      const result = await createEnrichmentContact(job.customerId, {
        name, title, phone, email, expectedVersion: customerVersion,
      });
      setCustomerVersion(result.customer.version);
      setContactsState((current) => current.kind === 'ready'
        ? { kind: 'ready', contacts: [...current.contacts, result.contact] }
        : current);
      editFields({ metContactId: result.contact.id });
      closeContactForm('select');
    } catch (caught) {
      if (caught instanceof ApiError && caught.code === 'VERSION_CONFLICT') {
        setContactCreateError('Müşteri bilgileri başka bir işlemle güncellendi. Liste yenilendi; tekrar deneyin.');
        setContactLoadKey((value) => value + 1);
      } else if (caught instanceof ApiError && caught.status === 403) {
        closeContactForm('select');
        setCanCreateContact(false);
        setContactCreateError('Bu işlem için yetkiniz bulunmuyor.');
      } else {
        setContactCreateError(caught instanceof Error ? caught.message : 'İlgili kişi eklenemedi.');
      }
    } finally {
      endRequest();
    }
  }

  async function sendAttempt(input: MeetingWrite) {
    if (!beginRequest('meeting')) return;
    attemptRef.current = { input };
    setSavedHere(false);
    try {
      const confirmed = await onSave(input);
      setEditingVersion(null);
      setTimeChanged(false);
      resolveAttempt(confirmed);
      // A successful attempt resolves the previous failure state: without
      // this, an error set by an earlier failed attempt (e.g. an ambiguous
      // attempt retried via the original-retry button, which bypasses the
      // form submit clearing) would remain visible next to the success note.
      setError(''); setFieldErrors({});
      setFeedback('');
      setSavedHere(!pageOwnsReceipt);
      setOpen(false);
    } catch (caught) {
      // Fail-safe: only an authoritative non-retryable server response proves
      // the attempt resolved (status-0, retryable, ACTION_IN_PROGRESS and
      // unknown errors are ambiguous — see isAmbiguousMutationError).
      if (retainedAttempt === input && isVisitTimeAccessDenied(input, caught)) {
        // The card owns recovery of this unresolved attempt.
        setEditingVersion(null);
        setOpen(false);
        return;
      }
      const definitive = isDefinitiveMutationError(caught);
      const code = caught instanceof ApiError ? caught.code : null;
      const conflict = code === 'VERSION_CONFLICT';
      if (definitive) resolveAttempt(undefined, conflict || code === 'VALIDATION_ERROR' || code === 'MEETING_SAVE_BUSY');
      else setLocalAmbiguous(true);
      if (isVisitTimeAccessDenied(input, caught)) {
        // A readable card may return with the same version but a different writer capability.
        setEditingVersion(null);
        setTimeRefresh(value => value + 1);
        setError('');
        return;
      }
      if (definitive && caught instanceof ApiError && (caught.status === 403 || code === 'JOB_CARD_NOT_FOUND')) {
        resetDraft();
      }
      setFieldErrors(serverFieldErrors(caught));
      if (definitive && (conflict || code === 'FOLLOW_UP_PROPOSAL_INVALID') && 'timePreference' in input) {
        // Another booking can change availability without bumping this card's version.
        setEditingVersion(null);
        setTimeChanged(true);
        setTimeRefresh(value => value + 1);
        setError('');
        return;
      }
      const pageOwnsConflict = definitive && conflict && conflictNoticeShownByPage?.();
      setError(!definitive || pageOwnsConflict ? ''
        : caught instanceof Error ? caught.message : 'Görüşme sonucu kaydedilemedi.');
    } finally {
      endRequest();
    }
  }

  function resolveAttempt(confirmed?: MeetingDetails, preserveDraft = false) {
    attemptRef.current = null; setLocalAmbiguous(false);
    const snapshot = deferredCanonicalRef.current ?? confirmed;
    deferredCanonicalRef.current = null;
    if (snapshot) {
      const saved = meetingFormValues(snapshot);
      setForm((current) => preserveDraft ? reconcileForm(current, saved) : initialForm(saved));
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (controlsLocked || ambiguous || !canEdit) return; setError(''); setFeedback(''); setFieldErrors({});
    if (typed && !declaration.occurrence && !creatingContact) {
      setFieldErrors({ occurrence: 'Görüşmenin gerçekleşip gerçekleşmediğini belirtin.' });
      setError('Taslağı kaydetmeden önce işaretli alanı doldurun.');
      return;
    }
    const normalizedSummary = summary.trim();
    if (Array.from(normalizedSummary).length > 4_000) {
      setFieldErrors({ meetingSummary: 'Görüşme özeti en fazla 4.000 karakter olabilir.' });
      setError('Görüşme sonucunu kaydetmeden önce işaretli alanı düzeltin.');
      return;
    }
    const meetingAtValue = details.meetingAt !== null && meetingAt === localValue(details.meetingAt)
      ? details.meetingAt : instant(meetingAt);
    if (typed) {
      if (creatingContact) {
        setError('Kişi ekleme işlemini tamamlayın veya iptal edin.');
        return;
      }
      if (!dirty) {
        setFeedback('Kaydedilecek bir değişiklik yok.');
        return;
      }
      const held = declaration.occurrence === 'HELD';
      await sendAttempt({
        clientActionId: crypto.randomUUID(), expectedVersion: details.jobCardVersion,
        meetingAt: held ? meetingAtValue : null, metContactId: held ? metContactId || null : null,
        meetingSummary: normalizedSummary || null, nextFollowUpAt: held && !form.draft.clearLegacyTime ? details.nextFollowUpAt : null,
        draft: declarationForSave(declaration),
      });
      return;
    }
    const candidate = {
      meetingAt: meetingAtValue, outcome: outcome || null,
      unsuccessfulReason: outcome === 'FOLLOW_UP_REQUIRED' ? (unsuccessfulReason || null) : null,
      meetingSummary: normalizedSummary || null,
      metContactId: metContactId || null,
      // Legacy follow-up time stays historical/API compatible; the mandatory
      // follow-up proposal is planned in the completion dialog instead. A
      // not-held visit has no meeting instant, and DB CHECK 007 requires an
      // empty follow-up time in that case.
      nextFollowUpAt: meetingAtValue === null ? null : details.nextFollowUpAt,
    };
    if (candidate.meetingAt === details.meetingAt && candidate.outcome === details.outcome
      && candidate.unsuccessfulReason === (details.unsuccessfulReason ?? null)
      && candidate.meetingSummary === details.meetingSummary
      && candidate.metContactId === details.metContactId
      && candidate.nextFollowUpAt === details.nextFollowUpAt) {
      setFeedback('Görüşme sonucunda kaydedilecek bir değişiklik yok.');
      return;
    }
    const input = { clientActionId: crypto.randomUUID(), expectedVersion: job.version, ...candidate } satisfies PatchMeetingDetailsInput;
    await sendAttempt(input);
  }

  function dismissDrawer() {
    if (requestRef.current === null) setOpen(false);
  }

  function resetDraft() {
    setForm((current) => initialForm(current.saved));
    setContactDraft(emptyContact);
    setCreatingContact(false);
    setContactCreateError('');
    setError(''); setFeedback('');
    setFieldErrors(serverFieldErrors(submissionError));
  }

  function discardDraft() {
    if (requestRef.current !== null || ambiguous || attemptRef.current !== null) return;
    resetDraft();
    setOpen(false);
  }

  const hasResult = [details.meetingAt, details.outcome, details.meetingSummary, details.metContactId,
    details.unsuccessfulReason, details.nextFollowUpAt].some((value) => value != null);
  const hasMeetingOrDeclarationFacts =
    hasResult || Boolean(job.retrospectiveRecordedAt) || Boolean(job.meetingHeldDeclaration);
  const showError = conflictNotice ? '' : error;
  /**
   * JOB-010 release 2a: a not-held visit (FOLLOW_UP_REQUIRED + an unsuccessful
   * reason) has no meeting instant, so the time is optional only for that
   * combination. Every other outcome keeps the time required-looking; the
   * server stays authoritative.
   */
  const meetingOptional = outcome === 'FOLLOW_UP_REQUIRED' && unsuccessfulReason !== '';
  return <section className="meeting-details" aria-labelledby="meeting-details-title" hidden={hidden}>
    <div className="meeting-summary-header">
      <h2 id="meeting-details-title">Görüşme sonucu</h2>
      {canEdit && <button ref={triggerRef} type="button" className="secondary-button"
        disabled={(editingTime && !ambiguous) || (controlsLocked && !conflictNotice)} onClick={() => {
          drawerReturnRef.current = triggerRef.current;
          setOpen(true);
        }}>
        {ambiguous ? 'Kaydı incele' : dirty ? 'Düzenlemeye devam et' : hasResult ? 'Görüşme sonucunu düzenle' : 'Görüşmeyi kaydet'}
      </button>}
    </div>
    {canEdit && !open && showUnknown && <p className="detail-feedback meeting-result-unknown" role="status">
      <SignalGlyph name="exclamation" className="detail-feedback-icon" size={16} />
      Görüşme kaydının sonucu doğrulanamadı. Diğer işlemlere devam etmek için kaydı inceleyin.
    </p>}
    {!open && !ambiguous && dirty && <p className="meeting-draft-status" role="status">
      Kaydedilmemiş değişiklikler var.
    </p>}
    {revision && !hidden && <MeetingRevision key={job.version} job={job} details={details} onAccessDenied={onRevisionAccessDenied}
      retryRequired={revisionRetryRequired} pending={dirty || ambiguous || request === 'meeting'} />}
    {timeChanged && !ambiguous && <p role="status" className="detail-feedback">
      Takip planı değişti. {offerTime ? 'Güncel zamanı kontrol edin.' : 'Önceki saat seçimi kaldırıldı.'}
    </p>}
    {details.draft ? <SavedDeclaration job={job} details={details} dirty={dirty}
      locked={controlsLocked || ambiguous || hasConflictNotice || open || editingTime}
      timePreference={offerTime && (!hidden || editingTime)
        ? <VisitTimePreference key={job.version + ':' + timeRefresh} id={job.id} assignedTo={user.id} version={job.version}
            locked={controlsLocked || ambiguous || open || hasConflictNotice} editing={editingTime}
            onEdit={active => { setTimeChanged(false); setEditingVersion(active ? job.version : null); }}
            onSave={input => void sendAttempt(input)} /> : null}
      onConfirm={canEdit && !ambiguous && !hasConflictNotice ? (draft) => {
        if (dirty || open || draft.confirmEffect?.version !== details.jobCardVersion) return;
        drawerReturnRef.current = triggerRef.current;
        void sendAttempt({ expectedVersion: details.jobCardVersion, clientActionId: crypto.randomUUID(), draft });
      } : undefined} /> : hasMeetingOrDeclarationFacts
      ? <MeetingResultFacts
          details={details}
          retrospectiveRecordedAt={job.retrospectiveRecordedAt ?? null}
          meetingHeldDeclaration={job.meetingHeldDeclaration ?? null}
        />
      : <p className="form-help">Henüz kaydedilmedi.</p>}
    {typed && !open && showError && <p className="detail-feedback detail-feedback-error" role="alert">{showError}</p>}
    {savedHere && <p role="status" className="detail-feedback detail-feedback-confirmed">Görüşme sonucu kaydedildi.</p>}
    {!open && conflictNotice}
    {canEdit && <ResponsiveFormDrawer open={open && !hidden} title="Görüşme sonucu" onDismiss={dismissDrawer}
      returnFocusRef={drawerReturnRef} rootClassName="meeting-result-drawer" dismissDisabled={request !== null}>
    <div className="meeting-result-context">
      <strong>{job.title}</strong>
      {job.customer && <span>{job.customer.name}</span>}
      {revision && lifecycle.revisionReason && <p className="meeting-revision-request">
        <strong>Düzeltme isteği</strong> {lifecycle.revisionReason}
      </p>}
    </div>
    {conflictNotice}
    {showUnknown && <div ref={feedbackRef} className="detail-feedback meeting-result-unknown" role="status" tabIndex={-1}>
      <SignalGlyph name="exclamation" className="detail-feedback-icon" size={16} />
      {typed ? 'Görüşmenin kaydedilip kaydedilmediğini doğrulayamadık.'
        : 'Kaydın tamamlanıp tamamlanmadığı doğrulanamadı. Sonucu öğrenmek için özgün isteği tekrar deneyin.'}
    </div>}
    {(feedback || showError) && <div ref={feedbackRef} className={`detail-feedback${showError ? ' detail-feedback-error' : ''}`}
      role={showError ? 'alert' : 'status'} tabIndex={-1}>
      {showError && <SignalGlyph name="exclamation" className="detail-feedback-icon" size={16} />}
      {showError || feedback}
    </div>}
    {form.refreshed && !conflictNotice && <div className="detail-feedback">
      <p role="status">Kayıt değişti. Düzenlemeleriniz korundu. Kaydetmeden önce güncel bilgileri inceleyin.</p>
      <details><summary>Güncel görüşme bilgileri</summary>
        {details.draft ? <SavedDeclaration job={job} details={details} locked dirty /> : <MeetingResultFacts
        details={details}
        retrospectiveRecordedAt={job.retrospectiveRecordedAt ?? null}
        meetingHeldDeclaration={job.meetingHeldDeclaration ?? null}
      />}</details>
    </div>}
    <form ref={formRef} id="meeting-result-form" className="meeting-result-form" onSubmit={submit} noValidate>
      <fieldset disabled={controlsLocked || ambiguous}>
      {typed && <div className="field-group">
        <label htmlFor="meeting-occurrence">Görüşme gerçekleşti mi? (zorunlu)</label>
        <select id="meeting-occurrence" value={declaration.occurrence ?? ''} disabled={creatingContact}
          required aria-invalid={fieldErrors.occurrence ? true : undefined}
          aria-describedby={describedBy(fieldErrors.occurrence && 'meeting-occurrence-error',
            declaration.occurrence === 'NOT_HELD' && Boolean(meetingAt || metContactId || declaration.typedOutcome || outcome || details.nextFollowUpAt)
              && 'meeting-clear-result',
            declaration.occurrence === 'HELD' && Boolean(declaration.notHeldReason) && 'meeting-clear-reason')}
          onChange={e => {
            if (fieldErrors.occurrence) { setFieldErrors({}); setError(''); }
            changeDeclaration({ occurrence: (e.target.value || null) as MeetingDraft['occurrence'] });
          }}>
          <option value="">Seçin</option>
          <option value="HELD">Evet</option>
          {!job.retrospectiveRecordedAt && <option value="NOT_HELD">Hayır</option>}
        </select>
        {fieldErrors.occurrence && <span id="meeting-occurrence-error" className="field-error">{fieldErrors.occurrence}</span>}
        {declaration.occurrence === 'NOT_HELD' && (meetingAt || metContactId || declaration.typedOutcome || outcome || details.nextFollowUpAt)
          && <p id="meeting-clear-result" className="field-status">Kaydedince {[meetingAt && 'görüşme saati', metContactId && 'görüşülen kişi',
            (declaration.typedOutcome || outcome) && 'sonuç', details.nextFollowUpAt && 'önceki takip zamanı']
            .filter(Boolean).join(', ')} kaldırılır. Geri almak için Evet’i seçin.</p>}
        {declaration.occurrence === 'HELD' && declaration.notHeldReason
          && <p id="meeting-clear-reason" className="field-status">Kaydedince gerçekleşmeme nedeni kaldırılır. Geri almak için Hayır’ı seçin.</p>}
      </div>}
      {showHeld && <div className="field-group">
        <label htmlFor="meeting-actual-at">
          Gerçekleşme zamanı{meetingOptional ? ' (isteğe bağlı)' : ''}
        </label>
        <div className="meeting-actual-at-row">
          <WheelDateTimeField
            mode="datetime"
            id="meeting-actual-at"
            value={meetingAt}
            onChange={(value) => editFields({ meetingAt: value })}
            required={!meetingOptional}
            invalid={Boolean(fieldErrors.meetingAt)}
            aria-describedby={describedBy(
              'meeting-timezone-help',
              meetingOptional && 'meeting-time-optional-help',
              fieldErrors.meetingAt && 'meeting-actual-at-error',
            )}
            ariaLabel={`Gerçekleşme zamanı${meetingOptional ? ' (isteğe bağlı)' : ''}`}
          />
          <button
            className="secondary-button compact-button"
            type="button"
            disabled={controlsLocked || ambiguous}
            onClick={() => editFields({ meetingAt: isoInstantToLocalDateTime(new Date().toISOString()) })}
          >
            Şimdi
          </button>
        </div>
        <span id="meeting-timezone-help" className="field-status">Saat dilimi: {timezoneLabel()}</span>
        {meetingOptional && <span id="meeting-time-optional-help" className="field-status">
          Görüşme gerçekleşmediyse bu alanı boş bırakabilirsiniz.
        </span>}
        {fieldErrors.meetingAt && <span id="meeting-actual-at-error" className="field-error">{fieldErrors.meetingAt}</span>}</div>}
      {typed ? <ObservationFields job={job} draft={declaration} change={changeDeclaration} /> : <>
      <div className="field-group"><label htmlFor="meeting-outcome">Sonuç</label>
        <select id="meeting-outcome" value={outcome} aria-invalid={fieldErrors.outcome ? true : undefined}
          aria-describedby={fieldErrors.outcome ? 'meeting-outcome-error' : undefined}
          onChange={(event) => {
            const next = event.target.value as MeetingOutcome | '';
            editFields({ outcome: next, unsuccessfulReason: next === 'FOLLOW_UP_REQUIRED' ? unsuccessfulReason : '' });
          }}>
          <option value="">Sonuç seçin</option>{Object.entries(outcomeLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>
        {fieldErrors.outcome && <span id="meeting-outcome-error" className="field-error">{fieldErrors.outcome}</span>}</div>
      {outcome === 'FOLLOW_UP_REQUIRED' && <div className="field-group"><label htmlFor="meeting-unsuccessful-reason">Başarısız görüşme nedeni</label>
        <select id="meeting-unsuccessful-reason" value={unsuccessfulReason}
          aria-invalid={fieldErrors.unsuccessfulReason ? true : undefined}
          aria-describedby={fieldErrors.unsuccessfulReason ? 'meeting-unsuccessful-reason-error' : undefined}
          onChange={(event) => editFields({ unsuccessfulReason: event.target.value as UnsuccessfulVisitReasonCode | '' })}>
          <option value="">Neden seçin</option>
          {Object.entries(unsuccessfulReasonLabels).map(([value, label]) => (
            <option key={value} value={value}>{label}</option>
          ))}
        </select>
        {fieldErrors.unsuccessfulReason && <span id="meeting-unsuccessful-reason-error" className="field-error">
          {fieldErrors.unsuccessfulReason}
        </span>}
      </div>}
      </>}
      {showHeld && <div className="field-group">
        <label htmlFor="meeting-met-contact">Görüşülen kişi</label>
        {contactsState.kind === 'loading' && <span className="field-status">İlgili kişiler yükleniyor…</span>}
        {contactsState.kind === 'error' && <div className="form-error" role="alert">İlgili kişiler yüklenemedi.
          <button className="secondary-button compact-button" type="button" disabled={mutationPending}
            onClick={() => setContactLoadKey((value) => value + 1)}>Tekrar dene</button></div>}
        {contactsState.kind === 'ready' && <select id="meeting-met-contact" ref={contactPickerRef} value={metContactId}
          onChange={(event) => editFields({ metContactId: event.target.value })}>
          <option value="">Kişi seçilmedi</option>
          {contactsState.contacts.map((contact) => <option key={contact.id} value={contact.id}>
            {contact.name}{contact.title ? ` — ${contact.title}` : ''}</option>)}
          {details.metContactId !== null && details.metContact !== null
            && !contactsState.contacts.some((contact) => contact.id === details.metContactId)
            && <option value={details.metContactId} disabled>
              {details.metContact.name}{details.metContact.title ? ` — ${details.metContact.title}` : ''} (pasif)
            </option>}
        </select>}
        {canCreateContact && <button ref={contactTriggerRef} className="secondary-button compact-button" type="button"
          disabled={mutationPending || customerVersion === null}
          onClick={() => { setContactCreateError(''); setCreatingContact(true); }}>
          Yeni ilgili kişi ekle
        </button>}
        {creatingContact && <div className="meeting-contact-create"
          role="group" aria-label="Yeni ilgili kişi ekle">
          <fieldset disabled={contactCreatePending}
            onKeyDown={(event) => {
              if (event.key === 'Enter') { event.preventDefault(); void submitNewContact(); }
            }}>
            <label className="field-group" htmlFor="meeting-new-contact-name">Ad soyad
              <input id="meeting-new-contact-name" ref={contactNameRef} autoComplete="name" value={contactDraft.name}
                onChange={(event) => editContact('name', event.target.value)} /></label>
            <label className="field-group" htmlFor="meeting-new-contact-title">Ünvan
              <input id="meeting-new-contact-title" value={contactDraft.title}
                onChange={(event) => editContact('title', event.target.value)} /></label>
            <label className="field-group" htmlFor="meeting-new-contact-phone">Telefon
              <PhoneInput mode="free" id="meeting-new-contact-phone" name="meeting-new-contact-phone" defaultValue={contactDraft.phone}
                onChange={(value) => editContact('phone', value)} /></label>
            <label className="field-group" htmlFor="meeting-new-contact-email">E-posta
              <input id="meeting-new-contact-email" type="email" autoComplete="email" value={contactDraft.email}
                onChange={(event) => editContact('email', event.target.value)} /></label>
          </fieldset>
          <div className="form-actions">
            <button className="secondary-button compact-button" type="button" disabled={contactCreatePending}
              onClick={() => closeContactForm('add')}>Kişi eklemeyi iptal et</button>
            <button className="secondary-button compact-button" type="button" disabled={contactCreatePending}
              onClick={() => { void submitNewContact(); }}>
              {contactCreatePending ? 'Ekleniyor…' : 'İlgili kişiyi ekle'}
            </button>
          </div>
        </div>}
        {contactCreateError && <div className="form-error" role="alert">{contactCreateError}</div>}
      </div>}
      <div className="field-group"><label htmlFor="meeting-summary">Görüşme özeti</label>
        <textarea id="meeting-summary" rows={5} value={summary}
          aria-invalid={fieldErrors.meetingSummary ? true : undefined}
          aria-describedby={fieldErrors.meetingSummary ? 'meeting-summary-error' : undefined}
          onChange={(event) => editFields({ summary: event.target.value })} />
        {fieldErrors.meetingSummary && <span id="meeting-summary-error" className="field-error">{fieldErrors.meetingSummary}</span>}</div>
      {typed && showHeld && details.nextFollowUpAt && <div className="field-group">
        <div>
          Önceki takip zamanı · <time dateTime={details.nextFollowUpAt}>{formatInstant(details.nextFollowUpAt)}</time>{' '}
          <button id="meeting-clear-legacy-time" type="button" className="secondary-button"
            aria-describedby="meeting-legacy-time-help"
            onClick={() => editFields({ clearLegacyTime: !form.draft.clearLegacyTime })}>
            {form.draft.clearLegacyTime ? 'Geri al' : 'Kaldır'}
          </button>
        </div>
        <p id="meeting-legacy-time-help" role="status" className="field-status">
          {form.draft.clearLegacyTime ? 'Kaydedince önceki takip zamanı kaldırılacak.'
            : 'Esnek plana geçmek veya farklı bir kesin zaman girmek için önceki zamanı kaldırın.'}
        </p>
      </div>}
      {typed && <IntentFields job={job} draft={declaration} change={changeDeclaration} />}
      </fieldset>
      <div className="meeting-result-preview">
        <h3>İşlem sonucu</h3>
        <p>{typed ? 'Taslak iş kartına kaydedilir. Takip planını kayıttan sonra inceleyebilirsiniz.'
          : 'Görüşme sonucu kayda geçer. Takip gerekiyorsa plan önerisi kontrole gönderirken hazırlanır.'}</p>
      </div>
      <div className="form-actions meeting-result-actions">
        <button type="button" className="secondary-button" disabled={request !== null || ambiguous}
          onClick={discardDraft}>Vazgeç</button>
        {ambiguous ? <button data-original-retry className="primary-button" type="button" disabled={controlsLocked}
          onClick={() => { const input = retainedAttempt ?? attemptRef.current?.input; if (input) void sendAttempt(input); }}>
          {request === 'meeting' ? 'Kaydediliyor…' : typed ? 'Aynı işlemi tekrar dene' : 'Özgün isteği tekrar dene'}
        </button> : <button ref={saveRef} className="primary-button" type="submit" disabled={controlsLocked}>
          {request === 'meeting' ? 'Kaydediliyor…' : typed ? 'Taslağı kaydet' : 'Görüşme sonucunu kaydet'}
        </button>}
      </div>
    </form>
    </ResponsiveFormDrawer>}
  </section>;
}
