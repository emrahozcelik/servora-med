import { useEffect, useState } from 'react';
import { ApiError } from '../services/api';
import { WheelDateTimeField } from '../ui/WheelDateTimeField';
import { getVisitTime, type VisitTimeInput } from './jobs-api';
import { preferenceReasons } from './meeting-labels';
import { isoInstantToLocalDateTime, localDateTimeToIso } from './scheduling';

type Suggestion = Awaited<ReturnType<typeof getVisitTime>>;
const when = (at: string) => new Date(at).toLocaleString('tr-TR', { dateStyle: 'medium', timeStyle: 'short' });

export function VisitTimePreference({ id, version, assignedTo, locked, editing, onEdit, onSave }: {
  id: string; version: number; assignedTo: string; locked: boolean; editing: boolean;
  onEdit: (value: boolean) => void; onSave: (input: VisitTimeInput) => void;
}) {
  const [result, setResult] = useState<Suggestion | 'error' | null>();
  const [reload, setReload] = useState(0);
  const [local, setLocal] = useState('');
  const [reason, setReason] = useState('');
  const [explanation, setExplanation] = useState('');
  useEffect(() => {
    let live = true;
    setResult(undefined);
    getVisitTime(id, version, assignedTo).then(value => {
      if (live) setResult(value);
    }, error => {
      if (live) setResult(error instanceof ApiError && ([403, 404].includes(error.status)
        || error.code === 'FOLLOW_UP_PROPOSAL_INVALID') ? null : 'error');
    });
    return () => { live = false; };
  }, [id, version, assignedTo, reload]);

  if (!result && !editing) return null;
  if (!result || result === 'error') return <div role="status">
    {result === 'error' && <>Takip zamanı alınamadı. <button type="button" className="secondary-button"
      disabled={locked} onClick={() => setReload(value => value + 1)}>Zamanı yenile</button></>}
    {editing && <button type="button" className="secondary-button" disabled={locked} onClick={() => onEdit(false)}>Vazgeç</button>}
  </div>;
  if (result.version !== version) return null;
  const { suggested, previous } = result;
  let selectedAt = '';
  try { if (local) selectedAt = localDateTimeToIso(local); } catch { /* Invalid or skipped local time. */ }
  const changed = selectedAt !== suggested;
  const valid = selectedAt && (!changed || (reason && (reason !== 'OTHER' || explanation.trim())));
  function start(at: string) {
    setLocal(isoInstantToLocalDateTime(at));
    setReason(at === previous?.at ? previous.reason ?? '' : '');
    setExplanation(at === previous?.at ? previous.explanation ?? '' : '');
    onEdit(true);
  }
  return <div className="field-group">
    <p>Önerilen zaman · {when(suggested)}</p>
    {previous && <p>{previous.current ? 'Kayıtlı tercih' : 'Önceki tercih'} · {when(previous.at)}</p>}
    <p className="form-help">Zaman tercihi müşteriyle kesinleşmiş randevu değildir.</p>
    {result.writable && !editing && <div className="form-actions">
      <button className="secondary-button" type="button" disabled={locked}
        onClick={() => start(previous?.at ?? suggested)}>Farklı zaman seç</button>
      {previous && previous.at !== suggested && <button className="secondary-button" type="button" disabled={locked}
        onClick={() => start(suggested)}>Önerilen zamana dön</button>}
    </div>}
    {editing && <fieldset disabled={locked}>
      <legend>Takip zamanı tercihi</legend>
      <WheelDateTimeField id="visit-preference" mode="datetime" label="Tercih edilen zaman"
        value={local} onChange={setLocal} />
      {changed && <div className="field-group">
        <label htmlFor="visit-time-reason">Değişiklik nedeni</label>
        <select id="visit-time-reason" value={reason} required onChange={e => setReason(e.target.value)}>
          <option value="">Seçin</option>
          {Object.entries(preferenceReasons).map(([code, label]) => <option key={code} value={code}>{label}</option>)}
        </select>
        {reason === 'OTHER' && <>
          <label htmlFor="visit-time-note">Nedeni açıklayın</label>
          <textarea id="visit-time-note" maxLength={240} required value={explanation}
            onChange={e => setExplanation(e.target.value)} />
        </>}
      </div>}
      <div className="form-actions">
        <button className="secondary-button" type="button" onClick={() => onEdit(false)}>Vazgeç</button>
        <button className="primary-button" type="button" disabled={!valid || !result.writable} onClick={() => onSave({
          clientActionId: crypto.randomUUID(), expectedVersion: version, timePreference: {
            contextId: result.contextId, selectedAt, reason: changed ? reason : null,
            explanation: changed && reason === 'OTHER' ? explanation.trim() : null,
          },
        })}>Tercihi kaydet</button>
      </div>
    </fieldset>}
  </div>;
}
