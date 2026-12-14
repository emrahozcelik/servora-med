import { useRef, type RefObject } from 'react';

export function ListSearch({ id, value, onChange, onClear, maxLength, describedBy }: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  onClear: () => void;
  maxLength?: number;
  describedBy?: string;
}) {
  const field = useRef<HTMLInputElement>(null);
  return <div className="list-search-field">
    <input ref={field} id={id} type="search" maxLength={maxLength} value={value}
      aria-describedby={describedBy} onChange={event => onChange(event.target.value)} />
    {value && <button type="button" aria-label="Aramayı temizle" onClick={() => {
      field.current?.focus();
      onClear();
    }}>×</button>}
  </div>;
}

export type AppliedFilter = { key: string; label: string; value: string; remove: () => void };

export function AppliedFilters({ items, fallback, onMore }: {
  items: AppliedFilter[];
  fallback: RefObject<HTMLElement | null>;
  onMore?: () => void;
}) {
  const group = useRef<HTMLDivElement>(null);
  if (!items.length) return null;
  const visible = onMore && items.length > 2 ? items.slice(0, 1) : items;
  return <div ref={group} className="applied-filters" role="group" aria-label="Uygulanan filtreler">
    {visible.map(({ key, label, value, remove }, index) => (
      <button key={key} type="button" aria-label={value + ', ' + label + ' filtresini kaldır'}
        onClick={() => {
          const buttons = group.current?.querySelectorAll<HTMLButtonElement>('button[data-filter-remove]');
          (buttons?.[index + 1] ?? buttons?.[index - 1] ?? fallback.current)?.focus();
          remove();
        }} data-filter-remove={key}>
        <span>{value}</span><span aria-hidden="true">×</span>
      </button>
    ))}
    {items.length > visible.length && <button type="button" onClick={onMore}>{items.length - visible.length} diğer filtre</button>}
  </div>;
}

export function FilterDraftNote({ applied }: { applied: string }) {
  return <span className="filter-draft-note">Taslak · Listede {applied}</span>;
}
