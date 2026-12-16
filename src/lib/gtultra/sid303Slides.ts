/**
 * SID 303 constant-time slides. The TB-303 glide takes the same time for any interval; GoatTracker tone portamento
 * (command 3) moves a fixed frequency step per frame from a speed-table row. So every slide row on a SID 303 gets its
 * own speed row, sized for its interval: the stock data plays the same on the desktop player (gplay.c) and on a real
 * C64 (.sid export), no player change.
 */
import type { KnobBakeCell } from './sid303KnobExport';

const PAL_CLOCK = 985248;
const FIRST_NOTE = 0x60, LAST_NOTE = 0xbc, ORDER_REPEAT = 0xd0, ORDER_TRANSPOSE = 0xe0, ORDER_END = 0xff;
const PORTAMENTO = 3;

/** SID frequency register of GoatTracker note `n` (C-0 = 0) on a PAL C64. */
export const sid303NoteFreq = (n: number) => (16.3516 * Math.pow(2, n / 12) * 16777216) / PAL_CLOCK;

/** Frames a SID 303 slide takes at Slide Time `slideTime` (0..1): 2..162 ms, like the 303 glide. */
export const sid303SlideFrames = (slideTime: number, fps: number) => Math.max(1, ((2 + 160 * slideTime) / 1000) * fps);

/** Speed-table value (frequency step per frame, below $8000 = absolute mode) that slides `from` -> `to` in `frames`. */
export const sid303SlideSpeed = (from: number, to: number, frames: number) =>
  Math.max(1, Math.min(0x7fff, Math.ceil(Math.abs(sid303NoteFreq(to) - sid303NoteFreq(from)) / frames)));

export interface SlideSong {
  orders: Uint8Array[];
  patterns: Map<number, { length: number; data: Uint8Array }>;
  speedLeft: ArrayLike<number>;
  speedRight: ArrayLike<number>;
  /** Speed pointer of every instrument (index = instrument). */
  speedPtrs: number[];
  /** Slide frames of every SID 303 instrument; other instruments keep their slides. */
  slideFrames: Map<number, number>;
  /** 1-based speed rows an earlier plan gave to slide cells (SlidePlan.owned): freed when no cell points there any more. */
  owned?: Iterable<number>;
}

export interface SlidePlan {
  /** Speed-table writes, 0-based row. */
  rows: Array<[row: number, left: number, right: number]>;
  cells: KnobBakeCell[];
  /** 1-based speed rows the slide cells use after this plan; pass back as SlideSong.owned on the next plan. */
  owned: number[];
}

/**
 * Plan the speed rows and the command 3 data of every SID 303 slide (a row with a note, command 3 and a SID 303
 * instrument). Rows only SID 303 slide cells point at are recycled; others stay. Rows past the free space keep
 * the cell as it is (the set's own constant speed).
 * shortcut: a cell played after two different notes keeps the first interval; channels walk order lists without
 * pattern jumps, like planKnobBake.
 */
export function planSid303Slides(song: SlideSong): SlidePlan {
  const want = new Map<string, { pattern: number; row: number; speed: number; data: number }>();
  for (const order of song.orders) {
    let last = -1, instrument = 0, transpose = 0;
    for (let i = 0; i < order.length && order[i] !== ORDER_END; i++) {
      const e = order[i];
      if (e >= ORDER_TRANSPOSE) { transpose = e - 0xf0; continue; }
      if (e >= ORDER_REPEAT) continue; // a repeat plays the same notes again
      const pat = song.patterns.get(e);
      if (!pat) continue;
      for (let r = 0; r < pat.length && r * 4 + 3 < pat.data.length; r++) {
        const [b, ins, cmd, data] = pat.data.subarray(r * 4, r * 4 + 4);
        if (ins) instrument = ins;
        if (b < FIRST_NOTE || b > LAST_NOTE) continue;
        const note = b - FIRST_NOTE + transpose;
        const frames = song.slideFrames.get(instrument);
        const key = `${e}:${r}`;
        if (cmd === PORTAMENTO && data && frames && last >= 0 && !want.has(key)) {
          want.set(key, { pattern: e, row: r, speed: sid303SlideSpeed(last, note, frames), data });
        }
        last = note;
      }
    }
  }

  // Rows something else points at stay: instrument speed pointers and commands 1-4 outside the planned cells.
  const kept = new Set(song.speedPtrs.filter(Boolean));
  for (const [p, { length, data }] of song.patterns) for (let r = 0; r < length && r * 4 + 3 < data.length; r++) {
    const cmd = data[r * 4 + 2], d = data[r * 4 + 3];
    if (cmd >= 1 && cmd <= 4 && d && !want.has(`${p}:${r}`)) kept.add(d);
  }
  // An edit that retypes or clears a slide cell leaves its old row pointed at by nothing: owned rows come back here.
  const held = new Set([...want.values()].map((w) => w.data));
  for (const d of song.owned ?? []) held.add(d);
  for (const d of held) if (!d || kept.has(d)) held.delete(d);
  const value = (row: number) => (song.speedLeft[row] << 8) | song.speedRight[row];
  const pool: number[] = []; // 1-based rows free to (re)use
  for (let row = 1; row <= song.speedLeft.length; row++) if (!kept.has(row) && (held.has(row) || value(row - 1) === 0)) pool.push(row);

  const rowOf = new Map<number, number>();
  // Keep rows that already hold their speed (a second retime writes nothing).
  for (const w of want.values()) if (held.has(w.data) && !rowOf.has(w.speed) && value(w.data - 1) === w.speed) rowOf.set(w.speed, w.data);
  const used = new Set(rowOf.values());
  const free = pool.filter((r) => !used.has(r));
  const rows: SlidePlan['rows'] = [];
  const cells: KnobBakeCell[] = [];
  const owned = new Set<number>();
  for (const w of want.values()) {
    let row = rowOf.get(w.speed);
    if (!row && free.length) {
      row = free.shift()!;
      rowOf.set(w.speed, row);
      used.add(row);
      if (value(row - 1) !== w.speed) rows.push([row - 1, w.speed >> 8, w.speed & 0xff]);
    }
    if (!row && held.has(w.data)) used.add(w.data); // table full: the cell keeps its row
    if (row && row !== w.data) cells.push({ pattern: w.pattern, row: w.row, command: PORTAMENTO, data: row });
    if (row) owned.add(row);
    else if (held.has(w.data)) owned.add(w.data);
  }
  // Recycled rows no cell uses any more go back to free (0/0).
  for (const row of held) if (!used.has(row) && value(row - 1)) rows.push([row - 1, 0, 0]);
  return { rows, cells, owned: [...owned] };
}
