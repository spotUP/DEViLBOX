/**
 * Automation lanes in both pattern grid renderers. A channel's lanes are stripes of bars at its
 * right edge, one 8 px stripe per lane, with the note text centred in the room left of them; a
 * collapsed channel draws none. The song lane is drawn behind its own column (laneCellRects
 * without stripes): fill plus edge for the chosen lane, a thin line for another.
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
import { LANE_OTHER_ALPHA, LANE_STRIPE_W, laneBarRect, laneCellRects } from '../laneRects';
import { buildLanesSnapshot } from '@/lib/automation/laneSnapshot';
import { laneColor } from '@/lib/automation/laneColors';
import { parseColor } from '../glyph-atlas';
import { HIDDEN_EFFECT_MARK_PX } from '@/lib/tracker/shownEffectColumns';
import type { AutomationCurve } from '@typedefs/automation';
import { songLaneKey, type TrackerRenderInput, type TrackerLanesSnapshot, type ChannelLanesSnapshot } from '../worker-types';

const WIDTH = 800;
const HEIGHT = 600;
const CH_W = 160;
const OFFSETS = [40, 200, 360, 520];
const ROWS = 64;
const CUTOFF = laneColor('tb303.cutoff');
const DECAY = laneColor('tb303.decay');

let n = 0;
const curve = (channelIndex: number, parameter: string, pairs: [number, number][]): AutomationCurve => ({
  id: `c${n++}`, patternId: 'p0', channelIndex, parameter, mode: 'curve', interpolation: 'linear', enabled: true,
  points: pairs.map(([row, value]) => ({ row, value })),
});
/** Channel 1: a cutoff sweep (the widest, so chosen), a decay sweep, a volume held away from rest,
 * a filter held off. Channel 2: a cutoff sweep. */
const CURVES = [
  curve(1, 'tb303.cutoff', [[0, 0.1], [63, 0.9]]),
  curve(1, 'tb303.decay', [[0, 0.4], [63, 0.6]]),
  curve(1, 'tb303.volume', [[0, 0.8], [63, 0.8]]),
  curve(1, 'mixer.filterPosition', [[0, 0.5], [63, 0.5]]),
  curve(2, 'tb303.cutoff', [[0, 0.9], [63, 0.2]]),
];
const lanesOf = (curves: AutomationCurve[], editing: Parameters<typeof buildLanesSnapshot>[3] = null) =>
  buildLanesSnapshot([{ id: 'p0', length: ROWS }], curves, new Map(), editing);

/** The same curves as the song lane's (channel -1), drawn behind a column CH_W wide. */
const songOf = (curves: AutomationCurve[]): ChannelLanesSnapshot =>
  buildLanesSnapshot([{ id: 'p0', length: ROWS }], curves.map((c) => ({ ...c, channelIndex: -1 })), new Map(), null, { songLaneWidth: CH_W })![songLaneKey('p0')][0]!;

function input(lanes: TrackerLanesSnapshot | null, collapsed: number[] = []): TrackerRenderInput {
  const cell = { note: 49, instrument: 1, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 };
  return {
    patterns: [{
      id: 'p0', length: ROWS,
      channels: OFFSETS.map((_, i) => ({ id: `c${i}`, effectCols: 2, collapsed: collapsed.includes(i), rows: Array.from({ length: ROWS }, () => cell) })),
    }],
    currentPatternIndex: 0, scrollX: 0,
    cursor: { rowIndex: 32, channelIndex: 0, columnType: 'note', digitIndex: 0 },
    selection: null,
    playback: { row: 0, smoothOffset: 0, patternIndex: 0, isPlaying: false },
    theme: {
      accent: '#ff0000', accentSecondary: '#00ff00', accentGlow: 'rgba(255,0,0,0.2)', rowCurrent: '#222222',
      bg: '#000000', rowNormal: '#101010', rowHighlight: '#181818', rowSecondaryHighlight: '#202020',
      border: '#333333', trackerBorder: '#333333', textNote: '#ffffff', textNoteActive: '#ffffff',
      textMuted: '#888888', textInstrument: '#ffffff', textVolume: '#ffffff', textEffect: '#ffffff',
      lineNumber: '#888888', lineNumberHighlight: '#ffffff', selection: 'rgba(0,0,255,0.3)', bookmark: '#f59e0b',
    },
    ui: {
      useHex: true, blankEmpty: false, showGhostPatterns: false,
      columnVisibility: { flag1: false, flag2: false, probability: false },
      trackerVisualBg: false, recordMode: false, rowHeight: 24,
      rowHighlightInterval: 4, rowSecondaryHighlightInterval: 16,
      showBeatLabels: false, noteDisplayOffset: 0, bookmarks: [],
    },
    layout: { offsets: OFFSETS, widths: OFFSETS.map(() => CH_W), totalWidth: 680 },
    dragOver: null,
    lanes,
  };
}

