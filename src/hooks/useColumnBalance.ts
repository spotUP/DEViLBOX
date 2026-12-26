/**
 * Equal-height columns for the synth editors' CSS multi-column flow
 * (.synth-editor-content / .synth-controls-flow, see src/index.css).
 *
 * CSS columns balance content but leave ragged bottoms. This stretches the last
 * card of each shorter column (min-height on the card's own box, so its border
 * and background extend) until its bottom edge meets the tallest column's.
 *
 * Stability: every pass first removes its own min-heights, measures the natural
 * layout, then re-applies. Padding only grows a column up to the height the
 * balancer already chose, so cards never change column. ResizeObserver only
 * reports real size changes, so an unchanged re-apply ends the loop.
 */
import { useEffect, type RefObject } from 'react';

export const CONTAINER_SELECTOR = '.synth-editor-content, .synth-controls-flow';

export interface FlowItemBox {
  left: number;
  bottom: number;
}

export interface ColumnPad {
  index: number;
  extra: number;
}

/** Group items by column (left edge) and return how much each column's last item must grow. */
export function planColumnPadding(items: readonly FlowItemBox[]): ColumnPad[] {
  const lastByColumn = new Map<number, number>(); // rounded left -> index of lowest item
  items.forEach((it, i) => {
    const key = [...lastByColumn.keys()].find((k) => Math.abs(k - it.left) <= 2) ?? Math.round(it.left);
    const prev = lastByColumn.get(key);
    if (prev === undefined || items[prev].bottom < it.bottom) lastByColumn.set(key, i);
  });
  if (lastByColumn.size < 2) return [];
  const target = Math.max(...items.map((it) => it.bottom));
  const pads: ColumnPad[] = [];
  for (const index of lastByColumn.values()) {
    const extra = target - items[index].bottom;
    if (extra >= 1) pads.push({ index, extra });
  }
  return pads;
}

function isCard(el: HTMLElement): boolean {
  const s = getComputedStyle(el);
  return parseFloat(s.borderTopWidth) > 0 || (s.backgroundColor !== 'transparent' && s.backgroundColor !== 'rgba(0, 0, 0, 0)');
}

/**
 * The boxes that actually flow into columns: descend through a lone non-card block wrapper
 * (it fragments across columns, its children are the cards). Grid/flex wrappers stay one item.
 */
export function flowItems(container: HTMLElement): HTMLElement[] {
  let items = [...container.children] as HTMLElement[];
  while (items.length === 1 && !isCard(items[0]) && getComputedStyle(items[0]).display === 'block') {
    items = [...items[0].children] as HTMLElement[];
  }
  return items;
}

/**
 * One balancing pass: undo the previous pass's min-heights (kept in `padded`), measure the
 * natural layout, then stretch each shorter column's last card. Exported so it can be run by hand.
 */
export function balanceColumns(
  perContainer: readonly { c: HTMLElement; items: HTMLElement[] }[],
  padded: Map<HTMLElement, string>,
): void {
  for (const [el, orig] of padded) el.style.minHeight = orig;
  padded.clear();

  // Measure everything before writing anything, so one write can't skew another container's read.
  const plans = perContainer.map(({ c, items }) => {
    const count = parseInt(getComputedStyle(c).columnCount, 10);
    if (!(count >= 2) || items.length < 2) return { items, heights: [] as number[], pads: [] as ColumnPad[] };
    const rects = items.map((el) => el.getBoundingClientRect());
    // The flow takes its own height now, so columns can differ by several screens: never add more than one screen.
    const pads = planColumnPadding(rects).filter((p) => p.extra <= window.innerHeight);
    return { items, heights: rects.map((r) => r.height), pads };
  });
  for (const { items, heights, pads } of plans) {
    for (const { index, extra } of pads) {
      const el = items[index];
      if (!isCard(el)) continue; // only stretch a box that shows an edge
      padded.set(el, el.style.minHeight);
      el.style.minHeight = `${heights[index] + extra}px`;
    }
  }
}

/** Mount once on an ancestor of the synth editor; balances every column container below it. */
export function useColumnBalance(rootRef: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const root = rootRef.current;
    if (!root || typeof ResizeObserver === 'undefined') return;

    const padded = new Map<HTMLElement, string>(); // card -> its original inline min-height
    const observed = new Set<Element>();
    let raf = 0;
    let runs = 0;

    const schedule = () => { if (!raf) raf = requestAnimationFrame(run); };
    const ro = new ResizeObserver(schedule);
    const mo = new MutationObserver(schedule);

    function run() {
      raf = 0;
      root!.dataset.columnBalanceRuns = String(++runs);
      const containers = [...root!.querySelectorAll<HTMLElement>(CONTAINER_SELECTOR)];
      const perContainer = containers.map((c) => ({ c, items: flowItems(c) }));

      const want = new Set<Element>();
      for (const { c, items } of perContainer) { want.add(c); items.forEach((i) => want.add(i)); }
      for (const el of observed) if (!want.has(el)) { ro.unobserve(el); observed.delete(el); }
      for (const el of want) if (!observed.has(el)) { ro.observe(el); observed.add(el); }

      balanceColumns(perContainer, padded);
    }

    mo.observe(root, { childList: true, subtree: true });
    schedule();
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      mo.disconnect();
      for (const [el, orig] of padded) el.style.minHeight = orig;
    };
  }, [rootRef]);
}
