// @vitest-environment node
/**
 * Reachability: TrackerGLRenderer.render() draws the full-height channel overlays (selected-channel highlight, odd
 * channel stripe) AFTER the opaque main-row backgrounds. Drawn before them, the rows covered the highlight and it only
 * showed on the translucent ghost rows ("selected channel only shows on ghost rows").
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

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
import type { TrackerRenderInput, PatternSnapshot, ThemeSnapshot, CellSnapshot } from '../worker-types';

type Rect = { x: number; y: number; w: number; h: number; color: number[] };
type RectInternals = { addRect: (x: number, y: number, w: number, h: number, color: number[]) => void };

const WIDTH = 800;
const HEIGHT = 600;
const CH_W = 160;
const OFFSETS = [40, 200, 360, 520];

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
  textMuted: '#888888', textInstrument: '#ffffff', textVolume: '#ffffff', textEffect: '#ffffff',
  lineNumber: '#888888', lineNumberHighlight: '#ffffff', selection: 'rgba(0,0,255,0.3)', bookmark: '#f59e0b',
};

const emptyCell: CellSnapshot = { note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 };
const pattern: PatternSnapshot = {
  id: 'p0', length: 64,
  channels: OFFSETS.map((_, i) => ({ id: `c${i}`, effectCols: 2, rows: Array.from({ length: 64 }, () => emptyCell) })),
};

function input(cursorChannel: number, ghostLook?: ThemeSnapshot, trackerVisualBg = false, rowHeight = 24): TrackerRenderInput {
  return {
    patterns: ghostLook ? [pattern, { ...pattern, id: 'p1' }] : [pattern], currentPatternIndex: 0, scrollX: 0,
    cursor: { rowIndex: ghostLook ? 0 : 32, channelIndex: cursorChannel, columnType: 'note', digitIndex: 0 },
    selection: null,
    playback: { row: 0, smoothOffset: 0, patternIndex: 0, isPlaying: false },
    theme: ghostLook ?? theme,
    ui: {
      useHex: true, blankEmpty: true, showGhostPatterns: !!ghostLook,
      columnVisibility: { flag1: false, flag2: false, probability: false },
      trackerVisualBg, recordMode: false, rowHeight,
      rowHighlightInterval: 4, rowSecondaryHighlightInterval: 16,
      showBeatLabels: false, noteDisplayOffset: 0, bookmarks: [],
    },
    layout: { offsets: OFFSETS, widths: OFFSETS.map(() => CH_W), totalWidth: 680 },
    dragOver: null,
  };
}

let rects: Rect[];
beforeEach(() => { rects = []; });

function renderFrame(cursorChannel: number, ghostLook?: ThemeSnapshot, trackerVisualBg = false, rowHeight = 24): void {
  const canvas = { getContext: () => stubGl(), width: 0, height: 0 } as unknown as OffscreenCanvas;
  const proto = TrackerGLRenderer.prototype as unknown as RectInternals;
  const real = proto.addRect;
  proto.addRect = function (x, y, w, h, color) {
    rects.push({ x, y, w, h, color: [...color] });
    return real.call(this, x, y, w, h, color);
  };
  try {
    const r = new TrackerGLRenderer(canvas);
    r.resize(WIDTH, HEIGHT, 1);
    r.render(input(cursorChannel, ghostLook, trackerVisualBg, rowHeight));
  } finally {
    proto.addRect = real;
  }
}

/** Full-height, channel-wide rects: the overlays (the channel border is 1px wide, the row backgrounds 24px high). */
const overlays = () => rects.map((r, i) => ({ r, i })).filter(({ r }) => r.y === 0 && r.h === HEIGHT && r.w === CH_W);
const isFullRow = (r: Rect) => r.x === 0 && r.w === WIDTH && r.h === 24 && r.color[3] === 1;
/** The edit-row bar is a full row too, in theme.rowCurrent, drawn over the overlays. */
const isBar = (r: Rect) => isFullRow(r) && r.color.slice(0, 3).every(c => c === 0x22 / 255);
const lastRowBackground = () => rects.reduce((last, r, i) => (isFullRow(r) && !isBar(r) ? i : last), -1);