type Event = { kind: 'rect'; x: number; y: number; w: number; h: number; color: string; alpha: number }
  | { kind: 'text'; s: string; x: number; y: number; alpha: number } | { kind: 'flushRects' } | { kind: 'flushGlyphs' };
type Rect = Extract<Event, { kind: 'rect' }>;
const isLane = (e: Event): e is Rect => e.kind === 'rect' && (e.color === CUTOFF || e.color === DECAY);
const hex = (c: number[]) => `#${c.slice(0, 3).map((v) => Math.round(v * 255).toString(16).padStart(2, '0')).join('')}`;

function renderGL(opts: TrackerRenderInput): Event[] {
  const events: Event[] = [];
  const target: Record<string, unknown> = { canvas: { width: 0, height: 0 } };
  const gl = new Proxy(target, {
    get(t, prop: string) {
      if (prop in t) return t[prop];
      if (prop === 'getShaderParameter' || prop === 'getProgramParameter') return () => true;
      if (/^[A-Z0-9_]+$/.test(prop)) return 1;
      return () => ({});
    },
  });
  type Internals = Record<'addRect' | 'addGlyphString' | 'flushRects' | 'flushGlyphs', (...a: never[]) => unknown>;
  const proto = TrackerGLRenderer.prototype as unknown as Internals;
  const real = { ...proto, addRect: proto.addRect, addGlyphString: proto.addGlyphString, flushRects: proto.flushRects, flushGlyphs: proto.flushGlyphs };
  const wrap = <K extends keyof Internals>(k: K, note: (a: unknown[]) => Event) => {
    proto[k] = function (this: unknown, ...a: never[]) { events.push(note(a)); return real[k].apply(this, a); };
  };
  wrap('addRect', (a) => { const [x, y, w, h, c] = a as [number, number, number, number, number[]]; return { kind: 'rect', x, y, w, h, color: hex(c), alpha: c[3] }; });
  wrap('addGlyphString', (a) => ({ kind: 'text', s: a[0] as string, x: a[1] as number, y: a[2] as number, alpha: (a[4] as number[])[3] }));
  wrap('flushRects', () => ({ kind: 'flushRects' }));
  wrap('flushGlyphs', () => ({ kind: 'flushGlyphs' }));
  try {
    const r = new TrackerGLRenderer({ getContext: () => gl, width: 0, height: 0 } as unknown as OffscreenCanvas);
    r.resize(WIDTH, HEIGHT, 1);
    r.render(opts);
  } finally {
    Object.assign(proto, real);
  }
  return events;
}

/** The 2D renderer's own channel x of channel `ch` is `gutter + OFFSETS[ch]`; returned with the events. */
function render2D(opts: TrackerRenderInput): { events: Event[]; gutter: number } {
  const events: Event[] = [];
  const t: Record<string, unknown> = { canvas: { width: WIDTH, height: HEIGHT }, globalAlpha: 1, fillStyle: '' };
  const ctx = new Proxy(t, {
    get: (o, k) => (k in o ? o[k as string]
      : k === 'fillRect' ? (x: number, y: number, w: number, h: number) => { events.push({ kind: 'rect', x, y, w, h, color: String(o.fillStyle), alpha: Number(o.globalAlpha) }); }
      : k === 'fillText' ? (s: string, x: number, y: number) => { events.push({ kind: 'text', s, x, y, alpha: Number(o.globalAlpha) }); }
      : k === 'measureText' ? () => ({ width: 10 }) : () => undefined),
    set: (o, k, v) => { o[k as string] = v; return true; },
  });
  const r = new TrackerCanvas2DRenderer({ width: WIDTH, height: HEIGHT, getContext: () => ctx } as unknown as HTMLCanvasElement);
  r.render(opts);
  // The cursor channel (0) carries the accent tint over its full height: its x is the gutter.
  const tint = events.find((e): e is Rect => e.kind === 'rect' && e.color === '#ff0000' && e.h === HEIGHT);
  return { events, gutter: (tint?.x ?? OFFSETS[0]) - OFFSETS[0] };
}

