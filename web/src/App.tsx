import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';

import { useLocation } from 'react-router-dom';

import { forgetAccount, rememberedEmail, rememberAfterLogin } from './services/remembered-account';
import { UserAvatar } from './ui/antd/UserAvatar';
import { AppRouter } from './AppRouter';
import { AppShell } from './AppShell';
import { setDocumentTitle } from './document-title';
import { isSameIdentity, useIdentityRevalidation } from './identity-revalidation';
import { OperatorArea } from './operator/OperatorArea';
import { isOperatorPath } from './operator/operator-paths';
import { DunyaDentalBrand } from './shell/DunyaDentalBrand';
import { PasswordChangeScreen } from './PasswordChange';
import { RealtimeProvider } from './realtime/RealtimeProvider';
import { getCurrentUser, login, logout, type CurrentUser } from './services/api';
import { useConfirmLeave } from './navigation/unsaved-changes';
import { createBrowserWebPushAdapter } from './web-push/BrowserWebPushAdapter';
import { createWebPushController, type WebPushController } from './web-push/WebPushController';
import { WebPushProvider } from './web-push/WebPushProvider';

type AppProps = { initialUser?: CurrentUser | null };

export const SUCCESS_NOTICE_DISMISS_MS = 6_000;

export function useAutoDismissNotice(notice: string, onDismiss: () => void) {
  useEffect(() => {
    if (!notice) return;
    const timeoutId = window.setTimeout(onDismiss, SUCCESS_NOTICE_DISMISS_MS);
    return () => window.clearTimeout(timeoutId);
  }, [notice, onDismiss]);
}

function LoadingScreen() {
  return (
    <main className="identity-loading" aria-live="polite" aria-busy="true">
      <div className="loading-line loading-line-short" />
      <div className="loading-line" />
      <p>Oturum doğrulanıyor</p>
    </main>
  );
}

/** Desktop-only initial focus; below this width focus would open the mobile
 * software keyboard and shift the whole auth composition before the user acts. */
const LOGIN_INITIAL_FOCUS_QUERY = '(min-width: 1024px)';

