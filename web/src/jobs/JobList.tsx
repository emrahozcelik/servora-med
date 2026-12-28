import { Link } from 'react-router-dom';
import type { JobMembership } from './job-search';
import type { CurrentUser } from '../services/api';
import { EmptyState } from '../ui/antd/EmptyState';
import { LoadingSkeleton } from '../ui/antd/LoadingSkeleton';
import { ResultState } from '../ui/antd/ResultState';
import { ServoraListPagination } from '../ui/antd/ServoraPagination';
import type { JobCardListItem, Paginated } from './jobs-api';
import { JobRow, type JobCommandIntent } from './JobRow';

export type JobListState =
  | { kind: 'loading' }
  | { kind: 'ready'; page: Paginated<JobCardListItem> }
  | { kind: 'error'; code: string; message: string; retryable: boolean };

const scopeTitles: Record<JobMembership['kind'], string> = {
  active: 'Aktif iş yok', overdue: 'Geciken iş yok', followUp: 'Planlanmış takip işi yok',
  approval: 'Onay bekleyen iş yok', revision: 'Düzeltme istenen iş yok',
  closed: 'Biten iş yok', unscoped: 'İş kaydı yok',
};

export function JobList({ state, user, hasFilters, onRetry, onOffsetChange, onCommand,
  membership = 'active', query, onEdit, onClearQuery, activeHref }: {
  membership?: JobMembership['kind'];
  query?: string;
  onEdit?: () => void;
  onClearQuery?: () => void;
  activeHref?: string;
  state: JobListState;
  user: CurrentUser;
  hasFilters: boolean;
  onRetry: () => void;
  onOffsetChange: (offset: number) => void;
  onCommand: (intent: JobCommandIntent) => void;
}) {
  if (state.kind === 'loading') {
    return (
      <div className="job-results" data-job-results-state="loading">
        <LoadingSkeleton title="İşler yükleniyor" headingLevel={2} rows={3} />
      </div>
    );
  }

  if (state.kind === 'error') {
    const offline = state.code === 'NETWORK_ERROR';
    const forbidden = state.code === 'FORBIDDEN';
    return (
      <div className="job-results" data-job-results-state={forbidden ? 'forbidden' : 'error'}>
        <ResultState
          status={forbidden ? '403' : 'error'}
          title={forbidden ? 'Bu alana erişim yetkiniz yok' : offline ? 'Sunucuya ulaşılamadı' : 'İşler yüklenemedi'}
          description={forbidden ? undefined : offline
            ? 'Liste seçimleriniz korundu. Bağlantınızı kontrol edip tekrar deneyin.' : state.message}
          headingLevel={2}
          action={state.retryable && !forbidden ? (
            <button className="secondary-button" type="button" onClick={onRetry}>
              Tekrar dene
            </button>
          ) : undefined}
        />
      </div>
    );
  }

  const { page } = state;
  const title = query ? `“${query}” için sonuç yok`
    : hasFilters ? 'Seçilen filtrelere uygun iş yok'
    : membership === 'overdue' && user.role === 'STAFF' ? 'Geciken işiniz yok' : scopeTitles[membership];
  return (
    <div className="job-results" data-job-results-state={page.items.length === 0 ? (hasFilters ? 'filtered-empty' : 'empty') : 'ready'}>
      {page.items.length === 0 ? (
        <EmptyState
          title={title}
          description={query && onEdit ? 'Aramanız ve seçilen filtrelerle eşleşen iş bulunamadı.' : undefined}
          action={hasFilters ? <div className="empty-list-actions">
            {query && onClearQuery && <button type="button" className="secondary-button"
              onClick={onClearQuery}>Aramayı temizle</button>}
            {onEdit && <button type="button" className="primary-button" onClick={onEdit}>Filtreleri düzenle</button>}
          </div> : membership !== 'active' && activeHref
            ? <Link className="secondary-button" to={activeHref}>Aktif işleri göster</Link> : undefined}
          headingLevel={2}
        />
      ) : (
        <ul className="structured-job-list">
          {page.items.map((job) => (
            <li key={job.id}>
              <JobRow job={job} user={user} onCommand={onCommand} />
            </li>
          ))}
        </ul>
      )}
      <ServoraListPagination
        label="İş sayfaları"
        itemName="iş"
        total={page.total}
        offset={page.offset}
        pageSize={page.limit}
        onOffsetChange={onOffsetChange}
      />
    </div>
  );
}