const inChannel = (r: Rect, ch: number, gutter = 0) => r.x >= gutter + OFFSETS[ch] && r.x + r.w <= gutter + OFFSETS[ch] + CH_W;

describe('lane rectangles of one cell of the song lane', () => {
  const ch: ChannelLanesSnapshot = songOf(CURVES.filter((c) => c.channelIndex === 1));
  const cell = (lanes: ChannelLanesSnapshot, row: number) => {
    const out: { x: number; w: number; alpha: number; parameter: string }[] = [];
    laneCellRects(lanes, row, 100, 0, CH_W, 24, 1, (x, _y, w, _h, lane, alpha) => out.push({ x, w, alpha, parameter: lane.parameter }));
    return out;
  };

  const of = (row: number, parameter: string) => cell(ch, row).filter((r) => r.parameter === parameter);

  it('uses the column width as the value scale: a higher value is a longer bar', () => {
    expect(of(60, 'tb303.cutoff')[0].w).toBeGreaterThan(of(2, 'tb303.cutoff')[0].w + CH_W / 2);
    for (const r of [...cell(ch, 2), ...cell(ch, 60)]) {
      expect(r.x).toBeGreaterThanOrEqual(100);
      expect(r.x + r.w).toBeLessThanOrEqual(100 + CH_W);
    }
  });

  it('draws one bar per lane on a row, the bar of laneBarRect, the chosen lane last and the others paler', () => {
    const rects = cell(ch, 30);
    expect(rects.map((r) => r.parameter)).toEqual([...ch.others.map((l) => l.parameter), 'tb303.cutoff']);
    expect(ch.others.map((l) => l.parameter)).toContain('tb303.decay');
    const { bars, kinds } = ch.chosen!;
    const want = laneBarRect(bars![30], kinds![30], CH_W, 24);
    expect(of(30, 'tb303.cutoff')[0]).toMatchObject({ x: 100 + want.x, w: want.w, alpha: want.alpha });
    const other = ch.others.find((l) => l.parameter === 'tb303.decay')!;
    expect(of(30, 'tb303.decay')[0].alpha).toBeCloseTo(laneBarRect(other.bars![30], other.kinds![30], CH_W, 24).alpha * LANE_OTHER_ALPHA, 6);
  });

  it('shows only the edited lane while one is edited, and the lane under the pointer at full strength', () => {
    expect(cell({ ...ch, dimText: true }, 30).map((r) => r.parameter)).toEqual(['tb303.cutoff']);
    expect(of(30, 'tb303.decay').length).toBe(1);
    expect(cell({ ...ch, strong: 'tb303.decay' }, 30)[0].alpha).toBe(1);
  });
});

