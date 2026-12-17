/** @vitest-environment jsdom */
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';
import { PhoneInput } from '../src/ui/PhoneInput';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

describe('phone form contracts', () => {
  it.each([null, 'Santral 555 dahili 24', '+44 20 7123 4567', '+905321234567'])(
    'preserves %s on untouched submit and accepts international edits', async stored => {
      const form = document.createElement('form');
      const root = createRoot(form);
      const change = vi.fn();
      try {
        await act(async () => root.render(<PhoneInput mode="free" name="phone" defaultValue={stored} onChange={change} />));
        expect(new FormData(form).get('phone')).toBe(stored ?? '');
        const field = form.querySelector('input')!;
        for (const next of ['+49 30 123456 ext 7', '']) {
          await act(async () => {
            Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, next);
            field.dispatchEvent(new Event('input', { bubbles: true }));
          });
          expect(change).toHaveBeenLastCalledWith(next);
          expect(new FormData(form).get('phone')).toBe(next);
        }
      } finally { await act(async () => root.unmount()); }
    });
});
