/**
 * The Canvas2D fallback draws the playing row's text in the look's current-row
 * text colour (cursorRowText, else textNoteActive), as TrackerGLRenderer does.
 * It never draws a fixed white, which ignores the Dark mode light-grey text cap.
 */
import { describe, it, expect } from 'vitest';
import { TrackerCanvas2DRenderer } from '../TrackerCanvas2DRenderer';

function playRowTextFills(theme: Record<string, string>): string[] {
  const texts: { y: number; fill: string }[] = [];
  const t: Record<string, unknown> = { canvas: { width: 800, height: 600 }, globalAlpha: 1, fillStyle: '' };
  const ctx = new Proxy(t, {
    get: (o, k) => (k in o ? o[k as string]
      : k === 'fillText' ? (_s: string, _x: number, y: number) => { texts.push({ y, fill: String(o.fillStyle) }); }
      : k === 'measureText' ? () => ({ width: 10 }) : () => undefined),
    set: (o, k, v) => { o[k as string] = v; return true; },
  });
  const canvas = { width: 800, height: 600, getContext: () => ctx } as unknown as HTMLCanvasElement;
  new TrackerCanvas2DRenderer(canvas).render({
    patterns: [{
      id: 'p0', length: 8,
      channels: [{
        id: 'c0', effectCols: 1,
        rows: Array.from({ length: 8 }, () => ({ note: 49, instrument: 1, volume: 0x40, effTyp: 1, eff: 2, effTyp2: 0, eff2: 0 })),
      }],
    }],
    currentPatternIndex: 0, scrollX: 0,
    cursor: { rowIndex: 0, channelIndex: 0, columnType: 'note', digitIndex: 0, noteColumnIndex: 0 },
    selection: null,
    playback: { row: 3, smoothOffset: 0, patternIndex: 0, isPlaying: true },
    theme: new Proxy(theme, { get: (o, k) => (k in o ? o[k as string] : k === 'cursorRowText' ? undefined : '#000') }) as never,
    ui: { rowHeight: 20, rowHighlightInterval: 4, columnVisibility: {}, showVolume: true } as never,
    layout: { offsets: [0], widths: [200], totalWidth: 200 },
    dragOver: null,
    preview: null,
  } as never);
  expect(texts.map(x => x.fill)).not.toContain('#ffffff');
  // Group by row y; the playing row is the one row drawn with the play colours.
  return texts.filter(x => x.fill === theme.cursorRowText || x.fill === theme.textNoteActive).map(x => x.fill);
}

describe('play row text in the 2D renderer', () => {
  it('uses the look\'s current-row text colour', () => {
    const fills = playRowTextFills({ cursorRowText: '#c8c8c8', textNoteActive: '#d0d0d0' });
    expect(fills.length).toBeGreaterThanOrEqual(4); // note, instrument, volume, effect
    expect(new Set(fills)).toEqual(new Set(['#c8c8c8']));
  });

  it('falls back to the active note colour when the look sets no current-row text', () => {
    const fills = playRowTextFills({ textNoteActive: '#d0d0d0' });
    expect(fills.length).toBeGreaterThanOrEqual(4);
    expect(new Set(fills)).toEqual(new Set(['#d0d0d0']));
  });
});
