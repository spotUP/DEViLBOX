import { describe, it, expect } from 'vitest';
import { cellGlows, columnBarRow, createGlowClock, editBarRow, editRowTop, editRowWindow, freeCursorAnchor, glowTextColor, noteGlow } from '../editRowAnchor';

const ROW_H = 24;
const centred = (h: number, rowH: number) => Math.floor(h / 2) - rowH / 2;

describe('editRowTop', () => {
  it('equals the centred formula when the reference height is the height', () => {
    for (const h of [100, 301, 600, 1079]) {
      expect(editRowTop(h, ROW_H)).toBe(centred(h, ROW_H));
      expect(editRowTop(h, ROW_H, h)).toBe(centred(h, ROW_H));
    }
  });

  it('keeps the deck-closed position while the deck leaves the row on screen', () => {
    // 600 px grid, deck takes 200: the row stays where 600 put it.
    expect(editRowTop(400, ROW_H, 600)).toBe(centred(600, ROW_H));
  });

  it('pins the row to the bottom edge once the deck reaches it', () => {
    expect(editRowTop(200, ROW_H, 600)).toBe(200 - ROW_H);
    expect(editRowTop(60, ROW_H, 1000)).toBe(60 - ROW_H);
  });
});

describe('freeCursorAnchor (centralise cursor off)', () => {
  it('moves the cursor row over a still grid and scrolls only at the edges', () => {
    const H = 10 * ROW_H;
    let top = 0;
    const move = (row: number) => {
      const a = freeCursorAnchor(row, top, H, ROW_H);
      top = a.topRow;
      return { top, y: editRowTop(H, ROW_H, a.referenceHeight) };
    };
    expect(move(0)).toEqual({ top: 0, y: 0 });
    expect(move(5)).toEqual({ top: 0, y: 5 * ROW_H });
    expect(move(9)).toEqual({ top: 0, y: 9 * ROW_H });
    expect(move(10)).toEqual({ top: 1, y: 9 * ROW_H });
    expect(move(4)).toEqual({ top: 1, y: 3 * ROW_H });
    expect(move(0)).toEqual({ top: 0, y: 0 });
  });
});

describe('editBarRow', () => {
  // The renderer's row Y: baseY + (i - vStart) * rowH, baseY = centerLineTop - topLines * rowH - smoothOffset.
  const rowTop = (i: number, playRow: number, smoothOffset: number, h: number, rowH: number) => {
    const { centerLineTop, topLines } = editRowWindow(h, rowH);
    return centerLineTop - topLines * rowH - smoothOffset + (i - (playRow - topLines)) * rowH;
  };

  it('is the play row when the grid does not scroll between rows', () => {
    expect(editBarRow(17, 0, ROW_H)).toBe(17);
    expect(rowTop(17, 17, 0, 600, ROW_H)).toBe(editRowTop(600, ROW_H));
  });

  it('stays within half a row of the bar at every scroll phase, where the play row drifts a full row off', () => {
    for (const rowH of [ROW_H, 12, 15 * 1.37]) {
      const barTop = editRowTop(600, rowH);
      let worstPlayRow = 0;
      for (let p = 0; p <= 1; p += 1 / 64) {
        const off = p * rowH;
        expect(Math.abs(rowTop(editBarRow(17, off, rowH), 17, off, 600, rowH) - barTop)).toBeLessThanOrEqual(rowH / 2 + 1e-9);
        worstPlayRow = Math.max(worstPlayRow, Math.abs(rowTop(17, 17, off, 600, rowH) - barTop));
      }
      expect(worstPlayRow).toBeCloseTo(rowH);
    }
  });
});

