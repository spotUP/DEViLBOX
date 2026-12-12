import { describe, it, expect } from 'vitest';
import { barDwell, editBarRow, editRowTop, editRowWindow, noteGlow } from '../editRowAnchor';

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
  it('a row leaving the bar starts at full glow and fades without steps', () => {
    expect(noteGlow(1, 0)).toBe(1);
    expect(noteGlow(1, 0.5)).toBeCloseTo(1 - 0.5 / 3);
    // end of one dwell meets start of the next
    expect(noteGlow(1, 0.999)).toBeCloseTo(noteGlow(2, 0), 2);
    expect(noteGlow(3, 0.999)).toBeCloseTo(0, 2);
    expect(noteGlow(4, 0.5)).toBe(0);
  });
  it('dwell restarts where the bar changes rows', () => {
    expect(barDwell(0.25, false)).toBe(0.25);
    expect(barDwell(0, true)).toBe(0.5);
    expect(barDwell(0.5, true)).toBe(0); // editBarRow rounds 0.5 up: bar row just changed
    expect(barDwell(0.75, true)).toBe(0.25);
  });
});