function LoginScreen({ onAuthenticated, initialError = '' }: {
  onAuthenticated: (user: CurrentUser) => void;
  initialError?: string;
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(initialError);
  const [account, setAccount] = useState(rememberedEmail);
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [capsLockOn, setCapsLockOn] = useState(false);
  const errorRef = useRef<HTMLDivElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);

  useEffect(() => { if (error) errorRef.current?.focus(); }, [error]);

  // Never replace an in-progress login with another tab's identity.
  useEffect(() => {
    if (!account) return;
    function onStorage() {
      if (rememberedEmail() === account) return;
      setAccount(null);
      setPasswordVisible(false);
      setCapsLockOn(false);
      setError('');
    }
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [account]);

  function resetAccount() {
    const removed = forgetAccount();
    setError(removed ? '' : 'Kayıt silinemedi. Tarayıcınızdan bu sitenin verilerini temizleyin.');
    setAccount(null);
    setPasswordVisible(false);
    setCapsLockOn(false);
    if (removed) requestAnimationFrame(() => emailRef.current?.focus());
  }

  // Mount-only on purpose: focusing when a submit error clears would steal
  // focus while the user is retrying.
  useEffect(() => {
    if (initialError) return;
    if (typeof window.matchMedia !== 'function') return;
    if (window.matchMedia(LOGIN_INITIAL_FOCUS_QUERY).matches) emailRef.current?.focus();
  }, []);

  const initialsSource = account?.split('@')[0]?.split(/[._+-]+/).filter(Boolean).join(' ');

  function syncCapsLock(event: ReactKeyboardEvent<HTMLInputElement>) {
    setCapsLockOn(event.getModifierState('CapsLock'));
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true); setError('');
    const data = new FormData(event.currentTarget);
    try {
      const user = await login({
        email: account ?? String(data.get('email') ?? ''),
        password: String(data.get('password') ?? ''),
        rememberMe: data.has('rememberMe'),
      });
      rememberAfterLogin(user.email, data.has('rememberAccount'));
      onAuthenticated(user);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Giriş yapılamadı. Lütfen tekrar deneyin.');
    } finally { setPending(false); }
  }

  return (
    <main className="login-panel sign-in" aria-labelledby="login-title">
      <section className="login-form-wrap">
        <header className="sign-in-brand">
          <div className="login-brand">
            <DunyaDentalBrand variant="login-hero" />
          </div>
          <p className="eyebrow">İş ve operasyon yönetimi</p>
        </header>
        <h1 id="login-title">Hesabınıza giriş yapın</h1>

        {error && <div className="form-error" role="alert" tabIndex={-1} ref={errorRef}>{error}</div>}

        <form key={account ?? ''} onSubmit={submit} aria-describedby="login-help">
          {account ? <div className="remembered-account">
            <div className="account-preview">
              <span aria-hidden="true"><UserAvatar name={initialsSource || account} /></span>
              <strong dir="auto">{account}</strong>
              <input type="hidden" name="email" autoComplete="username" value={account} />
            </div>
            <div className="account-actions">
              <button type="button" disabled={pending} onClick={resetAccount}>Farklı hesapla giriş yap</button>
              <button type="button" disabled={pending} onClick={resetAccount}>Bu cihazdan kaldır</button>
            </div>
          </div> : <div className="field-group">
            <label htmlFor="email">E-posta</label>
            <input
              id="email"
              name="email"
              type="email"
              autoComplete="username"
              inputMode="email"
              required
              disabled={pending}
              ref={emailRef}
            />
          </div>}
          <div className="field-group">
            <label htmlFor="password">Parola</label>
            <div className="password-field">
              <input
                id="password"
                name="password"
                type={passwordVisible ? 'text' : 'password'}
                autoComplete="current-password"
                required
                disabled={pending}
                aria-describedby="password-caps-hint"
                onKeyDown={syncCapsLock}
                onKeyUp={syncCapsLock}
                onBlur={() => setCapsLockOn(false)}
              />
              <button
                className="password-toggle"
                type="button"
                aria-pressed={passwordVisible}
                aria-controls="password"
                title={passwordVisible ? 'Parolayı gizle' : 'Parolayı göster'}
                aria-label={passwordVisible ? 'Parolayı gizle' : 'Parolayı göster'}
                onClick={() => setPasswordVisible((visible) => !visible)}
                disabled={pending}
              >
                <svg aria-hidden="true" focusable="false" width="22" height="22" viewBox="0 0 24 24"
                  fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  {passwordVisible ? (
                    <path d="M3 3l18 18M9.6 5.3A10 10 0 0 1 12 5c6 0 10 7 10 7s-1 1.9-3 3.7M6 6.6C3.4 8.6 2 12 2 12s4 7 10 7c1.9 0 3.5-.6 4.9-1.5M9.9 9.9a3 3 0 0 0 4.2 4.2" />
                  ) : (
                    <>
                      <path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Z" />
                      <circle cx="12" cy="12" r="3" />
                    </>
                  )}
                </svg>
              </button>
            </div>
            <p id="password-caps-hint" className="field-hint password-caps-hint" role="status">
              {capsLockOn ? 'Caps Lock açık.' : ''}
            </p>
          </div>
          <div className="form-checkbox-row">
            <input type="checkbox" name="rememberMe" id="remember-me" disabled={pending} />
            <label htmlFor="remember-me">Oturumu açık tut</label>
          </div>
          <div className="form-checkbox-row">
            <input type="checkbox" name="rememberAccount" id="remember-account" autoComplete="off"
              aria-describedby="account-hint" disabled={pending} />
            <label htmlFor="remember-account">Bu cihazda hesabımı hatırla</label>
          </div>
          <p id="account-hint" className="field-hint">
            {account
              ? 'Kişisel cihazınızda seçin. Seçmezseniz girişte kayıt silinir.'
              : 'Yalnızca kişisel cihazınızda kullanın.'}
          </p>
          <button className="primary-button" type="submit" disabled={pending}>
            {pending ? 'Giriş yapılıyor…' : 'Giriş yap'}
          </button>
          <p className="form-help" id="login-help">Erişim sorunu yaşıyorsanız sistem yöneticinizle iletişime geçin.</p>
        </form>
      </section>
    </main>
  );
}