describe('channel overlays over the main rows', () => {
  it('draws the selected-channel highlight over the main rows', () => {
    renderFrame(2);
    const lastRow = lastRowBackground();
    expect(lastRow).toBeGreaterThan(0);
    // Channel 2 is even, so the only overlay on it is the selected-channel highlight
    const hl = overlays().filter(({ r }) => r.x === OFFSETS[2]);
    expect(hl).toHaveLength(1);
    expect(hl[0].i).toBeGreaterThan(lastRow);
  });

  it('stripes every second channel', () => {
    renderFrame(2);
    const lastRow = lastRowBackground();
    const stripes = overlays().filter(({ r }) => r.x !== OFFSETS[2]);
    expect(stripes.map(({ r }) => r.x)).toEqual([OFFSETS[1], OFFSETS[3]]);
    for (const { i } of stripes) expect(i).toBeGreaterThan(lastRow);
  });
});

describe('edit-row bar', () => {
  it.each([false, true])('is the solid current-row colour (visual background %s)', (visualBg) => {
    renderFrame(2, undefined, visualBg);
    expect(rects.filter(isBar)).toHaveLength(1);
  });

  /** The bar's edge rects: [x, y relative to the bar, w, h, colour name], in the two test bevel colours. */
  const edges = () => {
    const barY = rects.find(isBar)!.y;
    const name = (c: number[]) => ({ '1,0,1': 'light', '0,1,1': 'dark' })[c.slice(0, 3).join(',')];
    return rects.filter(r => name(r.color)).map(r => [r.x, r.y - barY, r.w, r.h, name(r.color)]);
  };
  const rowBevel = { light: '#ff00ff', dark: '#00ffff' };

  it('has no edges in a flat look', () => {
    renderFrame(2);
    expect(edges()).toEqual([]);
  });
  it('is raised in a bevelled look', () => {
    renderFrame(2, { ...theme, rowBevel });
    expect(edges()).toEqual([
      [0, 0, 1, 24, 'light'], [WIDTH - 1, 0, 1, 24, 'dark'], [0, 0, WIDTH, 1, 'light'], [0, 23, WIDTH, 1, 'dark'],
    ]);
  });
  it('swaps the side edges when the light comes from the top right', () => {
    renderFrame(2, { ...theme, rowBevel: { ...rowBevel, topRight: true } });
    expect(edges().slice(0, 2)).toEqual([[0, 0, 1, 24, 'dark'], [WIDTH - 1, 0, 1, 24, 'light']]);
  });
});

describe('caret inside the edit bar', () => {
  /** Cursor-colour rects (theme.cursorBg) relative to the bar, for a bevelled bitmap-font look of the given font / row size. */
  const caretVsBar = (cellPx: number, rowHeight: number) => {
    const look: ThemeSnapshot = { ...theme, cursorBg: '#6a989c', rowBevel: { light: '#ff00ff', dark: '#00ffff' },
      font: { family: 'f', sizePx: 10, cellPx } };
    rects = [];
    renderFrame(2, look, false, rowHeight);
    const bar = rects.find(r => r.x === 0 && r.w === WIDTH && r.h === rowHeight && r.color.slice(0, 3).every(c => c === 0x22 / 255))!;
    const caret = rects.filter(r => r.color.join(',') === [0x6a / 255, 0x98 / 255, 0x9c / 255, 1].join(','));
    return { bar, caret };
  };
  // PT2.3 (8px font, row 15 units), PreTracker (Topaz) and klystrack (VGA): 16px fonts, row 10 units.
  it.each([[8, 15], [16, 10], [16, 24], [8, 24]])('font %ipx, row %i: caret lies inside the bar bevel with real height', (cellPx, rowHeight) => {
    const { bar, caret } = caretVsBar(cellPx, rowHeight);
    expect(bar).toBeDefined();
    expect(caret).toHaveLength(1);
    const [c] = caret;
    const edge = 10 / cellPx;
    expect(c.y).toBeCloseTo(bar.y + edge);
    expect(c.y + c.h).toBeCloseTo(bar.y + bar.h - edge);
    expect(c.h).toBeGreaterThan(rowHeight / 2);
  });
});

