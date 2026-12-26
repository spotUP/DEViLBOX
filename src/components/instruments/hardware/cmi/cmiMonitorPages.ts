/**
 * cmiMonitorPages.ts: the pages of the Fairlight CMI monitor, as one pure draw function.
 *
 * The real monitor shows a 512 x 256 one-bit picture, stretched to a 4:3 tube (so its letters are tall). Every page is
 * drawn dot by dot on that grid (no smooth lines or letters), and the same pass returns the light pen targets: words in reverse video run a command (the very
 * text that can also be typed), and fields take a drag. paintCmiPicture puts the dots on the tube, one scan line per row of dots.
 *
 * Field positions follow written descriptions of the pages, not the Fairlight manual: they are not proven to match.
 */
import { CMI_SEGMENT_BYTES, cmiHarmonicProfiles, cmiSegment, cmiSegmentCount } from '@engine/cmi/cmiWaveMemory';

export const CMI_GRID_WIDTH = 512;
export const CMI_GRID_HEIGHT = 256;
/** Fallback colours; the panel passes the ones of CMIPanel.css. */
export const CMI_PHOSPHOR = '#5dff8a';
export const CMI_TUBE = '#03110a';
const CELL = 8;
const COLUMNS = CMI_GRID_WIDTH / CELL;

/** The pages the engine can serve. Pages it cannot serve are not drawn. */
export const CMI_PAGES = [
  { id: '1', title: 'INDEX', label: 'Index' },
  { id: '2', title: 'DISK CONTROL', label: 'Disk Control' },
  { id: '4', title: 'HARMONIC ENVELOPES', label: 'Harmonic Envelopes' },
  { id: '5', title: 'WAVEFORM GENERATION', label: 'Waveform Generation' },
  { id: '6', title: 'WAVEFORM DRAWING', label: 'Waveform Drawing' },
  { id: '7', title: 'CONTROL PARAMETERS', label: 'Control Parameters' },
  { id: 'D', title: 'WAVEFORM DISPLAY', label: 'Waveform Display' },
] as const;
export type CmiPage = (typeof CMI_PAGES)[number]['id'];
/** The pages with a waveform: while the instrument sounds they show its output. The other pages stay still. */
export const cmiPageShowsOutput = (page: CmiPage): boolean => page === '5' || page === '6' || page === 'D';

export interface CmiParamRow { key: string; title: string; value: number; max: number; readout: string }
export type CmiDrag = 'harmonics' | 'wave' | 'segment' | `param:${string}`;
/** A place the light pen acts on, in grid units. `command` runs on press; `drag` follows the pen while it is down. */
export interface CmiPenTarget { x: number; y: number; w: number; h: number; command?: string; drag?: CmiDrag }

export interface CmiMonitorState {
  page: CmiPage;
  waveNames: readonly string[];
  wave: number;
  /** The wave memory that sounds, -1 to 1. */
  memory: Float32Array;
  harmonics: readonly number[];
  params: readonly CmiParamRow[];
  modes: readonly string[];
  mode: number;
  envelope: readonly { x: number; y: number }[];
  /** Page 6: the segment on the pen field, from 1. */
  segment: number;
  /** Page 6: where the pen last drew. */
  pen: { point: number; level: number } | null;
  display: { format: 'A' | 'B'; from: number; to: number; step: number };
  library: { category: string; sample: string };
  sampleName: string;
  /** The command typed so far, and the answer to the last one. */
  entry: string;
  message: string;
}

/** The pen position on the grid. The picture is flat behind the glass, so the canvas rectangle is the whole mapping. */
export function cmiPenPoint(rect: { left: number; top: number; width: number; height: number }, clientX: number, clientY: number): { x: number; y: number } {
  return {
    x: ((clientX - rect.left) / (rect.width || 1)) * CMI_GRID_WIDTH,
    y: ((clientY - rect.top) / (rect.height || 1)) * CMI_GRID_HEIGHT,
  };
}

/** The target under the pen: the one it is in, else the nearest within `slack` grid units (a finger is not a pen). */
export function cmiTargetAt(targets: readonly CmiPenTarget[], x: number, y: number, slack = 3): CmiPenTarget | null {
  const within = (t: CmiPenTarget, by: number): boolean => x >= t.x - by && x < t.x + t.w + by && y >= t.y - by && y < t.y + t.h + by;
  return targets.find((t) => within(t, 0)) ?? targets.find((t) => within(t, slack)) ?? null;
}

