import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { Link } from 'react-router-dom';

import { validatePasswordChange } from '../PasswordChange';
import { samePathname, useUnsavedChanges } from '../navigation/unsaved-changes';
import { paths } from '../paths';
import { changePassword, type CurrentUser } from '../services/api';
import { removeUserAvatar, uploadOwnAvatar, userAvatarSrc } from '../services/avatar-api';
import { CompactConfirmationAction } from '../ui/antd/CompactConfirmationAction';
import { OperationalCard } from '../ui/antd/OperationalCard';
import { PageHeader } from '../ui/PageHeader';
import { RecordDescriptions } from '../ui/antd/RecordDescriptions';
import { SettingsTabs } from '../ui/antd/SettingsTabs';
import { UserAvatar } from '../ui/antd/UserAvatar';
import { centeredCrop, prepareAvatarBlob, type AvatarCrop } from './avatar-image';
import {
  NEW_PASSWORD_MAX_LENGTH,
  NEW_PASSWORD_MIN_LENGTH,
  PASSWORD_POLICY_HINT_TR,
} from '../ui/password-policy';
import { useWebPush } from '../web-push/WebPushProvider';
import { useInstallOpportunity } from '../install/InstallOpportunity';
import { AppleInstallSteps } from '../install/AppleInstallSteps';

const roleLabels = {
  ADMIN: 'Sistem yöneticisi',
  MANAGER: 'Yönetici',
  STAFF: 'Personel',
} as const;

const SETTINGS_TABS = [
  { key: 'profile', label: 'Profil', to: '/settings/profile' },
  { key: 'security', label: 'Güvenlik', to: '/settings/security' },
  { key: 'notifications', label: 'Bildirimler', to: '/settings/notifications' },
  { key: 'application', label: 'Uygulama', to: '/settings/application' },
];

const settingsLandingItems = [
  { key: 'profile', title: 'Profil', description: 'Hesap ve rol bilgilerinizi görüntüleyin.', to: paths.settingsProfile },
  { key: 'security', title: 'Güvenlik', description: 'Parolanızı güvenli biçimde değiştirin.', to: paths.settingsSecurity },
  { key: 'notifications', title: 'Bildirimler', description: 'Bu cihazdaki web bildirimlerini yönetin.', to: paths.settingsNotifications },
  { key: 'application', title: 'Uygulama', description: 'Dünya Dental uygulamasını bu cihaza ekleyin ve kurulum durumunu görüntüleyin.', to: paths.settingsApplication },
];

export function SettingsLandingPage({ user }: { user?: CurrentUser } = {}) {
  const isAdmin = user?.role === 'ADMIN';
  const showBackupRecovery = isAdmin && user?.capabilities?.backup === true;
  const landingItems = [
    ...settingsLandingItems,
    ...(isAdmin ? [{
      key: 'data-management',
      title: 'Veri Yönetimi',
      description: 'İş kayıtlarının yaşam döngüsünü tek bir yerden keşfedin.',
      to: paths.settingsDataManagement,
    }] : []),
    ...(showBackupRecovery ? [{
      key: 'backup-recovery',
      title: 'Yedekleme ve Kurtarma',
      description: 'Yönetici yedekleme durumunu, geçmişini ve zamanlamasını yönetin.',
      to: paths.settingsBackupRecovery,
    }] : []),
  ];
  return <main className="workspace settings-workspace">
    <PageHeader fallbackTitle="Ayarlar" />
    <nav className="settings-card-grid" aria-label="Ayar bölümleri">
      {landingItems.map((item) => (
        <Link key={item.key} to={item.to} className="settings-card-link">
          <OperationalCard title={item.title}>
            <small>{item.description}</small>
          </OperationalCard>
        </Link>
      ))}
    </nav>
  </main>;
}

type AvatarPreview = {
  file: File;
  width: number;
  height: number;
  crop: AvatarCrop;
  blob: Blob;
  url: string;
};

