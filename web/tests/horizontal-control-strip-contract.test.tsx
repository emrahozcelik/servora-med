/** @vitest-environment jsdom */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { HorizontalControlStrip } from '../src/ui/HorizontalControlStrip';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const stripCss = readFileSync(resolve(__dirname, '../src/ui/horizontal-control-strip.css'), 'utf8');

type ItemMetric = {
  offsetLeft: number;
  width: number;
};

type ScrollMetricState = {
  clientWidth: number;
  scrollWidth: number;
  scrollLeft: number;
};

function installMockMetrics(
  scrollEl: HTMLElement,
  metrics: ScrollMetricState,
  itemMetrics: Record<string, ItemMetric>,
) {
  Object.defineProperty(scrollEl, 'clientWidth', {
    configurable: true,
    get: () => metrics.clientWidth,
  });
  Object.defineProperty(scrollEl, 'scrollWidth', {
    configurable: true,
    get: () => metrics.scrollWidth,
  });
  Object.defineProperty(scrollEl, 'scrollLeft', {
    configurable: true,
    get: () => metrics.scrollLeft,
    set: (value: number) => {
      const max = Math.max(0, metrics.scrollWidth - metrics.clientWidth);
      metrics.scrollLeft = Math.max(0, Math.min(max, value));
    },
  });
  Object.defineProperty(scrollEl, 'clientLeft', {
    configurable: true,
    get: () => 0,
  });

  scrollEl.getBoundingClientRect = () => ({
    left: 0,
    top: 0,
    right: metrics.clientWidth,
    bottom: 44,
    width: metrics.clientWidth,
    height: 44,
    x: 0,
    y: 0,
    toJSON: () => ({}),
  });

  for (const [key, item] of Object.entries(itemMetrics)) {
    const button = scrollEl.querySelector<HTMLElement>(`[data-key="${key}"]`);
    if (!button) continue;
    button.getBoundingClientRect = () => {
      const left = item.offsetLeft - metrics.scrollLeft;
      return {
        left,
        top: 0,
        right: left + item.width,
        bottom: 44,
        width: item.width,
        height: 44,
        x: left,
        y: 0,
        toJSON: () => ({}),
      };
    };
  }
}

const ITEMS = [
  { key: 'all', label: 'Tümü · 3' },
  { key: 'risk', label: 'Randevu riski · 2' },
  { key: 'requests', label: 'Personel talepleri · 2' },
  { key: 'offers', label: 'Teklifler · 1' },
  { key: 'unaccepted', label: 'Kabul edilmemiş işler · 1' },
];

const DEFAULT_ITEM_METRICS: Record<string, ItemMetric> = {
  all: { offsetLeft: 2, width: 88 },
  risk: { offsetLeft: 98, width: 142 },
  requests: { offsetLeft: 248, width: 170 },
  offers: { offsetLeft: 426, width: 104 },
  unaccepted: { offsetLeft: 538, width: 197 },
};

