import { useImperativeHandle, type Ref, startTransition, useEffect, useRef, useState, type FormEvent } from 'react';

import type { CurrentUser } from '../services/api';
import { StaffSelect } from '../people/StaffSelect';
import { CustomerSearchSelect } from './CustomerSearchSelect';
import { AppliedFilters, FilterDraftNote, ListSearch } from '../ui/ListFilters';
import { useLiveSearch } from '../ui/live-search';
import { FilterSheet } from '../ui/FilterSheet';
import { SignalGlyph } from '../ui/signal-icons';
import { useNarrowShell } from '../ui/useResponsive';
import { WheelDateTimeField } from '../ui/WheelDateTimeField';
import type { JobCardStatusFilter } from './jobs-api';
import { JOB_CARD_TYPES } from './job-card-types';
import { jobStatusLabels, jobTypeLabels } from './job-labels';
import { activeWorkflowStatusOptions } from './job-status-presentation';
import {
  isValidJobFilterUuid, jobMembership,
  type JobFilterChanges, type JobSearchState,
} from './job-search';

type FilterName = 'status';
type DraftErrors = { assignedTo?: string; customerId?: string };
type AdvancedDraft = {
  type: string;
  assignedTo: string;
  customerId: string;
  priority: string;
  dueAfter: string;
  dueBefore: string;
  followUpOnly: boolean;
};

function advancedFromFilters(filters: JobSearchState): AdvancedDraft {
  return {
    type: filters.type ?? '',
    assignedTo: filters.assignedTo ?? '',
    customerId: filters.customerId ?? '',
    priority: filters.priority ?? '',
    dueAfter: filters.dueAfter ?? '',
    dueBefore: filters.dueBefore ?? '',
    followUpOnly: filters.followUp === 'only',
  };
}

function JobStatusOptions() {
  return <>
    <option value="active">Aktif</option>
    <option value="openWork">Açık işler</option>
    <option value="completedThisMonth">Bu ay tamamlandı</option>
    <option value="closed">Kapalı</option>
    <option value="all">Tümü</option>
    {activeWorkflowStatusOptions.map(({ value, label }) => (
      <option key={value} value={value}>{label}</option>
    ))}
    <option value="COMPLETED">Tamamlandı</option>
    <option value="CANCELLED">İptal edildi</option>
    <option value="INVALIDATED">Geçersiz</option>
  </>;
}

const priorities = { low: 'Düşük', normal: 'Normal', high: 'Yüksek', urgent: 'Acil' };
const statusNames = { ...jobStatusLabels, active: 'Aktif', openWork: 'Açık işler', completedThisMonth: 'Bu ay tamamlandı', closed: 'Kapalı', all: 'Tümü' };

function jobCriteria(filters: JobSearchState, showAssignee: boolean) {
  const membership = jobMembership(filters);
  const statusIsMembership = (membership.kind === 'approval' && filters.status === 'WAITING_APPROVAL')
    || (membership.kind === 'revision' && filters.status === 'REVISION_REQUESTED')
    || (membership.kind === 'closed' && filters.status === 'closed');
  // The badge counts narrowing controls inside FilterSheet. Visible search and
  // selected quick-view membership are not double-counted as hidden filters.
  const criteria: { key: keyof JobFilterChanges; label: string; value: string }[] = [];
  if (filters.status && filters.status !== 'active' && !statusIsMembership) {
    criteria.push({ key: 'status', label: 'Durum', value: statusNames[filters.status] });
  }
  if (filters.type) criteria.push({ key: 'type', label: 'İş türü', value: jobTypeLabels[filters.type] });
  if (filters.priority) criteria.push({ key: 'priority', label: 'Öncelik', value: priorities[filters.priority] });
  if (filters.assignedTo && showAssignee) criteria.push({ key: 'assignedTo', label: 'Sorumlu', value: 'Sorumlu seçili' });
  if (filters.customerId) criteria.push({ key: 'customerId', label: 'Müşteri', value: 'Müşteri seçili' });
  if (filters.dueAfter) criteria.push({ key: 'dueAfter', label: 'Başlangıç', value: 'Başlangıç ' + filters.dueAfter });
  if (filters.dueBefore) criteria.push({ key: 'dueBefore', label: 'Bitiş', value: 'Bitiş ' + filters.dueBefore });
  return criteria;
}