export function ProfileSettingsPage({
  user,
  onIdentityChanged,
}: {
  user: CurrentUser;
  onIdentityChanged?: () => void;
}) {
  const [avatarOverride, setAvatarOverride] = useState<{ base: string | null; value: string | null } | null>(null);
  const [preview, setPreview] = useState<AvatarPreview | null>(null);
  const [crop, setCrop] = useState(centeredCrop);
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

  const effectiveAvatarVersion =
    avatarOverride && avatarOverride.base === user.avatarVersion
      ? avatarOverride.value
      : user.avatarVersion;
  const avatarSrc = userAvatarSrc(user.id, effectiveAvatarVersion);
  const busy = processing || saving || removing;
  const guard = useUnsavedChanges(
    saving || removing ? 'saving' : processing || preview ? 'dirty' : null,
    'Profil fotoğrafı', { sameRecord: samePathname },
  );

  useEffect(() => {
    if (error) errorRef.current?.focus();
  }, [error]);

  useEffect(() => {
    if (!focusTarget || error) return;
    const target = { save: saveButtonRef, upload: uploadButtonRef, change: changeButtonRef }[focusTarget].current;
    if (target) { target.focus(); setFocusTarget(null); }
  }, [focusTarget, error, preview, avatarOverride]);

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
        setPreview({ ...preview, blob, crop, url: URL.createObjectURL(blob) });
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
      const url = typeof URL.createObjectURL === 'function' ? URL.createObjectURL(blob) : '';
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
    if (!preview || saving || preview.crop !== crop) return;
    setError('');
    setStatus('');
    setSaving(true);
    try {
      const result = await uploadOwnAvatar(user.id, preview.blob);
      setAvatarOverride({ base: user.avatarVersion, value: result.avatarVersion });
      setPreview(null);
      setStatus('Profil fotoğrafı güncellendi.');
      setFocusTarget('change');
      onIdentityChanged?.();
      guard.saved();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Profil fotoğrafı kaydedilemedi.');
    } finally {
      setSaving(false);
    }
  }

  async function handleRemoveAvatar() {
    if (removing || !effectiveAvatarVersion) return;
    setError('');
    setStatus('');
    setRemoving(true);
    try {
      await removeUserAvatar(user.id);
      setAvatarOverride({ base: user.avatarVersion, value: null });
      setPreview(null);
      setStatus('Profil fotoğrafı kaldırıldı.');
      setFocusTarget('upload');
      onIdentityChanged?.();
      guard.saved();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Profil fotoğrafı kaldırılamadı.');
    } finally {
      setRemoving(false);
    }
  }

  return <main className="workspace settings-workspace">
    <PageHeader fallbackTitle="Profil" />
    <SettingsTabs items={SETTINGS_TABS} activeKey="profile" ariaLabel="Ayar bölümleri" />
    <OperationalCard title="Profil bilgileri">
      <div className="profile-header">
        <UserAvatar name={user.name} size="large" src={avatarSrc} />
        <div>
          <strong>{user.name}</strong>
          <small className="text-muted">{roleLabels[user.role]}</small>
        </div>
      </div>
      <section className="profile-photo-region" aria-label="Profil fotoğrafı">
        {error && <div className="form-error" role="alert" tabIndex={-1} ref={errorRef}>{error}</div>}
        {processing && <div className="profile-photo-status" role="status">Fotoğraf hazırlanıyor…</div>}
        {!processing && status && <div className="success-message" role="status">{status}</div>}
        <input
          ref={fileInputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          aria-label="Profil fotoğrafı dosyası seç"
          className="sr-only"
          tabIndex={-1}
          disabled={busy}
          onChange={(event) => void handleFileSelected(event)}
        />
        {preview ? (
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
                <button type="button" className="ghost-button" disabled={crop === centeredCrop}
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
            <button
              ref={changeButtonRef}
              type="button"
              className="secondary-button"
              disabled={busy}
              onClick={() => fileInputRef.current?.click()}
            >
              Fotoğrafı değiştir
            </button>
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
            <p className="profile-photo-notice">
              Profil fotoğrafınız organizasyondaki kullanıcılara adınızın yanında gösterilir. Fotoğrafı istediğiniz zaman kaldırabilirsiniz; işten ayrılışınızda silinir.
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
          </div>
        )}
      </section>
      <RecordDescriptions
        ariaLabel="Profil bilgileri"
        items={[
          { key: 'email', label: 'E-posta', content: user.email },
          { key: 'role', label: 'Rol', content: roleLabels[user.role] },
        ]}
      />
      <small className="settings-hint">
        Ad, e-posta ve rol bilgileriniz kuruluş yöneticiniz tarafından yönetilir. Profil fotoğrafınızı kendiniz değiştirebilirsiniz.
      </small>
    </OperationalCard>
  </main>;
}

