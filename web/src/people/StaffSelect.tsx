import { useEffect, useState } from 'react';

import { ApiError, type CurrentUser } from '../services/api';
import { listStaff } from '../services/people-api';
import { viewerKey } from '../services/viewer-key';
import { ServoraSelect } from '../ui/antd/ServoraSelect';
import { SignalGlyph } from '../ui/signal-icons';

type Props = {
  id: string;
  user: CurrentUser;
  value: string;
  onChange: (userId: string) => void;
  onRevalidate?: () => void;
  includeInactive?: boolean;
  invalid?: boolean;
  describedBy?: string;
};

type StaffOption = { value: string; label: string };
type StaffRead =
  | { kind: 'loading' }
  | { kind: 'ready'; options: StaffOption[] }
  | { kind: 'failed' | 'expired' | 'denied' };

/** Single user ID only. Assignment forms default to active staff. */
export function StaffSelect(props: Props) {
  if (props.user.role === 'STAFF') return null;
  const scope = props.includeInactive && props.user.role === 'ADMIN' ? 'all' : 'active';
  return <StaffOptions key={viewerKey(props.user) + scope} {...props} scope={scope} />;
}

function StaffOptions({ id, value, onChange, onRevalidate, scope, invalid, describedBy }: Props & { scope: 'active' | 'all' }) {
  const [read, setRead] = useState<StaffRead>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let current = true;
    void listStaff(scope).then(profiles => {
      if (!current) return;
      const options = profiles.filter(({ user }) => scope === 'all' || user.isActive)
        .map(({ user, region, title }) => ({
          value: user.id,
          label: [user.name, !user.isActive && 'Pasif', title, region].filter(Boolean).join(' · '),
        }));
      setRead({ kind: 'ready', options });
    }).catch(error => {
      if (!current) return;
      const status = error instanceof ApiError ? error.status : 0;
      setRead({ kind: status === 401 ? 'expired' : status === 403 ? 'denied' : 'failed' });
    });
    return () => { current = false; };
  }, [scope, attempt]);

  useEffect(() => {
    if (read.kind === 'expired') onRevalidate?.();
  }, [read, onRevalidate]);

  const options = read.kind === 'ready' ? read.options : [];
  const loading = read.kind === 'loading';
  const error = read.kind === 'denied' ? 'Personel listesini görüntüleme yetkiniz yok.'
    : read.kind === 'expired' ? 'Oturum doğrulanamadı.'
    : read.kind === 'failed' ? 'Personel listesi yüklenemedi.' : null;
  const message = error ?? (loading ? 'Personel yükleniyor…'
    : options.length === 0 ? 'Personel bulunamadı.' : null);
  return <>
    <ServoraSelect id={id} className="staff-select" showSearch allowClear
      prefix={<SignalGlyph name="search" size={16} />} placeholder="Personel ara"
      options={options} loading={loading} disabled={read.kind !== 'ready'}
      value={value || undefined}
      labelRender={() => options.find(option => option.value === value)?.label
        ?? (loading ? 'Personel yükleniyor…' : 'Seçili personel listede yok')}
      filterOption={(text, option) => String(option?.label ?? '').toLocaleLowerCase('tr-TR')
        .includes(text.trim().toLocaleLowerCase('tr-TR'))}
      notFoundContent="Personel bulunamadı."
      status={invalid ? 'error' : undefined} aria-invalid={invalid || undefined}
      aria-describedby={describedBy ?? (message ? id + '-message' : undefined)}
      onChange={next => onChange(next ?? '')} />
    {message && <span id={id + '-message'} className={error ? 'field-error' : 'field-status'}
      role={error ? 'alert' : 'status'}>
      {message}{' '}
      {(read.kind === 'failed' || read.kind === 'expired') &&
        <button type="button" className="inline-action" onClick={() => {
          setRead({ kind: 'loading' });
          setAttempt(previous => previous + 1);
        }}>Tekrar dene</button>}
    </span>}
  </>;
}