describe('note glow trail', () => {
  it('bar row stays white, unplayed rows stay dark', () => {
    expect(noteGlow(0, 0.7)).toBe(1);
    expect(noteGlow(-1, 0.7)).toBe(0);
  });
  it('a row leaving the bar starts at full glow and eases out to its own colour', () => {
    expect(noteGlow(1, 0)).toBe(1);
    expect(noteGlow(3, 3)).toBe(0);
    expect(noteGlow(4, 9)).toBe(0);
    // Smoothstep: monotonic, no step bigger than the slope allows, flat at both ends.
    let prev = 1;
    for (let k = 1; k <= 300; k++) {
      const g = noteGlow(1, k / 100);
      expect(g).toBeLessThanOrEqual(prev);
      expect(prev - g).toBeLessThan(0.0051); // max slope 1.5 / 3 rows per row
      prev = g;
    }
    expect(1 - noteGlow(1, 0.01)).toBeLessThan(0.001);
    expect(noteGlow(1, 2.99)).toBeLessThan(0.001);
  });
  it('glow clock fades by real time every frame, through late and early row reports', () => {
    const clock = createGlowClock();
    // Rows of 120 ms, but each report lands up to 15 ms late or early (engine report jitter).
    const jitter = [0, 15, -10, 12, -15, 8, 0, 14, -12, 5];
    let prevGlow = 1;
    let lit = false;
    for (let ms = 0; ms < 1200; ms += 4) {
      let row = 0;
      while (row + 1 < jitter.length && ms >= (row + 1) * 120 + jitter[row + 1]) row++;
      clock.update(row, 0, ms);
      // Row 2's trail: white while heard, then down every frame, never back up.
      const behind = row - 2;
      const g = noteGlow(behind, behind > 0 ? clock.since(behind, ms) : 0);
      if (behind === 0) lit = true;
      if (lit && behind > 0) {
        expect(g).toBeLessThanOrEqual(prevGlow);
        expect(prevGlow - g).toBeLessThan(0.03);
      }
      if (lit) prevGlow = g;
    }
    expect(prevGlow).toBe(0);
  });
  it('glow clock: a seek or pattern change leaves no trail on rows that were not heard', () => {
    const clock = createGlowClock();
    clock.update(4, 0, 0);
    clock.update(5, 0, 120);
    expect(clock.since(1, 180)).toBeCloseTo(0.5);
    clock.update(20, 0, 240);
    expect(clock.since(1, 250)).toBe(Infinity);
    clock.update(0, 1, 360);
    expect(clock.since(1, 370)).toBe(Infinity);
  });
  it('a lit note is white on the bar and fades above it, with and without a look bar-row colour', () => {
    const note: [number, number, number, number] = [0.2, 0.4, 0.6, 1];
    const lookBarText: [number, number, number, number] = [0, 0, 0, 1]; // PT2.3-style black bar text
    for (const rowText of [null, lookBarText]) {
      // On the bar row: full white the moment the note sits there, not one row later.
      expect(noteGlow(0, 0)).toBe(1);
      expect(glowTextColor(note, rowText, noteGlow(0, 0))).toEqual([1, 1, 1, 1]);
      // Above the bar: fading from white, ending in the row's own colour.
      const g = [noteGlow(1, 0.5), noteGlow(2, 1.5), noteGlow(4, 3)];
      expect(g[0]).toBeGreaterThan(g[1]);
      expect(g[1]).toBeGreaterThan(0);
      expect(glowTextColor(note, rowText, g[2])).toEqual(rowText ?? note);
    }
    // Unlit cell (empty) on the bar keeps the look's bar text colour.
    expect(glowTextColor(note, lookBarText, 0)).toEqual(lookBarText);
  });
});

describe('highlighted row of a column with its own play row (TFMX, smooth scrolling)', () => {
  // TrackerGLRenderer: slot i of the column shows cell i + floor(chRow) - playRow at
  // barTop + (i - playRow - frac(chRow)) * rowH. Offset of the highlighted cell from the bar, in rows:
  const offBar = (barSlot: number, playRow: number, chRow: number) => barSlot - playRow - (chRow - Math.floor(chRow));

  it('does not jump between two positions while the shared row and the column run at different phases', () => {
    let worstShared = 0;
    let worstOwn = 0;
    for (let t = 0; t < 8; t += 1 / 64) {
      const shared = 16 + t;         // the furthest column: the view scrolls by its fraction
      const chRow = 3.4 + t * 0.7;   // another track, slower rows
      const playRow = Math.floor(shared);
      const viewBar = editBarRow(playRow, (shared - playRow) * ROW_H, ROW_H);
      worstShared = Math.max(worstShared, Math.abs(offBar(viewBar, playRow, chRow)));
      worstOwn = Math.max(worstOwn, Math.abs(offBar(columnBarRow(playRow, chRow, viewBar), playRow, chRow)));
    }
    expect(worstShared).toBeGreaterThan(0.9); // the bug: bar row from the shared fraction, almost a full row off the bar
    expect(worstOwn).toBeLessThanOrEqual(0.5);
    expect(columnBarRow(16, -1, 17)).toBe(17); // no row of its own: the view's bar row
    expect(columnBarRow(16, 5, 16)).toBe(16);  // stepped scrolling: whole rows, the play row
  });
});

describe('cellGlows', () => {
  const cols = [{ type: 'note', emptyValue: 0 }, { type: 'hex', emptyValue: 0 }];
  it('a cell with a note glows', () => {
    expect(cellGlows({ note: 49 })).toBe(true);
    expect(cellGlows({ note: 0, extraNotes: [{ note: 30 }] })).toBe(true);
    expect(cellGlows({ params: [12, 0] }, cols)).toBe(true);
  });
  it('effect, volume or instrument data alone never glows', () => {
    expect(cellGlows({ note: 0 })).toBe(false);
    expect(cellGlows({ note: 97 })).toBe(false);
    expect(cellGlows({ params: [0, 0x0f] }, cols)).toBe(false);
  });
});
