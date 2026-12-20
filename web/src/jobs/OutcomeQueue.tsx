import { useEffect, useState } from 'react';
import { keepOutcomeFocusVisible } from './outcome-focus';
import { Link } from 'react-router-dom';
import { paths } from '../paths';
import { boolean, items, object, request, string } from '../services/api';
import { useRealtimeInvalidation } from '../realtime/RealtimeProvider';

const phases = {
  AWAITING_MANAGER: 'Yönetici kararı bekleniyor',
  AWAITING_STAFF: 'Personelin sonuç kaydı bekleniyor',
  EXPIRED: 'Takip için yeni plan kararı bekleniyor',
  HELD: 'Takip için randevu saati ayrıldı',
};

function parseQueue(raw: unknown) {
  return {
    more: boolean(object(raw).more, 'more'),
    rows: items(raw).map(entry => {
      const row = object(entry);
      const phase = string(row.phase, 'phase');
      if (!Object.hasOwn(phases, phase)) throw new Error('İnceleme durumu geçersiz.');
      return { id: string(row.id, 'id'), title: string(row.title, 'title'), phase, retracted: row.retracted === true };
    }),
  };
}

// Separate from the filtered job counts. Opening the card always refreshes authority.
export function OutcomeQueue() {
  const [offset, setOffset] = useState(0);
  const [retry, setRetry] = useState(0);
  const [page, setPage] = useState<ReturnType<typeof parseQueue> | 'failed'>();
  useEffect(() => {
    const controller = new AbortController();
    setPage(undefined);
    void request(`/api/job-cards/outcome-reviews?offset=${offset}`, { signal: controller.signal })
      .then(parseQueue).then(data => {
        if (controller.signal.aborted) return;
        if (offset && !data.rows.length) setOffset(0);
        else setPage(data);
      }).catch(() => { if (!controller.signal.aborted) setPage('failed'); });
    return () => controller.abort();
  }, [retry, offset]);
  // A new request, answer or closure changes who is expected to act. The list
  // re-reads on the accepted outcome resource key instead of a page reload.
  useRealtimeInvalidation(['outcome-reviews'], () => setRetry(n => n + 1));
  if (!page) return null;
  if (page === 'failed') return <button ref={keepOutcomeFocusVisible} type="button" className="secondary-button"
    onClick={() => setRetry(n => n + 1)}>Bekleyen incelemeleri yeniden yükle</button>;
  if (!page.rows.length) return null;
  return <section ref={keepOutcomeFocusVisible} className="intervention-summary" aria-label="Bekleyen sonuçlandırma incelemeleri">
    <h2>Bekleyen sonuçlandırma incelemeleri</h2>
    {Object.entries(phases).map(([phase,label])=>{
      const rows=page.rows.filter(row=>row.phase===phase);
      return rows.length ? <div key={phase} className="outcome-queue-group">
        <h3>{label}</h3>
        <ul>{rows.map(row=><li key={row.id}><Link to={paths.job(row.id)}>{row.title}
          {row.retracted && ' · Personel yanıtını geri çekti'}</Link></li>)}</ul>
      </div> : null;
    })}
    {offset > 0 && <button type="button" className="secondary-button"
      onClick={() => setOffset(n => Math.max(0, n-5))}>Önceki incelemeler</button>}
    {page.more && <button type="button" className="secondary-button"
      onClick={() => setOffset(n => n+5)}>Sonraki incelemeler</button>}
  </section>;
}