/** Where in a target the pen is, 0 to 1 on both axes (a drag may leave the target). */
export function cmiPenInTarget(target: CmiPenTarget, x: number, y: number): { fx: number; fy: number } {
  const unit = (v: number): number => Math.max(0, Math.min(1, v));
  return { fx: unit((x - target.x) / target.w), fy: unit((y - target.y) / target.h) };
}

const digits = (value: number, width = 3): string => String(Math.round(value)).padStart(width, '0');

/** Draws the page of `state` on a canvas of `width` x `height` device pixels and returns its pen targets. */
/**
 * A 5 x 7 dot letter set, one row of dots per number. Our own drawing: it is not a copy of the character generator
 * of the machine. Each letter stands in an 8 x 8 cell of the picture.
 */
const GLYPHS: Record<string, readonly number[]> = {
  A: [0x0e, 0x11, 0x11, 0x1f, 0x11, 0x11, 0x11], B: [0x1e, 0x11, 0x11, 0x1e, 0x11, 0x11, 0x1e], C: [0x0e, 0x11, 0x10, 0x10, 0x10, 0x11, 0x0e],
  D: [0x1e, 0x11, 0x11, 0x11, 0x11, 0x11, 0x1e], E: [0x1f, 0x10, 0x10, 0x1e, 0x10, 0x10, 0x1f], F: [0x1f, 0x10, 0x10, 0x1e, 0x10, 0x10, 0x10],
  G: [0x0e, 0x11, 0x10, 0x17, 0x11, 0x11, 0x0f], H: [0x11, 0x11, 0x11, 0x1f, 0x11, 0x11, 0x11], I: [0x0e, 0x04, 0x04, 0x04, 0x04, 0x04, 0x0e],
  J: [0x07, 0x02, 0x02, 0x02, 0x02, 0x12, 0x0c], K: [0x11, 0x12, 0x14, 0x18, 0x14, 0x12, 0x11], L: [0x10, 0x10, 0x10, 0x10, 0x10, 0x10, 0x1f],
  M: [0x11, 0x1b, 0x15, 0x15, 0x11, 0x11, 0x11], N: [0x11, 0x11, 0x19, 0x15, 0x13, 0x11, 0x11], O: [0x0e, 0x11, 0x11, 0x11, 0x11, 0x11, 0x0e],
  P: [0x1e, 0x11, 0x11, 0x1e, 0x10, 0x10, 0x10], Q: [0x0e, 0x11, 0x11, 0x11, 0x15, 0x12, 0x0d], R: [0x1e, 0x11, 0x11, 0x1e, 0x14, 0x12, 0x11],
  S: [0x0f, 0x10, 0x10, 0x0e, 0x01, 0x01, 0x1e], T: [0x1f, 0x04, 0x04, 0x04, 0x04, 0x04, 0x04], U: [0x11, 0x11, 0x11, 0x11, 0x11, 0x11, 0x0e],
  V: [0x11, 0x11, 0x11, 0x11, 0x11, 0x0a, 0x04], W: [0x11, 0x11, 0x11, 0x15, 0x15, 0x15, 0x0a], X: [0x11, 0x11, 0x0a, 0x04, 0x0a, 0x11, 0x11],
  Y: [0x11, 0x11, 0x11, 0x0a, 0x04, 0x04, 0x04], Z: [0x1f, 0x01, 0x02, 0x04, 0x08, 0x10, 0x1f],
  0: [0x0e, 0x11, 0x13, 0x15, 0x19, 0x11, 0x0e], 1: [0x04, 0x0c, 0x04, 0x04, 0x04, 0x04, 0x0e], 2: [0x0e, 0x11, 0x01, 0x02, 0x04, 0x08, 0x1f],
  3: [0x1f, 0x02, 0x04, 0x02, 0x01, 0x11, 0x0e], 4: [0x02, 0x06, 0x0a, 0x12, 0x1f, 0x02, 0x02], 5: [0x1f, 0x10, 0x1e, 0x01, 0x01, 0x11, 0x0e],
  6: [0x06, 0x08, 0x10, 0x1e, 0x11, 0x11, 0x0e], 7: [0x1f, 0x01, 0x02, 0x04, 0x08, 0x08, 0x08], 8: [0x0e, 0x11, 0x11, 0x0e, 0x11, 0x11, 0x0e],
  9: [0x0e, 0x11, 0x11, 0x0f, 0x01, 0x02, 0x0c],
  '.': [0, 0, 0, 0, 0, 0x0c, 0x0c], ',': [0, 0, 0, 0, 0x0c, 0x04, 0x08], ':': [0, 0x0c, 0x0c, 0, 0x0c, 0x0c, 0], '-': [0, 0, 0, 0x1f, 0, 0, 0],
  '/': [0, 0x01, 0x02, 0x04, 0x08, 0x10, 0], '+': [0, 0x04, 0x04, 0x1f, 0x04, 0x04, 0], '%': [0x18, 0x19, 0x02, 0x04, 0x08, 0x13, 0x03],
  '(': [0x02, 0x04, 0x08, 0x08, 0x08, 0x04, 0x02], ')': [0x08, 0x04, 0x02, 0x02, 0x02, 0x04, 0x08], '<': [0x02, 0x04, 0x08, 0x10, 0x08, 0x04, 0x02],
  '>': [0x08, 0x04, 0x02, 0x01, 0x02, 0x04, 0x08], '=': [0, 0, 0x1f, 0, 0x1f, 0, 0], '#': [0x0a, 0x0a, 0x1f, 0x0a, 0x1f, 0x0a, 0x0a],
  '*': [0, 0x04, 0x15, 0x0e, 0x15, 0x04, 0], "'": [0x0c, 0x04, 0x08, 0, 0, 0, 0], '!': [0x04, 0x04, 0x04, 0x04, 0x04, 0, 0x04],
  '?': [0x0e, 0x11, 0x01, 0x02, 0x04, 0, 0x04], _: [0, 0, 0, 0, 0, 0, 0x1f],
};
const UNKNOWN_GLYPH: readonly number[] = [0x1f, 0x11, 0x11, 0x11, 0x11, 0x11, 0x1f];

