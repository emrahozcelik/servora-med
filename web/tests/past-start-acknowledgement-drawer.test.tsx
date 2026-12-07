/** @vitest-environment jsdom */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { PastStartAcknowledgementDrawer } from '../src/jobs/PastStartAcknowledgementDrawer';
import { ServoraAntProvider } from '../src/ui/antd';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

describe('PastStartAcknowledgementDrawer', () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
  });

  afterEach(async () => {
    await act(async () => { root.unmount(); });
    host.remove();
  });

  it('keeps schedule alternative, Vazgeç, and submit in DOM order with review-buttons--dom-order', async () => {
    const onShiftToFuture = vi.fn();
    await act(async () => {
      root.render(
        <ServoraAntProvider>
          <PastStartAcknowledgementDrawer
            open
            description="Planlanan başlangıç saati geçmiş görünüyor."
            onShiftToFuture={onShiftToFuture}
            shiftToFutureLabel="Saati şimdiye / geleceğe al"
            onDismiss={() => {}}
            onConfirm={() => {}}
          />
        </ServoraAntProvider>,
      );
    });

    const actions = document.querySelector('[data-servora-form-drawer="true"] form[data-past-start-acknowledgement="true"] .review-buttons');
    expect(actions?.classList.contains('review-buttons--dom-order')).toBe(true);
    const buttons = Array.from(actions?.querySelectorAll('button') ?? []);
    expect(buttons.map((b) => b.textContent?.trim())).toEqual([
      'Saati şimdiye / geleceğe al',
      'Vazgeç',
      'Onayla ve devam et',
    ]);
    expect(buttons[0]?.classList.contains('secondary-button')).toBe(true);
    expect(buttons[1]?.classList.contains('secondary-button')).toBe(true);
    expect(buttons[2]?.classList.contains('primary-button')).toBe(true);

    await act(async () => { buttons[0]!.click(); });
    expect(onShiftToFuture).toHaveBeenCalledTimes(1);
  });

  it('keeps Vazgeç and submit in DOM order without onShiftToFuture and dismisses on Escape', async () => {
    const onDismiss = vi.fn();
    await act(async () => {
      root.render(
        <ServoraAntProvider>
          <PastStartAcknowledgementDrawer
            open
            description="Planlanan başlangıç saati geçmiş görünüyor."
            onDismiss={onDismiss}
            onConfirm={() => {}}
          />
        </ServoraAntProvider>,
      );
    });

    const actions = document.querySelector('[data-servora-form-drawer="true"] form[data-past-start-acknowledgement="true"] .review-buttons');
    expect(actions?.classList.contains('review-buttons--dom-order')).toBe(true);
    const buttons = Array.from(actions?.querySelectorAll('button') ?? []);
    expect(buttons.map((b) => b.textContent?.trim())).toEqual(['Vazgeç', 'Onayla ve devam et']);
    expect(buttons[0]?.classList.contains('secondary-button')).toBe(true);
    expect(buttons[1]?.classList.contains('primary-button')).toBe(true);

    const dialog = document.querySelector('[data-servora-form-drawer="true"] [role="dialog"]')!;
    await act(async () => {
      dialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });
});
