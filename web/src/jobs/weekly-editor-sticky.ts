/**
 * F32 (UI-009 / P-01) hybrid sticky/static placement policy for the weekly
 * report editor action bar (`.weekly-editor-actions`).
 *
 * Uses real AppShell chrome heights (`--shell-mobile-top-height`,
 * `--shell-mobile-bottom-height`) plus the bar's own sticky height (including
 * dynamic content such as blocked hints or multi-line wrapping) with
 * hysteresis so boundary heights/resizes never oscillate between sticky and
 * static.
 */

export type WeeklyActionsStickyLayout = 'sticky' | 'static';

export type StickyHeightSnapshot = {
  height: number;
  viewportWidth: number;
  rootFontPx: number;
  contentKey: string;
};

export type WeeklyActionsGeometryInput = {
  viewportWidth: number;
  viewportHeight: number;
  topChromeHeight: number;
  bottomChromeHeight: number;
  measuredBarHeight: number;
  rootFontPx: number;
  previousMode: WeeklyActionsStickyLayout;
  contentKey: string;
  lastStickySnapshot: StickyHeightSnapshot | null;
};

export type WeeklyActionsGeometryDecision = {
  mode: WeeklyActionsStickyLayout;
  effectiveStickyHeight: number;
  nextStickySnapshot: StickyHeightSnapshot | null;
};

/** Hard viewport limits matching CSS `@media` fallbacks. */
export const WEEKLY_STICKY_MIN_HEIGHT_PX = 540;
export const WEEKLY_STICKY_MIN_WIDTH_PX = 359;
export const WEEKLY_DESKTOP_BREAKPOINT_REM = 64;

/**
 * Hysteresis bands:
 * - Enter `static` when remaining editing band drops below 240 px OR fixed
 *   chrome + sticky bar consume more than 55% of the viewport height.
 * - Return to `sticky` only when remaining editing band is at least 272 px AND
 *   fixed chrome + sticky bar consume at most 51% of the viewport height.
 */
export const WEEKLY_STICKY_ENTER_STATIC_MIN_USABLE_PX = 240;
export const WEEKLY_STICKY_EXIT_STATIC_MIN_USABLE_PX = 272;
export const WEEKLY_STICKY_ENTER_STATIC_MAX_CHROME_RATIO = 0.55;
export const WEEKLY_STICKY_EXIT_STATIC_MAX_CHROME_RATIO = 0.51;

/**
 * In sticky mode `.weekly-editor-actions` adds `padding-bottom: 0.75rem`
 * compared to static mode (`padding-bottom: 0`), while inline content width
 * stays identical (`margin-inline: -1.15rem` + `padding-inline: 1.15rem`).
 */
export const WEEKLY_STICKY_PADDING_DELTA_REM = 0.75;

export function parseCssPx(raw: string | null | undefined): number {
  if (!raw) return 0;
  const trimmed = raw.trim();
  if (!trimmed.endsWith('px')) return 0;
  const value = Number.parseFloat(trimmed);
  return Number.isFinite(value) && value > 0 ? value : 0;
}

export function evaluateWeeklyActionsStickyLayout(
  input: WeeklyActionsGeometryInput,
): WeeklyActionsGeometryDecision {
  const rootFontPx = Number.isFinite(input.rootFontPx) && input.rootFontPx > 0 ? input.rootFontPx : 16;
  const desktopMinWidthPx = WEEKLY_DESKTOP_BREAKPOINT_REM * rootFontPx;
  const isDesktop = input.viewportWidth >= desktopMinWidthPx;
  const belowHardBounds = input.viewportHeight <= WEEKLY_STICKY_MIN_HEIGHT_PX
    || input.viewportWidth <= WEEKLY_STICKY_MIN_WIDTH_PX;

  const snapshotMatches = Boolean(
    input.lastStickySnapshot
    && input.lastStickySnapshot.viewportWidth === input.viewportWidth
    && input.lastStickySnapshot.rootFontPx === rootFontPx
    && input.lastStickySnapshot.contentKey === input.contentKey,
  );

  // When layout measurements are unavailable (e.g. non-layout jsdom), keep CSS
  // fallback semantics without publishing bogus 0px measurements.
  if (input.measuredBarHeight <= 0) {
    return {
      mode: isDesktop || belowHardBounds ? 'static' : 'sticky',
      effectiveStickyHeight: 0,
      nextStickySnapshot: snapshotMatches ? input.lastStickySnapshot : null,
    };
  }

  let effectiveStickyHeight: number;
  let nextStickySnapshot: StickyHeightSnapshot | null;

  if (input.previousMode === 'sticky') {
    effectiveStickyHeight = Math.ceil(input.measuredBarHeight);
    nextStickySnapshot = {
      height: effectiveStickyHeight,
      viewportWidth: input.viewportWidth,
      rootFontPx,
      contentKey: input.contentKey,
    };
  } else {
    const derivedFromStatic = Math.ceil(
      input.measuredBarHeight + Math.round(WEEKLY_STICKY_PADDING_DELTA_REM * rootFontPx),
    );
    effectiveStickyHeight = snapshotMatches
      ? Math.max(input.lastStickySnapshot!.height, derivedFromStatic)
      : derivedFromStatic;
    nextStickySnapshot = snapshotMatches ? input.lastStickySnapshot : null;
  }

  if (isDesktop || belowHardBounds) {
    return { mode: 'static', effectiveStickyHeight, nextStickySnapshot };
  }

  const totalChrome = input.topChromeHeight + input.bottomChromeHeight + effectiveStickyHeight;
  const usableBand = input.viewportHeight - totalChrome;
  const chromeRatio = totalChrome / Math.max(1, input.viewportHeight);

  if (input.previousMode === 'sticky') {
    const shouldGoStatic = usableBand < WEEKLY_STICKY_ENTER_STATIC_MIN_USABLE_PX
      || chromeRatio > WEEKLY_STICKY_ENTER_STATIC_MAX_CHROME_RATIO;
    return {
      mode: shouldGoStatic ? 'static' : 'sticky',
      effectiveStickyHeight,
      nextStickySnapshot,
    };
  }

  const canReturnToSticky = usableBand >= WEEKLY_STICKY_EXIT_STATIC_MIN_USABLE_PX
    && chromeRatio <= WEEKLY_STICKY_EXIT_STATIC_MAX_CHROME_RATIO;
  return {
    mode: canReturnToSticky ? 'sticky' : 'static',
    effectiveStickyHeight,
    nextStickySnapshot,
  };
}