/**
 * One page as the one-bit picture of the machine (512 x 256, one byte per dot) with its light pen targets.
 * `live`: the sounding output (a triggered window, -1 to 1), drawn in a box marked OUTPUT on the pages with a waveform.
 * The engine reports no play position, so nothing is marked in the stored wave itself.
 */
export function cmiPagePicture(state: CmiMonitorState, withDots = true, live: ArrayLike<number> | null = null): { bits: Uint8Array; targets: CmiPenTarget[] } {
  const targets: CmiPenTarget[] = [];
  const bits = new Uint8Array(CMI_GRID_WIDTH * CMI_GRID_HEIGHT);
  const dot = (x: number, y: number, lit: 0 | 1 = 1): void => {
    if (x >= 0 && x < CMI_GRID_WIDTH && y >= 0 && y < CMI_GRID_HEIGHT) bits[y * CMI_GRID_WIDTH + x] = lit;
  };

  const block = (x: number, y: number, w: number, h: number): void => {
    if (!withDots) return;
    const x0 = Math.round(x), y0 = Math.round(y);
    const x1 = Math.max(x0 + (w > 0 ? 1 : 0), Math.round(x + w)), y1 = Math.max(y0 + (h > 0 ? 1 : 0), Math.round(y + h));
    for (let py = y0; py < y1; py++) for (let px = x0; px < x1; px++) dot(px, py);
  };
  const text = (col: number, row: number, value: string, reverse = false): void => {
    if (!withDots) return;
    // reverse video: the cells are lit and the dots of the letters are dark
    // one row of dots more on top: the letters fill rows 0 to 6 of their cell and need a lit edge above them too
    if (reverse) block(col * CELL - 1, row * CELL - 1, value.length * CELL + 1, CELL + 1);
    for (let i = 0; i < value.length; i++) {
      const letter = value[i].toUpperCase();
      if (letter === ' ') continue;
      const glyph = GLYPHS[letter] ?? UNKNOWN_GLYPH;
      for (let gy = 0; gy < 7; gy++) {
        for (let gx = 0; gx < 5; gx++) if (glyph[gy] & (0x10 >> gx)) dot((col + i) * CELL + 1 + gx, row * CELL + gy, reverse ? 0 : 1);
      }
    }
  };
  const right = (row: number, value: string): void => text(COLUMNS - 1 - value.length, row, value);
  const line = (points: readonly (readonly [number, number])[], close = false): void => {
    if (!withDots || points.length < 2) return;
    const path = close ? [...points, points[0]] : points;
    for (let i = 1; i < path.length; i++) {
      let x = Math.round(path[i - 1][0]), y = Math.round(path[i - 1][1]);
      const x1 = Math.round(path[i][0]), y1 = Math.round(path[i][1]);
      const dx = Math.abs(x1 - x), dy = -Math.abs(y1 - y), stepX = x < x1 ? 1 : -1, stepY = y < y1 ? 1 : -1;
      let error = dx + dy;
      for (;;) {
        dot(x, y);
        if (x === x1 && y === y1) break;
        const twice = 2 * error;
        if (twice >= dy) { error += dy; x += stepX; }
        if (twice <= dx) { error += dx; y += stepY; }
      }
    }
  };
  const frame = (x: number, y: number, w: number, h: number): void => line([[x, y], [x + w, y], [x + w, y + h], [x, y + h]], true);
  /** A word in reverse video that runs `command`; the active one of a set gets a frame. */
  const key = (col: number, row: number, label: string, command: string, active = false): void => {
    text(col, row, label, true);
    targets.push({ x: col * CELL, y: row * CELL, w: label.length * CELL, h: CELL, command });
    if (active) frame(col * CELL - 3, row * CELL - 2, label.length * CELL + 5, CELL + 4);
  };
  /** A waveform in a box; long data is drawn as the lowest and highest value of every column. */
  const wave = (data: ArrayLike<number>, x: number, y: number, w: number, h: number): void => {
    const columns = Math.max(2, Math.min(data.length, Math.floor(w)));
    const points: [number, number][] = [];
    for (let c = 0; c < columns; c++) {
      const from = Math.floor((c * data.length) / columns), to = Math.max(from + 1, Math.floor(((c + 1) * data.length) / columns));
      let low = 1, high = -1;
      for (let i = from; i < to && i < data.length; i++) { low = Math.min(low, data[i]); high = Math.max(high, data[i]); }
      low = Math.max(-1, low); high = Math.min(1, high);
      const px = x + (c / (columns - 1)) * w;
      points.push([px, y + h / 2 - (high * h) / 2]);
      if (to - from > 1) points.push([px, y + h / 2 - (low * h) / 2]);
    }
    line(points);
  };
  /** The sounding output in a framed box of its own, named at `col`, `row`. What stood in the box is wiped. */
  const scope = (col: number, row: number, x: number, y: number, w: number, h: number): void => {
    if (!live || !withDots) return;
    for (let py = y; py <= y + h; py++) for (let px = x; px <= x + w; px++) dot(px, py, 0);
    text(col, row, 'OUTPUT');
    frame(x, y, w, h);
    wave(live, x + 1, y + 2, w - 2, h - 4);
  };
  /** A value bar that follows the pen. */
  const bar = (x: number, y: number, w: number, h: number, part: number, drag: CmiDrag): void => {
    frame(x, y, w, h);
    block(x, y, w * Math.max(0, Math.min(1, part)), h);
    targets.push({ x, y, w, h, drag });
  };

  const page = CMI_PAGES.find((p) => p.id === state.page) ?? CMI_PAGES[0];
  const waveName = (state.waveNames[state.wave] ?? '').toUpperCase();
  const segments = cmiSegmentCount(state.memory);
  text(1, 0, `PAGE ${page.id}`, true);
  text(9, 0, page.title);
  right(0, `WAVE ${digits(state.wave, 2)} ${waveName.slice(0, 20)}`);
  line([[0, 11], [CMI_GRID_WIDTH, 11]]);

  if (page.id === '1') {
    CMI_PAGES.forEach((p, i) => {
      key(6, 4 + i * 2, ` ${p.id} `, `P${p.id}`);
      text(11, 4 + i * 2, p.title);
    });
    text(6, 21, 'POINT THE LIGHT PEN AT A WORD IN REVERSE VIDEO,');
    text(6, 23, 'OR TYPE A COMMAND WITH THE POINTER ON THE MONITOR.');
    text(6, 26, 'P5 = PAGE 5   WAVE 12   NEXT   PREVIOUS   MODE 1');
  } else if (page.id === '2') {
    const rows = Math.max(1, Math.ceil(state.waveNames.length / 3));
    state.waveNames.forEach((name, i) => {
      const col = 1 + Math.floor(i / rows) * 21, row = 2 + (i % rows);
      const label = `${digits(i, 2)} ${name.toUpperCase().slice(0, 17)}`;
      text(col, row, label, i === state.wave);
      targets.push({ x: col * CELL, y: row * CELL, w: 20 * CELL, h: CELL, command: `WAVE ${i}` });
    });
    key(1, 27, 'CATEGORY', 'CATEGORY');
    text(10, 27, state.library.category.toUpperCase().slice(0, 11));
    key(22, 27, 'PREVIOUS', 'LIBRARY PREVIOUS');
    key(31, 27, 'NEXT', 'LIBRARY NEXT');
    text(36, 27, state.library.sample.toUpperCase().slice(0, 18));
    key(55, 27, 'PREVIEW', 'PREVIEW');
    key(1, 29, 'LOAD', 'LOAD');
    text(6, 29, `SAMPLE FILE ${state.sampleName.toUpperCase().slice(0, 40)}`);
  } else if (page.id === '4') {
    const step = Math.max(1, Math.ceil(segments / 64));
    const profiles = cmiHarmonicProfiles(state.memory, 8, step);
    text(1, 2, `LEVEL OF HARMONICS 1 TO 8 OVER ${digits(segments)} SEGMENTS  (DISPLAY ONLY)`);
    for (let h = 0; h < 8; h++) {
      const base = 44 + h * 24;
      text(1, (base - 8) / CELL, `H${h + 1}`);
      line([[32, base], [496, base]]);
      const points = profiles.map((levels, s): [number, number] => [32 + (profiles.length > 1 ? s / (profiles.length - 1) : 0) * 464, base - (levels[h] ?? 0) * 20]);
      if (points.length === 1) points.push([496, points[0][1]]);
      line(points);
    }
  } else if (page.id === '5') {
    const count = state.harmonics.length || 1, pitch = 480 / count;
    frame(16, 24, 480, 144);
    state.harmonics.forEach((level, h) => block(16 + h * pitch + 2, 168 - level * 144, pitch - 4, Math.max(0.5, level * 144)));
    targets.push({ x: 16, y: 24, w: 480, h: 144, drag: 'harmonics' });
    [1, 8, 16, 24, 32].filter((n) => n <= count).forEach((n) => text(Math.round((16 + (n - 0.5) * pitch) / CELL - String(n).length / 2), 22, String(n)));
    text(2, 23, 'HARMONIC');
    wave(cmiSegment(state.memory, 1), 16, 196, 480, 40);
    line([[16, 216], [496, 216]]);
    // the cycle the bars make gives its place to what they sound like
    scope(57, 23, 16, 194, 480, 44);
  } else if (page.id === '6') {
    const segment = Math.max(1, state.segment);
    frame(16, 24, 480, 144);
    for (let x = 16; x < 496; x += 8) line([[x, 96], [x + 3, 96]]);
    wave(cmiSegment(state.memory, segment), 16, 24, 480, 144);
    targets.push({ x: 16, y: 24, w: 480, h: 144, drag: 'wave' });
    text(2, 22, `SEGMENT ${digits(segment)} OF ${digits(segments)}`);
    bar(184, 177, 312, 6, segments > 1 ? (segment - 1) / (segments - 1) : 0, 'segment');
    text(2, 24, state.pen ? `POINT ${digits(state.pen.point)} LEVEL ${state.pen.level < 0 ? '-' : '+'}${digits(Math.abs(state.pen.level))}` : 'POINT --- LEVEL ----');
    text(26, 24, 'DRAW WITH THE PEN ON THE FIELD');
    key(2, 26, 'TRIANGLE', 'TRIANGLE'); key(12, 26, 'SAWTOOTH', 'SAWTOOTH'); key(22, 26, 'SQUARE', 'SQUARE');
    key(30, 26, 'NOISE', 'NOISE'); key(37, 26, 'ZERO', 'ZERO');
    key(2, 28, 'INVERT', 'INVERT'); key(10, 28, 'REVERSE', 'REVERSE'); key(19, 28, 'GAIN 80', 'GAIN 80');
    key(28, 28, 'GAIN 125', 'GAIN 125'); key(38, 28, 'MERGE', 'MERGE');
    // beside the keys: the pen field keeps the stored wave alone
    scope(44, 26, 408, 202, 88, 36);
  } else if (page.id === '7') {
    state.params.forEach((param, i) => {
      const row = 2 + i * 2;
      text(2, row, param.title);
      text(21, row, param.readout.toUpperCase().padStart(8));
      bar(248, row * CELL + 1, 248, 6, param.max > 0 ? param.value / param.max : 0, `param:${param.key}`);
    });
    text(2, 19, 'ENVELOPE MODE');
    let col = 21;
    state.modes.forEach((name, i) => { key(col, 19, name.toUpperCase(), `MODE ${i}`, i === state.mode); col += name.length + 2; });
    text(2, 21, 'WAVE');
    key(21, 21, 'PREVIOUS', 'PREVIOUS'); key(31, 21, 'NEXT', 'NEXT');
    text(37, 21, `${digits(state.wave, 2)} ${waveName.slice(0, 22)}`);
    const longest = state.envelope.reduce((m, p) => Math.max(m, p.x), 0) || 1, highest = state.envelope.reduce((m, p) => Math.max(m, p.y), 0) || 1;
    line([[16, 236], [496, 236]]);
    line(state.envelope.map((p): [number, number] => [16 + (p.x / longest) * 480, 236 - (p.y / highest) * 46]));
  } else {
    const { format, from, to, step } = state.display;
    const first = Math.max(1, Math.min(from, to)), last = Math.min(segments, Math.max(from, to));
    if (format === 'A') {
      const shown: number[] = [];
      for (let s = first; s <= last && shown.length < 48; s += Math.max(1, step)) shown.push(s);
      const rise = shown.length > 1 ? Math.min(8, 140 / (shown.length - 1)) : 0;
      shown.forEach((s, i) => wave(cmiSegment(state.memory, s), 16 + i * rise * 1.2, 164 - i * rise, 300, 36));
      scope(48, 19, 384, 162, 112, 38);
    } else {
      wave(state.memory.subarray((first - 1) * CMI_SEGMENT_BYTES, last * CMI_SEGMENT_BYTES), 16, 24, 480, 176);
      line([[16, 112], [496, 112]]);
      scope(41, 26, 384, 202, 112, 20);
    }
    text(2, 26, 'FORMAT'); key(9, 26, ' A ', 'FORMAT A', format === 'A'); key(14, 26, ' B ', 'FORMAT B', format === 'B');
    text(22, 26, `STEP ${digits(step)}`); key(31, 26, ' - ', `STEP ${step - 1}`); key(35, 26, ' + ', `STEP ${step + 1}`);
    text(2, 28, `FROM ${digits(from)}`); key(11, 28, ' - ', `FROM ${from - 1}`); key(15, 28, ' + ', `FROM ${from + 1}`);
    text(22, 28, `TO   ${digits(to)}`); key(31, 28, ' - ', `TO ${to - 1}`); key(35, 28, ' + ', `TO ${to + 1}`);
    text(41, 28, `OF ${digits(segments)} SEGMENTS`);
  }

  text(1, 30, `>${state.entry}_`);
  if (state.message) right(30, state.message.toUpperCase().slice(0, 40));
  CMI_PAGES.forEach((p, i) => key(1 + i * 4, 31, `P${p.id}`, `P${p.id}`));
  return { bits, targets };
}

