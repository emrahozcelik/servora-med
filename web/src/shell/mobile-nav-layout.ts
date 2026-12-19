/**
 * Responsive mobile shell layout policy for enlarged text and critical-short viewports.
 *
 * Measures real available navigation width relative to the computed root font
 * size (`rem`) and evaluates fixed-vs-in-flow bar placement with hysteresis to
 * avoid oscillation.
 */

export type BottomNavSlotCap = 3 | 4 | 5;

export type MobileShellLayoutInput = {
  inMobileShell: boolean;
  viewportWidth: number;
  viewportHeight: number;
  rootFontPx: number;
  topBarHeight: number;
  bottomNavHeight: number;
  availableNavWidthPx: number;
  navGapPx: number;
  slot4MaxItemWidthPx?: number;
  slot5MaxItemWidthPx?: number;
  previousSlotCap: BottomNavSlotCap;
  previousBarsInFlow: boolean;
  wrapTitle: boolean;
};

export type MobileShellLayoutDecision = {
  slotCap: BottomNavSlotCap;
  barsInFlow: boolean;
  textScaled: boolean;
  tallHeader: boolean;
};

/**
 * Initial 16rem and 11.75rem bar-width thresholds adapted for `.mobile-bottom-nav`
 * inline padding (`0.35rem * 2 = 0.7rem`) so usable inner space matches real fit:
 * - 5 slots require >= 15.3rem usable inner width (16rem outer at standard padding)
 * - 4 slots require >= 11.05rem usable inner width (11.75rem outer; 4 * 2.75rem = 11rem)
 */
export const NAV_STANDARD_INLINE_PADDING_REM = 0.7;
export const NAV_MIN_USABLE_REM_FOR_5 = 16 - NAV_STANDARD_INLINE_PADDING_REM;
export const NAV_MIN_USABLE_REM_FOR_4 = 11.75 - NAV_STANDARD_INLINE_PADDING_REM;
export const NAV_STEP_UP_HYSTERESIS_REM = 0.25;
export const NAV_MIN_TARGET_REM = 2.75;
export const MOBILE_BAR_MIN_HEIGHT_REM = 3.75;
export const ENLARGED_TEXT_ROOT_THRESHOLD_PX = 16.5;

export const SHORT_CHROME_ENTER_MAX_RATIO = 0.55;
export const SHORT_CHROME_EXIT_MAX_RATIO = 0.51;

export function evaluateMobileShellLayout(
  input: MobileShellLayoutInput,
): MobileShellLayoutDecision {
  if (!input.inMobileShell) {
    return {
      slotCap: 5,
      barsInFlow: false,
      textScaled: false,
      tallHeader: false,
    };
  }

  const rootFontPx = Number.isFinite(input.rootFontPx) && input.rootFontPx > 0
    ? input.rootFontPx
    : 16;
  const textScaled = rootFontPx > ENLARGED_TEXT_ROOT_THRESHOLD_PX;

  let slotCap: BottomNavSlotCap = 5;

  if (textScaled) {
    const hasMeasuredNav = input.availableNavWidthPx > 0;
    const effectiveNavWidthPx = hasMeasuredNav
      ? input.availableNavWidthPx
      : Math.max(0, input.viewportWidth - NAV_STANDARD_INLINE_PADDING_REM * rootFontPx);
    const availableRem = effectiveNavWidthPx / rootFontPx;
    const minTargetPx = NAV_MIN_TARGET_REM * rootFontPx;
    const navGapPx = Math.max(0, input.navGapPx);

    const canFitSlots = (count: 4 | 5): boolean => {
      const baseMinRem = count === 5 ? NAV_MIN_USABLE_REM_FOR_5 : NAV_MIN_USABLE_REM_FOR_4;
      const stepUpDelta = input.previousSlotCap < count ? NAV_STEP_UP_HYSTERESIS_REM : 0;
      if (availableRem < baseMinRem + stepUpDelta) return false;

      const totalGapPx = Math.max(0, count - 1) * navGapPx;
      const slotWidthPx = (effectiveNavWidthPx - totalGapPx) / count;
      if (slotWidthPx < minTargetPx) return false;

      const measuredItemMaxPx = count === 5
        ? (input.slot5MaxItemWidthPx ?? 0)
        : (input.slot4MaxItemWidthPx ?? 0);
      return measuredItemMaxPx <= slotWidthPx + 0.5;
    };

    if (canFitSlots(5)) {
      slotCap = 5;
    } else if (canFitSlots(4)) {
      slotCap = 4;
    } else {
      slotCap = 3;
    }
  }

  const estimatedBarHeight = MOBILE_BAR_MIN_HEIGHT_REM * rootFontPx;
  const fixedBottom = Math.max(estimatedBarHeight, input.bottomNavHeight);
  // A `data-tall` wrapped header switches to `position: relative` and scrolls
  // with the page, so it contributes zero fixed height. While bars are already
  // in-flow, the top bar wraps the Menü trigger and cannot represent fixed-mode
  // chrome; evaluate against base bar height so recovery avoids stale state
  // and oscillation.
  const tallHeaderWhenFixed = !input.previousBarsInFlow
    && input.wrapTitle
    && input.topBarHeight > (input.viewportHeight - fixedBottom) / 2;
  const fixedTop = tallHeaderWhenFixed ? 0 : estimatedBarHeight;

  const totalFixedChrome = fixedTop + fixedBottom;
  const usableHeight = input.viewportHeight - totalFixedChrome;
  const chromeRatio = totalFixedChrome / Math.max(1, input.viewportHeight);
  // Both bars in flow also cover critically short viewports at normal text
  // (e.g. 320x225 at 16px: 103px usable < 128px; chrome ratio 0.542). The
  // 128/160px floors leave the 200% text thresholds (144/176px) unchanged.
  const enterMinUsablePx = Math.max(128, 4.5 * rootFontPx);
  const exitMinUsablePx = Math.max(160, 5.5 * rootFontPx);

  const barsInFlow = !input.previousBarsInFlow
    ? usableHeight < enterMinUsablePx || chromeRatio > SHORT_CHROME_ENTER_MAX_RATIO
    : usableHeight < exitMinUsablePx || chromeRatio > SHORT_CHROME_EXIT_MAX_RATIO;

  const tallHeader = !barsInFlow
    && input.wrapTitle
    && input.topBarHeight > (input.viewportHeight - fixedBottom) / 2;

  return {
    slotCap,
    barsInFlow,
    textScaled,
    tallHeader,
  };
}
