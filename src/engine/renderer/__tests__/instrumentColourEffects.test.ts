// @vitest-environment node
/**
 * Instrument Colors reach the effect columns: a command takes the note colour of the row's instrument (letter and
 * parameter), an empty effect cell the dimmed empty-dash colour; with the setting off (no table in the theme) the
 * effect columns keep the theme's effect colours.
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
import { EMPTY_INSTRUMENT_ALPHA } from '../channelOverlayStyle';
import type { TrackerRenderInput, ThemeSnapshot, CellSnapshot } from '../worker-types';

type Glyph = { str: string; color: number[]; tail: number[] };
type Color = [number, number, number, number];
type GlyphInternals = { addGlyphString: (str: string, x: number, y: number, atlas: unknown, color: Color, bold?: boolean, tail?: Color, tailFrom?: number) => void };

function stubGl(): WebGL2RenderingContext {
  const target: Record<string, unknown> = { canvas: { width: 0, height: 0 } };
  return new Proxy(target, {
    get(t, prop: string) {
      if (prop in t) return t[prop];
      if (prop === 'getShaderParameter' || prop === 'getProgramParameter') return () => true;
      if (/^[A-Z0-9_]+$/.test(prop)) return 1;
      return () => ({});
    },
  }) as unknown as WebGL2RenderingContext;
}

const theme: ThemeSnapshot = {
  accent: '#ff0000', accentSecondary: '#00ff00', accentGlow: 'rgba(255,0,0,0.2)', rowCurrent: '#222222',
  bg: '#000000', rowNormal: '#101010', rowHighlight: '#181818', rowSecondaryHighlight: '#202020',
  border: '#333333', trackerBorder: '#333333', textNote: '#ffffff', textNoteActive: '#ffffff',
  textMuted: '#888888', textInstrument: '#ffffff', textVolume: '#ffffff', textEffect: '#0000ff',
  lineNumber: '#888888', lineNumberHighlight: '#ffffff', selection: 'rgba(0,0,255,0.3)', bookmark: '#f59e0b',
};
const INST_TEXT = '#00ff00';
const coloured: ThemeSnapshot = { ...theme, instrumentColors: { 1: [INST_TEXT, '#ff00ff'] } };

const empty: CellSnapshot = { note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 };
// Row 0 names instrument 1 with command A10; row 1 carries it down with an empty effect cell and command C20 in column 2.
const rows: CellSnapshot[] = [
  { ...empty, note: 49, instrument: 1, effTyp: 0xA, eff: 0x10 },
  { ...empty, effTyp2: 0xC, eff2: 0x20 },
  ...Array.from({ length: 62 }, () => empty),
];

function input(look: ThemeSnapshot, chRows: CellSnapshot[] = rows, channel: { noteCols?: number; noteColDelay?: boolean } = {}): TrackerRenderInput {
  return {
    patterns: [{ id: 'p0', length: 64, channels: [{ id: 'c0', effectCols: 2, rows: chRows, ...channel }] }], currentPatternIndex: 0, scrollX: 0,
    cursor: { rowIndex: 40, channelIndex: 0, columnType: 'note', digitIndex: 0 },
    selection: null,
    playback: { row: 40, smoothOffset: 0, patternIndex: 0, isPlaying: false },
    theme: look,
    ui: {
      useHex: true, blankEmpty: false, showGhostPatterns: false,
      columnVisibility: { flag1: false, flag2: false, probability: false },
      trackerVisualBg: false, recordMode: false, rowHeight: 24,
      rowHighlightInterval: 4, rowSecondaryHighlightInterval: 16,
      showBeatLabels: false, noteDisplayOffset: 0, bookmarks: [],
    },
    layout: { offsets: [40], widths: [260], totalWidth: 300 },
    dragOver: null,
  };
}

function glyphs(look: ThemeSnapshot, chRows: CellSnapshot[] = rows, channel: { noteCols?: number; noteColDelay?: boolean } = {}): Glyph[] {
  const out: Glyph[] = [];
  const canvas = { getContext: () => stubGl(), width: 0, height: 0 } as unknown as OffscreenCanvas;
  const proto = TrackerGLRenderer.prototype as unknown as GlyphInternals;
  const real = proto.addGlyphString;
  proto.addGlyphString = function (str, x, y, atlas, color, bold, tail = color, tailFrom) {
    out.push({ str, color: [...color], tail: [...tail] });
    return real.call(this, str, x, y, atlas, color, bold, tail, tailFrom);
  };
  try {
    const r = new TrackerGLRenderer(canvas);
    r.resize(800, 2000, 1);
    r.render(input(look, chRows, channel));
  } finally {
    proto.addGlyphString = real;
  }
  return out;
}

const rgb = (g: Glyph | undefined, which: 'color' | 'tail' = 'color') => g?.[which].slice(0, 3).map((c) => Math.round(c * 255));
const GREEN = [0, 255, 0];

describe('instrument colours in the effect columns', () => {
  it('colours commands and empty effect cells by the row instrument', () => {
    const g = glyphs(coloured);
    const a10 = g.find((x) => x.str === 'A10');
    const c20 = g.find((x) => x.str === 'C20'); // carried instrument, second effect column
    expect(rgb(a10)).toEqual(GREEN);
    expect(rgb(a10, 'tail')).toEqual(GREEN);
    expect(rgb(c20)).toEqual(GREEN);
    expect(rgb(c20, 'tail')).toEqual(GREEN);
    // Row 1's first effect column is empty: dimmed instrument colour
    const idx = g.indexOf(c20!);
    const emptyEff = g.slice(0, idx).reverse().find((x) => x.str === '...');
    expect(rgb(emptyEff)).toEqual(GREEN);
    expect(emptyEff!.color[3]).toBeLessThan(1);
  });

  it('draws the instrument digits in the digits colour and empty cells at the dimmed carried colour', () => {
    const g = glyphs(coloured);
    expect(rgb(g.find((x) => x.str === '01'))).toEqual([255, 0, 255]);
    const dots = g.find((x) => x.str === '..' && rgb(x)?.join() === GREEN.join()); // row 1 carries instrument 1
    expect(dots!.color[3]).toBeCloseTo(EMPTY_INSTRUMENT_ALPHA);
  });

  it('carries the colour of an instrument number written without a note (PT2.3FC colour fades)', () => {
    const fade: CellSnapshot[] = [
      { ...empty, note: 49, instrument: 1 },
      { ...empty, instrument: 2 }, // no note: only repaints the channel
      { ...empty, effTyp: 0xC, eff: 0x10 },
      ...Array.from({ length: 61 }, () => empty),
    ];
    const look: ThemeSnapshot = { ...theme, instrumentColors: { 1: [INST_TEXT, '#ff00ff'], 2: ['#ffff00', '#808000'] } };
    const g = glyphs(look, fade);
    expect(rgb(g.find((x) => x.str === '02'))).toEqual([128, 128, 0]);
    expect(rgb(g.find((x) => x.str === 'C10'))).toEqual([255, 255, 0]); // the row below takes instrument 2's colour
  });

  it('colours the delay of an extra note column by the instrument that column names', () => {
    const delayed: CellSnapshot[] = [
      { ...empty, note: 49, instrument: 1, extraNotes: [{ note: 52, instrument: 1, delay: 0x37 }] },
      ...Array.from({ length: 63 }, () => empty),
    ];
    const two = { noteCols: 2, noteColDelay: true };
    expect(rgb(glyphs(coloured, delayed, two).find((x) => x.str === '37'))).toEqual(GREEN);
    expect(rgb(glyphs(theme, delayed, two).find((x) => x.str === '37'))).toEqual([0, 0, 255]);
  });

  it('keeps the themed effect colour with the setting off', () => {
    const a10 = glyphs(theme).find((x) => x.str === 'A10');
    expect(rgb(a10)).toEqual([0, 0, 255]);
  });
});

describe('instrument colours in a format-layout grid (data-driven columns, Musicline class)', () => {
  const W: Color = [1, 1, 1, 1];
  const hex = (instrument?: true) => ({ charWidth: 2, type: 'hex' as const, hexDigits: 2, emptyValue: 0, color: W, emptyColor: W, ...(instrument ? { instrument } : {}) });
  const cols = [hex(), hex(true), hex()]; // value, instrument, effect
  const fmtRows: CellSnapshot[] = [
    { ...empty, instrument: 1, params: [0x31, 1, 0x42] },
    { ...empty, params: [0, 0, 0x53] }, // carries instrument 1
    ...Array.from({ length: 62 }, () => ({ ...empty, params: [0, 0, 0] })),
  ];

  function fmtGlyphs(look: ThemeSnapshot): Glyph[] {
    const canvas = { getContext: () => stubGl(), width: 0, height: 0 } as unknown as OffscreenCanvas;
    const out: Glyph[] = [];
    const proto = TrackerGLRenderer.prototype as unknown as GlyphInternals;
    const real = proto.addGlyphString;
    proto.addGlyphString = function (str, x, y, atlas, color, bold, tail = color, tailFrom) {
      out.push({ str, color: [...color], tail: [...tail] });
      return real.call(this, str, x, y, atlas, color, bold, tail, tailFrom);
    };
    try {
      const r = new TrackerGLRenderer(canvas);
      r.resize(800, 2000, 1);
      const inp = input(look, fmtRows);
      r.render({ ...inp, ui: { ...inp.ui, columns: cols } });
    } finally {
      proto.addGlyphString = real;
    }
    return out;
  }

  it('paints values and effects in the instrument colour, the instrument column in the digits shade', () => {
    const g = fmtGlyphs(coloured);
    expect(rgb(g.find((x) => x.str === '31'))).toEqual(GREEN);
    expect(rgb(g.find((x) => x.str === '42'))).toEqual(GREEN);
    expect(rgb(g.find((x) => x.str === '01'))).toEqual([255, 0, 255]);
    expect(rgb(g.find((x) => x.str === '53'))).toEqual(GREEN); // carried down
    const dim = g.find((x) => rgb(x)?.join() === GREEN.join() && x.color[3] < 1);
    expect(dim!.color[3]).toBeCloseTo(EMPTY_INSTRUMENT_ALPHA);
  });

  it('keeps the column colours with the setting off', () => {
    expect(rgb(fmtGlyphs(theme).find((x) => x.str === '31'))).toEqual([255, 255, 255]);
  });
});

describe('format theme with dark text over the visual background', () => {
  it('washes the pattern in the row colour of the theme, so its notes stay visible', () => {
    const gl = stubGl() as unknown as { clearColor: (...c: number[]) => void };
    const cleared: number[][] = [];
    gl.clearColor = (...c) => { cleared.push(c); };
    const r = new TrackerGLRenderer({ getContext: () => gl, width: 0, height: 0 } as unknown as OffscreenCanvas);
    r.resize(800, 2000, 1);
    const frame = input({ ...theme, textNote: '#000000', rowNormal: '#ffffff' });
    r.render({ ...frame, ui: { ...frame.ui, trackerVisualBg: true } });
    expect(cleared.at(-1)).toEqual([1, 1, 1, 0.75]);
  });
});
