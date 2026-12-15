// @vitest-environment jsdom
import { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import {
  createMemoryRouter, Link, MemoryRouter, Navigate, Route, RouterProvider, Routes, useNavigate, useSearchParams,
} from 'react-router-dom';
import { afterEach, describe, expect, it } from 'vitest';

import {
  bypassUnsavedChanges, samePathname, UnsavedChangesProvider, useConfirmLeave, useUnsavedChanges,
  type UnsavedChangesState,
} from '../src/navigation/unsaved-changes';
import { ConfirmationAction } from '../src/ui/antd/ConfirmationAction';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement | null = null;
let root: Root | null = null;
let router: ReturnType<typeof createMemoryRouter>;

afterEach(async () => {
  if (root) await act(async () => root!.unmount());
  host?.remove(); host = null; root = null;
});

const button = (name: string) => Array.from(document.querySelectorAll('button')).find((b) => b.textContent === name) ?? null;
const dialogs = () => Array.from(document.querySelectorAll<HTMLElement>('[role="dialog"]'));
const guardDialog = () => document.querySelector<HTMLElement>('.unsaved-changes-guard [role="dialog"]');
async function click(name: string) { await act(async () => button(name)!.click()); }
function unloadPrevented() {
  const event = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}

function Form({ name, label, pathOnly = false }: { name: string; label: string; pathOnly?: boolean }) {
  const [state, setState] = useState<UnsavedChangesState | null>(null);
  const navigate = useNavigate();
  const guard = useUnsavedChanges(state, label, pathOnly ? { sameRecord: samePathname } : {});
  return (
    <section>
      <button type="button" onClick={() => setState('dirty')}>{`${name} değiştir`}</button>
      <button type="button" onClick={() => setState('saving')}>{`${name} kaydediliyor`}</button>
      <button type="button" onClick={() => setState('unconfirmed')}>{`${name} belirsiz`}</button>
      <button type="button" onClick={() => setState(null)}>{`${name} temizlendi`}</button>
      <button type="button" onClick={() => { guard.saved(); setState(null); }}>{`${name} kaydedildi`}</button>
      <button type="button" onClick={() => { guard.release(); setState(null); navigate('/list'); }}>{`${name} kaydet ve dön`}</button>
    </section>
  );
}

function Page() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [showSecond, setShowSecond] = useState(false);
  const [showForm, setShowForm] = useState(true);
  const [revoked, setRevoked] = useState(false);
  const [otherDialog, setOtherDialog] = useState(false);
  if (revoked) return <Navigate to="/list" replace state={bypassUnsavedChanges()} />;
  return (
    <div>
      {showForm && <Form key={params.get('week') ?? ''} name="A" label="Görüşme sonucu" />}
      {showSecond && <Form name="B" label="Müşteri bilgileri" pathOnly />}
      <button type="button" onClick={() => setShowSecond(true)}>İkinci form</button>
      <button type="button" onClick={() => setShowForm(false)}>Form kapandı</button>
      <Link to="/list">İşlerim</Link>
      <button type="button" onClick={() => navigate('/list')}>Programatik</button>
      <button type="button" onClick={() => navigate('/list', { replace: true })}>Başka sayfaya replace</button>
      <button type="button" onClick={() => setParams({ week: '2026-12-14' })}>Hafta değiştir</button>
      <button type="button" onClick={() => setParams({ week: '2026-12-14' }, { replace: true })}>Hafta replace</button>
      <button type="button" onClick={() => setRevoked(true)}>Erişim kaldırıldı</button>
      <button type="button" onClick={() => navigate('/list', { replace: true, state: bypassUnsavedChanges() })}>İşaretli sistem yönlendirmesi</button>
      <button type="button" onClick={() => setOtherDialog(true)}>Gönder diyaloğu</button>
      <ConfirmationAction open={otherDialog} title="İşi kontrole gönder" confirmLabel="Kontrole gönder"
        pending={false} onConfirm={() => setOtherDialog(false)} onCancel={() => setOtherDialog(false)} />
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
        <Route path="/start" element={<Navigate to="/list" replace state={bypassUnsavedChanges()} />} />
        <Route path="/list" element={<><p>Liste sayfası</p><Link to="/form">Ziyareti aç</Link></>} />
      </Routes>
    </>
  );
}

