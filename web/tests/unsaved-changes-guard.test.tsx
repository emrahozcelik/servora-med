// @vitest-environment jsdom
import { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import {
  createMemoryRouter, Link, MemoryRouter, Navigate, Route, RouterProvider, Routes, useNavigate, useSearchParams,
} from 'react-router-dom';
import { afterEach, describe, expect, it } from 'vitest';

import {
  UnsavedChangesProvider, useConfirmLeave, useUnsavedChanges, type UnsavedChangesState,
} from '../src/navigation/unsaved-changes';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement | null = null;
let root: Root | null = null;
let router: ReturnType<typeof createMemoryRouter>;

afterEach(async () => {
  if (root) await act(async () => root!.unmount());
  host?.remove(); host = null; root = null;
});

const button = (name: string) => Array.from(document.querySelectorAll('button')).find((b) => b.textContent === name) ?? null;
const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]');
async function click(name: string) { await act(async () => button(name)!.click()); }
function unloadPrevented() {
  const event = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}

function Form({ name, label }: { name: string; label: string }) {
  const [state, setState] = useState<UnsavedChangesState | null>(null);
  const navigate = useNavigate();
  const guard = useUnsavedChanges(state, label);
  return (
    <section>
      <button type="button" onClick={() => setState('dirty')}>{`${name} değiştir`}</button>
      <button type="button" onClick={() => setState('saving')}>{`${name} kaydediliyor`}</button>
      <button type="button" onClick={() => setState('unconfirmed')}>{`${name} belirsiz`}</button>
      <button type="button" onClick={() => setState(null)}>{`${name} kaydet`}</button>
      <button type="button" onClick={() => { guard.release(); setState(null); navigate('/list'); }}>{`${name} kaydet ve dön`}</button>
    </section>
  );
}

function Page() {
  const navigate = useNavigate();
  const [, setParams] = useSearchParams();
  const [showSecond, setShowSecond] = useState(false);
  const [revoked, setRevoked] = useState(false);
  if (revoked) return <Navigate to="/list" replace />;
  return (
    <div>
      <Form name="A" label="Görüşme sonucu" />
      {showSecond && <Form name="B" label="Müşteri bilgileri" />}
      <button type="button" onClick={() => setShowSecond(true)}>İkinci form</button>
      <Link to="/list">İşlerim</Link>
      <button type="button" onClick={() => navigate('/list')}>Programatik</button>
      <button type="button" onClick={() => navigate('/list', { replace: true })}>Sistem yönlendirmesi</button>
      <button type="button" onClick={() => setParams({ tab: 'notes' })}>Sekme</button>
      <button type="button" onClick={() => setRevoked(true)}>Erişim kaldırıldı</button>
    </div>
  );
}

function Shell() {
  const [signedIn, setSignedIn] = useState(true);
  const confirmLeave = useConfirmLeave();
  if (!signedIn) return <p>Giriş ekranı</p>;
  return (
    <>
      <button type="button" onClick={() => confirmLeave('signOut', () => setSignedIn(false))}>Oturumu kapat</button>
      <button type="button" onClick={() => setSignedIn(false)}>Oturum sona erdi</button>
      <Routes>
        <Route path="/form" element={<Page />} />
        <Route path="/list" element={<p>Liste sayfası</p>} />
      </Routes>
    </>
  );
}

async function mount() {
  host = document.createElement('div'); document.body.append(host);
  router = createMemoryRouter(
    [{ path: '*', element: <UnsavedChangesProvider><Shell /></UnsavedChangesProvider> }],
    { initialEntries: ['/list', '/form'], initialIndex: 1 },
  );
  root = createRoot(host);
  await act(async () => root!.render(<RouterProvider router={router} />));
}
const at = () => router.state.location.pathname;

