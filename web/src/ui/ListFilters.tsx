import { useRef, useState, type InputHTMLAttributes, type RefObject } from 'react';
import { SignalGlyph } from './signal-icons';

type SearchAttributes = Pick<InputHTMLAttributes<HTMLInputElement>,
  'name' | 'autoComplete' | 'className' | 'aria-label' | 'role' | 'aria-expanded' |
  'aria-autocomplete' | 'aria-controls' | 'aria-activedescendant'>;

export function ListSearch({ id, value, onChange, onClear, maxLength, describedBy, onEnter, busy, inputRef, disabled, placeholder, showClearText, ...attributes }: SearchAttributes & {
  id: string;
  value: string;
  onChange: (value: string) => void;
  onClear: () => void;
  onEnter?: () => void;
  busy?: boolean;
  inputRef?: RefObject<HTMLInputElement | null>;
  disabled?: boolean;
  placeholder?: string;
  showClearText?: boolean;
  maxLength?: number;
  describedBy?: string;
}) {
  const fallback = useRef<HTMLInputElement>(null);
  const field = inputRef ?? fallback;
  // Keep unfinished IME text out of URL changes and server requests.
  const [composition, setComposition] = useState<string | null>(null);
  return <div className="list-search-field">
    <SignalGlyph name="search" className="list-search-icon" size={18} />
    <input {...attributes} ref={field} id={id} type="search" enterKeyHint="search" maxLength={maxLength}
      placeholder={placeholder} disabled={disabled} value={composition ?? value}
      aria-busy={busy || undefined} aria-describedby={describedBy}
      onCompositionStart={event => setComposition(event.currentTarget.value)}
      onCompositionEnd={event => {
        setComposition(null);
        onChange(event.currentTarget.value);
      }}
      onChange={event => composition === null ? onChange(event.target.value) : setComposition(event.target.value)}
      onKeyDown={event => {
        if (event.key !== 'Enter' || event.nativeEvent.isComposing || composition !== null) return;
        event.preventDefault();
        onEnter?.();
      }} />
    {(composition ?? value) && <button disabled={disabled} type="button" aria-label="Aramayı temizle" onClick={() => {
      setComposition(null);
      field.current?.focus();
      onClear();
    }}>{showClearText ? 'Temizle' : '×'}</button>}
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
