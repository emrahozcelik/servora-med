import { PhoneInput } from './ui/PhoneInput';
import { ListSearch } from './ui/ListFilters';
import { viewerKey } from './services/viewer-key';
import { useEffect, useRef, useState, type FormEvent, type MouseEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';

import { AvatarEditor } from './settings/AvatarEditor';
import { UserAvatar } from './ui/antd/UserAvatar';
import { userAvatarSrc } from './services/avatar-api';
import { canAccessRoute } from './shell/route-access';
import { paths } from './paths';
import { canonicalJobSearchParams, isValidJobFilterUuid } from './jobs/job-search';
import { jobCardStatusLabel, jobTypeLabels } from './jobs/job-labels';
import { useRealtimeInvalidation } from './realtime/RealtimeProvider';
import { ApiError, type CurrentUser } from './services/api';
import { createRequestGate } from './services/request-gate';
import {
  getOwnStaffProfile, getStaffProfile, listOwnStaffJobs, listOwnWeeklyReports, listStaff,
  listStaffJobs, listStaffWeeklyReports, listUsers, updateStaffProfile,
  type JobHistoryItem, type ManagedUser, type StaffProfile, type WeeklyReportHistoryItem,
} from './services/people-api';
import { downloadWeeklyReportSubmissionPdf } from './jobs/weekly-report-api';
import { saveBlobAs } from './services/file-download';
import type { Paginated } from './services/crm-api';
import { StaffOperationalReportScreen } from './reports/StaffOperationalReport';
import { StaffConfidentialNotesSection } from './StaffConfidentialNotes';
import { PageHeader } from './ui/PageHeader';
import { formatCalendarDay, formatCalendarRange } from './ui/calendar-date';
import { useSetRouteRuntimeLabel } from './shell/resolved-identity';
import { LoadingSkeleton } from './ui/antd/LoadingSkeleton';
import { EmptyState } from './ui/antd/EmptyState';
import { SessionReadError } from './ui/SessionReadError';
import { ResultState } from './ui/antd/ResultState';
import { isInteractiveTarget } from './ui/clickable-card';
import { PeopleStatusFilter } from './ui/PeopleStatusFilter';
import { PressedFilterStrip, type PressedFilterOption } from './ui/PressedFilterStrip';
import { ServoraListPagination } from './ui/antd/ServoraPagination';
import { DEFAULT_LIST_PAGE_SIZE, lastListPageOffset } from './ui/pagination';
import { samePathname } from './navigation/unsaved-changes';
import { useGuardedForm } from './navigation/form-changes';

const counterLabels = { open: 'Açık işler', waitingApproval: 'Onay bekliyor', revisionRequested: 'Düzeltme istendi', completedThisMonth: 'Bu ay tamamlandı', overdue: 'Geciken' } as const;

function ProfileFacts({ profile }: { profile: StaffProfile }) { return <dl className="profile-facts"><div><dt>Unvan</dt><dd>{profile.title || 'Belirtilmedi'}</dd></div><div><dt>Telefon</dt><dd>{profile.phone || 'Belirtilmedi'}</dd></div><div><dt>Bölge</dt><dd>{profile.region || 'Belirtilmedi'}</dd></div><div><dt>Yönetici</dt><dd>{profile.managerName || 'Atanmadı'}</dd></div></dl>; }

type StaffHistoryStatus = 'open' | 'completed' | 'all';

const staffHistoryOptions: readonly PressedFilterOption<StaffHistoryStatus>[] = [
  { value: 'all', label: 'Tümü' },
  { value: 'open', label: 'Açık' },
  { value: 'completed', label: 'Tamamlanan' },
];

function historyOffset(value: string | null) {
  const offset = Number(value);
  return Number.isSafeInteger(offset) && offset > 0 && offset % 20 === 0 ? offset : 0;
}

export function StaffJobHistory({ actor, staffUserId }: { actor: CurrentUser; staffUserId: string }) {
  const [params, setParams] = useSearchParams();
  const scope = params.get('history');
  const status: StaffHistoryStatus = scope === 'open' || scope === 'completed' ? scope : 'all';
  const offset = historyOffset(params.get('jobOffset'));
  function changePage(nextStatus: StaffHistoryStatus, nextOffset: number) {
    const next = new URLSearchParams(params);
    if (nextStatus === 'all') next.delete('history');
    else next.set('history', nextStatus);
    if (nextOffset) next.set('jobOffset', String(nextOffset));
    else next.delete('jobOffset');
    setParams(next, { replace: true });
  }
  const [page, setPage] = useState<Paginated<JobHistoryItem> | null>(null);
  const [loading, setLoading] = useState(true); const [error, setError] = useState('');
  const requestGate = useRef(createRequestGate());
  const load = async (nextStatus = status, offset = 0) => {
    const generation = requestGate.current.next();
    setLoading(true); setError('');
    try {
      const result = actor.role === 'STAFF'
        ? await listOwnStaffJobs({ status: nextStatus, limit: 20, offset })
        : await listStaffJobs(staffUserId, { status: nextStatus, limit: 20, offset });
      if (!requestGate.current.isCurrent(generation)) return;
      setPage(result);
    } catch (caught) {
      if (requestGate.current.isCurrent(generation)) {
        setError(caught instanceof Error ? caught.message : 'İş geçmişi yüklenemedi.');
      }
    } finally {
      if (requestGate.current.isCurrent(generation)) setLoading(false);
    }
  };
  useEffect(() => {
    void load(status, offset);
    return () => { requestGate.current.next(); };
  }, [actor.role, staffUserId, status, offset]);
  useRealtimeInvalidation([`staff-profile:${staffUserId}`], () => { void load(status, offset); });
  const items = page?.items ?? [];
  const hasNext = page ? page.offset + page.items.length < page.total : false;
  const hasPrevious = (page?.offset ?? 0) > 0;
  return <section className="record-section staff-job-history" aria-labelledby="staff-job-history-title">
    <div className="section-heading"><h2 id="staff-job-history-title">İş geçmişi</h2><span>{page?.total ?? '…'} kayıt</span></div>
    <PressedFilterStrip
      className="people-filters"
      label="Personel iş geçmişi kapsamı"
      options={staffHistoryOptions}
      value={status}
      onChange={value => changePage(value, 0)}
    />
    {loading && <p className="muted-copy" aria-busy="true">İş geçmişi yükleniyor…</p>}
    {!loading && error && <p className="form-error" role="alert">{error}</p>}
    {!loading && !error && items.length === 0 && <p className="muted-copy">Görüntüleyebileceğiniz iş kaydı bulunmuyor.</p>}
    {!loading && !error && items.length > 0 && <ul className="job-history-list">{items.map((job) => <li key={job.id} className="job-history-row">
      <div><Link to={paths.job(job.id)}>{job.title}</Link>{job.followUp && <span className="follow-up-badge">Takip</span>}
        <p>{jobTypeLabels[job.type]} · {job.customer?.name ?? 'Müşterisiz iş'} · {jobCardStatusLabel(job.status)}</p></div>
      <time dateTime={job.completedAt ?? job.scheduledAt ?? job.createdAt}>{new Date(job.completedAt ?? job.scheduledAt ?? job.createdAt).toLocaleDateString('tr-TR')}</time>
    </li>)}</ul>}
    {(hasPrevious || hasNext) && <div className="pagination-actions"><button type="button" className="secondary-button" disabled={!hasPrevious || loading} onClick={() => changePage(status, Math.max(0, (page?.offset ?? 0) - (page?.limit ?? 20)))}>Önceki</button>
      <button type="button" className="secondary-button" disabled={!hasNext || loading} onClick={() => changePage(status, (page?.offset ?? 0) + (page?.limit ?? 20))}>Daha fazla göster</button></div>}
  </section>;
}

const counterFilters = {
  open: { status: 'openWork' },
  waitingApproval: { status: 'WAITING_APPROVAL' },
  revisionRequested: { status: 'REVISION_REQUESTED' },
  completedThisMonth: { status: 'completedThisMonth' },
  overdue: { overdue: 'true' },
} satisfies Record<keyof typeof counterLabels, Record<string, string>>;

function StaffCounters({ profile, actor }: { profile: StaffProfile; actor?: CurrentUser }) {
  const { user, counters } = profile;
  // A malformed assignee would be stripped by the workspace, widening the result.
  const linked = actor?.organizationId === user.organizationId && isValidJobFilterUuid(user.id)
    && (actor.role !== 'STAFF' || actor.id === user.id);
  return <section className="staff-operations" aria-labelledby="counter-title">
    <h2 id="counter-title">Operasyon özeti</h2>
    <dl className="counter-grid">
      {(Object.keys(counterLabels) as Array<keyof typeof counterLabels>).map(key => {
        const params = new URLSearchParams({ assignedTo: user.id, ...counterFilters[key] });
        return <div key={key} data-counter={key} data-positive={counters[key] > 0}>
          <dt>{linked ? <Link to={`${paths.jobs}?${canonicalJobSearchParams(params)}`}>
            {counterLabels[key]}
          </Link> : counterLabels[key]}</dt>
          <dd>{counters[key]}</dd>
        </div>;
      })}
    </dl>
    {linked && actor.role !== 'STAFF' && <nav className="staff-related" aria-label="Personel operasyonları">
      <Link to={`${paths.customers}?assignedStaffUserId=${user.id}`}>Sorumlu olduğu müşteriler</Link>
      {user.isActive && canAccessRoute('calendar', actor) &&
        <Link to={`${paths.calendar}?assignedTo=${user.id}`}>Ziyaret ve plan takvimi</Link>}
      <Link to={`${paths.jobs}?assignedTo=${user.id}&followUp=only`}>Aktif takip işleri</Link>
    </nav>}
  </section>;
}

export function OwnStaffProfileView({ profile, actor, onRevalidate }: { onRevalidate?: () => void; profile: StaffProfile; actor?: CurrentUser }) {
  return <main className="workspace own-staff-profile">
    <PageHeader eyebrow="" fallbackTitle={profile.user.name} />
    <ProfileFacts profile={profile} /><StaffCounters profile={profile} actor={actor} />
    {actor && <StaffJobHistory actor={actor} staffUserId={profile.user.id} />}
    {actor && <StaffWeeklyReportHistory actor={actor} staffUserId={profile.user.id} />}
    <StaffOperationalReportScreen onRevalidate={onRevalidate} embedded showCurrentWorkloadMetrics={false} />
  </main>;
}

/**
 * Personnel-profile Weekly Report history. A read model over canonical
 * WeeklyReports: every canonical lifecycle status is shown, a report with zero
 * submissions is a valid row (no PDF action), and the PDF action always targets
 * the latest immutable submission seq.
 *
 * `dueDate` is the server's calendar date and is formatted via the shared
 * Turkish calendar helper. A null `dueDate` means no deadline was ever set on
 * the report's JobCard, so the row simply omits the label rather than inventing
 * a placeholder. `completedAt` is a real instant (the report JobCard's approval
 * time) and is rendered as `Tamamlandı <date>` only when the report actually
 * reached that state.
 */
export function StaffWeeklyReportHistory({ actor, staffUserId }: { actor: CurrentUser; staffUserId: string }) {
  const [params, setParams] = useSearchParams();
  const offset = historyOffset(params.get('weeklyOffset'));
  function changePage(nextOffset: number) {
    const next = new URLSearchParams(params);
    if (nextOffset) next.set('weeklyOffset', String(nextOffset));
    else next.delete('weeklyOffset');
    setParams(next, { replace: true });
  }
  const [page, setPage] = useState<Paginated<WeeklyReportHistoryItem> | null>(null);
  const [loading, setLoading] = useState(true); const [error, setError] = useState('');
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [downloadError, setDownloadError] = useState('');
  const requestGate = useRef(createRequestGate());
  const load = async (offset = 0) => {
    const generation = requestGate.current.next();
    setLoading(true); setError('');
    try {
      const result = actor.role === 'STAFF'
        ? await listOwnWeeklyReports({ limit: 20, offset })
        : await listStaffWeeklyReports(staffUserId, { limit: 20, offset });
      if (!requestGate.current.isCurrent(generation)) return;
      setPage(result);
    } catch (caught) {
      if (requestGate.current.isCurrent(generation)) {
        setError(caught instanceof Error ? caught.message : 'Haftalık rapor geçmişi yüklenemedi.');
      }
    } finally {
      if (requestGate.current.isCurrent(generation)) setLoading(false);
    }
  };
  useEffect(() => {
    void load(offset);
    return () => { requestGate.current.next(); };
  }, [actor.role, staffUserId, offset]);
  useRealtimeInvalidation([`staff-profile:${staffUserId}`], () => { void load(offset); });
  async function download(item: WeeklyReportHistoryItem) {
    const seqNo = item.latestSubmissionSeqNo;
    if (seqNo === null || downloadingId !== null) return;
    setDownloadingId(item.reportId); setDownloadError('');
    try {
      const { blob, fileName } = await downloadWeeklyReportSubmissionPdf(item.jobCardId, seqNo);
      saveBlobAs(blob, fileName);
    } catch (caught) {
      setDownloadError(caught instanceof Error ? caught.message : 'PDF indirilemedi.');
    } finally { setDownloadingId(null); }
  }
  const items = page?.items ?? [];
  const hasNext = page ? page.offset + page.items.length < page.total : false;
  const hasPrevious = (page?.offset ?? 0) > 0;
  return <section className="record-section staff-weekly-reports" aria-labelledby="staff-weekly-reports-title">
    <div className="section-heading"><h2 id="staff-weekly-reports-title">Haftalık Raporlar</h2><span>{page?.total ?? '…'} kayıt</span></div>
    {loading && <p className="muted-copy" aria-busy="true">Haftalık raporlar yükleniyor…</p>}
    {!loading && error && <p className="form-error" role="alert">{error}</p>}
    {downloadError && <p className="form-error" role="alert">{downloadError}</p>}
    {!loading && !error && items.length === 0 && <p className="muted-copy">Görüntüleyebileceğiniz haftalık rapor bulunmuyor.</p>}
    {!loading && !error && items.length > 0 && <ul className="job-history-list">{items.map((item) => <li key={item.reportId} className="job-history-row">
      <div>
        <Link to={paths.job(item.jobCardId)}>{formatCalendarRange(item.periodStart, item.periodEnd)}</Link>
        <p>{item.removedAt ? 'Kaldırıldı · Geçmiş kayıt' : jobCardStatusLabel(item.status)} · {item.submissionCount === 0 ? 'Gönderim yok' : `${item.submissionCount} gönderim`}
          {item.latestSubmittedAt ? ` · Son gönderim ${new Date(item.latestSubmittedAt).toLocaleDateString('tr-TR')}` : ''}
          {item.dueDate ? ` · Teslim son tarihi ${formatCalendarDay(item.dueDate)}` : ''}
          {item.completedAt ? ` · Tamamlandı ${new Date(item.completedAt).toLocaleDateString('tr-TR')}` : ''}</p>
      </div>
      {item.latestSubmissionSeqNo === null
        ? <span className="muted-copy">PDF yok</span>
        : <button type="button" className="secondary-button" disabled={downloadingId !== null}
            onClick={() => void download(item)}>{downloadingId === item.reportId ? 'PDF hazırlanıyor…' : 'PDF indir'}</button>}
    </li>)}</ul>}
    {(hasPrevious || hasNext) && <div className="pagination-actions">
      <button type="button" className="secondary-button" disabled={!hasPrevious || loading} onClick={() => changePage(Math.max(0, (page?.offset ?? 0) - (page?.limit ?? 20)))}>Önceki</button>
      <button type="button" className="secondary-button" disabled={!hasNext || loading} onClick={() => changePage((page?.offset ?? 0) + (page?.limit ?? 20))}>Daha fazla göster</button>
    </div>}
  </section>;
}

function openCardIfEmpty(
  event: MouseEvent<HTMLElement>,
  open: ((id: string) => void) | undefined,
  id: string,
) {
  if (!open || isInteractiveTarget(event.target)) return;
  open(id);
}

const emptyFilters = { query: '', region: '', manager: '' };
type DirectoryFilters = typeof emptyFilters;

export function StaffDirectoryView({ filters, onFiltersChange, profiles, onOpen, statusFilter = 'active', onStatusFilterChange, isFiltering = false, pageOffset, onPageChange }: {
  profiles: StaffProfile[];
  filters?: DirectoryFilters;
  onFiltersChange?: (value: DirectoryFilters) => void;
  onOpen: (id: string) => void;
  statusFilter?: PeopleStatusFilter;
  /** Provided for Admin only; Manager is limited to active staff by the server. */
  onStatusFilterChange?: (next: PeopleStatusFilter) => void;
  isFiltering?: boolean;
  pageOffset: number;
  onPageChange: (offset: number) => void;
}) {
  const [localFilters, setLocalFilters] = useState(emptyFilters);
  const current = filters ?? localFilters;
  const setFilters = onFiltersChange ?? setLocalFilters;
  function update(next: DirectoryFilters) {
    onPageChange(0);
    setFilters(next);
  }
  const regions = new Set<string>();
  const managers = new Map<string, string>();
  for (const profile of profiles) {
    if (profile.region) regions.add(profile.region);
    if (profile.managerUserId && profile.managerName) managers.set(profile.managerUserId, profile.managerName);
  }
  const activeRegion = current.region && regions.has(current.region) ? current.region : '';
  const activeManager = current.manager && managers.has(current.manager) ? current.manager : '';
  useEffect(() => {
    // Forget missing choices after a refresh so later data cannot reactivate them.
    if (isFiltering || (current.region === activeRegion && current.manager === activeManager)) return;
    setFilters({ ...current, region: activeRegion, manager: activeManager });
    onPageChange(0);
  }, [isFiltering, current, activeRegion, activeManager, setFilters, onPageChange]);
  const query = current.query.trim().toLocaleLowerCase('tr-TR');
  const hasActiveFilters = Boolean(query || activeRegion || activeManager);
  const visible = profiles.filter(({ user, region, managerUserId }) =>
    (!activeRegion || activeRegion === region) &&
    (!activeManager || activeManager === managerUserId) &&
    (!query || [user.name, region].some(value => value?.toLocaleLowerCase('tr-TR').includes(query))));
  const boundedOffset = Math.min(pageOffset, lastListPageOffset(visible.length));
  const emptyTitle = statusFilter === 'inactive' ? 'Pasif personel profili yok'
    : statusFilter === 'all' ? 'Personel profili yok' : 'Aktif personel profili yok';
  return <main className="workspace staff-directory">
    <PageHeader fallbackTitle="Personel" />
    <div className="staff-toolbar">
      {onStatusFilterChange && <PeopleStatusFilter value={statusFilter} onChange={(next) => { update(emptyFilters); onStatusFilterChange(next); }} label="Personel durumu" />}
      {!isFiltering && profiles.length > 0 && <div className="staff-search" role="search" aria-label="Personel filtreleri">
        <div className="staff-query">
          <label className="sr-only" htmlFor="staff-query">Ad veya bölge</label>
          <ListSearch id="staff-query" className="form-control" placeholder="Personel veya bölge ara"
            value={current.query} onChange={query => update({ ...current, query })}
            onClear={() => update({ ...current, query: '' })} />
        </div>
        <label className="staff-choice">Bölge
          <select value={activeRegion} onChange={event => update({ ...current, region: event.target.value })}>
            <option value="">Tümü</option>
            {[...regions].sort((a, b) => a.localeCompare(b, 'tr')).map(region => <option key={region}>{region}</option>)}
          </select>
        </label>
        <label className="staff-choice">Yönetici
          <select value={activeManager} onChange={event => update({ ...current, manager: event.target.value })}>
            <option value="">Tümü</option>
            {[...managers].sort((a, b) => a[1].localeCompare(b[1], 'tr')).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select>
        </label>
        <button type="button" className="secondary-button" disabled={!hasActiveFilters} onClick={() => update(emptyFilters)}>Temizle</button>
      </div>}
    </div>
    {isFiltering ? <p role="status" aria-live="polite" aria-busy="true" className="muted-copy">Seçilen personel listesi yükleniyor…</p>
      : profiles.length === 0 ? <EmptyState title={emptyTitle}
        description={statusFilter === 'all' ? 'Aktif ve pasif profiller burada görünür.' : undefined} />
      : visible.length === 0 ? <EmptyState title="Filtrelere uygun personel bulunamadı" />
      : <div className="staff-results">
        <div className="staff-columns" aria-hidden="true">
          <span>Personel</span><span>Unvan ve bölge</span><span>Yönetici</span><span>İş yükü</span>
        </div>
        <ul className="people-list">
          {visible.slice(boundedOffset, boundedOffset + DEFAULT_LIST_PAGE_SIZE).map((profile) => <li key={profile.id}>
            <article className="people-row people-list-card" data-staff-id={profile.user.id}
              onClick={(event) => openCardIfEmpty(event, onOpen, profile.user.id)}>
              <div className="people-identity">
                <span aria-hidden="true"><UserAvatar userId={profile.user.id} name={profile.user.name}
                  src={userAvatarSrc(profile.user.id, profile.user.avatarVersion)} /></span>
                <div className="staff-name">
                  <h2><Link className="people-title-link" to={paths.staffProfile(profile.user.id)}>{profile.user.name}</Link></h2>
                  {!profile.user.isActive && <span className="staff-inactive">Pasif</span>}
                </div>
              </div>
              <div className="staff-position">
                <span>{profile.title || 'Unvan belirtilmedi'}</span>
                {profile.region && <span className="staff-region">{profile.region}</span>}
              </div>
              <div className="staff-manager">
                {profile.managerName ? <><strong>Yönetici</strong> {profile.managerName}</> : 'Yönetici atanmadı'}
              </div>
              <div className="staff-counts">
                <span>{profile.counters.open} açık</span>
                <span>{profile.counters.waitingApproval} onay bekliyor</span>
                {profile.counters.overdue > 0 && <span className="staff-late"><svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round">
                  <path d="M12 3 2 21h20L12 3Z M12 9v5m0 2v2" />
                </svg> {profile.counters.overdue} geciken</span>}
              </div>
            </article>
          </li>)}
        </ul>
      </div>}
    {!isFiltering && <ServoraListPagination total={visible.length} offset={boundedOffset} label="Personel sayfaları" itemName="personel" onOffsetChange={onPageChange} />}
  </main>;
}

/**
 * `onBack` stays in the public props for the routed callers, but the hierarchy
 * return is owned by PageHeader's ReturnLink (`‹ Personel`); the legacy
 * `Listeye dön` button was a duplicate of it (UI audit F-13, DESIGN.md
 * "Mobile ReturnLink").
 */
export function StaffProfileEditView({ profile: initial, actor, managers, onChanged, onOpenReport }: { profile: StaffProfile; actor?: CurrentUser; managers: ManagedUser[]; onBack?: () => void; onChanged: (profile: StaffProfile) => void; onOpenReport?: () => void }) {
  const [profile, setProfile] = useState(initial); const [error, setError] = useState(''); const [notice, setNotice] = useState(''); const [pending, setPending] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [notesMounted, setNotesMounted] = useState(false);
  // UI-GUARD-001 phase 5: profile edits exist only in this form until saved.
  const form = useGuardedForm(pending, 'Personel profili', { sameRecord: samePathname });
  // Keep the original edit version until the draft is saved or discarded.
  const conflict = initial.version > profile.version && form.dirty;
  useEffect(() => {
    if (!pending && !form.dirty && initial.version >= profile.version) setProfile(initial);
  }, [initial, profile.version, pending, form.dirty]);
  async function submit(event: FormEvent<HTMLFormElement>) { event.preventDefault(); if (conflict) return; setPending(true); setError(''); const data = new FormData(event.currentTarget);
    try { const updated = await updateStaffProfile(profile.user.id, { expectedVersion: profile.version, title: String(data.get('title') ?? '') || null,
      phone: String(data.get('phone') ?? '') || null, region: String(data.get('region') ?? '') || null, managerUserId: String(data.get('managerUserId') ?? '') || null });
      form.guard.saved(); form.reset();
      setProfile(updated); onChanged(updated); setNotice('Personel profili güncellendi.'); }
    catch (e) { setError(e instanceof Error ? e.message : 'Profil güncellenemedi.'); } finally { setPending(false); } }
  const user = initial.user;
  const sameTeam = actor?.organizationId === user.organizationId && user.role === 'STAFF';
  const canOpenAccount = sameTeam && actor?.role === 'ADMIN';
  const canMessage = sameTeam && user.isActive && actor && actor.role !== 'STAFF' && canAccessRoute('messages', actor);
  const lastLogin = user.lastLoginAt && new Date(user.lastLoginAt);
  return <main className="people-form staff-profile-detail">
    <PageHeader fallbackTitle={user.name}
      titlePrefix={<span className="staff-avatar" aria-hidden="true">
        <UserAvatar userId={user.id} name={user.name} size="large" src={userAvatarSrc(user.id, user.avatarVersion)} />
      </span>}
      titleSuffix={<span className="staff-status" data-active={user.isActive}>{user.isActive ? 'Aktif' : 'Pasif'}</span>}
      description={<>{[profile.title, profile.region].filter(Boolean).map((part, i) => <span key={i}>{part} · </span>)}
        {lastLogin && Number.isFinite(lastLogin.getTime())
          ? <>Son giriş <time dateTime={user.lastLoginAt ?? undefined}>{lastLogin.toLocaleString('tr-TR', { dateStyle: 'medium', timeStyle: 'short' })}</time></>
          : 'Son giriş bilgisi yok'}</>}
      actions={onOpenReport || canOpenAccount || canMessage ? <>
        {canMessage && <Link className="primary-button" to={paths.messages} state={{ staffRecipientId: user.id }}>Mesaj gönder</Link>}
        {onOpenReport && <button type="button" className="secondary-button" onClick={onOpenReport}>Operasyon raporunu aç</button>}
        {canOpenAccount && <Link className="secondary-button" to={paths.user(user.id)}>Hesap ayarları</Link>}
      </> : undefined} />
    {canOpenAccount && user.isActive && (
      <details className="user-avatar-section">
        <summary>Profil fotoğrafı</summary>
        <AvatarEditor key={user.id} managed user={user} onChanged={(avatarVersion) => {
          const next = { ...initial, user: { ...user, avatarVersion } };
          onChanged(next);
        }} />
      </details>
    )}
    <StaffCounters profile={initial} actor={actor} />
    {conflict && <div className="form-error" role="alert">
      Profil başka bir işlemle değişti. Taslağınız korunuyor.
      <button type="button" className="secondary-button" onClick={() => {
        form.reset(); setProfile(initial); setError(''); setNotice('');
      }}>Taslağı sil ve güncel profili göster</button>
    </div>}
    {error && <div className="form-error" role="alert">{error}</div>}{notice && <div className="success-message" role="status">{notice}</div>}
    <div className="staff-profile-layout">
      <div className="staff-profile-main">
        <section className="staff-profile-summary" aria-label="Profil özeti">
          <h2>Profil bilgileri</h2>
          <dl className="record-facts staff-profile-facts">
            <div><dt>Unvan</dt><dd>{profile.title || 'Belirtilmedi'}</dd></div>
            <div><dt>E-posta</dt><dd>{user.email}</dd></div>
            <div><dt>Bölge</dt><dd>{profile.region || 'Belirtilmedi'}</dd></div>
            <div><dt>Yönetici</dt><dd>{profile.managerName || 'Atanmadı'}</dd></div>
            <div><dt>Telefon</dt><dd>{profile.phone || 'Belirtilmedi'}</dd></div>
          </dl>
        </section>
        <details className="staff-profile-edit-disclosure" open={editOpen}>
          <summary onClick={(event) => { event.preventDefault(); if (pending && editOpen) return; setEditOpen(!editOpen); }}>Profili düzenle</summary>
          <form key={profile.version} ref={form.ref} onSubmit={submit}><label className="field-group">Unvan<input name="title" defaultValue={profile.title ?? ''} disabled={pending} /></label>
            <label className="field-group">Telefon<PhoneInput mode="free" name="phone" defaultValue={profile.phone ?? ''} disabled={pending} /></label>
            <label className="field-group">Bölge<input name="region" defaultValue={profile.region ?? ''} disabled={pending} /></label>
            <label className="field-group">Yönetici<select name="managerUserId" defaultValue={profile.managerUserId ?? ''} disabled={pending}><option value="">Atanmadı</option>{managers.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}</select></label>
            <div className="form-actions">
            <button className="primary-button compact-button" type="submit" disabled={pending || conflict}>{pending ? 'Kaydediliyor…' : 'Profili kaydet'}</button></div></form>
        </details>
        {actor && actor.role !== 'STAFF' && <details className="staff-profile-notes-disclosure" onToggle={event => { if (event.currentTarget.open) setNotesMounted(true); }}>
          <summary>Gizli yönetim notları</summary>
          {notesMounted && <StaffConfidentialNotesSection staffUserId={profile.user.id} actor={actor} />}
        </details>}
      </div>
      <div className="staff-profile-work">
        {actor && <StaffJobHistory actor={actor} staffUserId={profile.user.id} />}
        {actor && <StaffWeeklyReportHistory actor={actor} staffUserId={profile.user.id} />}
      </div>
    </div></main>;
}

export function StaffProfileEditRoute(props: {
  profile: StaffProfile;
  actor?: CurrentUser;
  managers: ManagedUser[];
  onBack: () => void;
  onChanged: (profile: StaffProfile) => void;
  onOpenReport?: () => void;
}) {
  return <StaffProfileEditView key={props.profile.user.id} {...props} />;
}

type StaffProfilesScreenProps = {
  onRevalidate?: () => void;
  user: CurrentUser;
  initialStaffUserId?: string;
  onOpenProfile?: (staffUserId: string) => void;
  onProfileBack?: () => void;
  onOpenReport?: (staffUserId: string) => void;
};

export function StaffProfilesScreen(props: StaffProfilesScreenProps) {
  return <StaffProfilesScreenContent key={viewerKey(props.user)} {...props} />;
}

function StaffProfilesScreenContent(props: StaffProfilesScreenProps) {
  // Directory filters and position survive a profile change. Reads, pending
  // responses and permission failures belong to the individual destination.
  const [filters, setFilters] = useState(emptyFilters);
  const [pageOffset, setPageOffset] = useState(0);
  const [statusFilter, setStatusFilter] = useState<PeopleStatusFilter>('active');
  return <StaffDestination key={JSON.stringify([props.user.organizationId, props.user.id, props.user.role, props.initialStaffUserId])} {...props}
    filters={filters} setFilters={setFilters} pageOffset={pageOffset} setPageOffset={setPageOffset}
    statusFilter={statusFilter} setStatusFilter={setStatusFilter} />;
}

function StaffDestination({ user, onRevalidate, initialStaffUserId, onOpenProfile, onProfileBack, onOpenReport,
  filters, setFilters, pageOffset, setPageOffset, statusFilter, setStatusFilter }: StaffProfilesScreenProps & {
    filters: DirectoryFilters;
    setFilters: (value: DirectoryFilters) => void;
    pageOffset: number;
    setPageOffset: (value: number) => void;
    statusFilter: PeopleStatusFilter;
    setStatusFilter: (value: PeopleStatusFilter) => void;
  }) {
  const setRouteRuntimeLabel = useSetRouteRuntimeLabel();
  const [profiles, setProfiles] = useState<StaffProfile[]>([]); const [own, setOwn] = useState<StaffProfile | null>(null); const [selected, setSelected] = useState<StaffProfile | null>(null);
  useEffect(() => {
    setRouteRuntimeLabel(own?.user.name ?? selected?.user.name);
  }, [setRouteRuntimeLabel, own?.user.name, selected?.user.name]);
  const [managers, setManagers] = useState<ManagedUser[]>([]); const [loading, setLoading] = useState(true); const [error, setError] = useState('');
  const [denied, setDenied] = useState<401 | 403 | null>(null);
  const [reload, setReload] = useState(0);
  const [filterPending, setFilterPending] = useState(false);
  // A filter change keeps the directory (and the focused tab) mounted while reloading.
  const filterChangeRef = useRef(false);
  const realtimeResourceKeys = user.role === 'STAFF'
    ? [`staff-profile:${user.id}`]
    : initialStaffUserId
      ? [`staff-profile:${initialStaffUserId}`]
      : profiles.map((profile) => `staff-profile:${profile.user.id}`);
  useEffect(() => {
    let cancelled = false;
    if (denied) return;
    if (!filterChangeRef.current) setLoading(true);
    filterChangeRef.current = false; setError('');
    const failed = (e: unknown) => {
      if (cancelled) return;
      if (e instanceof ApiError && (e.status === 401 || e.status === 403)) {
        setProfiles([]); setSelected(null); setManagers([]); setOwn(null); setDenied(e.status);
      } else {
        if (e instanceof ApiError && e.status === 404) setSelected(null);
        setError(e instanceof Error ? e.message : 'Personel yüklenemedi.');
      }
    };
    if (user.role === 'STAFF') getOwnStaffProfile()
      .then(profile => { if (!cancelled) setOwn(profile); }).catch(failed)
      .finally(() => { if (!cancelled) setLoading(false); });
    else Promise.all([listStaff(user.role === 'ADMIN' ? statusFilter : 'active'), user.role === 'ADMIN' ? listUsers() : Promise.resolve([{ ...user, lastLoginAt: null, createdAt: '', updatedAt: '' } as ManagedUser]),
      initialStaffUserId ? getStaffProfile(initialStaffUserId) : Promise.resolve(null)])
      .then(([items, allUsers, initialProfile]) => { if (cancelled) return; setProfiles(items); setManagers(allUsers.filter((item) => item.role === 'MANAGER' && item.isActive)); setSelected(initialProfile); }).catch(failed).finally(() => { if (!cancelled) { setLoading(false); setFilterPending(false); } });
    return () => { cancelled = true; };
  }, [user, initialStaffUserId, reload, statusFilter, denied]);
  useRealtimeInvalidation(realtimeResourceKeys, () => { setReload((value) => value + 1); });
  if (denied === 401) return <main className="workspace">
    <SessionReadError headingLevel={1} onRevalidate={onRevalidate} onRetry={() => { setLoading(true); setDenied(null); }} />
  </main>;
  if (denied) return <main className="workspace"><ResultState status="403" headingLevel={1}
    title="Bu alana erişim yetkiniz yok" /></main>;
  if (selected) return <>
    {error && <div role="alert" className="form-error">{error}
      <button type="button" className="secondary-button" onClick={() => setReload(value => value + 1)}>Tekrar dene</button>
    </div>}
    <StaffProfileEditRoute profile={selected} actor={user} managers={managers} onBack={() => { setSelected(null); onProfileBack?.(); }} onChanged={(next) => { setSelected(next); setProfiles((all) => all.map((p) => p.id === next.id ? next : p)); }} onOpenReport={onOpenReport ? () => onOpenReport(selected.user.id) : undefined} />
  </>;
  if (loading) return <main className="workspace"><LoadingSkeleton headingLevel={1}
    title={initialStaffUserId ? 'Personel profili yükleniyor' : 'Personel bilgileri yükleniyor'} /></main>;
  if (error) return <main className="workspace"><ResultState status="error" title="Personel bilgileri yüklenemedi" description={error} headingLevel={1} action={<button className="secondary-button" type="button" onClick={() => { setError(''); setReload((value) => value + 1); }}>Tekrar dene</button>} /></main>;
  if (user.role === 'STAFF' && own) return <OwnStaffProfileView onRevalidate={onRevalidate} profile={own} actor={user} />;
  return <StaffDirectoryView filters={filters} onFiltersChange={setFilters} pageOffset={pageOffset} onPageChange={setPageOffset} profiles={profiles} statusFilter={statusFilter} isFiltering={filterPending}
    onStatusFilterChange={user.role === 'ADMIN' ? (next) => { filterChangeRef.current = true; setFilterPending(true); setStatusFilter(next); } : undefined}
    onOpen={(id) => { if (onOpenProfile) onOpenProfile(id); else void getStaffProfile(id).then(setSelected).catch((e) => setError(e instanceof Error ? e.message : 'Profil yüklenemedi.')); }} />;
}
