import { ListSearch } from '../ui/ListFilters';
import { useLiveSearch } from '../ui/live-search';
import { useEffect, useId, useState } from 'react';
import { listContacts, type Contact, type Paginated } from '../services/crm-api';
import type { SaleContact } from './sale-api';

/** Only reads the current customer's active contacts; historical selection stays explicit. */
type SaleContactSelectProps = {
  customerId: string; selected: SaleContact | null; onChange: (value: SaleContact | null) => void; disabled: boolean;
};

export function SaleContactSelect(props: SaleContactSelectProps) {
  return <ContactSearch key={props.customerId} {...props} />;
}

function ContactSearch({ customerId, selected, onChange, disabled }: SaleContactSelectProps) {
  const id = useId();
  const [query, setQuery] = useState('');
  const [draft, setDraft] = useState('');
  const [offset, setOffset] = useState(0);
  const [reload, setReload] = useState(0);
  const [result, setPage] = useState<Paginated<Contact> | null>(null);
  const [failed, setError] = useState(false);
  const pending = draft.trim() !== query;
  const page = pending ? null : result;
  const error = !pending && failed;
  function applyQuery(next: string) {
    setPage(null);
    setError(false);
    setQuery(next);
    setOffset(0);
  }
  const flush = useLiveSearch(draft.trim(), query, applyQuery);

  useEffect(() => {
    let active = true; setPage(null); setError(false);
    void listContacts(customerId, { status: 'active', q: query, limit: 20, offset }).then((value) => {
      if (active) setPage(value);
    }).catch(() => { if (active) setError(true); });
    return () => { active = false; };
  }, [customerId, query, offset, reload]);
  function choose(contact: Contact) {
    onChange({ id: contact.id, name: contact.name, title: contact.title });
  }

  return <div className="field-group">
    <label htmlFor={id}>Satışta görüşülen kişi (isteğe bağlı)</label>
    <select className="sale-contact-select" id={id} disabled={disabled || !page} value={selected?.id ?? ''} onChange={(event) => {
      if (!page || disabled) return;
      const contact = page.items.find((item) => item.id === event.target.value);
      if (contact) choose(contact);
      else if (!event.target.value) onChange(null);
    }}>
      <option value="">Belirtilmedi</option>
      {selected && !page?.items.some((item) => item.id === selected.id)
        && <option value={selected.id}>{selected.name} (kayıtlı seçim)</option>}
      {page?.items.map((contact) => <option key={contact.id} value={contact.id}>{[contact.name, contact.title].filter(Boolean).join(' · ')}</option>)}
    </select>
    <details className="sale-contact-search"><summary>İlgili kişilerde ara</summary>
      <label className="sr-only" htmlFor={id + '-search'}>İlgili kişilerde ara</label>
      <ListSearch id={id + '-search'} value={draft} disabled={disabled} onChange={setDraft}
        busy={!page && !error} onEnter={flush} onClear={() => {
          setDraft('');
          if (query) applyQuery('');
        }} />
      {query && page && page.items.length > 0 && (
        <ul className="sale-contact-matches" aria-label="Eşleşen kişiler">
          {page.items.map(contact => (
            <li key={contact.id}>
              <button type="button" disabled={disabled} aria-pressed={selected?.id === contact.id}
                onClick={() => choose(contact)}>
                {[contact.name, contact.title].filter(Boolean).join(' · ')}
              </button>
            </li>
          ))}
        </ul>
      )}
    </details>
    {page && !page.items.length && <p role="status">{query ? 'Sonuç bulunamadı' : 'İlgili kişi bulunamadı'}</p>}
    {!page && !error && <p role="status">İlgili kişiler yükleniyor…</p>}
    {error && <><p role="alert">İlgili kişiler yüklenemedi.</p><button type="button" className="secondary-button" disabled={disabled}
      onClick={() => setReload((v) => v + 1)}>Kişileri tekrar yükle</button></>}
    {page && (offset > 0 || offset + page.limit < page.total) && <nav aria-label="Satış kişileri sayfaları">
      <button type="button" className="secondary-button" disabled={disabled || offset === 0} onClick={() => { setPage(null); setOffset(Math.max(0, offset - page.limit)); }}>Önceki kişiler</button>
      <button type="button" className="secondary-button" disabled={disabled || offset + page.limit >= page.total} onClick={() => { setPage(null); setOffset(offset + page.limit); }}>Sonraki kişiler</button>
    </nav>}
  </div>;
}