/** Phosphor afterglow: a dot that went dark fades over a few frames. Returns true while something still fades. */
export function cmiFade(levels: Float32Array, bits: Uint8Array, still = false): boolean {
  let fading = false;
  for (let i = 0; i < bits.length; i++) {
    if (bits[i]) { levels[i] = 1; continue; }
    if (!levels[i]) continue;
    const level = still ? 0 : levels[i] * 0.7;
    levels[i] = level < 0.06 ? 0 : level;
    if (levels[i]) fading = true;
  }
  return fading;
}

/**
 * The scan lines, from the same scale as the picture: one line per row of dots, bright on the centre of the row and
 * dark between two rows. For every row of device pixels this gives the rows of dots it shows and how bright: the
 * line profile is summed over the area of the device pixel, so every line is equally bright at any height and there
 * is no moire. Under about 2 device pixels per row the lines fade out.
 */
export function cmiScanLines(deviceHeight: number): { row: number; weight: number }[][] {
  const pitch = deviceHeight / CMI_GRID_HEIGHT;
  const depth = 0.8 * Math.min(1, Math.max(0, pitch - 1.5));
  // integral of the profile 1 - depth * (1 + cos(2 pi t)) / 2 over one row, t = 0 at the top edge of the row
  const area = (t: number): number => t - depth * (t / 2 + Math.sin(2 * Math.PI * t) / (4 * Math.PI));
  const lines: { row: number; weight: number }[][] = [];
  for (let y = 0; y < deviceHeight; y++) {
    const top = y / pitch, bottom = (y + 1) / pitch;
    const line: { row: number; weight: number }[] = [];
    for (let row = Math.floor(top); row < bottom && row < CMI_GRID_HEIGHT; row++) {
      const weight = (area(Math.min(bottom, row + 1) - row) - area(Math.max(top, row) - row)) * pitch;
      if (weight > 0) line.push({ row, weight });
    }
    lines.push(line);
  }
  return lines;
}