describe.each([
  ['WebGL', (o: TrackerRenderInput) => ({ events: renderGL(o), gutter: 0 })],
  ['Canvas2D', render2D],
] as const)('automation lanes in the %s renderer', (name, render) => {
  it('draws each lane as its own stripe of bars at the right edge of its channel, a lane held at rest too', () => {
    const { events, gutter } = render(input(lanesOf(CURVES)));
    const stripe = (ch: number, stripes: number, index: number) => gutter + OFFSETS[ch] + CH_W - (stripes - index) * LANE_STRIPE_W;
    const of = (parameter: string) => events.filter((e): e is Rect => e.kind === 'rect' && e.color === laneColor(parameter) && e.h < HEIGHT);
    const within = (r: Rect, left: number) => r.x >= left && r.x + r.w <= left + LANE_STRIPE_W;
    // Channel 1 holds four stripes in curve order, channel 2 one.
    const cutoff = of('tb303.cutoff');
    expect(cutoff.length).toBeGreaterThan(20);
    expect(cutoff.every((r) => within(r, stripe(1, 4, 0)) || within(r, stripe(2, 1, 0)))).toBe(true);
    for (const [index, parameter] of ['tb303.decay', 'tb303.volume', 'mixer.filterPosition'].entries()) {
      expect(of(parameter).length, parameter).toBeGreaterThan(5);
      expect(of(parameter).every((r) => within(r, stripe(1, 4, index + 1))), parameter).toBe(true);
    }
    // A higher value is a longer bar; a held lane is the same faint bar on every row.
    const held = of('tb303.volume');
    expect(new Set(held.map((r) => `${r.x} ${r.w}`)).size).toBe(1);
    expect(Math.max(...held.slice(1, -1).map((r) => r.alpha))).toBeLessThan(0.2);
    expect(Math.max(...cutoff.map((r) => r.w))).toBeLessThanOrEqual(LANE_STRIPE_W - 2);
  });

  it('centres the note text in the room left of the stripes, and keeps it out of them', () => {
    // Channels wide enough for every column plus the stripes, as the pattern view lays them out.
    const W = 240;
    const offsets = [40, 280, 520, 760];
    const opts = input(lanesOf(CURVES));
    opts.layout = { offsets, widths: offsets.map(() => W), totalWidth: 960 };
    const { events, gutter } = render(opts);
    const text = (ch: number) => (events.filter((e) => e.kind === 'text' && e.x >= gutter + offsets[ch] && e.x < gutter + offsets[ch] + W) as Extract<Event, { kind: 'text' }>[]);
    const first = (ch: number) => Math.min(...text(ch).map((t) => t.x)) - gutter - offsets[ch];
    // Channel 0 has no lane; channel 1 reserves 32 px and channel 2 reserves 8 px: half of that moves the text left.
    expect(first(1)).toBeCloseTo(first(0) - 2 * LANE_STRIPE_W, 0);
    expect(first(2)).toBeCloseTo(first(0) - LANE_STRIPE_W / 2, 0);
    expect(Math.max(...text(1).map((t) => t.x))).toBeLessThan(gutter + offsets[1] + W - 4 * LANE_STRIPE_W);
  });

  it('draws a pattern border across its own lane only, on the row the shared ruler numbers', () => {
    const opts = input(null);
    opts.patterns[0].rowNumbers = Array.from({ length: ROWS }, (_, row) => 1000 + row);
    opts.patterns[0].channels[1].patternEdges = [24, 36];
    opts.patterns[0].channels[2].patternEdges = [30];
    const { events, gutter } = render(opts);
    const numberAt = (label: string) => events.find((e) => e.kind === 'text' && e.s === label) as Extract<Event, { kind: 'text' }>;
    const labelDrop = name === 'WebGL' ? 0 : 24 - 6; // where each renderer puts the number inside its row
    const borders = events.filter((e): e is Rect => e.kind === 'rect' && e.h === 1 && e.w === CH_W && e.color === '#ffffff');
    expect(borders.map((r) => [r.x - gutter, r.y])).toEqual([
      [OFFSETS[1], numberAt('400').y - labelDrop], [OFFSETS[1], numberAt('40C').y - labelDrop], [OFFSETS[2], numberAt('406').y - labelDrop],
    ]);
  });

  it('draws every lane rectangle before the text over it', () => {
    const { events, gutter } = render(input(lanesOf(CURVES)));
    if (name === 'WebGL') {
      // Rectangles and glyphs are batched: after the last lane rectangle the rectangles are flushed, then the glyphs.
      const last = events.reduce((at, e, i) => (isLane(e) ? i : at), -1);
      const tail = events.slice(last + 1).filter((e) => e.kind === 'flushRects' || e.kind === 'flushGlyphs').map((e) => e.kind);
      expect(tail).toEqual(['flushRects', 'flushGlyphs']);
      expect(events.slice(0, last).some((e) => e.kind === 'flushGlyphs')).toBe(false);
    } else {
      // Drawn in order: no text of a row of the channel may come before that row's lane rectangles.
      const lanes = events.map((e, i) => ({ e, i })).filter((x): x is { e: Rect; i: number } => isLane(x.e) && inChannel(x.e, 1, gutter));
      for (const { e, i } of lanes) {
        const earlierText = events.slice(0, i).some((t) => t.kind === 'text'
          && t.x >= gutter + OFFSETS[1] && t.x < gutter + OFFSETS[1] + CH_W && t.y > e.y && t.y < e.y + e.h);
        expect(earlierText).toBe(false);
      }
    }
  });

  it('draws no lane on a collapsed channel', () => {
    const { events, gutter } = render(input(lanesOf(CURVES), [1]));
    const lanes = events.filter(isLane);
    expect(lanes.length).toBeGreaterThan(0);
    expect(lanes.every((r) => inChannel(r, 2, gutter))).toBe(true);
  });

  it('keeps the channel colour and accent on a channel with stripes', () => {
    const tints = (lanes: TrackerLanesSnapshot | null, cursorChannel: number) => {
      const opts = input(lanes);
      opts.patterns[0].channels.forEach((c) => { c.color = '#12ab34'; });
      opts.cursor.channelIndex = cursorChannel;
      const full = render(opts).events.filter((e): e is Rect => e.kind === 'rect' && e.h === HEIGHT && e.w > 4); // not the 2 px edge stripe
      return { colour: full.filter((r) => r.color === '#12ab34').length, accent: full.filter((r) => r.color === '#ff0000').length };
    };
    expect(tints(null, 1)).toEqual({ colour: 4, accent: 1 });
    expect(tints(lanesOf(CURVES), 1)).toEqual({ colour: 4, accent: 1 });
  });

  it('never dims the note text: the open lane lies beside the notes', () => {
    const { events, gutter } = render(input(lanesOf(CURVES, { channelIndex: 1, parameter: 'tb303.cutoff' })));
    const text = (ch: number) => events.filter((e) => e.kind === 'text' && e.x >= gutter + OFFSETS[ch] && e.x < gutter + OFFSETS[ch] + CH_W) as Extract<Event, { kind: 'text' }>[];
    expect(text(1).length).toBeGreaterThan(0);
    expect(Math.max(...text(1).map((t) => t.alpha))).toBe(1);
    expect(events.filter(isLane).some((r) => r.color === DECAY)).toBe(true);
  });
});