export function SecuritySettingsPage({ onSessionEnded }: { onSessionEnded: () => void }) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [changed, setChanged] = useState(false);
  const errorRef = useRef<HTMLDivElement>(null);
  useEffect(() => { if (error) errorRef.current?.focus(); }, [error]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    const data = new FormData(event.currentTarget);
    const currentPassword = String(data.get('currentPassword') ?? '');
    const newPassword = String(data.get('newPassword') ?? '');
    const confirmation = String(data.get('confirmation') ?? '');
    const validation = validatePasswordChange(currentPassword, newPassword, confirmation);
    if (validation) { setError(validation); return; }
    setPending(true);
    try {
      await changePassword({ currentPassword, newPassword });
      setChanged(true);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Parola değiştirilemedi.');
    } finally {
      setPending(false);
    }
  }

  if (changed) return <main className="workspace settings-workspace">
    <SettingsTabs items={SETTINGS_TABS} activeKey="security" ariaLabel="Ayar bölümleri" />
    {/* Changed-confirmation keeps its single legacy h1: it is a flow-terminal
        confirmation, not the route identity surface (PageHeader stays on the form state). */}
    <header className="workspace-heading"><div>
      <h1>Parolanız değiştirildi</h1>
    </div></header>
    <OperationalCard title="Parola değiştir">
      <p role="status">Yeni parolanızla yeniden giriş yapabilirsiniz.</p>
      <button type="button" className="primary-button" onClick={onSessionEnded}>Giriş ekranına dön</button>
    </OperationalCard>
  </main>;

  return <main className="workspace settings-workspace">
    <PageHeader fallbackTitle="Güvenlik" />
    <SettingsTabs items={SETTINGS_TABS} activeKey="security" ariaLabel="Ayar bölümleri" />
    <OperationalCard title="Parola değiştir">
      {error && <div className="form-error" role="alert" tabIndex={-1} ref={errorRef}>{error}</div>}
      <form onSubmit={submit}>
        <div className="field-group"><label htmlFor="settings-current-password">Mevcut parola</label>
          <input id="settings-current-password" name="currentPassword" type="password" autoComplete="current-password" required disabled={pending} /></div>
        <div className="field-group"><label htmlFor="settings-new-password">Yeni parola</label>
          <input id="settings-new-password" name="newPassword" type="password" autoComplete="new-password" minLength={NEW_PASSWORD_MIN_LENGTH} maxLength={NEW_PASSWORD_MAX_LENGTH} required disabled={pending} aria-describedby="settings-password-hint" />
          <p id="settings-password-hint" className="field-hint">{PASSWORD_POLICY_HINT_TR}</p></div>
        <div className="field-group"><label htmlFor="settings-password-confirmation">Yeni parolayı doğrulayın</label>
          <input id="settings-password-confirmation" name="confirmation" type="password" autoComplete="new-password" minLength={NEW_PASSWORD_MIN_LENGTH} maxLength={NEW_PASSWORD_MAX_LENGTH} required disabled={pending} /></div>
        <button className="primary-button" type="submit" disabled={pending}>{pending ? 'Değiştiriliyor…' : 'Parolayı değiştir'}</button>
      </form>
    </OperationalCard>
  </main>;
}

const capabilityLabels = {
  supported: 'Destekleniyor',
  unsupported: 'Desteklenmiyor',
} as const;

const permissionLabels = {
  granted: 'İzin verildi',
  denied: 'İzin reddedildi',
  default: 'Henüz sorulmadı',
  unsupported: 'Desteklenmiyor',
} as const;

