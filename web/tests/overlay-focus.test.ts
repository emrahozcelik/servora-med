/** @vitest-environment jsdom */
import { describe, expect, it, vi } from 'vitest';

import { focusMovedToUpperModal, focusableElements, restoreFocus, trapTabKey } from '../src/ui/antd/overlay-focus';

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

  it('leaves the native date input between the retry and footer in browser tab order', () => {
    const dialog = document.createElement('div');
    dialog.innerHTML = '<button>Retry</button><input type="datetime-local"><button>Cancel</button>';
    document.body.append(dialog);
    try {
      const date = dialog.querySelector('input')!;
      date.focus();
      for (const shiftKey of [false, true]) {
        const event = new KeyboardEvent('keydown', { key: 'Tab', shiftKey, cancelable: true });
        trapTabKey(event, dialog);
        expect(event.defaultPrevented).toBe(false);
        expect(document.activeElement).toBe(date);
      }
    } finally {
      dialog.remove();
    }
  });

  it('leaves nested modal boundaries to the inner trap, including a handled wrap', () => {
    const outer = document.createElement('div');
    outer.innerHTML = '<button>Open</button><div role="dialog" aria-modal="true"><button>Done</button></div><button>Cancel</button>';
    document.body.append(outer);
    try {
      const inner = outer.querySelector('div')!;
      const done = inner.querySelector('button')!;
      done.focus();
      const key = new KeyboardEvent('keydown', { key: 'Tab', cancelable: true });
      trapTabKey(key, outer);
      expect(key.defaultPrevented).toBe(false);
      trapTabKey(key, inner);
      expect(key.defaultPrevented).toBe(true);
      trapTabKey(key, outer);
      expect(document.activeElement).toBe(done);
    } finally {
      outer.remove();
    }
  });
});

describe('overlay keyboard handoff', () => {
  it('requests a native visible indicator on the only effective stop in either direction', () => {
    const dialog = document.createElement('div');
    dialog.tabIndex = -1;
    dialog.innerHTML = '<button style="display:none">Hidden</button><button>Retry</button>';
    document.body.append(dialog);
    const retry = dialog.lastElementChild as HTMLButtonElement;
    const focus = vi.spyOn(retry, 'focus');
    try {
      expect(focusableElements(dialog)).toEqual([retry]);
      for (const shiftKey of [true, false]) {
        dialog.focus();
        trapTabKey(new KeyboardEvent('keydown', { key: 'Tab', shiftKey, cancelable: true }), dialog);
        expect(document.activeElement).toBe(retry);
        expect(focus).toHaveBeenCalledWith({ focusVisible: true });
      }
    } finally {
      dialog.remove();
    }
  });

  it.each(['disabled', 'hidden', 'inert', 'removed', 'unfocusable'])(
    'falls back if the opener becomes %s before restoration',
    async (state) => {
      const host = document.createElement('div');
      host.innerHTML = '<button>Opener</button><h2 tabindex="-1">Receipt</h2>';
      document.body.append(host);
      const opener = host.querySelector('button')!;
      const receipt = host.querySelector('h2')!;
      const preferred = state === 'unfocusable' ? host : opener;
      try {
        restoreFocus({ current: preferred }, receipt);
        if (state === 'removed') opener.remove();
        else opener.setAttribute(state, '');
        await Promise.resolve();
        expect(document.activeElement).toBe(receipt);
      } finally {
        host.remove();
      }
    },
  );

  it('leaves focus in a newly opened modal during queued cleanup', async () => {
    const host = document.createElement('div');
    host.innerHTML = '<button>Open</button><div role="dialog" aria-modal="true"><button>Cancel</button></div>';
    document.body.append(host);
    try {
      restoreFocus({ current: host.querySelector('button') });
      const cancel = host.querySelector('div button') as HTMLButtonElement;
      cancel.focus();
      await Promise.resolve();
      expect(document.activeElement).toBe(cancel);
    } finally {
      host.remove();
    }
  });
});

describe('UI-GUARD-001 focusMovedToUpperModal', () => {
  it('yields only to a separate modal dialog later in document order', () => {
    document.body.innerHTML = `
      <div id="lower" role="dialog" aria-modal="true"><button id="in-lower">x</button>
        <div id="nested" role="dialog" aria-modal="true"><button id="in-nested">y</button></div></div>
      <button id="page">p</button>
      <div id="upper" role="dialog" aria-modal="true"><button id="in-upper">z</button></div>`;
    const el = (id: string) => document.getElementById(id)!;
    expect(focusMovedToUpperModal(el('lower'), el('in-upper'))).toBe(true);
    expect(focusMovedToUpperModal(el('upper'), el('in-lower'))).toBe(false);
    expect(focusMovedToUpperModal(el('lower'), el('page'))).toBe(false);
    expect(focusMovedToUpperModal(el('lower'), el('in-nested'))).toBe(false);
    expect(focusMovedToUpperModal(el('lower'), el('in-lower'))).toBe(false);
    expect(focusMovedToUpperModal(null, el('in-upper'))).toBe(false);
    document.body.innerHTML = '';
  });
});
