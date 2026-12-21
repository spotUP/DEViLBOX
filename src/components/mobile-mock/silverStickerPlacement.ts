/**
 * Where the acid smiley stickers of the worn Silver 303 looks go: pure geometry, no DOM. A surface gives its size and
 * the rectangles of everything printed or touchable on it; each sticker lands on the free spot nearest to a seeded
 * anchor point, so the result looks random, is the same on every load and moves little when the window changes.
 */
import { silverLightOf } from './mobileMockFlag';

export interface Rect { x: number; y: number; w: number; h: number }
export interface StickerSpot { art: number; x: number; y: number; size: number; rotation: number }

export const STICKER_ART_COUNT = 5;
/** Sticker sizes in px (the square its art fills), largest first. The last three are only for a surface that must carry one. */
const SIZES = [64, 52, 42, 34, 26, 20] as const;
const OPTIONAL_SIZES = 3;
const STEP = 6;
const CLEARANCE = 5;
const SPACING = 48;
/** Share of a sticker that may hang over the outer edge when a surface that must carry one has no room inside. */
const OVERHANG = 0.5;
const TIGHT_CLEARANCE = 2;

function seeded(seed: string): () => number {
  let state = 2166136261;
  for (let i = 0; i < seed.length; i++) state = Math.imul(state ^ seed.charCodeAt(i), 16777619);
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const overlaps = (a: Rect, b: Rect, gap = 0): boolean =>
  a.x < b.x + b.w + gap && b.x < a.x + a.w + gap && a.y < b.y + b.h + gap && b.y < a.y + a.h + gap;

/** The free square of `size` nearest to the anchor, null when none. `out` is how far it may leave the surface. */
function nearestFree(surface: Rect, blocked: readonly (readonly [Rect, number])[], size: number, anchorX: number, anchorY: number, out: number): Rect | null {
  let best: Rect | null = null;
  let bestDistance = Infinity;
  const inset = out ? -out : CLEARANCE;
  for (let y = inset; y <= surface.h - size - inset; y += STEP) {
    for (let x = inset; x <= surface.w - size - inset; x += STEP) {
      const distance = (x + size / 2 - anchorX) ** 2 + (y + size / 2 - anchorY) ** 2;
      if (distance >= bestDistance) continue;
      const spot = { x, y, w: size, h: size };
      if (blocked.some(([rect, gap]) => overlaps(spot, rect, gap))) continue;
      best = spot;
      bestDistance = distance;
    }
  }
  return best;
}

/**
 * The stickers of one surface. `surface` is its size (x and y unused), `controls` everything a sticker must not cover,
 * in the surface's own px. `must`: the surface carries at least one sticker whenever any spot is free (the 303 panels),
 * down to the smallest size and, last, hanging partly over the outer edge.
 */
export function placeStickers(seed: string, surface: Rect, controls: readonly Rect[], must: boolean): StickerSpot[] {
  const random = seeded(seed);
  const area = surface.w * surface.h;
  const wanted = area < 60_000 ? 0 : area < 250_000 ? 1 : area < 700_000 ? 2 : 3;
  const count = Math.max(wanted, must ? 1 : 0);
  const blocked: (readonly [Rect, number])[] = controls.map((rect) => [rect, CLEARANCE] as const);
  const spots: StickerSpot[] = [];
  const firstArt = Math.floor(random() * STICKER_ART_COUNT);
  const artStep = 1 + Math.floor(random() * (STICKER_ART_COUNT - 1));
  for (let i = 0; i < count; i++) {
    // Every draw is taken whether or not the sticker fits, so one sticker never changes the next one's look.
    const anchorX = random() * surface.w;
    const anchorY = random() * surface.h;
    const rotation = Math.round((random() - 0.5) * 50);
    const firstSize = Math.floor(random() * OPTIONAL_SIZES);
    const forced = must && spots.length === 0 && i === count - 1;
    const sizes = SIZES.slice(firstSize, forced || (must && i === 0) ? SIZES.length : OPTIONAL_SIZES);
    let spot: Rect | null = null;
    for (const size of sizes) if ((spot = nearestFree(surface, blocked, size, anchorX, anchorY, 0))) break;
    if (!spot && forced) {
      // Last resort: the two smallest sizes, a tight gap to the controls, part of the sticker over the outer edge.
      const tight = controls.map((rect) => [rect, TIGHT_CLEARANCE] as const);
      for (const size of SIZES.slice(-2)) if ((spot = nearestFree(surface, tight, size, anchorX, anchorY, Math.floor(size * OVERHANG)))) break;
    }
    if (!spot) continue;
    blocked.push([spot, SPACING]);
    spots.push({ art: (firstArt + i * artStep) % STICKER_ART_COUNT, x: spot.x, y: spot.y, size: spot.w, rotation });
  }
  return spots;
}

/** Stickers show only in a Silver 303 theme with the worn finish on. */
export const stickersOn = (themeId: string, worn: boolean): boolean => worn && silverLightOf(themeId) !== null;
