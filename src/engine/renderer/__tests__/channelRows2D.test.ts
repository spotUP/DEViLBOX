// @vitest-environment node
/**
 * Without WebGL2 (and on phones) the pattern grid shows the same rows at the same places as with it: TFMX columns
 * follow their own play rows, rows of unequal height and text lanes stand where they belong, the patterns before and
 * after are there, and every effect column is drawn. Each case is drawn by both renderers and compared.
 */
import { describe, it, expect, vi } from 'vitest';

vi.mock('../glyph-atlas', async (importOriginal) => {
  const real = await importOriginal<typeof import('../glyph-atlas')>();
  return {
    ...real,
    buildGlyphAtlas: (_gl: unknown, _f: string, _s: number, rowH: number, dpr: number) => ({
      texture: {}, lookup: new Map(), glyphLogicalWidth: 8, advance: 8, glyphLogicalHeight: rowH,
      atlasPixelWidth: 1, atlasPixelHeight: 1, dpr,
    }),
  };
});

import { TrackerGLRenderer } from '../TrackerGLRenderer';
import { TrackerCanvas2DRenderer } from '../TrackerCanvas2DRenderer';
import { DUB_PART_PALETTE } from '@/constants/dubPartColors';
import { editRowTop } from '@/lib/tracker/editRowAnchor';
import type { CellSnapshot, ChannelSnapshot, ThemeSnapshot, TrackerRenderInput } from '../worker-types';

const W = 800, H = 600, ROW_H = 24, GUTTER = 40;
const BAR = editRowTop(H, ROW_H);
type Text = { s: string; x: number; y: number };
type Rect = { x: number; y: number; w: number; h: number; fill: string; alpha: number };

const theme: ThemeSnapshot = {
  accent: '#ff0000', accentSecondary: '#00ff00', accentGlow: 'rgba(255,0,0,0.2)', rowCurrent: '#222222',
  bg: '#000000', rowNormal: '#101010', rowHighlight: '#181818', rowSecondaryHighlight: '#202020',
  border: '#333333', trackerBorder: '#333333', textNote: '#ffffff', textNoteActive: '#ffffff',
  textMuted: '#888888', textInstrument: '#ffffff', textVolume: '#ffffff', textEffect: '#0000ff',
  lineNumber: '#888888', lineNumberHighlight: '#ffffff', selection: 'rgba(0,0,255,0.3)', bookmark: '#f59e0b',
};

/** Every row names itself: note = row + 1, instrument = row + 1. */
const rows = (n: number, more: Partial<CellSnapshot> = {}): CellSnapshot[] => Array.from({ length: n }, (_, r) => (
  { note: r + 1, instrument: r + 1, volume: 0x40, effTyp: 0xA, eff: r, effTyp2: 0xC, eff2: r, ...more }));

function input(channels: Partial<ChannelSnapshot>[], more: Partial<TrackerRenderInput> = {}, ghosts = false): TrackerRenderInput {
  const pattern = (id: string) => ({
    id, length: 16, channels: channels.map((c, ch) => ({ id: `c${ch}`, effectCols: 2, rows: rows(16), ...c }) as ChannelSnapshot),
  });
  return {
    patterns: [pattern('p0'), pattern('p1'), pattern('p2')], currentPatternIndex: 1, scrollX: 0,
    cursor: { rowIndex: 4, channelIndex: 0, columnType: 'note', digitIndex: 0 }, selection: null,
    playback: { row: 4, smoothOffset: 0, patternIndex: 1, isPlaying: false }, theme,
    ui: {
      useHex: true, blankEmpty: false, showGhostPatterns: ghosts,
      columnVisibility: { flag1: false, flag2: false, probability: false },
      trackerVisualBg: false, recordMode: false, rowHeight: ROW_H, rowHighlightInterval: 4, rowSecondaryHighlightInterval: 16,
      showBeatLabels: false, noteDisplayOffset: 0, bookmarks: [],
    },
    layout: { offsets: channels.map((_, i) => GUTTER + i * 300), widths: channels.map(() => 300), totalWidth: 300 * channels.length },
    dragOver: null, ...more,
  } as TrackerRenderInput;
}

