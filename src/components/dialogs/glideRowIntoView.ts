/** Longest a letter jump in a file list may take to land, whatever the distance. */
export const GLIDE_MS = 110;

const running = new WeakMap<HTMLElement, number>();

/**
 * Scroll `row` into view inside `container` with a short glide. The browser's
 * own smooth scroll takes longer the farther it goes (owner 2026-12-22: "it
 * animates nicely but way too slow"). A new jump replaces the one under way.
 * `coveredTop` is the height of a sticky row over the top of the list.
 */
export function glideRowIntoView(container: HTMLElement, row: Element, coveredTop = 0): void {
  cancelAnimationFrame(running.get(container) ?? 0);
  const box = container.getBoundingClientRect();
  const at = row.getBoundingClientRect();
  const above = at.top - box.top - coveredTop;
  const below = at.bottom - box.bottom;
  const distance = above < 0 ? above : Math.max(0, below);
  if (distance === 0) return;

  const from = container.scrollTop;
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
    container.scrollTop = from + distance;
    return;
  }
  const started = performance.now();
  const step = () => {
    const t = Math.min(1, (performance.now() - started) / GLIDE_MS);
    container.scrollTop = from + distance * (1 - (1 - t) ** 3);
    if (t < 1) running.set(container, requestAnimationFrame(step));
  };
  running.set(container, requestAnimationFrame(step));
}
