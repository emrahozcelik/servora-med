import { useLayoutEffect, useRef, useState } from 'react';
import { ApiError } from '../services/api';
import { createContact } from '../services/crm-api';
import { PhoneInput } from '../ui/PhoneInput';
import { isTrPhoneMaskComplete } from '../ui/phone';
import { isAmbiguousMutationError } from './mutation-attempt-error';

type Props = {
  customerId: string;
  customer?: string;
  busy: boolean;
  onBusy: (busy: boolean) => void;
  onCancel: () => void;
  onRefresh: (message: string, selected?: string) => void;
  onDenied: (status: number) => void;
};

export function CallbackContactForm({ customerId, customer, busy, onBusy, onCancel, onRefresh, onDenied }: Props) {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [error, setError] = useState('');
  const [invalid, setInvalid] = useState<'name' | 'phone'>();
  function clearError() {
    setInvalid(undefined);
    setError('');
  }
  const active = useRef(false);
  const inFlight = useRef(false);
  const panel = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);

  async function save() {
    if (inFlight.current) return;
    if (!name.trim() || !isTrPhoneMaskComplete(phone)) {
      setInvalid(!name.trim() ? 'name' : 'phone');
      setError(!name.trim() ? 'İrtibatın adını girin.' : 'Alan koduyla birlikte geçerli bir Türkiye numarası girin.');
      panel.current?.querySelector<HTMLInputElement>(!name.trim() ? '#callback-name' : '#callback-phone')?.focus();
      return;
    }
    inFlight.current = true;
    panel.current?.focus();
    onBusy(true);
    clearError();
    try {
      const created = await createContact(customerId, {
        name: name.trim(), phone, title: null, email: null, rejectDuplicatePhone: true,
      });
      if (!active.current) return;
      if (created.customerId !== customerId) throw new Error('Contact mismatch');
      onRefresh('İrtibat kaydedildi. Telefonun kaynağını ve müşteri teyidini girin.', created.id);
    } catch (caught) {
      if (!active.current) return;
      if (caught instanceof ApiError && [401, 403, 404].includes(caught.status)) {
        onDenied(caught.status);
      } else if (caught instanceof ApiError && caught.code === 'CONTACT_PHONE_EXISTS') {
        onRefresh('Numara CRM’de kayıtlı. Uygunsa listeden seçin. Listede yoksa farklı bir irtibat kullanın.');
      } else if (isAmbiguousMutationError(caught)) {
        // Never repeat a CRM write on a lost response. Reconcile by reading.
        onRefresh('Kaydın sonucu doğrulanamadı. Yeniden eklemeden önce irtibat listesini kontrol edin.');
      } else {
        inFlight.current = false;
        onBusy(false);
        setError(caught instanceof ApiError ? caught.message : 'İrtibat kaydedilemedi.');
      }
    }
  }

  return (
    <div ref={panel} tabIndex={-1} className="callback-fields callback-editor" role="group" aria-label="Yeni irtibat">
      <strong>Yeni irtibat{customer && ' · ' + customer}</strong>
      <p>Ad ve telefon zorunlu. Bu adım işi onaylamaz. Vazgeçseniz de irtibat CRM’de kalır.</p>
      <label className="field-group">Ad soyad
        <input required id="callback-name" autoComplete="off" value={name} disabled={busy}
          aria-invalid={invalid === 'name' || undefined}
          aria-describedby={invalid === 'name' ? 'callback-contact-error' : undefined}
          onChange={e => { setName(e.target.value); if (!invalid || (invalid === 'name' && e.target.value.trim())) clearError(); }} />
      </label>
      <label className="field-group">Telefon
        <PhoneInput required mode="tr" name="callbackPhone" id="callback-phone" disabled={busy}
          invalid={invalid === 'phone'} describedBy={invalid === 'phone' ? 'callback-contact-error' : undefined}
          onChange={value => { setPhone(value); if (!invalid || (invalid === 'phone' && isTrPhoneMaskComplete(value))) clearError(); }} />
      </label>
      {error && <p id="callback-contact-error" className="field-error" role="alert">{error}</p>}
      <div className="form-actions">
        <button type="button" className="secondary-button" onClick={onCancel} disabled={busy}>Eklemeyi iptal et</button>
        <button id="callback-save" type="button" className="primary-button" disabled={busy} onClick={() => void save()}>
          {busy ? 'Kaydediliyor…' : 'CRM’ye kaydet'}
        </button>
      </div>
    </div>
  );
}