export function NotificationSettingsPage() {
  const webPush = useWebPush();
  const canEnable = webPush.enabled === true
    && webPush.capability === 'supported'
    && webPush.permission !== 'denied';
  return <main className="workspace settings-workspace">
    <PageHeader fallbackTitle="Bildirimler" />
    <SettingsTabs items={SETTINGS_TABS} activeKey="notifications" ariaLabel="Ayar bölümleri" />
    <OperationalCard title="Cihaz bildirimleri">
      <h2 id="device-notifications-title" className="sr-only">Bu cihaz</h2>
      <dl className="profile-details">
        <div><dt>Tarayıcı desteği</dt><dd>{capabilityLabels[webPush.capability]}</dd></div>
        <div><dt>Tarayıcı izni</dt><dd>{permissionLabels[webPush.permission]}</dd></div>
        <div><dt>Bildirim durumu</dt><dd>{webPush.status?.subscription ? 'Açık' : 'Kapalı'}</dd></div>
      </dl>
      {webPush.error && <div className="form-error" role="alert">{webPush.error}</div>}
      {webPush.permission === 'denied' && <p className="field-hint">İzin tarayıcı ayarlarında reddedilmiş. Açmak için bu siteye ait bildirim iznini tarayıcınızdan değiştirin.</p>}
      {webPush.capability === 'unsupported' && <p className="field-hint">Bu tarayıcı veya çalışma biçimi web bildirimlerini desteklemiyor.</p>}
      {webPush.status?.subscription
        ? <button className="secondary-button" type="button" disabled={webPush.pending !== null} onClick={() => void webPush.disable()}>
          {webPush.pending === 'disable' ? 'Kapatılıyor…' : 'Bu cihazda kapat'}</button>
        : <button className="primary-button" type="button" disabled={!canEnable || webPush.pending !== null} onClick={() => void webPush.enable()}>
          {webPush.pending === 'enable' ? 'Açılıyor…' : 'Bu cihazda aç'}</button>}
    </OperationalCard>
  </main>;
}

export function ApplicationSettingsPage() {
  const install = useInstallOpportunity();
  const [promptPending, setPromptPending] = useState(false);
  const [promptError, setPromptError] = useState('');
  const mode = install.installed ? 'Ana Ekran uygulaması' : 'Tarayıcı';
  const supportLabel = install.canPrompt
    ? 'Tarayıcının kurulum düğmesi'
    : install.appleCandidate && !install.installed
      ? 'Apple kurulum yönergesi'
      : 'Bu tarayıcıda kurulum yönlendirmesi yok';

  async function runChromiumPrompt() {
    setPromptError('');
    setPromptPending(true);
    try {
      await install.prompt();
    } catch {
      setPromptError('Kurulum penceresi açılamadı. Tarayıcı desteğini kontrol edin.');
    } finally {
      setPromptPending(false);
    }
  }

  return <main className="workspace settings-workspace">
    <PageHeader fallbackTitle="Uygulama" />
    <SettingsTabs items={SETTINGS_TABS} activeKey="application" ariaLabel="Ayar bölümleri" />
    <div className="settings-panel">
    <OperationalCard title="Uygulama kurulumu">
      {install.installed && <p className="field-hint" role="status">
        Dünya Dental bu cihazda Ana Ekran uygulaması olarak çalışıyor.
      </p>}
      <dl className="profile-details">
        <div><dt>Çalışma biçimi</dt><dd>{mode}</dd></div>
        <div><dt>Kurulum yöntemi</dt><dd>{supportLabel}</dd></div>
        <div><dt>Uygulama adı</dt><dd>Dünya Dental</dd></div>
        <div><dt>Başlangıç ekranı</dt><dd>İşler</dd></div>
      </dl>
      {promptError && <div className="form-error" role="alert">{promptError}</div>}
      {install.canPrompt && (
        <button className="primary-button" type="button" disabled={promptPending} onClick={() => void runChromiumPrompt()}>
          {promptPending ? 'Yükleniyor…' : 'Uygulamayı yükle'}
        </button>
      )}
      {install.appleCandidate && install.guidanceDismissed && !install.installed && (
        <button className="secondary-button" type="button" onClick={install.resetGuidance}>
          Kurulum yönergelerini tekrar göster
        </button>
      )}
      {install.shouldOfferAppleGuidance && <AppleInstallSteps />}
      {!install.canPrompt && !install.appleCandidate && !install.installed && (
        <p className="field-hint">Bu tarayıcıda otomatik kurulum yönlendirmesi sunulmuyor.</p>
      )}
    </OperationalCard>
    <section className="app-about" aria-labelledby="app-about-title">
      <h2 id="app-about-title">Uygulama hakkında</h2>
      <p>Dünya Dental'in müşteri, iş ve operasyon süreçlerini yönetmek için kullandığı kurumsal uygulamadır.</p>
    </section>
    </div>
  </main>;
}
