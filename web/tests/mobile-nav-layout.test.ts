import { describe, expect, it } from 'vitest';

import {
  evaluateMobileShellLayout,
  type MobileShellLayoutInput,
} from '../src/shell/mobile-nav-layout';

function baseInput(overrides: Partial<MobileShellLayoutInput> = {}): MobileShellLayoutInput {
  return {
    inMobileShell: true,
    viewportWidth: 390,
    viewportHeight: 844,
    rootFontPx: 16,
    topBarHeight: 61,
    bottomNavHeight: 62,
    availableNavWidthPx: 378.8,
    navGapPx: 2.4,
    slot4MaxItemWidthPx: 0,
    slot5MaxItemWidthPx: 0,
    previousSlotCap: 5,
    previousBarsInFlow: false,
    wrapTitle: false,
    ...overrides,
  };
}

describe('evaluateMobileShellLayout', () => {
  it('resets to defaults when desktop shell is active', () => {
    expect(evaluateMobileShellLayout(baseInput({
      inMobileShell: false,
      rootFontPx: 32,
      viewportWidth: 1024,
      viewportHeight: 225,
    }))).toEqual({
      slotCap: 5,
      barsInFlow: false,
      textScaled: false,
      tallHeader: false,
    });
  });

  it('preserves 5 slots and fixed/sticky bars on normal 320 and 390 viewports', () => {
    const narrow320 = evaluateMobileShellLayout(baseInput({
      viewportWidth: 320,
      viewportHeight: 568,
      availableNavWidthPx: 308.8,
      navGapPx: 0,
    }));
    expect(narrow320.slotCap).toBe(5);
    expect(narrow320.barsInFlow).toBe(false);
    expect(narrow320.textScaled).toBe(false);

    const phone390 = evaluateMobileShellLayout(baseInput());
    expect(phone390.slotCap).toBe(5);
    expect(phone390.barsInFlow).toBe(false);
    expect(phone390.textScaled).toBe(false);
  });

  it('selects 4 slots at 390px and 3 slots at 320px under 200% enlarged text', () => {
    const phone390At200 = evaluateMobileShellLayout(baseInput({
      viewportWidth: 390,
      viewportHeight: 844,
      rootFontPx: 32,
      topBarHeight: 121,
      bottomNavHeight: 120,
      availableNavWidthPx: 367.6,
      navGapPx: 0,
    }));
    expect(phone390At200.slotCap).toBe(4);
    expect(phone390At200.barsInFlow).toBe(false);
    expect(phone390At200.textScaled).toBe(true);

    const phone320At200 = evaluateMobileShellLayout(baseInput({
      viewportWidth: 320,
      viewportHeight: 568,
      rootFontPx: 32,
      topBarHeight: 121,
      bottomNavHeight: 120,
      availableNavWidthPx: 297.6,
      navGapPx: 0,
    }));
    expect(phone320At200.slotCap).toBe(3);
    expect(phone320At200.barsInFlow).toBe(false);
    expect(phone320At200.textScaled).toBe(true);

    const tablet768At200 = evaluateMobileShellLayout(baseInput({
      viewportWidth: 768,
      viewportHeight: 1024,
      rootFontPx: 32,
      topBarHeight: 121,
      bottomNavHeight: 120,
      availableNavWidthPx: 745.6,
      navGapPx: 4.8,
    }));
    expect(tablet768At200.slotCap).toBe(5);
    expect(tablet768At200.barsInFlow).toBe(false);
    expect(tablet768At200.textScaled).toBe(true);
  });

  it('adapts to reduced available nav width and transient font-swap overflow at 390@32 without sticky downgrade or loops', () => {
    // 390px viewport with 48px horizontal safe-area leaves 319.6px -> drops to 3 slots (targets >= 88px).
    const safeAreaInset = evaluateMobileShellLayout(baseInput({
      viewportWidth: 390,
      viewportHeight: 844,
      rootFontPx: 32,
      availableNavWidthPx: 319.6,
      navGapPx: 0,
    }));
    expect(safeAreaInset.slotCap).toBe(3);

    // Transient font swap at 390@32 (367.6px available -> 91.9px per 4-slot item):
    // if an unsettled fallback font measures 104px, step down to 3 slots.
    const transientSwap = evaluateMobileShellLayout(baseInput({
      viewportWidth: 390,
      viewportHeight: 844,
      rootFontPx: 32,
      availableNavWidthPx: 367.6,
      navGapPx: 0,
      slot4MaxItemWidthPx: 104,
      previousSlotCap: 4,
    }));
    expect(transientSwap.slotCap).toBe(3);

    // Re-evaluating at the same width while the fallback font is still active stays at 3 without oscillating.
    const heldWhileSwapping = evaluateMobileShellLayout(baseInput({
      viewportWidth: 390,
      viewportHeight: 844,
      rootFontPx: 32,
      availableNavWidthPx: 367.6,
      navGapPx: 0,
      slot4MaxItemWidthPx: 104,
      previousSlotCap: 3,
    }));
    expect(heldWhileSwapping.slotCap).toBe(3);

    // Once fonts settle at the EXACT same 390@32 width (82px <= 91.9px), recover cleanly to 4 slots.
    const recoveredAtSameWidth = evaluateMobileShellLayout(baseInput({
      viewportWidth: 390,
      viewportHeight: 844,
      rootFontPx: 32,
      availableNavWidthPx: 367.6,
      navGapPx: 0,
      slot4MaxItemWidthPx: 82,
      previousSlotCap: 3,
    }));
    expect(recoveredAtSameWidth.slotCap).toBe(4);
  });

  it('activates critical-short in-flow mode at 320x225 200%, keeps 390x540 200% fixed, and prevents hysteresis oscillation', () => {
    const short390At200 = evaluateMobileShellLayout(baseInput({
      viewportWidth: 390,
      viewportHeight: 540,
      rootFontPx: 32,
      topBarHeight: 121,
      bottomNavHeight: 120,
      availableNavWidthPx: 367.6,
      navGapPx: 0,
    }));
    expect(short390At200.barsInFlow).toBe(false);
    expect(short390At200.slotCap).toBe(4);

    const critical320x225At200 = evaluateMobileShellLayout(baseInput({
      viewportWidth: 320,
      viewportHeight: 225,
      rootFontPx: 32,
      topBarHeight: 120,
      bottomNavHeight: 120,
      availableNavWidthPx: 297.6,
      navGapPx: 0,
    }));
    expect(critical320x225At200.barsInFlow).toBe(true);
    expect(critical320x225At200.slotCap).toBe(3);

    // Even if wrapped top-bar in-flow height grows to 208px, staying inside hysteresis (e.g. 320x400) holds in-flow.
    const insideHysteresis = evaluateMobileShellLayout(baseInput({
      viewportWidth: 320,
      viewportHeight: 400,
      rootFontPx: 32,
      topBarHeight: 208,
      bottomNavHeight: 120,
      availableNavWidthPx: 297.6,
      navGapPx: 0,
      previousSlotCap: 3,
      previousBarsInFlow: true,
    }));
    expect(insideHysteresis.barsInFlow).toBe(true);

    // Resizing to 320x568 200% exits cleanly back to fixed/sticky even when in-flow top-bar was 208px tall.
    const exitedToFixed = evaluateMobileShellLayout(baseInput({
      viewportWidth: 320,
      viewportHeight: 568,
      rootFontPx: 32,
      topBarHeight: 208,
      bottomNavHeight: 120,
      availableNavWidthPx: 297.6,
      navGapPx: 0,
      previousSlotCap: 3,
      previousBarsInFlow: true,
    }));
    expect(exitedToFixed.barsInFlow).toBe(false);
    expect(exitedToFixed.slotCap).toBe(3);
  });

  it('treats data-tall relative header (300px at 320x568@32) as zero fixed height without triggering in-flow', () => {
    const first = evaluateMobileShellLayout(baseInput({
      viewportWidth: 320,
      viewportHeight: 568,
      rootFontPx: 32,
      topBarHeight: 300,
      bottomNavHeight: 120,
      availableNavWidthPx: 297.6,
      navGapPx: 0,
      wrapTitle: true,
    }));
    expect(first.barsInFlow).toBe(false);
    expect(first.tallHeader).toBe(true);

    // Re-evaluating in settled state remains fixed bottom + tall relative header.
    const steady = evaluateMobileShellLayout(baseInput({
      viewportWidth: 320,
      viewportHeight: 568,
      rootFontPx: 32,
      topBarHeight: 300,
      bottomNavHeight: 120,
      availableNavWidthPx: 297.6,
      navGapPx: 0,
      previousSlotCap: first.slotCap,
      previousBarsInFlow: first.barsInFlow,
      wrapTitle: true,
    }));
    expect(steady.barsInFlow).toBe(false);
    expect(steady.tallHeader).toBe(true);
  });

  it('recovers from 320x225@32 wrapped title (178px) back to fixed bottom at 320x568 and 320x580 without oscillation', () => {
    const short225 = evaluateMobileShellLayout(baseInput({
      viewportWidth: 320,
      viewportHeight: 225,
      rootFontPx: 32,
      topBarHeight: 178,
      bottomNavHeight: 120,
      availableNavWidthPx: 297.6,
      navGapPx: 0,
      wrapTitle: true,
    }));
    expect(short225.barsInFlow).toBe(true);
    expect(short225.tallHeader).toBe(false);

    for (const recoveredHeight of [568, 580]) {
      const recovered = evaluateMobileShellLayout(baseInput({
        viewportWidth: 320,
        viewportHeight: recoveredHeight,
        rootFontPx: 32,
        topBarHeight: 178,
        bottomNavHeight: 120,
        availableNavWidthPx: 297.6,
        navGapPx: 0,
        previousSlotCap: short225.slotCap,
        previousBarsInFlow: short225.barsInFlow,
        wrapTitle: true,
      }));
      expect(recovered.barsInFlow).toBe(false);

      const steady = evaluateMobileShellLayout(baseInput({
        viewportWidth: 320,
        viewportHeight: recoveredHeight,
        rootFontPx: 32,
        topBarHeight: 178,
        bottomNavHeight: 120,
        availableNavWidthPx: 297.6,
        navGapPx: 0,
        previousSlotCap: recovered.slotCap,
        previousBarsInFlow: recovered.barsInFlow,
        wrapTitle: true,
      }));
      expect(steady.barsInFlow).toBe(false);
    }

    // Verify no enter/exit oscillation across intermediate heights with 178px wrapped header.
    for (const height of [400, 450, 500, 530]) {
      const fromFixed = evaluateMobileShellLayout(baseInput({
        viewportWidth: 320,
        viewportHeight: height,
        rootFontPx: 32,
        topBarHeight: 178,
        bottomNavHeight: 120,
        availableNavWidthPx: 297.6,
        navGapPx: 0,
        previousBarsInFlow: false,
        wrapTitle: true,
      }));
      const next = evaluateMobileShellLayout(baseInput({
        viewportWidth: 320,
        viewportHeight: height,
        rootFontPx: 32,
        topBarHeight: 178,
        bottomNavHeight: 120,
        availableNavWidthPx: 297.6,
        navGapPx: 0,
        previousBarsInFlow: fromFixed.barsInFlow,
        wrapTitle: true,
      }));
      expect(next.barsInFlow).toBe(fromFixed.barsInFlow);
    }
  });

  it('enters in-flow at 320x225 16px, holds a hysteresis band, and keeps normal and landscape viewports fixed', () => {
    const critical320x225 = evaluateMobileShellLayout(baseInput({
      viewportWidth: 320,
      viewportHeight: 225,
      rootFontPx: 16,
      topBarHeight: 61,
      bottomNavHeight: 62,
      availableNavWidthPx: 308.8,
      navGapPx: 0,
    }));
    expect(critical320x225).toEqual({
      slotCap: 5,
      barsInFlow: true,
      textScaled: false,
      tallHeader: false,
    });

    // Hysteresis band (exit >= 160px usable, i.e. height >= 282px): holding the
    // previous in-flow state never flips back and forth at a static height.
    const at = (height: number, previousBarsInFlow: boolean) => evaluateMobileShellLayout(baseInput({
      viewportWidth: 320,
      viewportHeight: height,
      rootFontPx: 16,
      topBarHeight: 61,
      bottomNavHeight: 62,
      availableNavWidthPx: 308.8,
      navGapPx: 0,
      previousBarsInFlow,
    }));

    // 320x260 stays in-flow when it was already in flow, but a fresh entry at
    // 320x260 stays fixed (usable 138px >= 128px enter floor).
    expect(at(260, true).barsInFlow).toBe(true);
    expect(at(260, false).barsInFlow).toBe(false);

    let previous = at(225, false).barsInFlow;
    expect(previous).toBe(true);
    const settled: boolean[] = [previous];
    for (const height of [240, 255, 270, 285, 300, 320]) {
      const first = at(height, previous);
      const second = at(height, first.barsInFlow);
      expect(second.barsInFlow).toBe(first.barsInFlow);
      previous = second.barsInFlow;
      settled.push(previous);
    }
    expect(settled).toEqual([true, true, true, true, false, false, false]);

    // Clean recovery from in-flow at 320x320 and 320x568, and fixed at 390x540.
    expect(at(320, true).barsInFlow).toBe(false);
    expect(at(568, true).barsInFlow).toBe(false);
    expect(at(568, false).barsInFlow).toBe(false);
    expect(evaluateMobileShellLayout(baseInput({
      viewportWidth: 390,
      viewportHeight: 540,
      rootFontPx: 16,
      topBarHeight: 61,
      bottomNavHeight: 62,
      availableNavWidthPx: 378.8,
      navGapPx: 2.4,
    })).barsInFlow).toBe(false);

    // Landscape phone 667x375 at normal text stays fixed.
    expect(evaluateMobileShellLayout(baseInput({
      viewportWidth: 667,
      viewportHeight: 375,
      rootFontPx: 16,
      topBarHeight: 61,
      bottomNavHeight: 62,
      availableNavWidthPx: 655.8,
      navGapPx: 2.4,
    })).barsInFlow).toBe(false);
  });
});
