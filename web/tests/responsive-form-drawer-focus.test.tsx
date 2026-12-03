/** @vitest-environment jsdom */
import { act, StrictMode } from 'react';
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
});