async function mount(initialEntries: string[] = ['/list', '/form']) {
  host = document.createElement('div'); document.body.append(host);
  router = createMemoryRouter(
    [{ path: '*', element: <UnsavedChangesProvider><Shell /></UnsavedChangesProvider> }],
    { initialEntries, initialIndex: initialEntries.length - 1 },
  );
  root = createRoot(host);
  await act(async () => root!.render(<RouterProvider router={router} />));
}
const at = () => router.state.location.pathname;

describe('UI-GUARD-001 shared unsaved-changes guard', () => {
  it('lets clean navigation through without asking', async () => {
    await mount();
    expect(unloadPrevented()).toBe(false);
    await act(async () => document.querySelector('a')!.click());
    expect(at()).toBe('/list');
    expect(guardDialog()).toBeNull();
  });

  it.each([
    ['a link', async () => act(async () => document.querySelector('a')!.click())],
    ['navigate()', async () => click('Programatik')],
    ['browser back (POP)', async () => act(async () => { await router.navigate(-1); })],
    ['a REPLACE to another page', async () => click('Başka sayfaya replace')],
  ])('asks before %s leaves a dirty page; staying keeps it, leaving proceeds', async (_kind, go) => {
    await mount();
    await click('A değiştir');
    expect(unloadPrevented()).toBe(true);
    await go();
    expect(at()).toBe('/form');
    expect(guardDialog()?.getAttribute('aria-modal')).toBe('true');
    expect(guardDialog()?.textContent).toContain('Kaydedilmemiş değişiklikler var');
    expect(guardDialog()?.textContent).toContain('Görüşme sonucu');
    expect(guardDialog()?.textContent).toContain('Sayfadan ayrılırsanız kaydedilmemiş bilgileriniz kaybolacaktır.');
    expect(document.activeElement?.textContent).toBe('Düzenlemeye devam et');
    await click('Düzenlemeye devam et');
    expect(guardDialog()).toBeNull();
    expect(at()).toBe('/form');
    await go();
    await click('Kaydetmeden ayrıl');
    expect(at()).toBe('/list');
    expect(guardDialog()).toBeNull();
    expect(unloadPrevented()).toBe(false);
  });

  it('closes with Escape as "stay"', async () => {
    await mount();
    await click('A değiştir');
    await click('Programatik');
    await act(async () => guardDialog()!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    expect(guardDialog()).toBeNull();
    expect(at()).toBe('/form');
  });

  it.each(['Hafta değiştir', 'Hafta replace'])(
    'holds a same-page URL change that rebuilds a query-keyed form (%s)', async (change) => {
      await mount();
      await click('A değiştir');
      await click(change);
      expect(router.state.location.search).toBe('');
      expect(guardDialog()?.textContent).toContain('Görüşme sonucu');
      await click('Kaydetmeden ayrıl');
      expect(router.state.location.search).toBe('?week=2026-12-14');
    },
  );

  it('lets a same-page URL change through for a form whose record is the pathname', async () => {
    await mount();
    await click('İkinci form');
    await click('B değiştir');
    await click('Hafta değiştir');
    expect(router.state.location.search).toBe('?week=2026-12-14');
    expect(guardDialog()).toBeNull();
    await click('Programatik');
    expect(guardDialog()?.textContent).toContain('Müşteri bilgileri');
  });

  it('never holds back a marked system redirect (access loss)', async () => {
    await mount();
    await click('A değiştir');
    await click('Erişim kaldırıldı');
    expect(at()).toBe('/list');
    expect(guardDialog()).toBeNull();
  });

  it('never holds back a marked system redirect while the form is still mounted', async () => {
    await mount();
    await click('A değiştir');
    await click('İşaretli sistem yönlendirmesi');
    expect(at()).toBe('/list');
    expect(guardDialog()).toBeNull();
  });

  it('keeps protecting while another form is still dirty', async () => {
    await mount();
    await click('İkinci form');
    await click('A değiştir');
    await click('B değiştir');
    await click('A kaydedildi');
    await click('Programatik');
    expect(guardDialog()?.textContent).toContain('Müşteri bilgileri');
    expect(guardDialog()?.textContent).not.toContain('Görüşme sonucu');
    await click('Düzenlemeye devam et');
    await click('B kaydedildi');
    await click('Programatik');
    expect(guardDialog()).toBeNull();
    expect(at()).toBe('/list');
  });

  it('names a save in progress and an unconfirmed save instead of "Kaydetmeden ayrıl"', async () => {
    await mount();
    await click('İkinci form');
    await click('A kaydediliyor');
    await click('Programatik');
    expect(guardDialog()?.textContent).toContain('Kayıt devam ediyor');
    expect(guardDialog()?.textContent).toContain('Sayfadan ayrılırsanız kaydın tamamlanıp tamamlanmadığını göremezsiniz.');
    expect(button('Kaydetmeden ayrıl')).toBeNull();
    expect(button('Yine de ayrıl')).not.toBeNull();
    expect(document.activeElement?.textContent).toBe('Sayfada kal');
    await click('Sayfada kal');

    await click('B değiştir');
    await click('A belirsiz');
    await click('Programatik');
    expect(guardDialog()?.textContent).toContain('Kaydın sonucu doğrulanamadı');
    expect(guardDialog()?.textContent).toContain('Sayfadan ayrılırsanız özgün kayıt isteğini bu sayfadan tekrar deneyemezsiniz.');
    expect(guardDialog()?.textContent).toContain('Görüşme sonucu');
    await click('Sayfada kal');
    expect(at()).toBe('/form');
  });

  it('continues a held navigation only after a reported successful save', async () => {
    await mount();
    await click('A kaydediliyor');
    await click('Programatik');
    expect(guardDialog()?.textContent).toContain('Kayıt devam ediyor');
    await click('A kaydedildi');
    expect(guardDialog()).toBeNull();
    expect(at()).toBe('/list');
  });

  it('holds browser back onto the history entry of a marked system redirect', async () => {
    await mount(['/start']);
    expect(at()).toBe('/list');
    expect((router.state.location.state as Record<string, unknown> | null)).not.toBeNull();
    await act(async () => Array.from(document.querySelectorAll('a')).find((a) => a.textContent === 'Ziyareti aç')!.click());
    expect(at()).toBe('/form');
    await click('A değiştir');
    await act(async () => { await router.navigate(-1); });
    expect(at()).toBe('/form');
    expect(guardDialog()?.textContent).toContain('Kaydedilmemiş değişiklikler var');
    await click('Kaydetmeden ayrıl');
    expect(at()).toBe('/list');
  });

  it.each([
    ['A closes unsaved, then B saves', ['A temizlendi', 'B kaydedildi'], '/form'],
    ['B saves, then A closes unsaved', ['B kaydedildi', 'A temizlendi'], '/form'],
    ['A form unmounts, then B saves', ['Form kapandı', 'B kaydedildi'], '/form'],
    ['both save', ['A kaydedildi', 'B kaydedildi'], '/list'],
  ])('with two saving forms, a held navigation follows every form (%s)', async (_case, steps, end) => {
    await mount();
    await click('İkinci form');
    await click('A kaydediliyor');
    await click('B kaydediliyor');
    await click('Programatik');
    expect(guardDialog()?.textContent).toContain('Kayıt devam ediyor');
    for (const step of steps) await click(step);
    expect(guardDialog()).toBeNull();
    expect(at()).toBe(end);
  });

  it('a form closed before the leave was held does not cancel it', async () => {
    await mount();
    await click('İkinci form');
    await click('B değiştir');
    await click('B temizlendi');
    await click('A kaydediliyor');
    await click('Programatik');
    await click('A kaydedildi');
    expect(at()).toBe('/list');
  });

  it('with two saving forms, a held sign-out needs every form saved', async () => {
    await mount();
    await click('İkinci form');
    await click('A kaydediliyor');
    await click('B kaydediliyor');
    await click('Oturumu kapat');
    await click('A temizlendi');
    await click('B kaydedildi');
    expect(guardDialog()).toBeNull();
    expect(document.body.textContent).not.toContain('Giriş ekranı');
  });

  it.each(['A temizlendi', 'Form kapandı'])(
    'stays when protection disappears without a successful save (%s)', async (clear) => {
      await mount();
      await click('A kaydediliyor');
      await click('Programatik');
      expect(guardDialog()).not.toBeNull();
      await click(clear);
      expect(guardDialog()).toBeNull();
      expect(at()).toBe('/form');
      await click('Programatik');
      expect(at()).toBe('/list');
    },
  );

  it('lets a post-save redirect through when the form releases first', async () => {
    await mount();
    await click('A değiştir');
    await click('A kaydet ve dön');
    expect(guardDialog()).toBeNull();
    expect(at()).toBe('/list');
  });

  it('asks before an explicit sign-out with unsaved input', async () => {
    await mount();
    await click('A değiştir');
    await click('Oturumu kapat');
    expect(guardDialog()?.textContent).toContain('Oturumu kapatırsanız kaydedilmemiş bilgileriniz kaybolacaktır.');
    await click('Düzenlemeye devam et');
    expect(document.body.textContent).not.toContain('Giriş ekranı');
    await click('Oturumu kapat');
    await click('Kaydetmeden oturumu kapat');
    expect(document.body.textContent).toContain('Giriş ekranı');
    expect(guardDialog()).toBeNull();
    expect(unloadPrevented()).toBe(false);
  });

  it('signs out after a held save succeeds, but not after a forced form close', async () => {
    await mount();
    await click('A kaydediliyor');
    await click('Oturumu kapat');
    await click('Form kapandı');
    expect(guardDialog()).toBeNull();
    expect(document.body.textContent).not.toContain('Giriş ekranı');

    await act(async () => { await router.navigate('/list'); });
    await act(async () => { await router.navigate('/form'); });
    await click('A kaydediliyor');
    await click('Oturumu kapat');
    await click('A kaydedildi');
    expect(document.body.textContent).toContain('Giriş ekranı');
  });

  it('never blocks a forced session end', async () => {
    await mount();
    await click('A değiştir');
    await click('Oturum sona erdi');
    expect(document.body.textContent).toContain('Giriş ekranı');
    expect(guardDialog()).toBeNull();
    expect(unloadPrevented()).toBe(false);
  });

  it('owns focus over another open modal dialog and hands it back', async () => {
    await mount();
    await click('A değiştir');
    await click('Gönder diyaloğu');
    const other = dialogs().find((d) => d.textContent?.includes('İşi kontrole gönder'))!;
    expect(other.contains(document.activeElement)).toBe(true);
    const before = document.activeElement as HTMLElement;
    await act(async () => { await router.navigate(-1); });
    const guard = guardDialog()!;
    expect(guard).not.toBeNull();
    expect(document.activeElement?.textContent).toBe('Düzenlemeye devam et');
    // Focus moving inside the guard is not pulled back by the dialog beneath it.
    await act(async () => button('Kaydetmeden ayrıl')!.focus());
    expect(document.activeElement?.textContent).toBe('Kaydetmeden ayrıl');
    // Escape closes only the guard; focus returns into the dialog beneath.
    await act(async () => guard.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
    await act(async () => { await Promise.resolve(); });
    expect(guardDialog()).toBeNull();
    expect(dialogs().some((d) => d.textContent?.includes('İşi kontrole gönder'))).toBe(true);
    expect(other.contains(document.activeElement)).toBe(true);
    expect(document.activeElement).toBe(before);
    expect(at()).toBe('/form');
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