describe('caret text colour at a fractional fit scale', () => {
  // Live PreTracker / klystrack measure: fitScale 1.9398, dpr 2 -> row 19 / 1.9398 = 9.795 units, atlas cell
  // ceil(10 * 3.8796) / 3.8796 = 10.053 units. Each glyph top sits 0.129 above its row.
  it('tints the text on the edit bar, not the row below it', () => {
    const look: ThemeSnapshot = { ...theme, cursorBg: '#6a989c', cursorText: '#010203', font: { family: 'f', sizePx: 10, cellPx: 16, rowPx: 10.053 } };
    const out: { mid: number; color: number[] }[] = [];
    let glyphH = 0;
    const proto = TrackerGLRenderer.prototype as unknown as GlyphInternals;
    const realGlyph = proto.addGlyph;
    const realString = proto.addGlyphString;
    // The mocked atlas has no glyphs; give every character one so the colour pick runs, and record it.
    proto.addGlyph = (_x, y, _info, color) => { out.push({ mid: y + glyphH / 2, color: [...color] }); };
    proto.addGlyphString = function (str, x, y, atlas, ...rest) {
      glyphH = (atlas as { glyphLogicalHeight: number }).glyphLogicalHeight;
      return realString.call(this, str, x, y, { ...(atlas as object), lookup: { get: () => ({}) } }, ...rest);
    };
    // A note on the edit row (row 0 with a ghost look) and the row under it; empty cells draw nothing (blankEmpty).
    const rows = pattern.channels[2].rows;
    rows[0] = rows[1] = { ...emptyCell, note: 49 };
    try { renderFrame(2, look, false, 9.795); } finally {
      proto.addGlyph = realGlyph; proto.addGlyphString = realString; rows[0] = rows[1] = emptyCell;
    }
    const tinted = out.filter(g => g.color.slice(0, 3).map(c => Math.round(c * 255)).join(',') === '1,2,3');
    expect(tinted.length).toBeGreaterThan(0);
    const barTop = Math.floor(HEIGHT / 2) - 9.795 / 2;
    for (const g of tinted) {
      expect(g.mid).toBeGreaterThanOrEqual(barTop);
      expect(g.mid).toBeLessThan(barTop + 9.795);
    }
  });
});

describe('gutter divider', () => {
  it('draws the leftmost channel divider down to the bottom of the grid', () => {
    renderFrame(2);
    // Left edge of channel 0 (gutter / global lane border): full height, not cut off at the pattern's last row.
    expect(rects.some(r => r.x === OFFSETS[0] - 1 && r.w === 1 && r.y === 0 && r.h === HEIGHT)).toBe(true);
  });
});

type Glyphs = { str: string; x: number; y: number; color: number[] };
type GlyphInternals = {
  addGlyphString: (str: string, x: number, y: number, ...rest: unknown[]) => void;
  addGlyph: (x: number, y: number, info: unknown, color: number[]) => void;
};

/** Row-number strings (x = 4) drawn in one frame, with the colour each was drawn in. */
function lineNumbers(look: ThemeSnapshot): Glyphs[] {
  const out: Glyphs[] = [];
  const proto = TrackerGLRenderer.prototype as unknown as GlyphInternals;
  const real = proto.addGlyphString;
  proto.addGlyphString = function (str, x, y, ...rest) {
    if (x === 4) out.push({ str, x, y, color: [...(rest[1] as number[])] });
    return real.call(this, str, x, y, ...rest);
  };
  try { renderFrame(0, look); } finally { proto.addGlyphString = real; }
  return out;
}

describe('ghost pattern rows under a bitmap-font look', () => {
  // ProTracker 2.3: one blue text colour on black, drawn with a bitmap grid font.
  const pt23: ThemeSnapshot = { ...theme, lineNumber: '#3344ff', lineNumberHighlight: '#3344ff',
    font: { family: 'pt23', sizePx: 8, cellPx: 8 } };

  it('draws the previous pattern rows dimmed above the current pattern', () => {
    const nums = lineNumbers(pt23);
    const cursorY = Math.min(...nums.filter(g => g.str === '00').map(g => g.y));
    const ghost = nums.filter(g => g.y < cursorY);
    expect(ghost.length).toBeGreaterThan(0);
    expect(ghost.map(g => g.str)).toContain('3F'); // last row of the previous pattern
    for (const g of ghost) expect(g.color[3]).toBeCloseTo(0.35);
  });

  it('keeps the current pattern rows at full colour', () => {
    const nums = lineNumbers(pt23);
    const cursorY = Math.min(...nums.filter(g => g.str === '00').map(g => g.y));
    const current = nums.filter(g => g.y > cursorY);
    expect(current.length).toBeGreaterThan(0);
    for (const g of current) {
      expect(g.color[3]).toBe(1);
      expect(g.color.slice(0, 3).map(c => Math.round(c * 255))).toEqual([0x33, 0x44, 0xff]);
    }
  });
});
