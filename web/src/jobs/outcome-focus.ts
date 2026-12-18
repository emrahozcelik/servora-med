// React 19 callback ref. Reflow can move an already focused control off screen
// without another focus event. Keep scrolling local to the active surface.
export function keepOutcomeFocusVisible(region: HTMLElement | null) {
  if (!region) return;
  let frame = 0;
  function reveal() {
    const control = document.activeElement;
    if (!(control instanceof HTMLElement) || !region?.contains(control)) return;
    const dialog = control.closest<HTMLElement>('[role="dialog"]');
    const shell = control.closest('.authenticated-shell');
    const bounds = dialog?.getBoundingClientRect();
    const header = shell?.querySelector('.mobile-top-bar, .desktop-shell-topbar');
    const nav = shell?.querySelector('.mobile-bottom-nav');
    const top = Math.max(0, bounds?.top ?? header?.getBoundingClientRect().bottom ?? 0) + 4;
    const bottom = Math.min(window.innerHeight, bounds?.bottom ?? nav?.getBoundingClientRect().top ?? window.innerHeight) - 4;
    if (bottom <= top) return;

    // The radio's visible focus outline surrounds its label. Prefer the input
    // itself when the full label cannot fit between the bars.
    const label = control.closest('.manager-recovery-decision-row')?.getBoundingClientRect();
    const rect = label && label.height <= bottom - top ? label : control.getBoundingClientRect();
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
