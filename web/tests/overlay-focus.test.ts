/** @vitest-environment jsdom */
import { describe, expect, it } from 'vitest';

import { focusableElements, trapTabKey } from '../src/ui/antd/overlay-focus';

describe('overlay focus ordering', () => {
  it('keeps focus on a pending dialog with no effective tab stops', () => {
    const dialog = document.createElement('div');
    dialog.tabIndex = -1;
    dialog.innerHTML = `
      <button disabled>Kapat</button>
      <fieldset disabled><select></select><button>Kaydet</button></fieldset>
      <input type="hidden" /><input tabindex="-1" />
      <div hidden><button>Gizli</button></div>
    `;
    document.body.append(dialog);
    dialog.focus();

    expect(focusableElements(dialog)).toEqual([]);
    for (const shiftKey of [false, true]) {
      const event = new KeyboardEvent('keydown', { key: 'Tab', shiftKey, cancelable: true });
      trapTabKey(event, dialog);
      expect(event.defaultPrevented).toBe(true);
      expect(document.activeElement).toBe(dialog);
    }
    dialog.remove();
  });

  it('treats a native summary as a focusable Staff follow-up target', () => {
    const dialog = document.createElement('div');
    dialog.innerHTML = '<summary>Tarih ve saati değiştir</summary><button type="button">Kapat</button>';
    document.body.append(dialog);
    const summary = dialog.querySelector('summary')!;
    const close = dialog.querySelector('button')!;

    expect(focusableElements(dialog)).toEqual([summary, close]);
    summary.focus();
    const event = new KeyboardEvent('keydown', { key: 'Tab', shiftKey: true, bubbles: true });
    trapTabKey(event, dialog);
    expect(document.activeElement).toBe(close);
    dialog.remove();
  });
});
