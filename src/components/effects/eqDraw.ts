/**
 * eqDraw — pure geometry for drawing over a bank of EQ sliders.
 * A sweep from one pointer point to the next sets every band whose centre the
 * segment crosses (fast sweeps skip no band) plus the band nearest the pointer.
 */

export interface DrawPoint { x: number; y: number }

/** Track-local y (0 = top) to a band value; snaps near 0, one decimal. Shared with EQSlider. */
export function eqYToValue(y: number, height: number, min: number, max: number): number {
  const ratio = 1 - Math.max(0, Math.min(1, y / height));
  const raw = min + ratio * (max - min);
  return Math.abs(raw) < 0.5 ? 0 : Math.round(raw * 10) / 10;
}

/** Bands hit by the segment from -> to: [bandIndex, y] with y on the line at the band centre. */
export function sweepBands(centers: readonly number[], from: DrawPoint, to: DrawPoint): Array<[number, number]> {
  if (centers.length === 0) return [];
  let nearest = 0;
  centers.forEach((c, i) => { if (Math.abs(c - to.x) < Math.abs(centers[nearest] - to.x)) nearest = i; });
  const out: Array<[number, number]> = [];
  const lo = Math.min(from.x, to.x);
  const hi = Math.max(from.x, to.x);
  const dx = to.x - from.x;
  centers.forEach((c, i) => {
    if (i === nearest || c < lo || c > hi) return;
    out.push([i, dx === 0 ? to.y : from.y + (to.y - from.y) * ((c - from.x) / dx)]);
  });
  out.push([nearest, to.y]);
  return out;
}
