import { PressedFilterStrip } from './PressedFilterStrip';

export type PeopleStatusFilter = 'active' | 'inactive' | 'all';

const options: ReadonlyArray<{ value: PeopleStatusFilter; label: string }> = [
  { value: 'active', label: 'Aktif' },
  { value: 'inactive', label: 'Pasif' },
  { value: 'all', label: 'Tümü' },
];

/** Active / inactive / all selector shared by the user list and the staff directory. */
export function PeopleStatusFilter({ value, onChange, label }: {
  value: PeopleStatusFilter; onChange: (next: PeopleStatusFilter) => void; label: string;
}) {
  return <PressedFilterStrip className="people-filters" label={label} options={options} value={value} onChange={onChange} />;
}