it('carries the lane colour to WebGL as the same colour the 2D renderer fills with', () => {
  const lane = lanesOf(CURVES)!.p0[1]!.stripes![0]!;
  expect(lane.rgb).toEqual(parseColor(lane.color).slice(0, 3));
});

describe('effect columns folded outside the open channel (shownEffectColumns.ts)', () => {
  /** Four channels of 8 effect columns; every channel holds a command in the first column and, on row 30, in `hiddenKey`. */
  const folded = (hiddenKey: 'effTyp2' | 'effTyp8', effectCols: number[] | undefined): TrackerRenderInput => {
    const opts = input(null);
    const base = { note: 49, instrument: 1, volume: 0, effTyp: 1, eff: 1, effTyp2: 0, eff2: 0 };
    opts.patterns[0].channels.forEach((c) => { c.effectCols = 8; c.rows = Array.from({ length: ROWS }, (_, r) => (r === 30 ? { ...base, [hiddenKey]: 4 } : base)); });
    opts.layout.effectCols = effectCols;
    return opts;
  };
  const marks = (events: Event[]) => events.filter((e): e is Rect => e.kind === 'rect' && e.w === HIDDEN_EFFECT_MARK_PX && e.h === HIDDEN_EFFECT_MARK_PX);

  it.each(['effTyp2', 'effTyp8'] as const)('WebGL marks the row of a closed channel whose hidden %s holds a command', (key) => {
    const found = marks(renderGL(folded(key, [1, 8, 1, 1])));
    expect(found).toHaveLength(3); // channel 1 is open and draws the command itself
    for (const [i, ch] of [0, 2, 3].entries()) expect(inChannel(found[i], ch)).toBe(true);
    expect(marks(renderGL(folded(key, undefined)))).toHaveLength(0);
  });

  it('WebGL draws all eight columns of the open channel and one of the others', () => {
    const texts = (cols: number[]) => renderGL(folded('effTyp8', cols)).filter((e) => e.kind === 'text').length;
    expect(texts([8, 1, 1, 1])).toBeGreaterThan(texts([1, 1, 1, 1]));
    expect(texts([8, 1, 1, 1])).toBe(texts([1, 1, 1, 8]));
  });

  it('the 2D renderer marks the row too', () => {
    const { events, gutter } = render2D(folded('effTyp2', [1, 8, 1, 1]));
    const found = marks(events);
    expect(found).toHaveLength(3); // channel 1 is open and draws the command itself, as in WebGL
    for (const [i, ch] of [0, 2, 3].entries()) expect(inChannel(found[i], ch, gutter)).toBe(true);
    expect(marks(render2D(folded('effTyp2', undefined)).events)).toHaveLength(0);
  });
});