/**
 * The size of the picture on the tube, in panel units. Preferred: a whole number of device pixels per row of dots,
 * when that fits the glass (between 384 and 448 units high); otherwise the usual size, drawn area-averaged.
 */
export function cmiScreenSize(devicePerUnit: number): { width: number; height: number; pixelWidth: number; pixelHeight: number } {
  const usual = 430;
  const perRow = [Math.floor, Math.ceil].map((round) => round((usual * devicePerUnit) / CMI_GRID_HEIGHT))
    .filter((n) => n >= 2 && (n * CMI_GRID_HEIGHT) / devicePerUnit >= 384 && (n * CMI_GRID_HEIGHT) / devicePerUnit <= 448)
    .sort((a, b) => Math.abs(a * CMI_GRID_HEIGHT - usual * devicePerUnit) - Math.abs(b * CMI_GRID_HEIGHT - usual * devicePerUnit))[0];
  const pixelHeight = perRow ? perRow * CMI_GRID_HEIGHT : Math.max(1, Math.round(usual * devicePerUnit));
  const height = pixelHeight / devicePerUnit;
  const width = (height * 4) / 3;
  return { width, height, pixelWidth: Math.max(1, Math.round(width * devicePerUnit)), pixelHeight };
}

let stage: HTMLCanvasElement | null = null;
let stageLines: { height: number; lines: { row: number; weight: number }[][] } | null = null;
/** Kept between frames: a sounding monitor paints every frame. */
let stageImage: ImageData | null = null;
const stageSum = new Float32Array(CMI_GRID_WIDTH);

