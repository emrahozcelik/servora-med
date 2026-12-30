import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';

import { paths } from '../paths';
import { ApiError, type CurrentUser } from '../services/api';
import { EmptyState } from '../ui/antd/EmptyState';
import { LoadingSkeleton } from '../ui/antd/LoadingSkeleton';
import { ResultState } from '../ui/antd/ResultState';
import { ServoraListPagination } from '../ui/antd/ServoraPagination';
import { lastListPageOffset } from '../ui/pagination';
import { jobCardStatusLabel } from './job-labels';
import { getVisitHistory, type HistoryVisit } from './visit-history';

function visitLabel(visit: HistoryVisit) {
  if (visit.cycle) return visit.cycle.ended ? 'Sonlandırıldı' : 'Sürüyor';
  if (visit.source === 'UNKNOWN_LEGACY') return 'Eski kaydın rutin bağlantısı doğrulanamadı';
  if (visit.source === 'NON_ROUTINE') return visit.kind === 'FOLLOW_UP' ? 'Tek seferlik takip' : 'Tek seferlik görüşme';
  switch (visit.status) {
    case 'NEW': case 'ACCEPTED': return 'İlk ziyaret planlandı';
    case 'IN_PROGRESS': return 'İlk ziyaret sürüyor';
    case 'WAITING_APPROVAL': return 'İlk ziyaret değerlendirmede';
    case 'REVISION_REQUESTED': return 'İlk ziyaret için düzeltme istendi';
    case 'CANCELLED': return 'İlk ziyaret iptal edildi';
    case 'INVALIDATED': return 'İlk ziyaret geçersiz kılındı';
    case 'COMPLETED': return 'İlk ziyaret tamamlandı';
  }
}

function VisitLink({ visit }: { visit: HistoryVisit }) {
  return <div>
    <Link to={paths.job(visit.id)}>{visit.title}</Link>
    <p>{visit.source === 'HISTORICAL_MEMBER' && 'Geçmiş ziyaret · '}{visit.assignee} · {jobCardStatusLabel(visit.status)}
      {visit.scheduledAt && <> · <time dateTime={visit.scheduledAt}>{new Date(visit.scheduledAt)
        .toLocaleString('tr-TR', { dateStyle: 'medium', timeStyle: 'short' })}</time></>}</p>
  </div>;
}

type Result = Awaited<ReturnType<typeof getVisitHistory>> | 'loading' | 'unavailable' | 'invalid' | 'error';

export function CustomerVisitHistory({ customerId, user, revision }: { customerId: string; user: CurrentUser; revision: number }) {
  const { role, id } = user;
  const [page, setPage] = useState({ offset: 0 });
  const [response, setResponse] = useState<{ revision: number; result: Result }>();
  const result = response?.revision === revision ? response.result : 'loading';
  // Avoid adding a transient section on servers without this optional reader.
  const [showLoading, setShowLoading] = useState(false);
  function load(offset: number) {
    setShowLoading(true);
    setResponse(undefined);
    setPage({ offset });
  }
  useEffect(() => {
    const abort = new AbortController();
    const delay = window.setTimeout(() => setShowLoading(true), 300);
    const finish = (result: Result) => {
      window.clearTimeout(delay);
      setResponse({ revision, result });
    };
    getVisitHistory(customerId, { id, role }, page.offset, abort.signal).then(data => {
      if (abort.signal.aborted) return;
      const last = lastListPageOffset(data.total);
      if (page.offset > last) return load(last);
      finish(data);
    }, error => {
      if (abort.signal.aborted) return;
      if (error instanceof ApiError && [401, 403, 404].includes(error.status)) return finish('unavailable');
      finish(error instanceof ApiError && ['MEETING_SOURCE_INTEGRITY_VIOLATION', 'INVALID_RESPONSE'].includes(error.code)
        ? 'invalid' : 'error');
    });
    return () => {
      window.clearTimeout(delay);
      abort.abort();
    };
  }, [customerId, id, role, page, revision]);
  if (result === 'unavailable' || (result === 'loading' && !showLoading)) return null;
  return <section className="record-section visit-history" aria-labelledby="visit-history-title">
    <h2 id="visit-history-title">Ziyaret döngüleri</h2>
    {result === 'loading' && <LoadingSkeleton headingLevel={3} title="Ziyaretler yükleniyor…" rows={2} />}
    {(result === 'error' || result === 'invalid') && <ResultState headingLevel={3} status="error"
      title={result === 'invalid' ? 'Ziyaret geçmişi doğrulanamadı.' : 'Ziyaret geçmişi yüklenemedi.'}
      description={result === 'invalid' ? 'Sorun sürerse yöneticinize bildirin.' : undefined}
      action={<button className="secondary-button" type="button" onClick={() => load(page.offset)}>Tekrar dene</button>} />}
    {typeof result === 'object' && <>
      {!result.total ? <EmptyState headingLevel={3} title="Görüntüleyebileceğiniz ziyaret döngüsü yok." />
        : <ul className="job-history-list">{result.groups.map(([first, ...others]) =>
          <li key={first.id} className="job-history-row">
            <div>
              <strong>{visitLabel(first)}</strong>
              <VisitLink visit={first} />
              {others.length > 0 && <details>
                <summary>İlgili ziyaretler</summary>
                {others.map(visit => <VisitLink key={visit.id} visit={visit} />)}
              </details>}
            </div>
          </li>)}</ul>}
      <ServoraListPagination label="Ziyaret geçmişi sayfaları" itemName="ziyaret" total={result.total}
        offset={page.offset} onOffsetChange={load} />
    </>}
  </section>;
}
