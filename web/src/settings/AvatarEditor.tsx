import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { samePathname, useUnsavedChanges } from '../navigation/unsaved-changes';
import { removeUserAvatar, uploadUserAvatar } from '../services/avatar-api';
import { CompactConfirmationAction } from '../ui/antd/CompactConfirmationAction';
import { centeredCrop, prepareAvatarBlob, type AvatarCrop } from './avatar-image';

type AvatarPreview = {
  file: File;
  width: number;
  height: number;
  crop: AvatarCrop;
  blob: Blob;
  url: string;
};

type AvatarEditorProps = {
  user: { id: string; name: string; avatarVersion?: string | null; isActive: boolean };
  managed?: boolean;
  onChanged: (version: string | null) => void;
};

function previewUrl(blob: Blob) {
  return typeof URL.createObjectURL === 'function' ? URL.createObjectURL(blob) : '';
}

export function AvatarEditor({ user, managed = false, onChanged }: AvatarEditorProps) {
  const effectiveAvatarVersion = user.avatarVersion;
  const writing = useRef(false);
  const notify = useRef(onChanged);
  useEffect(() => { notify.current = onChanged; }, [onChanged]);
  const [preview, setPreview] = useState<AvatarPreview | null>(null);
  const [crop, setCrop] = useState(centeredCrop);
  const centered = crop.zoom === centeredCrop.zoom && crop.x === centeredCrop.x && crop.y === centeredCrop.y;
  const [processing, setProcessing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);
  const errorRef = useRef<HTMLDivElement>(null);
  // Keyboard focus follows the photo region's state: the button that started a
  // step unmounts when the step changes, so move focus to its successor.
  const [focusTarget, setFocusTarget] = useState<'save' | 'upload' | 'change' | null>(null);
  const saveButtonRef = useRef<HTMLButtonElement>(null);
  const uploadButtonRef = useRef<HTMLButtonElement>(null);
  const changeButtonRef = useRef<HTMLButtonElement>(null);

  const busy = processing || saving || removing;
  const guard = useUnsavedChanges(
    saving || removing ? 'saving' : user.isActive && (processing || preview) ? 'dirty' : null,
    'Profil fotoğrafı', { sameRecord: samePathname },
  );

  useEffect(() => {
    if (error) errorRef.current?.focus();
  }, [error]);

  useEffect(() => {
    if (!focusTarget || error) return;
    const target = { save: saveButtonRef, upload: uploadButtonRef, change: changeButtonRef }[focusTarget].current;
    if (target) { target.focus(); setFocusTarget(null); }
  }, [focusTarget, error, preview, effectiveAvatarVersion]);

  useEffect(() => {
    const url = preview?.url;
    return () => {
      if (url && typeof URL.revokeObjectURL === 'function') {
        URL.revokeObjectURL(url);
      }
    };
  }, [preview?.url]);

  // Always crop the original. Ignore late encodes after another edit or cancellation.
  useEffect(() => {
    if (!preview || preview.crop === crop) return;
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        const blob = await prepareAvatarBlob(preview.file, {}, crop);
        if (cancelled) return;
        setPreview({ ...preview, blob, crop, url: previewUrl(blob) });
      } catch (caught) {
        if (cancelled) return;
        setCrop(preview.crop);
        setError(caught instanceof Error ? caught.message : 'Kadraj hazırlanamadı.');
      }
    }, 120);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [preview, crop]);

  async function handleFileSelected(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setError('');
    setStatus('');
    setProcessing(true);
    try {
      let width = 0;
      let height = 0;
      const blob = await prepareAvatarBlob(file, {
        onDimensions: (w, h) => { width = w; height = h; },
      });
      const url = previewUrl(blob);
      setCrop(centeredCrop);
      setPreview({ file, width, height, crop: centeredCrop, blob, url });
      setFocusTarget('save');
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Görsel hazırlanamadı.');
    } finally {
      setProcessing(false);
    }
  }

  function handleCancelPreview() {
    if (saving) return;
    setPreview(null);
    setError('');
    setFocusTarget(effectiveAvatarVersion ? 'change' : 'upload');
  }

  async function handleSavePreview() {
    if (!preview || !user.isActive || writing.current || preview.crop !== crop) return;
    writing.current = true;
    setError('');
    setStatus('');
    setSaving(true);
    try {
      const result = await uploadUserAvatar(user.id, preview.blob);
      setPreview(null);
      setStatus('Profil fotoğrafı güncellendi.');
      setFocusTarget('change');
      notify.current(result.avatarVersion);
      guard.saved();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Profil fotoğrafı kaydedilemedi.');
    } finally {
      writing.current = false;
      setSaving(false);
    }
  }

  async function handleRemoveAvatar() {
    if (writing.current || !effectiveAvatarVersion) return;
    writing.current = true;
    setError('');
    setStatus('');
    setRemoving(true);
    try {
      await removeUserAvatar(user.id);
      setPreview(null);
      setStatus('Profil fotoğrafı kaldırıldı.');
      setFocusTarget('upload');
      notify.current(null);
      guard.saved();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Profil fotoğrafı kaldırılamadı.');
    } finally {
      writing.current = false;
      setRemoving(false);
    }
  }

  return (
    <section className="profile-photo-region" aria-label="Profil fotoğrafı">
      {error && <div className="form-error" role="alert" tabIndex={-1} ref={errorRef}>{error}</div>}
      {processing && <div className="profile-photo-status" role="status">Fotoğraf hazırlanıyor…</div>}
      {!processing && status && <div className="success-message" role="status">{status}</div>}
      {user.isActive && <input
        ref={fileInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        aria-label="Profil fotoğrafı dosyası seç"
        className="sr-only"
        tabIndex={-1}
        disabled={busy}
        onChange={(event) => void handleFileSelected(event)}
      />}
      {preview && user.isActive ? (
        <div className="profile-photo-preview-block">
          <div className="profile-photo-preview">
            <img className="avatar-crop-preview" src={preview.url} alt="Yeni profil fotoğrafı önizlemesi"
              aria-busy={preview.crop !== crop} />
            <fieldset className="avatar-crop-controls" disabled={saving}>
              <legend>Fotoğrafı kadrajla</legend>
              {(['zoom', 'x', 'y'] as const).map(axis => {
                const zoom = axis === 'zoom';
                const label = zoom ? 'Yakınlaştırma' : axis === 'x' ? 'Yatay konum' : 'Dikey konum';
                const fixed = crop.zoom === 100 && (axis === 'x' ? preview.width <= preview.height
                  : axis === 'y' && preview.height <= preview.width);
                const value = crop[axis];
                const text = zoom ? `%${value}` : value === 50 || fixed ? 'Orta'
                  : `${axis === 'x' ? (value < 50 ? 'Sol' : 'Sağ') : (value < 50 ? 'Üst' : 'Alt')} %${Math.abs(value - 50) * 2}`;
                return <label key={axis}>
                  <span>{label}</span><span aria-hidden="true">{text}</span>
                  <input type="range" min={zoom ? 100 : 0} max={zoom ? 300 : 100} step={zoom ? 5 : 1}
                    value={fixed ? 50 : value} aria-valuetext={text} disabled={fixed}
                    onChange={event => {
                      setError('');
                      setCrop({ ...crop, [axis]: event.target.valueAsNumber });
                    }} />
                </label>;
              })}
              <button type="button" className="ghost-button" disabled={centered}
                onClick={() => { setError(''); setCrop(centeredCrop); }}>Kadrajı sıfırla</button>
            </fieldset>
          </div>
          <div className="profile-photo-actions">
            <button type="button" className="secondary-button" disabled={saving} onClick={handleCancelPreview}>
              Vazgeç
            </button>
            <button ref={saveButtonRef} type="button" className="primary-button" disabled={saving || preview.crop !== crop} onClick={() => void handleSavePreview()}>
              {saving ? 'Kaydediliyor…' : 'Fotoğrafı kaydet'}
            </button>
          </div>
        </div>
      ) : effectiveAvatarVersion ? (
        <div className="profile-photo-actions">
          {user.isActive && <button
            ref={changeButtonRef}
            type="button"
            className="secondary-button"
            disabled={busy}
            onClick={() => fileInputRef.current?.click()}
          >
            Fotoğrafı değiştir
          </button>}
          <CompactConfirmationAction
            title="Profil fotoğrafı kaldırılsın mı?"
            triggerLabel="Fotoğrafı kaldır"
            confirmLabel="Fotoğrafı kaldır"
            cancelLabel="Vazgeç"
            destructive
            pending={removing}
            disabled={busy}
            onConfirm={() => void handleRemoveAvatar()}
          />
        </div>
      ) : (
        <div className="profile-photo-empty">
          {managed && <p className="text-muted">Profil fotoğrafı yok.</p>}
          {user.isActive && <>
            <p className="profile-photo-notice">
              {managed
                ? `${user.name} için yüklediğiniz fotoğraf kuruluştaki kullanıcılara gösterilir. Kullanıcı veya sistem yöneticisi fotoğrafı kaldırabilir. İşten ayrılışta fotoğraf silinir.`
                : 'Profil fotoğrafınız organizasyondaki kullanıcılara adınızın yanında gösterilir. Fotoğrafı istediğiniz zaman kaldırabilirsiniz; işten ayrılışınızda silinir.'}
            </p>
            <div className="profile-photo-actions">
              <button
                ref={uploadButtonRef}
                type="button"
                className="primary-button"
                disabled={busy}
                onClick={() => fileInputRef.current?.click()}
              >
                Fotoğraf yükle
              </button>
            </div>
          </>}
        </div>
      )}
    </section>
  );
}