export function countActiveJobFilters(filters: JobSearchState, role?: CurrentUser['role']): number {
  return jobCriteria(filters, role !== 'STAFF').length;
}

export type JobFilterActions = { edit: () => void; clearAppliedSearch: () => void };

export function JobFilters({ user, filters, onRevalidate, onApply, onClear, onChange, onViewChange, boardSupported, actions }: {
  actions?: Ref<JobFilterActions>;
  onRevalidate?: () => void;
  user: CurrentUser;
  filters: JobSearchState;
  onApply: (changes: JobFilterChanges) => void;
  onClear: () => void;
  onChange: (name: FilterName, value: JobCardStatusFilter) => void;
  onViewChange: (view: JobSearchState['view']) => void;
  /** False for list-only memberships (Biten/Geciken/unsupported statuses): the
   * mode region stays rendered but shows an explicit, non-interactive state. */
  boardSupported: boolean;
}) {
  const narrow = useNarrowShell();
  const filterTriggerRef = useRef<HTMLButtonElement>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [search, setSearch] = useState(filters.q ?? '');
  const [advanced, setAdvanced] = useState(() => advancedFromFilters(filters));
  const [draftStatus, setDraftStatus] = useState(filters.status ?? 'active');
  const [customerAccess, setCustomerAccess] = useState<401 | 403 | null>(null);
  const [errors, setErrors] = useState<DraftErrors>({});
  const criteria = jobCriteria(filters, user.role !== 'STAFF');
  const activeCount = criteria.length;
  const hasFilters = Boolean(filters.q || activeCount);
  const leavesView = jobMembership(filters).kind !== 'active';
  const draftSearch = search.trim() !== (filters.q ?? '');
  // Typing must never commit an unfinished advanced filter.
  const submittedSearch = useRef<string | null>(null);
  function applySearch(q: string) {
    // A delayed clear can also trigger the zero-delay live search timer.
    if (submittedSearch.current === q) return;
    submittedSearch.current = q;
    onApply({ q: q || undefined });
  }
  const flush = useLiveSearch(search.trim(), filters.q ?? '', applySearch);
  const [expanded, setExpanded] = useState(false);
  const desktopTrigger = useRef<HTMLButtonElement>(null);
  // The compact trigger is icon-only, so the active-filter count moves from the
  // visible label into the accessible name plus a small visible badge.
  const filterTriggerLabel = activeCount > 0 ? `Filtreler, ${activeCount} etkin` : 'Filtreler';

  useEffect(() => {
    // A local navigation may finish after the next keystroke.
    const applied = filters.q ?? '';
    const local = submittedSearch.current === applied;
    submittedSearch.current = null;
    if (local) return;
    setSearch(current => current.trim() === applied ? current : applied);
  }, [filters.q]);

  function clearSearch() {
    // Commit the draft and URL together so the empty draft cannot queue a second navigation.
    startTransition(() => {
      setSearch('');
      if (filters.q) applySearch('');
    });
  }

  useImperativeHandle(actions, () => ({
    edit() {
      if (narrow) openSheet();
      else {
        setExpanded(true);
        desktopTrigger.current?.focus();
      }
    },
    clearAppliedSearch() {
      document.getElementById('job-search')?.focus();
      clearSearch();
    },
  }));
  useEffect(() => {
    setAdvanced(advancedFromFilters(filters));
    setDraftStatus(filters.status ?? 'active');
    setErrors({});
  }, [filters.type, filters.assignedTo, filters.customerId, filters.priority, filters.dueAfter, filters.dueBefore, filters.status, filters.followUp]);

  function syncDraftFromUrl() {
    setAdvanced(advancedFromFilters(filters));
    setDraftStatus(filters.status ?? 'active');
    setErrors({});
  }

  function openSheet() {
    syncDraftFromUrl();
    setCustomerAccess(null);
    setSheetOpen(true);
  }

  function dismissSheet() {
    syncDraftFromUrl();
    setSheetOpen(false);
  }

  function buildChanges(nextSearch: string, nextAdvanced: AdvancedDraft): JobFilterChanges | null {
    const nextErrors: DraftErrors = {};
    if (user.role !== 'STAFF' && nextAdvanced.assignedTo && !isValidJobFilterUuid(nextAdvanced.assignedTo)) {
      nextErrors.assignedTo = 'Listeden geçerli bir personel seçin.';
    }
    if (nextAdvanced.customerId && !isValidJobFilterUuid(nextAdvanced.customerId)) {
      nextErrors.customerId = 'Listeden geçerli bir müşteri seçin.';
    }
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) return null;
    return {
      q: nextSearch.trim() || undefined,
      type: JOB_CARD_TYPES.find(type => type === nextAdvanced.type),
      assignedTo: user.role === 'STAFF' ? undefined : nextAdvanced.assignedTo || undefined,
      customerId: nextAdvanced.customerId || undefined,
      priority: nextAdvanced.priority === 'low' || nextAdvanced.priority === 'normal'
        || nextAdvanced.priority === 'high' || nextAdvanced.priority === 'urgent'
        ? nextAdvanced.priority : undefined,
      dueAfter: nextAdvanced.dueAfter || undefined,
      dueBefore: nextAdvanced.dueBefore || undefined,
      followUp: nextAdvanced.followUpOnly ? 'only' as const : undefined,
    };
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (narrow) {
      onApply({ q: search.trim() || undefined });
      return;
    }
    const changes = buildChanges(search, advanced);
    if (!changes) {
      setExpanded(true);
      return;
    }
    onApply(changes);
  }

  function applySheet() {
    // Apply the sheet independently of pending typing.
    const changes = buildChanges(filters.q ?? '', advanced);
    if (!changes) return;
    // Close with the router update so a quick subsequent search cannot
    // submit against the previous URL while the panel is already gone.
    startTransition(() => {
      onApply({ ...changes, status: draftStatus as JobCardStatusFilter });
      setSheetOpen(false);
    });
  }

  function clearSheet() {
    setSearch('');
    setAdvanced({
      type: '', assignedTo: '', customerId: '', priority: '', dueAfter: '', dueBefore: '',
      followUpOnly: false,
    });
    setDraftStatus('active');
    setErrors({});
    // Deliberate reset: canonical Aktif membership. overdue is cleared explicitly
    // (it is not a sheet control, so `undefined` here is the clear signal).
    startTransition(() => {
      onClear();
      setSheetOpen(false);
    });
  }

  const searchControl = (
    <div className="field-group job-filter-search">
      <div className="search-label-line">
        <label htmlFor="job-search">İş ara</label>
        {draftSearch && <span id="job-applied-query">
          {filters.q ? `Sonuçlar “${filters.q}” için` : 'Aranıyor…'}
        </span>}
      </div>
      <ListSearch id="job-search" onEnter={flush} busy={draftSearch} maxLength={200} value={search} onChange={setSearch}
        describedBy={draftSearch ? 'job-applied-query' : undefined}
        onClear={clearSearch} />
    </div>
  );
  const applied = <AppliedFilters fallback={narrow ? filterTriggerRef : desktopTrigger}
    onMore={narrow ? openSheet : undefined}
    items={criteria.map(item => ({
      ...item,
      value: item.key === 'priority' && !narrow ? item.value + ' öncelik' : item.value,
      remove: () => onApply(item.key === 'status'
        ? { status: filters.status === 'COMPLETED' || filters.status === 'CANCELLED' ? 'closed' : 'active' }
        : { [item.key]: undefined }),
    }))} />;

  function changeNote(key: keyof AdvancedDraft) {
    if (advanced[key] === advancedFromFilters(filters)[key]) return null;
    const value = key === 'followUpOnly' && filters.followUp ? 'yalnız takip işleri'
      : criteria.find(item => item.key === key)?.value;
    return <FilterDraftNote applied={value ?? 'filtre yok'} />;
  }

  const advancedFields = (
    <div className="job-filter-secondary">
      <div className="field-group"><label htmlFor="job-priority">Öncelik</label>
        {changeNote('priority')}
        <select id="job-priority" value={advanced.priority} onChange={(event) => setAdvanced({ ...advanced, priority: event.target.value })}>
          <option value="">Tümü</option>
          {Object.entries(priorities).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select></div>
      <div className="field-group"><label htmlFor="job-type">İş türü</label>
        {changeNote('type')}
        <select id="job-type" value={advanced.type} onChange={(event) => setAdvanced({ ...advanced, type: event.target.value })}>
          <option value="">Tümü</option>
          {Object.entries(jobTypeLabels).map(([value, label]) =>
            <option key={value} value={value}>{label}</option>)}
        </select></div>
      {(narrow || expanded) && user.role !== 'STAFF' && <div className="job-filter-select">
        <label htmlFor="job-assignee">Sorumlu personel</label>
        {changeNote('assignedTo')}
        <StaffSelect id="job-assignee" user={user} includeInactive onRevalidate={onRevalidate}
          invalid={!!errors.assignedTo} describedBy={errors.assignedTo ? 'job-assignee-error' : undefined}
          value={advanced.assignedTo} onChange={assignedTo => setAdvanced(current => ({ ...current, assignedTo }))} />
        {errors.assignedTo && <p className="field-error" id="job-assignee-error" role="alert">{errors.assignedTo}</p>}
      </div>}
      {(narrow || expanded) && <div className="job-filter-select">
        <label htmlFor="job-customer">Müşteri</label>
        {changeNote('customerId')}
        {customerAccess ? <span role="alert" className="field-error">
          {customerAccess === 401 ? 'Oturum doğrulanamadı.' : 'Müşteri listesini görüntüleme yetkiniz yok.'}{' '}
          <button type="button" className="inline-action" onClick={() => setCustomerAccess(null)}>Tekrar dene</button>
        </span> : <CustomerSearchSelect id="job-customer" allowClear value={advanced.customerId}
          onChange={customerId => setAdvanced(current => ({ ...current, customerId }))}
          invalid={!!errors.customerId} describedBy={errors.customerId ? 'job-customer-error' : undefined}
          filterContext={{ onAccessError: status => {
            setCustomerAccess(status);
            if (status === 401) onRevalidate?.();
          } }} />}
        {errors.customerId && <p className="field-error" id="job-customer-error" role="alert">{errors.customerId}</p>}
      </div>}
      {filters.overdue && draftStatus === 'active' && !advanced.followUpOnly
        ? <p className="filter-draft-note">Geciken işlerde tarih aralığı seçilemez.</p>
        : <>
      <div className="field-group">
        <WheelDateTimeField
          mode="date"
          id="job-due-after"
          value={advanced.dueAfter}
          onChange={(value) => setAdvanced({ ...advanced, dueAfter: value })}
          label="Başlangıç tarihi"
        />
        {changeNote('dueAfter')}
      </div>
      <div className="field-group">
        <WheelDateTimeField
          mode="date"
          id="job-due-before"
          value={advanced.dueBefore}
          onChange={(value) => setAdvanced({ ...advanced, dueBefore: value })}
          label="Bitiş tarihi"
        />
        {changeNote('dueBefore')}
      </div>
      </>}
      <div className="job-filter-checkbox">
        <div className="form-checkbox-row">
          <input id="job-follow-up" type="checkbox" checked={advanced.followUpOnly}
            onChange={event => setAdvanced({ ...advanced, followUpOnly: event.currentTarget.checked })} />
          <label htmlFor="job-follow-up">Yalnız takip işleri</label>
        </div>
        {changeNote('followUpOnly')}
      </div>
    </div>
  );

  const modeRegion = (
    <div className="job-view-mode" data-job-view-mode="true">
      {boardSupported ? (
        <div className="job-view-switcher" role="group" aria-label="İş görünümü" data-job-view-switcher="true">
          <button
            type="button"
            className="job-view-switcher-option"
            aria-pressed={filters.view === 'list'}
            data-state={filters.view === 'list' ? 'current' : 'idle'}
            onClick={() => onViewChange('list')}
          >
            Liste
          </button>
          <button
            type="button"
            className="job-view-switcher-option"
            aria-pressed={filters.view === 'board'}
            data-state={filters.view === 'board' ? 'current' : 'idle'}
            onClick={() => onViewChange('board')}
          >
            Pano
          </button>
        </div>
      ) : (
        <p className="job-view-list-only" data-job-view-list-only="true">
          Görünüm: Liste · Yalnızca liste
        </p>
      )}
    </div>
  );

  if (narrow) {
    return (
      <div className="filter-region">
        <div className="job-filters job-filters--compact surface-flat" data-job-filters="compact">
          <form className="job-filter-compact-bar" role="search" onSubmit={submit}>
            <div className="job-search-controls">
              {searchControl}
              <button className={(draftSearch ? 'primary-button' : 'secondary-button') + ' job-search-submit'} type="submit"
                aria-label="Ara" title="Ara">
                <SignalGlyph name="search" size={18} />
              </button>
              <button
                ref={filterTriggerRef}
                type="button"
                className="secondary-button filter-sheet-trigger"
                aria-expanded={sheetOpen}
                aria-label={filterTriggerLabel}
                title={filterTriggerLabel}
                data-filter-count={activeCount}
                onClick={openSheet}
              >
                <SignalGlyph name="filter" size={18} />
                {activeCount > 0 && (
                  <span className="filter-sheet-trigger-count" aria-hidden="true" data-filter-badge="true">
                    {activeCount}
                  </span>
                )}
              </button>
            </div>
          </form>
          {applied}
          <FilterSheet
            open={sheetOpen}
            title="İş filtreleri"
            onDismiss={dismissSheet}
            onApply={applySheet}
            onClear={clearSheet}
            clearLabel="Tümünü temizle"
            hideClear={!hasFilters}
            clearHint={hasFilters && leavesView ? 'Tümünü temizlediğinizde Aktif işlere dönersiniz.' : undefined}
            returnFocusRef={filterTriggerRef}
          >
            <div className="field-group">
              <label htmlFor="job-status-sheet">Durum</label>
              {draftStatus !== (filters.status ?? 'active') &&
                <FilterDraftNote applied={statusNames[filters.status ?? 'active']} />}
              <select
                id="job-status-sheet"
                value={draftStatus}
                onChange={(event) => setDraftStatus(event.target.value as JobCardStatusFilter)}
              >
                <JobStatusOptions />
              </select>
            </div>
            {/* The Liste/Pano switch lives in the sheet on narrow shells so the
                first record stays in the first screen (DECISIONS.md UI-005). */}
            <div className="field-group job-filter-view">
              <span className="job-filter-view-label">Görünüm</span>
              {modeRegion}
            </div>
            {advancedFields}
          </FilterSheet>
        </div>
      </div>
    );
  }

  return (
    <div className="filter-region">
      <form className="job-filters surface-flat" role="search" data-job-filters="desktop" onSubmit={submit}>
        <div className="job-filter-primary">
          {searchControl}
          {boardSupported ? (
            <div className="field-group job-filter-view">
              <label htmlFor="job-view">Görünüm</label>
              <select
                id="job-view"
                value={filters.view}
                onChange={(event) => onViewChange(event.target.value as JobSearchState['view'])}
              >
                <option value="list">Liste</option>
                <option value="board">Pano</option>
              </select>
            </div>
          ) : (
            <div className="field-group job-filter-view" data-job-view-list-only="true">
              <p className="job-view-list-only">Görünüm: Liste · Yalnızca liste</p>
            </div>
          )}
          <div className="field-group job-filter-status">
            <label htmlFor="job-status">Durum</label>
            <select
              id="job-status"
              value={filters.status ?? 'active'}
              onChange={(event) => onChange('status', event.target.value as JobCardStatusFilter)}
            >
              <JobStatusOptions />
            </select>
          </div>
          <button className={(draftSearch ? 'primary-button' : 'secondary-button') + ' job-search-submit'} type="submit">Ara</button>
        </div>
        <div className="job-filter-disclosure-row">
          <button type="button" ref={desktopTrigger} className="secondary-button job-more-filters"
            aria-expanded={expanded} aria-controls="job-advanced" onClick={() => setExpanded(!expanded)}>
            Filtreler <span aria-hidden="true">{expanded ? '⌃' : '⌄'}</span>
          </button>
          {applied}
          {hasFilters && (
            <button type="button" className="secondary-button compact-button filter-reset" onClick={() => {
              desktopTrigger.current?.focus();
              clearSheet();
            }}>
              {leavesView ? 'Temizle ve Aktif işlere dön' : 'Tümünü temizle'}
            </button>
          )}
        </div>
        <div hidden={!expanded} id="job-advanced">{advancedFields}</div>
      </form>
    </div>
  );
}
