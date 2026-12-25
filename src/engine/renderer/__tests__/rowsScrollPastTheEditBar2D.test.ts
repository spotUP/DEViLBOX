/**
 * The Canvas2D fallback (used when the browser refuses WebGL, and on phones) keeps the edit bar still
 * and scrolls the pattern past it, sideways too, as TrackerGLRenderer does. It used to pin a pattern
 * shorter than the grid to the top edge and move the bar down it.
 */
import { describe, it, expect } from 'vitest';
import { TrackerCanvas2DRenderer } from '../TrackerCanvas2DRenderer';
import { editRowTop } from '@/lib/tracker/editRowAnchor';
import { cellContentWidth } from '../cellPlacement';

const H = 600, ROW_H = 20, GUTTER = 40;
const NOTE_ROW = 2;

function draw(opts: { row?: number; playing?: boolean; smoothOffset?: number; scrollX?: number; widths?: number[] }) {
  const { row = 0, playing = false, smoothOffset = 0, scrollX = 0, widths = [200, 200] } = opts;
  const rects: { x: number; y: number; w: number; h: number; fill: string }[] = [];
  const texts: { s: string; x: number; y: number }[] = [];
  const clips: number[] = [];
  const t: Record<string, unknown> = { canvas: { width: 800, height: H }, globalAlpha: 1, fillStyle: '' };
  const ctx = new Proxy(t, {
    get: (o, k) => (k in o ? o[k as string]
      : k === 'fillRect' ? (x: number, y: number, w: number, h: number) => { rects.push({ x, y, w, h, fill: String(o.fillStyle) }); }
      : k === 'fillText' ? (s: string, x: number, y: number) => { texts.push({ s, x, y }); }
      : k === 'rect' ? (x: number) => { clips.push(x); }
      : k === 'measureText' ? () => ({ width: 10 }) : () => undefined),
    set: (o, k, v) => { o[k as string] = v; return true; },
  });
  const offsets = widths.map((_, i) => GUTTER + widths.slice(0, i).reduce((a, b) => a + b, 0));
  new TrackerCanvas2DRenderer({ width: 800, height: H, getContext: () => ctx } as unknown as HTMLCanvasElement).render({
    patterns: [{
      id: 'p0', length: 16,
      channels: widths.map((_, ch) => ({
        id: `c${ch}`, effectCols: 1,
        rows: Array.from({ length: 16 }, (_r, r) => ({ note: r === NOTE_ROW ? 49 + ch : 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 })),
      })),
    }],
    currentPatternIndex: 0, scrollX,
    cursor: { rowIndex: playing ? 0 : row, channelIndex: 0, columnType: 'note', digitIndex: 0, noteColumnIndex: 0 },
    selection: null,
    playback: { row, smoothOffset, patternIndex: 0, isPlaying: playing },
    theme: new Proxy({}, { get: (_o, k) => (k === 'rowCurrent' ? '#123456' : k === 'font' || k === 'instrumentColors' ? undefined : '#000') }) as never,
    ui: { rowHeight: ROW_H, rowHighlightInterval: 4, columnVisibility: {} } as never,
    layout: { offsets, widths, totalWidth: 400 },
    dragOver: null,
    preview: null,
  } as never);
  const notes = texts.filter(x => /^[A-G][-#]\d/.test(x.s));
  return { bar: rects.filter(x => x.fill === '#123456' && x.h === ROW_H), notes, clips };
}

describe('the 2D pattern grid scrolls past a still edit bar', () => {
  const top = editRowTop(H, ROW_H);

  it.each([[false], [true]])('row 0 and row 3 share one bar position, the text moves (playing: %s)', (playing) => {
    const a = draw({ row: 0, playing }), b = draw({ row: 3, playing });
    expect(a.bar.map(x => x.y)).toEqual([top]);
    expect(b.bar.map(x => x.y)).toEqual([top]);
    expect(a.notes[0].y).toBe(top + NOTE_ROW * ROW_H + ROW_H / 2);
    expect(b.notes[0].y).toBe(a.notes[0].y - 3 * ROW_H);
  });

  it('slides the text by the part of the row already played', () => {
    const y = (smoothOffset: number) => draw({ row: 1, playing: true, smoothOffset }).notes[0].y;
    expect(y(7)).toBe(y(0) - 7);
  });

  it('scrolls sideways and keeps the gutter clear', () => {
    const a = draw({}), b = draw({ scrollX: 30 });
    expect(b.notes[0].x).toBe(a.notes[0].x - 30);
    expect(b.clips).toEqual([GUTTER - 1]);
  });

  it('starts channel 1 where the header does and leaves a hidden channel out', () => {
    const [first] = draw({}).notes;
    // Centred in the channel, as the WebGL renderer draws it and the pointer counts it.
    const content = cellContentWidth(10, {} as never, undefined, 1);
    expect(first.x).toBe(GUTTER + Math.floor((200 - content) / 2));
    expect(draw({ widths: [0, 200] }).notes).toHaveLength(1);
  });
});