describe('UI-GUARD-001 shared unsaved-changes guard', () => {
  it('lets clean navigation and sign-out through without asking', async () => {
    await mount();
    expect(unloadPrevented()).toBe(false);
    await act(async () => document.querySelector('a')!.click());
    expect(at()).toBe('/list');
    expect(dialog()).toBeNull();
  });

  it.each([
    ['a link', async () => act(async () => document.querySelector('a')!.click())],
    ['navigate()', async () => click('Programatik')],
    ['browser back (POP)', async () => act(async () => { await router.navigate(-1); })],
  ])('asks before %s leaves a dirty page; staying keeps it, leaving proceeds', async (_kind, go) => {
    await mount();
    await click('A değiştir');
    expect(unloadPrevented()).toBe(true);
    await go();
    expect(at()).toBe('/form');
    expect(dialog()?.getAttribute('aria-modal')).toBe('true');
    expect(dialog()?.textContent).toContain('Kaydedilmemiş değişiklikler var');
    expect(dialog()?.textContent).toContain('Görüşme sonucu');
    expect(document.activeElement?.textContent).toBe('Düzenlemeye devam et');
    await click('Düzenlemeye devam et');
    expect(dialog()).toBeNull();
    expect(at()).toBe('/form');
    await go();
    await click('Kaydetmeden ayrıl');
    expect(at()).toBe('/list');
    expect(dialog()).toBeNull();
    expect(unloadPrevented()).toBe(false);
  });

  it('closes with Escape as "stay"', async () => {
    await mount();
    await click('A değiştir');
    await click('Programatik');
    await act(async () => dialog()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    expect(dialog()).toBeNull();
    expect(at()).toBe('/form');
  });

  it('never holds back REPLACE redirects, access-loss redirects or same-page URL changes', async () => {
    await mount();
    await click('A değiştir');
    await click('Sekme');
    expect(router.state.location.search).toBe('?tab=notes');
    expect(dialog()).toBeNull();
    await click('Sistem yönlendirmesi');
    expect(at()).toBe('/list');
    expect(dialog()).toBeNull();

    await act(async () => { await router.navigate('/form'); });
    await click('A değiştir');
    await click('Erişim kaldırıldı');
    expect(at()).toBe('/list');
    expect(dialog()).toBeNull();
  });

  it('keeps protecting while another form is still dirty', async () => {
    await mount();
    await click('İkinci form');
    await click('A değiştir');
    await click('B değiştir');
    await click('A kaydet');
    await click('Programatik');
    expect(dialog()?.textContent).toContain('Müşteri bilgileri');
    expect(dialog()?.textContent).not.toContain('Görüşme sonucu');
    await click('Düzenlemeye devam et');
    await click('B kaydet');
    await click('Programatik');
    expect(dialog()).toBeNull();
    expect(at()).toBe('/list');
  });

  it('names a save in progress and an unconfirmed save instead of "Kaydetmeden ayrıl"', async () => {
    await mount();
    await click('İkinci form');
    await click('A kaydediliyor');
    await click('Programatik');
    expect(dialog()?.textContent).toContain('Kayıt devam ediyor');
    expect(button('Kaydetmeden ayrıl')).toBeNull();
    expect(button('Yine de ayrıl')).not.toBeNull();
    expect(document.activeElement?.textContent).toBe('Sayfada kal');
    await click('Sayfada kal');

    await click('B değiştir');
    await click('A belirsiz');
    await click('Programatik');
    expect(dialog()?.textContent).toContain('Kaydın sonucu doğrulanamadı');
    expect(dialog()?.textContent).toContain('Görüşme sonucu');
    await click('Sayfada kal');
    expect(at()).toBe('/form');
  });

  it('lets a held navigation continue once the save settles', async () => {
    await mount();
    await click('A kaydediliyor');
    await click('Programatik');
    expect(dialog()?.textContent).toContain('Kayıt devam ediyor');
    await click('A kaydet');
    expect(dialog()).toBeNull();
    expect(at()).toBe('/list');
  });

  it('lets a post-save redirect through when the form releases first', async () => {
    await mount();
    await click('A değiştir');
    await click('A kaydet ve dön');
    expect(dialog()).toBeNull();
    expect(at()).toBe('/list');
  });

  it('asks before an explicit sign-out with unsaved input', async () => {
    await mount();
    await click('A değiştir');
    await click('Oturumu kapat');
    expect(dialog()?.textContent).toContain('Oturumu kapatırsanız bu bilgiler kaybolacaktır.');
    await click('Düzenlemeye devam et');
    expect(document.body.textContent).not.toContain('Giriş ekranı');
    await click('Oturumu kapat');
    await click('Kaydetmeden oturumu kapat');
    expect(document.body.textContent).toContain('Giriş ekranı');
    expect(dialog()).toBeNull();
    expect(unloadPrevented()).toBe(false);
  });

  it('never blocks a forced session end', async () => {
    await mount();
    await click('A değiştir');
    await click('Oturum sona erdi');
    expect(document.body.textContent).toContain('Giriş ekranı');
    expect(dialog()).toBeNull();
    expect(unloadPrevented()).toBe(false);
  });

  it('falls back to the beforeunload prompt without a provider', async () => {
    host = document.createElement('div'); document.body.append(host);
    root = createRoot(host);
    function Bare() { const [dirty, setDirty] = useState(false); useUnsavedChanges(dirty ? 'dirty' : null);
      return <button type="button" onClick={() => setDirty((v) => !v)}>Değiştir</button>; }
    await act(async () => root!.render(<MemoryRouter><Bare /></MemoryRouter>));
    expect(unloadPrevented()).toBe(false);
    await click('Değiştir');
    expect(unloadPrevented()).toBe(true);
    await click('Değiştir');
    expect(unloadPrevented()).toBe(false);
  });
});
