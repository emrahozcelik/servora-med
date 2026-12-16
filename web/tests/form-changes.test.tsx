// @vitest-environment jsdom
import { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';

import { useFormChanges } from '../src/navigation/form-changes';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement | null = null;
let root: Root | null = null;
afterEach(async () => {
  if (root) await act(async () => root!.unmount());
  host?.remove(); host = null; root = null;
});
async function render(node: React.ReactNode) {
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
  await act(async () => root!.render(node));
}
const status = () => host!.querySelector('[data-status]')!.textContent;
const field = (selector: string) => host!.querySelector<HTMLInputElement>(selector)!;
async function typeInto(element: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto = element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  await act(async () => {
    Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(element, value);
    element.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
const nextTask = () => new Promise((resolve) => setTimeout(resolve, 0));
async function click(element: HTMLElement) { await act(async () => { element.click(); await nextTask(); }); }

function Controlled({ loaded = 'Klinik' }: { loaded?: string }) {
  const changes = useFormChanges();
  const [name, setName] = useState('');
  const [rows, setRows] = useState<string[]>([]);
  const [formKey, setFormKey] = useState(0);
  return (
    <>
      <form key={formKey} ref={changes.ref}>
        <input id="name" value={name} onChange={(event) => setName(event.target.value)} />
        <label><input type="checkbox" name="urgent" />Acil</label>
        {rows.map((row, index) => <input key={index} name={`row-${index}`} defaultValue={row} />)}
        <button type="button" onClick={() => setRows((current) => [...current, '1'])}>Satır ekle</button>
      </form>
      <button type="button" onClick={() => setName(loaded)}>Sayfa doldurdu</button>
      <button type="button" onClick={() => changes.reset()}>Kaydedildi</button>
      <button type="button" onClick={() => setFormKey((value) => value + 1)}>Yeniden kur</button>
      <span data-status>{changes.dirty ? 'dirty' : 'clean'}</span>
    </>
  );
}
function StateWidget() {
  // A widget whose value lives only in React state (e.g. a wheel date picker).
  const [when, setWhen] = useState('');
  const changes = useFormChanges([when]);
  return (
    <>
      <form ref={changes.ref}>
        <button type="button" onClick={() => setWhen('2026-12-16T10:00')}>Saat seç</button>
        <button type="button" onClick={() => setWhen('')}>Temizle</button>
      </form>
      <button type="button" onClick={() => setWhen('2026-12-17T09:00')}>Sayfa saati</button>
      <span data-status>{changes.dirty ? 'dirty' : 'clean'}</span>
    </>
  );
}
const button = (label: string) => Array.from(host!.querySelectorAll('button')).find((node) => node.textContent === label)!;

describe('useFormChanges', () => {
  it('ignores values the page fills in before the first edit', async () => {
    await render(<Controlled />);
    await click(button('Sayfa doldurdu'));
    expect(field('#name').value).toBe('Klinik');
    expect(status()).toBe('clean');
  });

  it('reports a typed change and becomes clean when the original value is typed back', async () => {
    await render(<Controlled />);
    await click(button('Sayfa doldurdu'));
    await typeInto(field('#name'), 'Klinik A');
    expect(status()).toBe('dirty');
    await typeInto(field('#name'), 'Klinik');
    expect(status()).toBe('clean');
  });

  it('tracks checkboxes and uncontrolled rows added after an edit', async () => {
    await render(<Controlled />);
    await click(field('input[name="urgent"]'));
    expect(status()).toBe('dirty');
    await click(field('input[name="urgent"]'));
    expect(status()).toBe('clean');
    await typeInto(field('#name'), 'x');
    await typeInto(field('#name'), '');
    await click(button('Satır ekle'));
    expect(status()).toBe('dirty');
  });

  it('takes the current values as the baseline after reset and on a new form element', async () => {
    await render(<Controlled />);
    await typeInto(field('#name'), 'Kaydedilen');
    await click(button('Kaydedildi'));
    expect(status()).toBe('clean');
    await typeInto(field('#name'), 'Yeni');
    expect(status()).toBe('dirty');
    await click(button('Yeniden kur'));
    expect(status()).toBe('clean');
  });

  it('tracks state-only widget values after the user interacts with the form', async () => {
    await render(<StateWidget />);
    await click(button('Sayfa saati'));
    expect(status()).toBe('clean');
    const pick = button('Saat seç');
    await act(async () => {
      pick.dispatchEvent(new Event('pointerdown', { bubbles: true }));
      pick.click();
    });
    expect(status()).toBe('dirty');
    await click(button('Temizle'));
    expect(status()).toBe('dirty');
    await click(button('Sayfa saati'));
    expect(status()).toBe('clean');
  });

});
