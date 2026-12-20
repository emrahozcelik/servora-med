import { describe, expect, it } from 'vitest';

import {
  evaluateWeeklyActionsStickyLayout,
  parseCssPx,
} from '../src/jobs/weekly-editor-sticky';

describe('weekly-editor-sticky (F32 hybrid placement & hysteresis)', () => {
  it('parses positive px strings and rejects empty or non-px values', () => {
    expect(parseCssPx('151px')).toBe(151);
    expect(parseCssPx(' 61.5px ')).toBe(61.5);
    expect(parseCssPx('0px')).toBe(0);
    expect(parseCssPx('')).toBe(0);
    expect(parseCssPx('3.75rem')).toBe(0);
    expect(parseCssPx(null)).toBe(0);
  });

  it('keeps normal mobile phone (390x844 @ 100%) sticky with real measured bar height', () => {
    const decision = evaluateWeeklyActionsStickyLayout({
      inMobileShell: true,
      viewportWidth: 390,
      viewportHeight: 844,
      topChromeHeight: 61,
      bottomChromeHeight: 62,
      measuredBarHeight: 73,
      rootFontPx: 16,
      previousMode: 'sticky',
      contentKey: 'base',
      lastStickySnapshot: null,
    });
    expect(decision.mode).toBe('sticky');
    expect(decision.effectiveStickyHeight).toBe(73);
    expect(decision.nextStickySnapshot?.height).toBe(73);
  });

  it('hands off to static on enlarged phone (390x844 @ 200%) and mid-short enlarged (390x664 @ 200%)', () => {
    const phone200 = evaluateWeeklyActionsStickyLayout({
      inMobileShell: true,
      viewportWidth: 390,
      viewportHeight: 844,
      topChromeHeight: 121,
      bottomChromeHeight: 152,
      measuredBarHeight: 241,
      rootFontPx: 32,
      previousMode: 'sticky',
      contentKey: 'base',
      lastStickySnapshot: null,
    });
    expect(phone200.mode).toBe('static');
    expect(phone200.effectiveStickyHeight).toBe(241);

    const short200 = evaluateWeeklyActionsStickyLayout({
      inMobileShell: true,
      viewportWidth: 390,
      viewportHeight: 664,
      topChromeHeight: 121,
      bottomChromeHeight: 152,
      measuredBarHeight: 241,
      rootFontPx: 32,
      previousMode: 'sticky',
      contentKey: 'base',
      lastStickySnapshot: null,
    });
    expect(short200.mode).toBe('static');
  });

  it('keeps wide enlarged tablet (720x844 @ 200%) sticky when usable editing band is sufficient', () => {
    const tablet200 = evaluateWeeklyActionsStickyLayout({
      inMobileShell: true,
      viewportWidth: 720,
      viewportHeight: 844,
      topChromeHeight: 121,
      bottomChromeHeight: 123,
      measuredBarHeight: 137,
      rootFontPx: 32,
      previousMode: 'sticky',
      contentKey: 'base',
      lastStickySnapshot: null,
    });
    expect(tablet200.mode).toBe('sticky');
    expect(tablet200.effectiveStickyHeight).toBe(137);
  });

  it('forces static on short (<=540px), narrow (<=359px), and desktop AppShell', () => {
    expect(evaluateWeeklyActionsStickyLayout({
      inMobileShell: true,
      viewportWidth: 390,
      viewportHeight: 540,
      topChromeHeight: 61,
      bottomChromeHeight: 62,
      measuredBarHeight: 73,
      rootFontPx: 16,
      previousMode: 'sticky',
      contentKey: 'base',
      lastStickySnapshot: null,
    }).mode).toBe('static');

    expect(evaluateWeeklyActionsStickyLayout({
      inMobileShell: true,
      viewportWidth: 320,
      viewportHeight: 800,
      topChromeHeight: 61,
      bottomChromeHeight: 62,
      measuredBarHeight: 117,
      rootFontPx: 16,
      previousMode: 'sticky',
      contentKey: 'base',
      lastStickySnapshot: null,
    }).mode).toBe('static');

    expect(evaluateWeeklyActionsStickyLayout({
      inMobileShell: false,
      viewportWidth: 1024,
      viewportHeight: 768,
      topChromeHeight: 0,
      bottomChromeHeight: 0,
      measuredBarHeight: 60,
      rootFontPx: 16,
      previousMode: 'sticky',
      contentKey: 'base',
      lastStickySnapshot: null,
    }).mode).toBe('static');
  });

  it('discards mobile geometry when AppShell is desktop at enlarged CSS text', () => {
    const snapshot = { height: 137, viewportWidth: 1024, rootFontPx: 32, contentKey: 'base' };
    const geometry = {
      inMobileShell: false,
      viewportWidth: 1024,
      viewportHeight: 900,
      topChromeHeight: 0,
      bottomChromeHeight: 0,
      measuredBarHeight: 129,
      rootFontPx: 32,
      previousMode: 'sticky' as const,
      contentKey: 'base',
      lastStickySnapshot: snapshot,
    };
    expect(evaluateWeeklyActionsStickyLayout(geometry)).toEqual({
      mode: 'static',
      effectiveStickyHeight: 0,
      nextStickySnapshot: null,
    });
    // An enlarged browser default font can keep AppShell mobile at this width.
    expect(evaluateWeeklyActionsStickyLayout({ ...geometry, inMobileShell: true }).mode).toBe('sticky');
  });

  it('prevents boundary oscillation using the real sticky snapshot and hysteresis band', () => {
    // Viewport 600px: top 120 + bottom 120 + sticky 121 = 361 (usable = 239 < 240 -> enters static)
    const enterStatic = evaluateWeeklyActionsStickyLayout({
      inMobileShell: true,
      viewportWidth: 390,
      viewportHeight: 600,
      topChromeHeight: 120,
      bottomChromeHeight: 120,
      measuredBarHeight: 121,
      rootFontPx: 16,
      previousMode: 'sticky',
      contentKey: 'dirty-hint',
      lastStickySnapshot: null,
    });
    expect(enterStatic.mode).toBe('static');
    expect(enterStatic.nextStickySnapshot?.height).toBe(121);

    // Once static, padding-bottom drops by 12px so measured static bar is 109px.
    // Re-evaluating at the exact same 600px viewport must NOT bounce back to sticky.
    const stayStatic = evaluateWeeklyActionsStickyLayout({
      inMobileShell: true,
      viewportWidth: 390,
      viewportHeight: 600,
      topChromeHeight: 120,
      bottomChromeHeight: 120,
      measuredBarHeight: 109,
      rootFontPx: 16,
      previousMode: 'static',
      contentKey: 'dirty-hint',
      lastStickySnapshot: enterStatic.nextStickySnapshot,
    });
    expect(stayStatic.mode).toBe('static');
    expect(stayStatic.effectiveStickyHeight).toBe(121);

    // Even growing viewport by 10px (usable = 249, still below 272 hysteresis exit) stays static.
    const insideHysteresisBand = evaluateWeeklyActionsStickyLayout({
      inMobileShell: true,
      viewportWidth: 390,
      viewportHeight: 610,
      topChromeHeight: 120,
      bottomChromeHeight: 120,
      measuredBarHeight: 109,
      rootFontPx: 16,
      previousMode: 'static',
      contentKey: 'dirty-hint',
      lastStickySnapshot: stayStatic.nextStickySnapshot,
    });
    expect(insideHysteresisBand.mode).toBe('static');

    // Growing viewport past exit thresholds (760px: usable = 399 >= 272, ratio = 361/760 = 0.475 <= 0.51) returns to sticky.
    const exitStatic = evaluateWeeklyActionsStickyLayout({
      inMobileShell: true,
      viewportWidth: 390,
      viewportHeight: 760,
      topChromeHeight: 120,
      bottomChromeHeight: 120,
      measuredBarHeight: 109,
      rootFontPx: 16,
      previousMode: 'static',
      contentKey: 'dirty-hint',
      lastStickySnapshot: insideHysteresisBand.nextStickySnapshot,
    });
    expect(exitStatic.mode).toBe('sticky');
  });

  it('recomputes effective sticky height dynamically when static bar content grows or shrinks', () => {
    const enterStatic = evaluateWeeklyActionsStickyLayout({
      inMobileShell: true,
      viewportWidth: 390,
      viewportHeight: 640,
      topChromeHeight: 61,
      bottomChromeHeight: 62,
      measuredBarHeight: 240,
      rootFontPx: 16,
      previousMode: 'sticky',
      contentKey: 'with-long-blocked-hint',
      lastStickySnapshot: null,
    });
    expect(enterStatic.mode).toBe('static');

    // Blocked hint clears while static -> measured static height drops from 228px to 61px.
    // Stale 240px snapshot is invalidated because contentKey changed; derived sticky height is 61 + 12 = 73px -> returns to sticky.
    const hintCleared = evaluateWeeklyActionsStickyLayout({
      inMobileShell: true,
      viewportWidth: 390,
      viewportHeight: 640,
      topChromeHeight: 61,
      bottomChromeHeight: 62,
      measuredBarHeight: 61,
      rootFontPx: 16,
      previousMode: 'static',
      contentKey: 'hint-cleared',
      lastStickySnapshot: enterStatic.nextStickySnapshot,
    });
    expect(hintCleared.effectiveStickyHeight).toBe(73);
    expect(hintCleared.mode).toBe('sticky');
  });
});