describe('HorizontalControlStrip contract', () => {
  let host: HTMLDivElement;
  let root: Root;
  let resizeCallbacks: Array<() => void>;
  let observedTargets: Set<Element>;

  beforeEach(() => {
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
    resizeCallbacks = [];
    observedTargets = new Set();

    class MockResizeObserver {
      private callback: () => void;
      constructor(callback: () => void) {
        this.callback = callback;
        resizeCallbacks.push(callback);
      }
      observe(target: Element) {
        observedTargets.add(target);
      }
      unobserve(target: Element) {
        observedTargets.delete(target);
      }
      disconnect() {
        observedTargets.clear();
      }
    }

    vi.stubGlobal('ResizeObserver', MockResizeObserver);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  });

  async function renderStrip(activeKey: string, metrics: ScrollMetricState) {
    await act(async () => {
      root.render(
        <HorizontalControlStrip
          activeKey={activeKey}
          className="intervention-filters"
          role="group"
          label="Müdahale türüne göre filtrele"
        >
          {ITEMS.map((item) => (
            <button
              key={item.key}
              type="button"
              data-key={item.key}
              aria-pressed={item.key === activeKey}
            >
              {item.label}
            </button>
          ))}
        </HorizontalControlStrip>,
      );
    });

    const scrollEl = host.querySelector<HTMLElement>('.horizontal-control-scroll')!;
    installMockMetrics(scrollEl, metrics, DEFAULT_ITEM_METRICS);

    // Re-trigger ResizeObserver + window resize so initial state reflects mocked DOM metrics.
    await act(async () => {
      for (const cb of resizeCallbacks) cb();
    });

    return {
      stripEl: host.querySelector<HTMLElement>('.horizontal-control-strip')!,
      scrollEl,
      startCue: host.querySelector<HTMLElement>('[data-overflow-cue="start"]')!,
      endCue: host.querySelector<HTMLElement>('[data-overflow-cue="end"]')!,
    };
  }

  it('toggles start/end overflow cue attributes from scroll metrics and keeps cues aria-hidden and non-focusable', async () => {
    const metrics: ScrollMetricState = { clientWidth: 740, scrollWidth: 740, scrollLeft: 0 };
    const { stripEl, scrollEl, startCue, endCue } = await renderStrip('all', metrics);

    // All fit: no cues shown
    expect(stripEl.getAttribute('data-overflow-start')).toBe('false');
    expect(stripEl.getAttribute('data-overflow-end')).toBe('false');
    expect(startCue.hidden).toBe(true);
    expect(endCue.hidden).toBe(true);

    // Cues are aria-hidden, non-interactive, non-focusable, and placed outside the scroll container
    expect(startCue.getAttribute('aria-hidden')).toBe('true');
    expect(endCue.getAttribute('aria-hidden')).toBe('true');
    expect(startCue.tabIndex).toBe(-1);
    expect(endCue.tabIndex).toBe(-1);
    expect(startCue.getAttribute('tabindex')).toBeNull();
    expect(endCue.getAttribute('tabindex')).toBeNull();
    expect(scrollEl.contains(startCue)).toBe(false);
    expect(scrollEl.contains(endCue)).toBe(false);

    // Narrow viewport at scroll start: end cue only
    metrics.clientWidth = 340;
    await act(async () => {
      for (const cb of resizeCallbacks) cb();
    });
    expect(stripEl.getAttribute('data-overflow-start')).toBe('false');
    expect(stripEl.getAttribute('data-overflow-end')).toBe('true');
    expect(startCue.hidden).toBe(true);
    expect(endCue.hidden).toBe(false);

    // Scrolled to middle: both start and end cues shown
    metrics.scrollLeft = 120;
    await act(async () => {
      scrollEl.dispatchEvent(new Event('scroll'));
    });
    expect(stripEl.getAttribute('data-overflow-start')).toBe('true');
    expect(stripEl.getAttribute('data-overflow-end')).toBe('true');
    expect(startCue.hidden).toBe(false);
    expect(endCue.hidden).toBe(false);

    // Scrolled to end: start cue only
    metrics.scrollLeft = 400;
    await act(async () => {
      scrollEl.dispatchEvent(new Event('scroll'));
    });
    expect(stripEl.getAttribute('data-overflow-start')).toBe('true');
    expect(stripEl.getAttribute('data-overflow-end')).toBe('false');
    expect(startCue.hidden).toBe(false);
    expect(endCue.hidden).toBe(true);
  });

  it('does not change scrollLeft on passive resize when active item is visible or manually scrolled', async () => {
    const metrics: ScrollMetricState = { clientWidth: 340, scrollWidth: 740, scrollLeft: 0 };
    const { stripEl, scrollEl } = await renderStrip('risk', metrics);

    // risk is at [98..240] — visible inside [0..340]. Manual scroll shifts to 60; risk stays visible at [38..180].
    metrics.scrollLeft = 60;
    await act(async () => {
      scrollEl.dispatchEvent(new Event('scroll'));
    });

    // Passive ResizeObserver + window resize must only re-measure cues, never change scrollLeft.
    metrics.clientWidth = 300;
    await act(async () => {
      for (const cb of resizeCallbacks) cb();
      window.dispatchEvent(new Event('resize'));
    });
    expect(metrics.scrollLeft).toBe(60);
    expect(stripEl.getAttribute('data-overflow-start')).toBe('true');
    expect(stripEl.getAttribute('data-overflow-end')).toBe('true');

    // Even if user manually scrolled past the active item, passive resize does not snap back.
    metrics.scrollLeft = 320;
    await act(async () => {
      scrollEl.dispatchEvent(new Event('scroll'));
      for (const cb of resizeCallbacks) cb();
      window.dispatchEvent(new Event('resize'));
    });
    expect(metrics.scrollLeft).toBe(320);
  });

  it('reveals a hidden active item by minimum distance on selection change and focus without scrolling visible items', async () => {
    const metrics: ScrollMetricState = { clientWidth: 340, scrollWidth: 740, scrollLeft: 0 };
    const { scrollEl } = await renderStrip('risk', metrics);
    expect(metrics.scrollLeft).toBe(0);

    // Selecting 'offers' ([426..530]) when clientWidth is 340 reveals it by minimum distance: 530 - 340 + 3 = 193
    await act(async () => {
      root.render(
        <HorizontalControlStrip
          activeKey="offers"
          className="intervention-filters"
          role="group"
          label="Müdahale türüne göre filtrele"
        >
          {ITEMS.map((item) => (
            <button
              key={item.key}
              type="button"
              data-key={item.key}
              aria-pressed={item.key === 'offers'}
            >
              {item.label}
            </button>
          ))}
        </HorizontalControlStrip>,
      );
    });
    expect(metrics.scrollLeft).toBe(193);

    // Changing selection to 'requests' ([248..418]), which is already visible inside [193..533], does NOT scroll
    await act(async () => {
      root.render(
        <HorizontalControlStrip
          activeKey="requests"
          className="intervention-filters"
          role="group"
          label="Müdahale türüne göre filtrele"
        >
          {ITEMS.map((item) => (
            <button
              key={item.key}
              type="button"
              data-key={item.key}
              aria-pressed={item.key === 'requests'}
            >
              {item.label}
            </button>
          ))}
        </HorizontalControlStrip>,
      );
    });
    expect(metrics.scrollLeft).toBe(193);

    // Focusing hidden 'all' ([2..90]) reveals it on the left: 193 + (2 - 193) - 3 = 0
    const allButton = scrollEl.querySelector<HTMLButtonElement>('[data-key="all"]')!;
    await act(async () => {
      allButton.focus();
    });
    expect(metrics.scrollLeft).toBe(0);
  });

  it('settles multi-step cue layout width changes (358 -> 334 -> 310) until selected control is fully visible and stays put on passive resize', async () => {
    const items = [
      { key: 'all', label: 'Tümü · 3' },
      { key: 'risk', label: 'Randevu riski · 2' },
      { key: 'requests', label: 'Personel talepleri · 2' },
      { key: 'offers', label: 'Teklifler · 1' },
    ];
    const itemMetrics: Record<string, ItemMetric> = {
      all: { offsetLeft: 2, width: 90 },
      risk: { offsetLeft: 100, width: 92 },
      requests: { offsetLeft: 200, width: 150 },
      offers: { offsetLeft: 360, width: 240 },
    };

    let baseWidth = 358;
    let scrollWidth = 358;
    let scrollLeft = 0;
    const widthHistory: number[] = [];

    await act(async () => {
      root.render(
        <HorizontalControlStrip
          activeKey="all"
          className="intervention-filters"
          role="group"
          label="Müdahale türüne göre filtrele"
        >
          {items.map((item) => (
            <button
              key={item.key}
              type="button"
              data-key={item.key}
              aria-pressed={item.key === 'all'}
            >
              {item.label}
            </button>
          ))}
        </HorizontalControlStrip>,
      );
    });

    const scrollEl = host.querySelector<HTMLElement>('.horizontal-control-scroll')!;
    const startCue = host.querySelector<HTMLElement>('[data-overflow-cue="start"]')!;
    const endCue = host.querySelector<HTMLElement>('[data-overflow-cue="end"]')!;

    const metrics: ScrollMetricState = {
      get clientWidth() {
        const width = baseWidth - (startCue.hidden ? 0 : 24) - (endCue.hidden ? 0 : 24);
        if (widthHistory.at(-1) !== width) widthHistory.push(width);
        return width;
      },
      get scrollWidth() {
        return scrollWidth;
      },
      get scrollLeft() {
        return scrollLeft;
      },
      set scrollLeft(value: number) {
        const max = Math.max(0, scrollWidth - metrics.clientWidth);
        scrollLeft = Math.max(0, Math.min(max, value));
      },
    };

    installMockMetrics(scrollEl, metrics, itemMetrics);
    await act(async () => {
      for (const cb of resizeCallbacks) cb();
    });
    expect(metrics.clientWidth).toBe(358);
    expect(startCue.hidden).toBe(true);
    expect(endCue.hidden).toBe(true);

    // Selection change to 'requests' ([200..350]) while content overflows (scrollWidth=600):
    // 358 (visible) -> end cue opens -> 334 (scrolls 19) -> start cue opens -> 310 (scrolls 24 more to 43).
    scrollWidth = 600;
    widthHistory.length = 0;
    await act(async () => {
      root.render(
        <HorizontalControlStrip
          activeKey="requests"
          className="intervention-filters"
          role="group"
          label="Müdahale türüne göre filtrele"
        >
          {items.map((item) => (
            <button
              key={item.key}
              type="button"
              data-key={item.key}
              aria-pressed={item.key === 'requests'}
            >
              {item.label}
            </button>
          ))}
        </HorizontalControlStrip>,
      );
    });

    expect(widthHistory).toEqual([358, 334, 310]);
    expect(metrics.clientWidth).toBe(310);
    expect(metrics.scrollLeft).toBe(43);
    expect(startCue.hidden).toBe(false);
    expect(endCue.hidden).toBe(false);

    const selectedButton = scrollEl.querySelector<HTMLButtonElement>('[data-key="requests"]')!;
    const selectedRect = selectedButton.getBoundingClientRect();
    expect(selectedRect.left).toBeGreaterThanOrEqual(0);
    expect(selectedRect.right).toBeLessThanOrEqual(metrics.clientWidth);

    // Passive resize after settling must not change scrollLeft even if the active item clips again.
    baseWidth = 300;
    await act(async () => {
      for (const cb of resizeCallbacks) cb();
      window.dispatchEvent(new Event('resize'));
    });
    expect(metrics.clientWidth).toBe(252);
    expect(metrics.scrollLeft).toBe(43);
  });

  it('cancels a pending reveal on manual scroll and prevents background selection changes from overriding manual scroll or moving focus', async () => {
    const items = [
      { key: 'all', label: 'Tümü · 3' },
      { key: 'risk', label: 'Randevu riski · 2' },
      { key: 'requests', label: 'Personel talepleri · 2' },
      { key: 'offers', label: 'Teklifler · 1' },
    ];
    const itemMetrics: Record<string, ItemMetric> = {
      all: { offsetLeft: 2, width: 90 },
      risk: { offsetLeft: 100, width: 92 },
      requests: { offsetLeft: 200, width: 150 },
      offers: { offsetLeft: 360, width: 240 },
    };

    let baseWidth = 358;
    let scrollWidth = 358;
    let scrollLeft = 0;

    await act(async () => {
      root.render(
        <HorizontalControlStrip
          activeKey="all"
          className="intervention-filters"
          role="group"
          label="Müdahale türüne göre filtrele"
        >
          {items.map((item) => (
            <button
              key={item.key}
              type="button"
              data-key={item.key}
              aria-pressed={item.key === 'all'}
            >
              {item.label}
            </button>
          ))}
        </HorizontalControlStrip>,
      );
    });

    const scrollEl = host.querySelector<HTMLElement>('.horizontal-control-scroll')!;
    const startCue = host.querySelector<HTMLElement>('[data-overflow-cue="start"]')!;
    const endCue = host.querySelector<HTMLElement>('[data-overflow-cue="end"]')!;

    let cancelTriggered = false;
    const metrics: ScrollMetricState = {
      get clientWidth() {
        const width = baseWidth - (startCue.hidden ? 0 : 24) - (endCue.hidden ? 0 : 24);
        // Simulate a user manual scroll arriving while the 310px cue-settling pass is pending.
        if (!cancelTriggered && width === 310) {
          cancelTriggered = true;
          scrollLeft = 12;
          scrollEl.dispatchEvent(new Event('scroll'));
        }
        return width;
      },
      get scrollWidth() {
        return scrollWidth;
      },
      get scrollLeft() {
        return scrollLeft;
      },
      set scrollLeft(value: number) {
        const max = Math.max(0, scrollWidth - metrics.clientWidth);
        scrollLeft = Math.max(0, Math.min(max, value));
      },
    };

    installMockMetrics(scrollEl, metrics, itemMetrics);
    await act(async () => {
      for (const cb of resizeCallbacks) cb();
    });

    // Focus 'requests' ([200..350]) with overflowing content; pass 1 scrolls to 19,
    // start cue opens (310px), manual scroll to 12 fires and cancels pass 2.
    scrollWidth = 600;
    const requestsButton = scrollEl.querySelector<HTMLButtonElement>('[data-key="requests"]')!;
    await act(async () => {
      requestsButton.focus();
    });
    expect(cancelTriggered).toBe(true);
    expect(metrics.scrollLeft).toBe(12);

    // Move focus outside the strip; a background activeKey change must not override manual scroll or move focus.
    const outsideButton = document.createElement('button');
    document.body.append(outsideButton);
    outsideButton.focus();
    expect(document.activeElement).toBe(outsideButton);

    await act(async () => {
      root.render(
        <HorizontalControlStrip
          activeKey="offers"
          className="intervention-filters"
          role="group"
          label="Müdahale türüne göre filtrele"
        >
          {items.map((item) => (
            <button
              key={item.key}
              type="button"
              data-key={item.key}
              aria-pressed={item.key === 'offers'}
            >
              {item.label}
            </button>
          ))}
        </HorizontalControlStrip>,
      );
    });
    expect(metrics.scrollLeft).toBe(12);
    expect(document.activeElement).toBe(outsideButton);
    outsideButton.remove();

    // Passive resize after settling must not change scrollLeft either.
    baseWidth = 320;
    await act(async () => {
      for (const cb of resizeCallbacks) cb();
      window.dispatchEvent(new Event('resize'));
    });
    expect(metrics.scrollLeft).toBe(12);
  });

  it('bounds cue-settling reveal passes to prevent oscillation', async () => {
    const items = [
      { key: 'all', label: 'Tümü · 3' },
      { key: 'target', label: 'Hedef · 1' },
    ];
    const itemMetrics: Record<string, ItemMetric> = {
      all: { offsetLeft: 2, width: 90 },
      target: { offsetLeft: 250, width: 105 },
    };

    let scrollWidth = 355;
    let scrollLeft = 0;
    let currentWidth = 330;

    await act(async () => {
      root.render(
        <HorizontalControlStrip
          activeKey="all"
          className="intervention-filters"
          role="group"
          label="Müdahale türüne göre filtrele"
        >
          {items.map((item) => (
            <button
              key={item.key}
              type="button"
              data-key={item.key}
              aria-pressed={item.key === 'all'}
            >
              {item.label}
            </button>
          ))}
        </HorizontalControlStrip>,
      );
    });

    const scrollEl = host.querySelector<HTMLElement>('.horizontal-control-scroll')!;
    const endCue = host.querySelector<HTMLElement>('[data-overflow-cue="end"]')!;
    const settledWidths: number[] = [];

    const metrics: ScrollMetricState = {
      get clientWidth() {
        // Flip clientWidth between 330 (when endCue is hidden) and 360 (when endCue is shown)
        // so measureOverflow alternates end=true / end=false on every cue render.
        currentWidth = endCue.hidden ? 330 : 360;
        if (settledWidths.at(-1) !== currentWidth) settledWidths.push(currentWidth);
        return currentWidth;
      },
      get scrollWidth() {
        return scrollWidth;
      },
      get scrollLeft() {
        return scrollLeft;
      },
      set scrollLeft(value: number) {
        const max = Math.max(0, scrollWidth - metrics.clientWidth);
        scrollLeft = Math.max(0, Math.min(max, value));
      },
    };

    installMockMetrics(scrollEl, metrics, itemMetrics);
    scrollWidth = 390;
    settledWidths.length = 0;

    await act(async () => {
      root.render(
        <HorizontalControlStrip
          activeKey="target"
          className="intervention-filters"
          role="group"
          label="Müdahale türüne göre filtrele"
        >
          {items.map((item) => (
            <button
              key={item.key}
              type="button"
              data-key={item.key}
              aria-pressed={item.key === 'target'}
            >
              {item.label}
            </button>
          ))}
        </HorizontalControlStrip>,
      );
    });

    // Trigger (330) + max 3 settling passes (360 -> 330 -> 360), then stops without infinite loop.
    expect(settledWidths).toEqual([330, 360, 330, 360]);
    expect(metrics.scrollLeft).toBe(28);
  });

  it('preserves group semantics, aria-label, aria-pressed, and CSS reduced-motion/token rules', () => {
    expect(stripCss).toContain('var(--muted)');
    expect(stripCss).toContain('var(--rule)');
    expect(stripCss).toContain('pointer-events: none');
    expect(stripCss).toContain('@media (prefers-reduced-motion: reduce)');
    expect(stripCss).toContain('.horizontal-control-cue[hidden]');
  });

  it('keeps role="group", aria-label, and aria-pressed buttons intact in DOM', async () => {
    const metrics: ScrollMetricState = { clientWidth: 740, scrollWidth: 740, scrollLeft: 0 };
    const { scrollEl } = await renderStrip('requests', metrics);

    expect(scrollEl.getAttribute('role')).toBe('group');
    expect(scrollEl.getAttribute('aria-label')).toBe('Müdahale türüne göre filtrele');

    const buttons = Array.from(scrollEl.querySelectorAll<HTMLButtonElement>('button'));
    expect(buttons).toHaveLength(5);
    expect(buttons.map((b) => b.getAttribute('aria-pressed'))).toEqual([
      'false',
      'false',
      'true',
      'false',
      'false',
    ]);
  });

  it('closes cues and resets scroll when outer wrapper widens (340 -> 358) to fit 350px content', async () => {
    const items = [
      { key: 'all', label: 'Tümü · 3' },
      { key: 'risk', label: 'Randevu riski · 2' },
      { key: 'requests', label: 'Personel talepleri · 2' },
    ];
    const itemMetrics: Record<string, ItemMetric> = {
      all: { offsetLeft: 2, width: 90 },
      risk: { offsetLeft: 100, width: 110 },
      requests: { offsetLeft: 218, width: 130 },
    };

    let outerWidth = 340;
    const scrollWidth = 350;
    let scrollLeft = 0;

    await act(async () => {
      root.render(
        <HorizontalControlStrip
          activeKey="all"
          className="intervention-filters"
          role="group"
          label="Müdahale türüne göre filtrele"
        >
          {items.map((item) => (
            <button
              key={item.key}
              type="button"
              data-key={item.key}
              aria-pressed={item.key === 'all'}
            >
              {item.label}
            </button>
          ))}
        </HorizontalControlStrip>,
      );
    });

    const stripEl = host.querySelector<HTMLElement>('.horizontal-control-strip')!;
    const scrollEl = host.querySelector<HTMLElement>('.horizontal-control-scroll')!;
    const startCue = host.querySelector<HTMLElement>('[data-overflow-cue="start"]')!;
    const endCue = host.querySelector<HTMLElement>('[data-overflow-cue="end"]')!;

    Object.defineProperty(stripEl, 'clientWidth', {
      configurable: true,
      get: () => outerWidth,
    });

    const metrics: ScrollMetricState = {
      get clientWidth() {
        return outerWidth - (startCue.hidden ? 0 : 24) - (endCue.hidden ? 0 : 24);
      },
      get scrollWidth() {
        return scrollWidth;
      },
      get scrollLeft() {
        return scrollLeft;
      },
      set scrollLeft(value: number) {
        const max = Math.max(0, scrollWidth - metrics.clientWidth);
        scrollLeft = Math.max(0, Math.min(max, value));
      },
    };

    installMockMetrics(scrollEl, metrics, itemMetrics);
    await act(async () => {
      for (const cb of resizeCallbacks) cb();
    });

    expect(observedTargets.has(stripEl)).toBe(true);
    expect(observedTargets.has(scrollEl)).toBe(true);
    expect(startCue.hidden).toBe(true);
    expect(endCue.hidden).toBe(false);
    expect(metrics.clientWidth).toBe(316);

    // Widening from 340 -> 358 at scrollLeft=0 must close the 24px end cue instead of staying trapped at 334px.
    outerWidth = 358;
    await act(async () => {
      for (const cb of resizeCallbacks) cb();
    });
    expect(stripEl.getAttribute('data-overflow-start')).toBe('false');
    expect(stripEl.getAttribute('data-overflow-end')).toBe('false');
    expect(startCue.hidden).toBe(true);
    expect(endCue.hidden).toBe(true);
    expect(metrics.clientWidth).toBe(358);
    expect(metrics.scrollLeft).toBe(0);

    // Narrow to 340 and scroll manually so both cues open (292px viewport), then widen to 358 -> cues close and scroll resets to 0.
    outerWidth = 340;
    await act(async () => {
      for (const cb of resizeCallbacks) cb();
    });
    expect(endCue.hidden).toBe(false);

    metrics.scrollLeft = 16;
    await act(async () => {
      scrollEl.dispatchEvent(new Event('scroll'));
    });
    expect(startCue.hidden).toBe(false);
    expect(endCue.hidden).toBe(false);
    expect(metrics.clientWidth).toBe(292);

    outerWidth = 358;
    await act(async () => {
      for (const cb of resizeCallbacks) cb();
    });
    expect(stripEl.getAttribute('data-overflow-start')).toBe('false');
    expect(stripEl.getAttribute('data-overflow-end')).toBe('false');
    expect(startCue.hidden).toBe(true);
    expect(endCue.hidden).toBe(true);
    expect(metrics.clientWidth).toBe(358);
    expect(metrics.scrollLeft).toBe(0);
  });

  it('closes cues and resets scroll when content shrinks to fit outer width while cues are open', async () => {
    const items = [
      { key: 'all', label: 'Tümü · 3' },
      { key: 'risk', label: 'Randevu riski · 2' },
      { key: 'requests', label: 'Personel talepleri · 2' },
    ];
    const itemMetrics: Record<string, ItemMetric> = {
      all: { offsetLeft: 2, width: 90 },
      risk: { offsetLeft: 100, width: 110 },
      requests: { offsetLeft: 218, width: 198 },
    };

    const outerWidth = 358;
    let scrollWidth = 420;
    let scrollLeft = 0;

    await act(async () => {
      root.render(
        <HorizontalControlStrip
          activeKey="all"
          className="intervention-filters"
          role="group"
          label="Müdahale türüne göre filtrele"
        >
          {items.map((item) => (
            <button
              key={item.key}
              type="button"
              data-key={item.key}
              aria-pressed={item.key === 'all'}
            >
              {item.label}
            </button>
          ))}
        </HorizontalControlStrip>,
      );
    });

    const stripEl = host.querySelector<HTMLElement>('.horizontal-control-strip')!;
    const scrollEl = host.querySelector<HTMLElement>('.horizontal-control-scroll')!;
    const startCue = host.querySelector<HTMLElement>('[data-overflow-cue="start"]')!;
    const endCue = host.querySelector<HTMLElement>('[data-overflow-cue="end"]')!;

    Object.defineProperty(stripEl, 'clientWidth', {
      configurable: true,
      get: () => outerWidth,
    });

    const metrics: ScrollMetricState = {
      get clientWidth() {
        return outerWidth - (startCue.hidden ? 0 : 24) - (endCue.hidden ? 0 : 24);
      },
      get scrollWidth() {
        return scrollWidth;
      },
      get scrollLeft() {
        return scrollLeft;
      },
      set scrollLeft(value: number) {
        const max = Math.max(0, scrollWidth - metrics.clientWidth);
        scrollLeft = Math.max(0, Math.min(max, value));
      },
    };

    installMockMetrics(scrollEl, metrics, itemMetrics);
    await act(async () => {
      for (const cb of resizeCallbacks) cb();
    });
    expect(endCue.hidden).toBe(false);
    expect(metrics.clientWidth).toBe(334);

    metrics.scrollLeft = 40;
    await act(async () => {
      scrollEl.dispatchEvent(new Event('scroll'));
    });
    expect(startCue.hidden).toBe(false);
    expect(endCue.hidden).toBe(false);
    expect(metrics.clientWidth).toBe(310);

    // Content shrinks from 420 -> 350: fits within 358px outer width even though 350 > 310 (cue-reduced viewport).
    scrollWidth = 350;
    await act(async () => {
      for (const cb of resizeCallbacks) cb();
    });

    expect(stripEl.getAttribute('data-overflow-start')).toBe('false');
    expect(stripEl.getAttribute('data-overflow-end')).toBe('false');
    expect(startCue.hidden).toBe(true);
    expect(endCue.hidden).toBe(true);
    expect(metrics.clientWidth).toBe(358);
    expect(metrics.scrollLeft).toBe(0);
  });

  it('keeps an initially selected item revealed when async children labels grow, unless user manually scrolled', async () => {
    const initialMetrics: Record<string, ItemMetric> = {
      all: { offsetLeft: 2, width: 70 },
      risk: { offsetLeft: 80, width: 110 },
      requests: { offsetLeft: 198, width: 140 },
    };
    const grownMetrics: Record<string, ItemMetric> = {
      all: { offsetLeft: 2, width: 90 },
      risk: { offsetLeft: 100, width: 130 },
      requests: { offsetLeft: 238, width: 162 },
    };

    let outerWidth = 340;
    let scrollWidth = 340;
    let scrollLeft = 0;

    const renderWithLabels = (suffix: string) => (
      <HorizontalControlStrip
        activeKey="requests"
        className="intervention-filters"
        role="group"
        label="Müdahale türüne göre filtrele"
      >
        <button type="button" data-key="all" aria-pressed={false}>Tümü{suffix}</button>
        <button type="button" data-key="risk" aria-pressed={false}>Randevu riski{suffix}</button>
        <button type="button" data-key="requests" aria-pressed={true}>Personel talepleri{suffix}</button>
      </HorizontalControlStrip>
    );

    await act(async () => {
      root.render(renderWithLabels(''));
    });

    const stripEl = host.querySelector<HTMLElement>('.horizontal-control-strip')!;
    const scrollEl = host.querySelector<HTMLElement>('.horizontal-control-scroll')!;
    const startCue = host.querySelector<HTMLElement>('[data-overflow-cue="start"]')!;
    const endCue = host.querySelector<HTMLElement>('[data-overflow-cue="end"]')!;

    Object.defineProperty(stripEl, 'clientWidth', {
      configurable: true,
      get: () => outerWidth,
    });

    const metrics: ScrollMetricState = {
      get clientWidth() {
        return outerWidth - (startCue.hidden ? 0 : 24) - (endCue.hidden ? 0 : 24);
      },
      get scrollWidth() {
        return scrollWidth;
      },
      get scrollLeft() {
        return scrollLeft;
      },
      set scrollLeft(value: number) {
        const max = Math.max(0, scrollWidth - metrics.clientWidth);
        scrollLeft = Math.max(0, Math.min(max, value));
      },
    };

    installMockMetrics(scrollEl, metrics, initialMetrics);
    await act(async () => {
      for (const cb of resizeCallbacks) cb();
    });
    expect(metrics.scrollLeft).toBe(0);

    // Async counts arrive and grow scrollWidth to 402: selected item ('requests' at [238..400]) stays revealed.
    scrollWidth = 402;
    installMockMetrics(scrollEl, metrics, grownMetrics);
    await act(async () => {
      root.render(renderWithLabels(' · 1'));
    });
    const requestsButton = scrollEl.querySelector<HTMLButtonElement>('[data-key="requests"]')!;
    const rect = requestsButton.getBoundingClientRect();
    expect(rect.left).toBeGreaterThanOrEqual(0);
    expect(rect.right).toBeLessThanOrEqual(metrics.clientWidth);

    // Once user manually scrolls away, subsequent children updates preserve manual scroll.
    metrics.scrollLeft = 0;
    await act(async () => {
      scrollEl.dispatchEvent(new Event('scroll'));
    });
    await act(async () => {
      root.render(renderWithLabels(' · 2'));
    });
    expect(metrics.scrollLeft).toBe(0);
  });

  it('reveals selected control when content grows via passive resize unless user manually scrolled', async () => {
    const initialMetrics: Record<string, ItemMetric> = {
      all: { offsetLeft: 2, width: 90 },
      risk: { offsetLeft: 100, width: 112 },
      requests: { offsetLeft: 220, width: 128 },
    };
    const scaledMetrics: Record<string, ItemMetric> = {
      all: { offsetLeft: 2, width: 160 },
      risk: { offsetLeft: 170, width: 182 },
      requests: { offsetLeft: 360, width: 190 },
    };
    const furtherScaledMetrics: Record<string, ItemMetric> = {
      all: { offsetLeft: 2, width: 190 },
      risk: { offsetLeft: 200, width: 212 },
      requests: { offsetLeft: 420, width: 210 },
    };

    const outerWidth = 358;
    let scrollWidth = 350;
    let scrollLeft = 0;

    await act(async () => {
      root.render(
        <HorizontalControlStrip
          activeKey="requests"
          className="intervention-filters"
          role="group"
          label="Müdahale türüne göre filtrele"
        >
          <button type="button" data-key="all" aria-pressed={false}>Tümü · 1</button>
          <button type="button" data-key="risk" aria-pressed={false}>Randevu riski · 1</button>
          <button type="button" data-key="requests" aria-pressed={true}>Personel talepleri · 1</button>
        </HorizontalControlStrip>,
      );
    });

    const stripEl = host.querySelector<HTMLElement>('.horizontal-control-strip')!;
    const scrollEl = host.querySelector<HTMLElement>('.horizontal-control-scroll')!;
    const startCue = host.querySelector<HTMLElement>('[data-overflow-cue="start"]')!;
    const endCue = host.querySelector<HTMLElement>('[data-overflow-cue="end"]')!;

    Object.defineProperty(stripEl, 'clientWidth', {
      configurable: true,
      get: () => outerWidth,
    });

    const metrics: ScrollMetricState = {
      get clientWidth() {
        return outerWidth - (startCue.hidden ? 0 : 24) - (endCue.hidden ? 0 : 24);
      },
      get scrollWidth() {
        return scrollWidth;
      },
      get scrollLeft() {
        return scrollLeft;
      },
      set scrollLeft(value: number) {
        const max = Math.max(0, scrollWidth - metrics.clientWidth);
        scrollLeft = Math.max(0, Math.min(max, value));
      },
    };

    installMockMetrics(scrollEl, metrics, initialMetrics);
    await act(async () => {
      for (const cb of resizeCallbacks) cb();
    });
    expect(metrics.scrollLeft).toBe(0);

    // Passive resize where content grows (e.g. root font-size scaling) and clips selected item -> reveals it.
    scrollWidth = 560;
    installMockMetrics(scrollEl, metrics, scaledMetrics);
    await act(async () => {
      for (const cb of resizeCallbacks) cb();
    });
    const requestsButton = scrollEl.querySelector<HTMLButtonElement>('[data-key="requests"]')!;
    const revealedRect = requestsButton.getBoundingClientRect();
    expect(revealedRect.left).toBeGreaterThanOrEqual(0);
    expect(revealedRect.right).toBeLessThanOrEqual(metrics.clientWidth);
    expect(metrics.scrollLeft).toBeGreaterThan(0);

    // After manual scroll, passive content growth must preserve scrollLeft.
    metrics.scrollLeft = 10;
    await act(async () => {
      scrollEl.dispatchEvent(new Event('scroll'));
    });

    scrollWidth = 640;
    installMockMetrics(scrollEl, metrics, furtherScaledMetrics);
    await act(async () => {
      for (const cb of resizeCallbacks) cb();
    });
    expect(metrics.scrollLeft).toBe(10);
  });
});