/**
 * Paints the picture on the tube in device pixels. `levels` holds the brightness of every dot (1 = lit, less = the
 * afterglow). Down: one scan line per row. Across: stretched with smoothing, so a row is a little soft. Plus the glow.
 */
export function paintCmiPicture(ctx: CanvasRenderingContext2D, width: number, height: number, levels: ArrayLike<number>, ink: string = CMI_PHOSPHOR): void {
  if (!stageLines || stageLines.height !== height) stageLines = { height, lines: cmiScanLines(height) };
  stage ??= document.createElement('canvas');
  if (stage.width !== CMI_GRID_WIDTH) stage.width = CMI_GRID_WIDTH;
  if (stage.height !== height) stage.height = height;
  const stageCtx = stage.getContext('2d');
  if (!stageCtx) return;
  const hex = /^#([0-9a-f]{6})$/i.exec(ink)?.[1] ?? CMI_PHOSPHOR.slice(1);
  const red = parseInt(hex.slice(0, 2), 16), green = parseInt(hex.slice(2, 4), 16), blue = parseInt(hex.slice(4, 6), 16);
  if (!stageImage || stageImage.height !== height) stageImage = stageCtx.createImageData(CMI_GRID_WIDTH, height);
  else stageImage.data.fill(0);
  const image = stageImage, sum = stageSum;
  for (let y = 0; y < height; y++) {
    sum.fill(0);
    for (const { row, weight } of stageLines.lines[y]) {
      const from = row * CMI_GRID_WIDTH;
      for (let x = 0; x < CMI_GRID_WIDTH; x++) if (levels[from + x]) sum[x] += levels[from + x] * weight;
    }
    for (let x = 0; x < CMI_GRID_WIDTH; x++) {
      if (!sum[x]) continue;
      const at = (y * CMI_GRID_WIDTH + x) * 4;
      image.data[at] = red; image.data[at + 1] = green; image.data[at + 2] = blue;
      image.data[at + 3] = Math.min(255, sum[x] * 300);
    }
  }
  stageCtx.putImageData(image, 0, 0);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, width, height);
  ctx.imageSmoothingEnabled = true;
  ctx.shadowColor = ink;
  ctx.shadowBlur = Math.max(1, (height / CMI_GRID_HEIGHT) * 0.9);
  ctx.drawImage(stage, 0, 0, CMI_GRID_WIDTH, height, 0, 0, width, height);
}