const inCells = (t: Text): boolean => t.x >= GUTTER && /[0-9A-Z]/.test(t.s);
const sorted = (t: Text[]): string[] => t.filter(inCells).map((v) => `${v.s} ${v.x} ${Math.round(v.y * 100) / 100}`).sort();

function drawGl(opts: TrackerRenderInput): Text[] {
  const gl = new Proxy({ canvas: { width: 0, height: 0 } } as Record<string, unknown>, {
    get: (t, p: string) => (p in t ? t[p] : p === 'getShaderParameter' || p === 'getProgramParameter' ? () => true : /^[A-Z0-9_]+$/.test(p) ? 1 : () => ({})),
  });
  const out: Text[] = [];
  const spy = vi.spyOn(TrackerGLRenderer.prototype as unknown as { addGlyphString: (s: string, x: number, y: number) => void }, 'addGlyphString')
    .mockImplementation((s, x, y) => { out.push({ s, x, y: y + ROW_H / 2 }); });
  const renderer = new TrackerGLRenderer({ getContext: () => gl, width: 0, height: 0 } as unknown as OffscreenCanvas);
  renderer.resize(W, H, 1);
  renderer.render(opts);
  spy.mockRestore();
  return out;
}

function draw2D(opts: TrackerRenderInput): { texts: Text[]; rects: Rect[]; boxes: Omit<Rect, 'fill' | 'alpha'>[] } {
  const texts: Text[] = [], rects: Rect[] = [], boxes: Omit<Rect, 'fill' | 'alpha'>[] = [];
  const ctx = new Proxy({ canvas: { width: W, height: H }, globalAlpha: 1, fillStyle: '' } as Record<string, unknown>, {
    get: (o, k: string) => (k in o ? o[k]
      : k === 'fillText' ? (s: string, x: number, y: number) => { texts.push({ s, x, y }); }
      : k === 'fillRect' ? (x: number, y: number, w: number, h: number) => { rects.push({ x, y, w, h, fill: String(o.fillStyle), alpha: Number(o.globalAlpha) }); }
      : k === 'strokeRect' ? (x: number, y: number, w: number, h: number) => { boxes.push({ x, y, w, h }); }
      : () => undefined),
    set: (o, k: string, v) => { o[k] = v; return true; },
  });
  new TrackerCanvas2DRenderer({ width: W, height: H, getContext: () => ctx } as unknown as HTMLCanvasElement).render(opts);
  return { texts, rects, boxes };
}

