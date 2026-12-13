import { useLayoutEffect, useRef, useState } from 'react';
import type { Contact, ContactFields } from './services/crm-api';

const labels = { name: 'Ad soyad', title: 'Görev veya unvan', phone: 'Telefon', email: 'E-posta' };
type Field = keyof ContactFields;
type Source = 'draft' | 'latest';
const fields = Object.keys(labels) as Field[];

function normalized(field: Field, value: string | null) {
  const trimmed = value?.trim() || null;
  return field === 'email' ? trimmed?.toLowerCase() ?? null : trimmed;
}

export function compareFields(base: ContactFields, draft: ContactFields, latest: ContactFields) {
  return fields.map(field => {
    const original = normalized(field, base[field]);
    const mine = normalized(field, draft[field]);
    const current = normalized(field, latest[field]);
    const source = mine === current ? 'same' : mine === original ? 'latest' : current === original ? 'draft' : 'choose';
    return { field, source, changed: original !== mine || original !== current } as const;
  });
}

export type Comparison = { draft: ContactFields; latest: Contact };
export function ContactComparison({ base, draft, latest, onReturn, onApply }: Comparison & {
  base: Contact;
  onReturn: () => void;
  onApply: (values: ContactFields) => void;
}) {
  const title = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => { title.current?.focus(); }, []);
  const [choices, setChoices] = useState<Partial<Record<Field, Source>>>({});
  const rows = compareFields(base, draft, latest).filter(row => row.changed);
  const conflicts = rows.filter(row => row.source === 'choose');
  const ready = conflicts.every(({ field }) => choices[field]);
  const display = (value: string | null) => value?.trim() || 'Boş bırakıldı';
  function apply() {
    if (!ready) return;
    const merged = { ...draft };
    for (const { field, source } of rows) {
      if (source === 'latest' || source === 'same' || choices[field] === 'latest') {
        Object.assign(merged, { [field]: latest[field] });
      }
    }
    onApply(merged);
  }
  return <section className="contact-compare" aria-labelledby="compare-title">
    <h2 id="compare-title" tabIndex={-1} ref={title}>Değişiklikleri karşılaştır</h2>
    <p>{conflicts.length ? 'İki tarafın da değiştirdiği her alan için bir değer seçin.' :
      'Seçim gerekmiyor. Forma aktarılacak bilgileri kontrol edin.'}</p>
    {conflicts.map(({ field }) => <fieldset key={field}>
      <legend>{labels[field]} · Hangisi kalsın?</legend>
      <span>Formu açtığınızda — {display(base[field])}</span>
      <div className="contact-options">{(['draft', 'latest'] as const).map(source =>
        <label key={source}>
          <input type="radio" name={field} checked={choices[field] === source}
            onChange={() => setChoices({ ...choices, [field]: source })} />
          <span>{source === 'draft' ? 'Taslağım' : 'Güncel kayıt'}<strong>{display((source === 'draft' ? draft : latest)[field])}</strong></span>
        </label>)}</div>
    </fieldset>)}
    <dl>{rows.map(({ field, source }) => source === 'choose' ? null :
      <div key={field}><dt>{labels[field]}<span>{source === 'same' ? 'İki kayıtta aynı' : source === 'draft' ? 'Taslağınızdan' : 'Güncel kayıttan'}</span></dt>
        <dd>{display((source === 'draft' ? draft : latest)[field])}</dd></div>)}</dl>
    {latest.isPrimary !== base.isPrimary && <p>{latest.isPrimary ? 'Artık birincil kişi.' : 'Artık birincil kişi değil.'}</p>}
    {latest.isActive !== base.isActive && <p>{latest.isActive ? 'Kişi artık aktif.' : 'Kişi artık pasif.'}</p>}
    <p>Forma aktarmak bilgileri kaydetmez. Son adımda bilgileri kontrol edebilirsiniz.</p>
    <div className="form-actions">
      <button type="button" className="secondary-button" onClick={onReturn}>Taslağa dön</button>
      <button type="button" className="primary-button" disabled={!ready} onClick={apply}>Forma aktar</button>
    </div>
  </section>;
}
