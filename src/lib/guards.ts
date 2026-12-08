/**
 * Stop accidental zooming, scrolling, text selection and context menus —
 * the booth should behave like a kiosk app. Elements with the
 * `.scrollable` class may still scroll with one finger.
 */
export function installInteractionGuards(): void {
  const opts = { passive: false } as const;
  const prevent = (e: Event) => e.preventDefault();

  // Safari pinch-zoom gestures
  document.addEventListener('gesturestart', prevent, opts);
  document.addEventListener('gesturechange', prevent, opts);
  document.addEventListener('gestureend', prevent, opts);

  // Pinch / page bounce: block, but let one finger scroll anything that can
  // actually scroll (marked .scrollable, or overflow auto/scroll with content
  // taller/wider than its box) — e.g. the capture panel on a small phone.
  document.addEventListener(
    'touchmove',
    (e) => {
      if (e.touches.length > 1 || !canScroll(e.target as Element | null)) e.preventDefault();
    },
    opts,
  );

  // Double-tap zoom is disabled via CSS `touch-action: manipulation`.
  document.addEventListener('dblclick', prevent, opts);

  // Ctrl/⌘ + wheel and Ctrl/⌘ + (+ - 0) zoom on desktop
  window.addEventListener('wheel', (e) => e.ctrlKey && e.preventDefault(), opts);
  window.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && ['+', '-', '=', '0'].includes(e.key)) e.preventDefault();
  });

  // Long-press menus, drag ghost images, text selection
  document.addEventListener('contextmenu', prevent);
  document.addEventListener('dragstart', prevent);
  document.addEventListener('selectstart', (e) => {
    const target = e.target as Element | null;
    if (!target?.closest?.('input, textarea')) e.preventDefault();
  });
}

/** True if `el` or an ancestor can scroll with one finger. */
function canScroll(el: Element | null): boolean {
  for (let n = el; n && n !== document.documentElement; n = n.parentElement) {
    if (n.classList?.contains('scrollable')) return true;
    const st = getComputedStyle(n);
    const y = (st.overflowY === 'auto' || st.overflowY === 'scroll') && n.scrollHeight > n.clientHeight + 1;
    const x = (st.overflowX === 'auto' || st.overflowX === 'scroll') && n.scrollWidth > n.clientWidth + 1;
    if (y || x) return true;
  }
  return false;
}