/** Instrument number (= row + 1) of each channel's cell whose text is nearest the bar. */
const barRows = (texts: Text[]): number[] => [0, 1].map((ch) => {
  const notes = texts.filter((t) => /^[A-G][-#]\d$/.test(t.s) && t.x >= GUTTER + ch * 300 && t.x < GUTTER + (ch + 1) * 300);
  const near = notes.reduce((a, b) => (Math.abs(b.y - BAR - ROW_H / 2) < Math.abs(a.y - BAR - ROW_H / 2) ? b : a));
  return ['C-', 'C#', 'D-', 'D#', 'E-', 'F-', 'F#', 'G-', 'G#', 'A-', 'A#', 'B-'].indexOf(near.s.slice(0, 2)) + 12 * Number(near.s[2]);
});

const playing = (channelRows: number[], smoothOffset = 6) => ({ playback: { row: 4, smoothOffset, patternIndex: 1, isPlaying: true, channelRows } });

describe('the pattern grid without WebGL2', () => {
  it('shows each TFMX channel at its own play row', () => {
    const { texts } = draw2D(input([{}, {}], playing([2.25, 9.25])));
    expect(barRows(texts)).toEqual([2, 9]);
  });

  const lanes = { textLanes: 2, laneEffectCols: [1, 2], rowLanes: Array.from({ length: 16 }, (_, r) => (r === 5 ? -1 : r % 2)) };
  const tops = { rowTops: Array.from({ length: 17 }, (_, r) => r * 1.5) };
  const cases: [string, TrackerRenderInput][] = [
    ['stopped, patterns before and after shown', input([{}, {}], {}, true)],
    ['per-channel rows with their fractions', input([{}, {}], playing([2.25, 9.5]))],
    ['one channel on the shared row', input([{}, {}], playing([-1, 9.5]))],
    ['columns with rows of their own, running on into the next pattern', input([{ ownRows: 8 }, { ownRows: 12 }], playing([6.25, 1.5]), true)],
    ['rows of unequal height, stopped', input([{ ...tops, ownRows: 16 }, {}])],
    ['rows of unequal height, playing', input([{ ...tops, ownRows: 16 }, {}], playing([7.75, 3.5]))],
    ['several text lanes', input([lanes, {}])],
    ['two note columns', input([{ noteCols: 2 }, {}])],
    ['flags, probability and ornament', input([{ rows: rows(16, { flag1: 1, flag2: 2, probability: 60, ornament: 7 }) }], {
      ui: { ...input([{}]).ui, useHex: false, columnVisibility: { flag1: true, flag2: true, probability: true } },
    })],
    ['row numbers in every channel', input([{}, {}], { ...playing([2.25, 9.5]), ui: { ...input([{}]).ui, perChannelRowNumbers: true } }, true)],
    ['a folded channel', input([{ collapsed: true }, {}])],
  ];
  it.each(cases)('puts the same text at the same place as WebGL: %s', (_name, opts) => {
    const expected = sorted(drawGl(opts));
    expect(expected.length).toBeGreaterThan(10);
    expect(sorted(draw2D(opts).texts)).toEqual(expected);
  });

  it('keeps the caret in the edit-row bar while the song plays elsewhere', () => {
    const { boxes } = draw2D(input([{}, {}], { ...playing([4, 4], 0), playback: { row: 9, smoothOffset: 0, patternIndex: 1, isPlaying: true } }));
    expect(boxes.length).toBeGreaterThan(0);
    for (const b of boxes) expect(Math.abs(b.y - BAR)).toBeLessThanOrEqual(1);
  });

  it('marks the selected channels only', () => {
    const { rects } = draw2D(input([{}, {}], { selection: { startChannel: 1, endChannel: 1, startRow: 6, endRow: 5 } as TrackerRenderInput['selection'] }));
    expect(rects.filter((r) => r.fill === theme.selection).map((r) => [r.x, r.w])).toEqual([[GUTTER + 300, 300], [GUTTER + 300, 300]]);
  });

  const at = (rects: Rect[], fill: string, alpha: number) => rects.filter((r) => r.fill === fill && r.alpha === alpha).map(({ x, y, w, h }) => [x, y, w, h]);
  const rowY = (row: number) => BAR + (row - 4) * ROW_H; // the cursor is on row 4

  it('tints a highlighted cell, and the cell a dragged instrument is over', () => {
    const marked = rows(16).map((c, r) => (r === 6 ? { ...c, highlight: true } : c));
    const { rects } = draw2D(input([{}, { rows: marked }], { dragOver: { channelIndex: 0, rowIndex: 7 } }));
    expect(at(rects, theme.accent, 0.2)).toEqual([[GUTTER + 300, rowY(6), 300, ROW_H]]);
    expect(at(rects, theme.accent, 0.4)).toEqual([[GUTTER, rowY(7), 300, ROW_H]]);
  });

  it('tints the rows of an Auto Dub part, its first row stronger', () => {
    const ui = { ...input([{}]).ui, partTints: { 1: [6, 1, 3, 0] } } as unknown as TrackerRenderInput['ui'];
    const { rects } = draw2D(input([{}, {}], { ui }));
    const part = rects.filter((r) => r.fill === DUB_PART_PALETTE[0]);
    expect(part.map(({ x, y, w, h }) => [x, y, w, h])).toEqual([[GUTTER + 300, rowY(6), 300, 3 * ROW_H], [GUTTER + 300, rowY(6), 300, ROW_H]]);
    expect(part[1].alpha).toBeGreaterThan(part[0].alpha);
  });

  it('has a line at the right edge of each channel, and none for a hidden one', () => {
    const { rects } = draw2D(input([{}, {}, {}], { layout: { offsets: [GUTTER, GUTTER + 300, GUTTER + 300], widths: [300, 0, 300], totalWidth: 600 } }));
    expect(rects.filter((r) => r.fill === theme.border && r.w === 1 && r.h === H).map((r) => r.x)).toEqual([GUTTER - 1, GUTTER + 300, GUTTER + 600]);
  });
});
