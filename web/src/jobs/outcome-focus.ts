// React 19 callback ref. Reflow can move an already focused control off screen
// without another focus event. Keep scrolling local to the active surface.
const FLOW_POSITIONS = new Set(['relative', 'static']);

export function keepOutcomeFocusVisible(region: HTMLElement | null) {
  if (!region) return;
  let frame = 0;
  // A bar that is relative/static (including a data-tall header) or sits in the
  // critical-short in-flow shell scrolls with the document and cannot occlude a
  // target. jsdom reports an empty computed position unless inline style is set,
  // so a bar is treated as fixed chrome unless in-flow is proven.
  function scrollsWithPage(bar: Element | null | undefined) {
    if (!bar) return true;
    if (bar.hasAttribute('data-tall')) return true;
    return FLOW_POSITIONS.has(window.getComputedStyle(bar).position);
  }
  function reveal() {
    const control = document.activeElement;
    if (!(control instanceof HTMLElement) || !region?.contains(control)) return;
    const dialog = control.closest<HTMLElement>('[role="dialog"]');
    const shell = control.closest('.authenticated-shell');
    const bounds = dialog?.getBoundingClientRect();
    const inFlowShell = shell?.classList.contains('authenticated-shell--mobile-in-flow') === true;
    const header = shell?.querySelector('.mobile-top-bar, .desktop-shell-topbar');
    const nav = shell?.querySelector('.mobile-bottom-nav');
    const pinnedHeader = !inFlowShell && !scrollsWithPage(header) ? header : null;
    const pinnedNav = !inFlowShell && !scrollsWithPage(nav) ? nav : null;
    const top = Math.max(0, bounds?.top ?? pinnedHeader?.getBoundingClientRect().bottom ?? 0) + 4;
    const bottom = Math.min(window.innerHeight, bounds?.bottom ?? pinnedNav?.getBoundingClientRect().top ?? window.innerHeight) - 4;
    if (bottom <= top) return;

    // The radio's visible focus outline surrounds its label, and a wrapping
    // <label> carries the heading above its textarea/input/select. Prefer that
    // whole block while it fits between the bars; when it is taller than the
    // band keep the focused control itself visible/centered.
    const wrappingLabel = control.closest('.manager-recovery-decision-row, label')?.getBoundingClientRect();
    const rect = wrappingLabel && wrappingLabel.height > 0 && wrappingLabel.height <= bottom - top
      ? wrappingLabel
      : control.getBoundingClientRect();
    if (!rect.height) return;
    let delta = 0;
    if (rect.height > bottom - top) {
      const center = rect.top + rect.height / 2;
      if (center < top || center > bottom) delta = center - (top + bottom) / 2;
    } else if (rect.top < top) delta = Math.floor(rect.top - top);
    else if (rect.bottom > bottom) delta = Math.ceil(rect.bottom - bottom);
    if (delta) (dialog ?? window).scrollBy({ top: delta, behavior: 'instant' });
  }
  function schedule() {
    if (!region?.contains(document.activeElement)) return;
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(reveal);
  }
  // Pointer selection need not scroll on focus. A later resize must still
  // reveal a checked radio even if keyboard navigation has not resumed yet.
  function onFocus() {
    if (document.activeElement?.matches(':focus-visible')) schedule();
  }
  const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(schedule) : null;
  observer?.observe(region);
  region.addEventListener('focusin', onFocus);
  window.addEventListener('resize', schedule);
  return () => {
    observer?.disconnect();
    region.removeEventListener('focusin', onFocus);
    window.removeEventListener('resize', schedule);
    cancelAnimationFrame(frame);
  };
}
