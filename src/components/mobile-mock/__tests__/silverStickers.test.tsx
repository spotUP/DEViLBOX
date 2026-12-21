/** SILVER-SMILEY-STICKERS: seeded, never over a control, only in the worn Silver 303 looks, every 303 UI carries one. */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, expect, afterEach } from 'vitest';
import { render, cleanup } from '@testing-library/react';
import { useThemeStore } from '@stores/useThemeStore';
import { SilverStickers, STICKER_SURFACES_303, type StickerSurface } from '../SilverStickers';
import { overlaps, placeStickers, stickersOn, type Rect } from '../silverStickerPlacement';

const SURFACES = Object.keys(STICKER_SURFACES_303) as StickerSurface[];
/** A knob grid with 14px gutters: nothing larger than a gutter fits between the controls, only the margin is free. */
function knobGrid(width: number, height: number, margin: number): Rect[] {
  const controls: Rect[] = [];
  for (let y = margin; y + 50 <= height - margin; y += 64) for (let x = margin; x + 50 <= width - margin; x += 64) controls.push({ x, y, w: 50, h: 50 });
  return controls;
}
const SIZES = { narrow: { x: 0, y: 0, w: 340, h: 260 }, wide: { x: 0, y: 0, w: 1100, h: 420 } };

afterEach(() => { cleanup(); useThemeStore.setState({ currentThemeId: 'modern', silverWornFinish: false }); });

describe('Silver 303 smiley stickers', () => {
  it('same seed, same placement; another surface, another placement', () => {
    const controls = knobGrid(1100, 420, 60);
    expect(placeStickers('db303', SIZES.wide, controls, true)).toEqual(placeStickers('db303', SIZES.wide, controls, true));
    expect(placeStickers('db303', SIZES.wide, controls, true)).not.toEqual(placeStickers('bass303', SIZES.wide, controls, true));
  });

  it('every 303 UI gets one to three stickers at narrow and wide size, none over a control, each a different smiley', () => {
    for (const surface of SURFACES) {
      for (const [name, size] of Object.entries(SIZES)) {
        const controls = knobGrid(size.w, size.h, 40);
        const spots = placeStickers(surface, size, controls, true);
        expect(spots.length, `${surface} ${name}`).toBeGreaterThanOrEqual(1);
        expect(spots.length).toBeLessThanOrEqual(3);
        expect(new Set(spots.map((spot) => spot.art)).size).toBe(spots.length);
        for (const spot of spots) {
          const rect = { x: spot.x, y: spot.y, w: spot.size, h: spot.size };
          expect(controls.some((control) => overlaps(rect, control)), `${surface} ${name} covers a control`).toBe(false);
          expect(rect.x >= 0 && rect.y >= 0 && rect.x + rect.w <= size.w && rect.y + rect.h <= size.h).toBe(true);
        }
      }
    }
  });

  it('a 303 panel with no room inside hangs a small sticker over its edge; an optional or full surface gets none', () => {
    const tight = { x: 0, y: 0, w: 300, h: 200 };
    const face = [{ x: 12, y: 12, w: 276, h: 176 }];
    const [spot, ...rest] = placeStickers('rebirth303', tight, face, true);
    expect(rest).toEqual([]);
    expect(overlaps({ x: spot.x, y: spot.y, w: spot.size, h: spot.size }, face[0])).toBe(false);
    expect(spot.x < 0 || spot.y < 0 || spot.x + spot.size > tight.w || spot.y + spot.size > tight.h).toBe(true);
    expect(placeStickers('rebirth303', tight, face, false)).toEqual([]);
    expect(placeStickers('rebirth303', tight, [tight], true)).toEqual([]);
  });

  it('renders only in a Silver 303 theme with the worn finish on', () => {
    expect(stickersOn('silver-mock-day', true)).toBe(true);
    expect(stickersOn('silver-mock-colour-ff0000', true)).toBe(true);
    expect(stickersOn('silver-mock-night', false)).toBe(false);
    expect(stickersOn('modern', true)).toBe(false);
    const layer = () => document.querySelector('[data-silver-stickers]');
    for (const [themeId, worn, shown] of [['modern', true, false], ['silver-mock-day', false, false], ['silver-mock-night', true, true]] as const) {
      useThemeStore.setState({ currentThemeId: themeId, silverWornFinish: worn });
      render(<div><SilverStickers surface="db303" /></div>);
      expect(layer() !== null, `${themeId} worn=${worn}`).toBe(shown);
      if (shown) {
        expect(layer()!.getAttribute('aria-hidden')).toBe('true');
        expect((layer() as HTMLElement).style.pointerEvents).toBe('none');
        expect(layer()!.querySelector('button,a,input,[tabindex]')).toBeNull();
      }
      cleanup();
    }
  });

  it('every listed 303 UI mounts its own surface', () => {
    for (const [surface, file] of Object.entries(STICKER_SURFACES_303)) {
      expect(readFileSync(resolve(__dirname, '../..', file), 'utf8'), file).toContain(`<SilverStickers surface="${surface}" />`);
    }
  });
});
