/**
 * One room, one lamp. Every lit surface (casing parts, rack plates) paints its light pool and its falloff
 * in the coordinates of the room it stands in, not of itself, so all panels in view share one light direction,
 * one height and one continuous falloff. The room is the nearest `.hwl-room`, or the instrument when it stands alone.
 *
 * Cost: measured on mount, on resize and when a section is swapped; never per frame and never on scroll
 * (the offsets are in scroll content coordinates, so the light scrolls with the casing texture).
 */
export const LIT = '.db303-case,.db303-top,.db303-mid,.db303-kb,.db303-scroll,.db303-groove,.hwl-rack';

/** A radial light whose size and centre are fractions of the room. Without a measured room it falls back to the surface itself. */
export const roomEllipse = (rx: number, ry: number, cx: number, cy: number, stops: string): string =>
  `radial-gradient(ellipse calc(var(--hwl-w,100%)*${rx}) calc(var(--hwl-h,100%)*${ry}) at calc(var(--hwl-w,100%)*${cx} - var(--hwl-ox,0px)) calc(var(--hwl-h,100%)*${cy} - var(--hwl-oy,0px)),${stops})`;

/** Write the room size and each lit surface's place in the room onto the surfaces. */
export function measureRoom(room: HTMLElement): void {
  const base = room.getBoundingClientRect();
  // The index page shows frames scaled down by a transform: rects are scaled, CSS lengths are not.
  const k = room.offsetWidth && base.width ? base.width / room.offsetWidth : 1;
  let w = base.width / k;
  let h = base.height / k;
  const placed = Array.from(room.querySelectorAll<HTMLElement | SVGElement>(LIT), (el) => {
    const r = el.getBoundingClientRect();
    let x = (r.left - base.left) / k;
    let y = (r.top - base.top) / k;
    // Undo the scroll of every container between the surface and the room, so a scrolled view measures the same.
    for (let p = el.parentElement; p; p = p.parentElement) {
      x += p.scrollLeft;
      y += p.scrollTop;
      if (p === room) break;
    }
    w = Math.max(w, x + Math.max(r.width / k, el.scrollWidth));
    h = Math.max(h, y + Math.max(r.height / k, el.scrollHeight));
    return [el, x, y] as const;
  });
  for (const [el, x, y] of placed) {
    el.style.setProperty('--hwl-w', `${Math.round(w)}px`);
    el.style.setProperty('--hwl-h', `${Math.round(h)}px`);
    el.style.setProperty('--hwl-ox', `${Math.round(x)}px`);
    el.style.setProperty('--hwl-oy', `${Math.round(y)}px`);
  }
}