function ProtectedShell({ user, onSignedOut, onModuleUnavailable, onIdentityChanged }: {
  user: CurrentUser;
  onSignedOut: () => void;
  onModuleUnavailable: () => void;
  onIdentityChanged: () => void;
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const clearNotice = useCallback(() => setNotice(''), []);
  const webPushController = useRef<WebPushController | null>(null);
  if (!webPushController.current) {
    webPushController.current = createWebPushController({ browser: createBrowserWebPushAdapter() });
  }
  const resolvedWebPushController = webPushController.current;
  useAutoDismissNotice(notice, clearNotice);
  const confirmLeave = useConfirmLeave();
  async function signOut() {
    setPending(true); setError('');
    try {
      await logout();
      onSignedOut();
    }
    catch (caught) { setError(caught instanceof Error ? caught.message : 'Oturum kapatılamadı.'); setPending(false); }
  }
  return (
    <RealtimeProvider>
      <WebPushProvider identityKey={`${user.organizationId}:${user.id}`} controller={resolvedWebPushController}>
        <AppShell user={user} pendingSignOut={pending} onSignOut={() => confirmLeave('signOut', () => void signOut())} onIdentityChanged={onIdentityChanged}>
          <AppRouter user={user}
            notice={notice}
            onDeliveryCreated={() => setNotice('Teslim kaydı oluşturuldu.')}
            onModuleUnavailable={onModuleUnavailable}
            onIdentityChanged={onIdentityChanged}
            onSessionEnded={onSignedOut} />
          {error && <div className="shell-error form-error" role="alert">{error}</div>}
        </AppShell>
      </WebPushProvider>
    </RealtimeProvider>
  );
}

/**
 * The installation-operator area is a separate top-level branch (MOD-002 §8):
 * it is chosen before any customer hook, provider or request runs.
 */
export function App(props: AppProps) {
  const { pathname } = useLocation();
  return isOperatorPath(pathname) ? <OperatorArea /> : <CustomerApp {...props} />;
}

function CustomerApp({ initialUser }: AppProps) {
  const [user, setUser] = useState<CurrentUser | null | undefined>(initialUser);
  const [identityError, setIdentityError] = useState('');

  useEffect(() => {
    if (!user) return;
    const saved = rememberedEmail();
    if (saved && saved !== user.email) forgetAccount();
  }, [user]);

  useEffect(() => {
    if (user === undefined) return;
    if (user === null) setDocumentTitle('Giriş');
    else if (user.mustChangePassword) setDocumentTitle('Parola değiştir');
  }, [user]);

  useEffect(() => {
    if (initialUser !== undefined) return;
    let active = true;
    getCurrentUser()
      .then((current) => { if (active) setUser(current); })
      .catch(() => { if (active) { setIdentityError('Oturum doğrulanamadı. Giriş yaparak tekrar deneyin.'); setUser(null); } });
    return () => { active = false; };
  }, [initialUser]);

  const applyRevalidatedIdentity = useCallback((next: CurrentUser | null) => {
    setUser((current) => (next && current && isSameIdentity(current, next) ? current : next));
  }, []);
  const revalidateIdentity = useIdentityRevalidation({
    sessionKey: user ? `${user.organizationId}:${user.id}` : null,
    onIdentity: applyRevalidatedIdentity,
  });

  if (user === undefined) return <LoadingScreen />;
  if (user === null) return <LoginScreen onAuthenticated={setUser} initialError={identityError} />;
  if (user.mustChangePassword) return <PasswordChangeScreen user={user} onChanged={() => setUser(null)} onSignedOut={() => setUser(null)} />;
  return <ProtectedShell user={user} onSignedOut={() => setUser(null)} onModuleUnavailable={revalidateIdentity} onIdentityChanged={revalidateIdentity} />;
}
