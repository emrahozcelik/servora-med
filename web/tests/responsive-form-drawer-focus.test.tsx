/** @vitest-environment jsdom */
import { act, StrictMode } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { describe, it, expect } from 'vitest';
import { ResponsiveFormDrawer } from '../src/ui/antd/ResponsiveFormDrawer';
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

function Harness({ open }: { open: boolean }) {
  return <div><button id="opener">Aç</button>
    <ResponsiveFormDrawer open={open} title="T" onDismiss={() => {}}><input /></ResponsiveFormDrawer></div>;
}
describe('ResponsiveFormDrawer focus return', () => {
  for (const strict of [false, true]) {
    it(`returns focus to the opener when a mounted drawer closes; StrictMode replay keeps focus inside (strict=${strict})`, async () => {
      const host = document.createElement('div'); document.body.appendChild(host);
      const root = createRoot(host);
      const wrap = (o: boolean) => strict ? <StrictMode><Harness open={o} /></StrictMode> : <Harness open={o} />;
      await act(async () => root.render(wrap(false)));
      (document.getElementById('opener') as HTMLButtonElement).focus();
      await act(async () => root.render(wrap(true)));
      await act(async () => { await Promise.resolve(); });
      expect(document.activeElement?.getAttribute('aria-label')).toBe('Formu kapat');
      await act(async () => root.render(wrap(false)));
      await act(async () => { await Promise.resolve(); });
      expect(document.activeElement?.id).toBe('opener');
      await act(async () => root.unmount()); host.remove();
    });
  }

  it('keeps the reopened drawer focused when a close and reopen precede cleanup', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    const returnFocusRef = { current: null as HTMLElement | null };
    const frame = (open: boolean) => (
      <StrictMode>
        <button ref={(element) => { returnFocusRef.current = element; }}>Open</button>
        <ResponsiveFormDrawer open={open} title="Record" onDismiss={() => {}} returnFocusRef={returnFocusRef}>
          <input aria-label="Time" />
        </ResponsiveFormDrawer>
      </StrictMode>
    );
    try {
      await act(async () => root.render(frame(true)));
      await act(async () => {
        flushSync(() => root.render(frame(false)));
        expect(host.querySelector('[role="dialog"]')).toBeNull();
        flushSync(() => root.render(frame(true)));
      });
      const panel = host.querySelector('[role="dialog"]')!;
      expect(panel.contains(document.activeElement)).toBe(true);
      expect(document.body.style.overflow).toBe('hidden');
      await act(async () => root.render(frame(false)));
      expect(document.activeElement).toBe(returnFocusRef.current);
      expect(document.body.style.overflow).toBe('');
    } finally {
      await act(async () => root.unmount());
      host.remove();
    }
  });
});

it('retains focus through zero → one → zero stops without changing the dismissal lock', async () => {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  const render = (pending: boolean) => act(async () => {
    root.render(
      <StrictMode>
        <ResponsiveFormDrawer open dismissDisabled title="Record" onDismiss={() => {}}>
          <button type="button" disabled={pending}>Retry</button>
        </ResponsiveFormDrawer>
      </StrictMode>,
    );
  });
  try {
    await render(true);
    const dialog = host.querySelector<HTMLElement>('[role=dialog]')!;
    expect(document.activeElement).toBe(dialog);
    await render(false);
    dialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }));
    expect(document.activeElement?.textContent).toBe('Retry');
    await render(true);
    expect(document.activeElement).toBe(dialog);
    expect(document.body.style.overflow).toBe('hidden');
  } finally {
    await act(async () => root.unmount());
    host.remove();
  }
  expect(document.body.style.overflow).toBe('');
});

it('keeps focus in the drawer when a read retry disappears, then respects the form handoff', async () => {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  const render = (state: 'error' | 'loading' | 'ready') => act(async () => {
    root.render(
      <ResponsiveFormDrawer open title="Staff" onDismiss={() => {}}>
        {state === 'error' && <button id="retry">Retry</button>}
        {state === 'ready' && <select autoFocus aria-label="Staff" />}
      </ResponsiveFormDrawer>,
    );
  });
  try {
    await render('error');
    host.querySelector<HTMLButtonElement>('#retry')!.focus();
    await render('loading');
    expect(document.activeElement).toBe(host.querySelector('[role=dialog]'));
    await render('ready');
    expect(document.activeElement).toBe(host.querySelector('select'));
  } finally {
    await act(async () => root.unmount());
    host.remove();
  }
});
