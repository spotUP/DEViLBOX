/**
 * Flat SID 303 knob commands (command B on a flat set) as stock GoatTracker data, for .sid / .prg export.
 *
 * In the app the player reads command B on a chip that plays a flat set as a knob snapshot (gtultra-wasm/src/gplay.c
 * gtKnobCommand) and runs the 303 envelope live (gtLiveEnvelopeOffset). A stock GoatTracker player has neither: it reads
 * B as "set filter control", so an exported song with mid-song knob commands plays wrong filter routing and resonance.
 * Export installs every flat set baked (withSid303Baked); this module then walks the song like the player, keeps the
 * knob overrides per chip, and gives each note played under an override a command A to a baked filter program of the
 * knobs in force (normal or accent). The B commands go: they are knob data, not filter control.
 *
 * shortcut: a knob command changes the sound only from the next note on (the live player also moves the cutoff and
 * resonance of a note already sounding); slide rows (command 3) and rows holding another command keep the set's own
 * program; a pattern row that needs different knobs on different plays keeps the first. Upgrade when a song needs it.
 */
import { cutoffRows, sid303AccentBuildUp, sid303EnvOffset8580, sid303KnobRows, sid303LiveEnvelope, SID303_ACCENT_CHAIN, SID303_ACCENT_COMMAND, SID303_KNOB_COMMAND, type Sid303Config, type Sid303LiveEnvelope, type Sid303Rows, type SidChipModel } from './sid303';
import { findFreeRun, sequenceRows, usedRowMask } from './gtTableMemory';

export interface KnobBakeSet { slot: number; cfg: Sid303Config; voice: number }
export interface KnobBakeSong {
  /** Order list per channel (3 per SID chip). */
  orders: Uint8Array[];
  patterns: Map<number, { length: number; data: Uint8Array }>;
  /** Filter table in the flat state: the knob snapshots command B points at. */
  filterLeft: Uint8Array;
  filterRight: Uint8Array;
  /** Filter program pointer per instrument slot in the flat state (index = slot). */
  filterPtrs: number[];
  flatSets: KnobBakeSet[];
  /** Chip model the song plays on (envelope shape). Absent = 8580. */
  model?: SidChipModel;
  /** Player calls per second (50 x speed multiplier). Absent = 50. */
  fps?: number;
}
export interface KnobBakeCell { pattern: number; row: number; command: number; data: number }
export interface KnobBakePlan {
  /** Baked filter programs, one per knob snapshot and accent state played. */
  programs: Sid303Rows[];
  /** Pattern command rewrites; `data` of a command A is an index into `programs` until placeKnobPrograms resolves it. */
  cells: KnobBakeCell[];
  /** Pattern rows that needed different knobs on different plays (the first kept). */
  conflicts: number;
  /** Filter table pointers of the knob commands the plan takes out: their snapshot rows are free in the export. */
  knobPtrs: number[];
}

const KNOBS = 9;
const ENV_FM_FRAMES = 30; // gplay.c GT_ENV_FM_FRAMES
const TONE_PORTAMENTO = 0x03, FIRST_NOTE = 0x60, LAST_NOTE = 0xbc, ORDER_REPEAT = 0xd0, ORDER_TRANSPOSE = 0xe0, ORDER_END = 0xff;

/** gplay.c gtEnvCurve, C integer division (truncation toward zero) included. 8580: the exponential law; 6581: LMan's knee. */
function envCurve(depth: number, frames: number, accentDepth: number, f: number, model: SidChipModel): number {
  if (model === 1) return sid303EnvOffset8580(depth, frames, accentDepth, f);
  if (frames < 1) frames = 1;
  const knee = Math.max(1, Math.trunc((frames + 1) / 3));
  const kneeValue = Math.trunc((depth * 52 + 50) / 100);
  if (f >= frames) return 0;
  if (f <= knee) return depth + Math.trunc(((kneeValue - depth) * f + accentDepth * (knee - f)) / knee);
  return kneeValue - Math.trunc((kneeValue * (f - knee)) / (frames - knee));
}

/** The filter program the live player plays for knob values `k` (codes $01..$09 at 0..8): gplay.c playroutine + gtLiveEnvelopeOffset. */
export function knobProgram(k: number[], accent: boolean, model: SidChipModel = 1, sweep?: Pick<Sid303LiveEnvelope, 'sweepDepth' | 'sweepFrames'>): Sid303Rows {
  const [cut, res, depth, accentDepth, decay, accentDecay, fm, type, mask] = k;
  const frames = accent && accentDecay > 0 ? accentDecay : decay;
  const values: number[] = [];
  const rise = accent && sweep ? sweep.sweepFrames : 0, risen = Math.min(sweep?.sweepDepth ?? 0, accentDepth);
  for (let f = 0; f <= Math.max(rise + frames, fm > 0 ? ENV_FM_FRAMES : 0); f++) {
    let off = f < rise
      ? depth + accentDepth - risen + Math.trunc((risen * f + (rise >> 1)) / rise)
      : envCurve(depth, frames, accent ? accentDepth : 0, f - rise, model);
    if (fm > 0 && f < ENV_FM_FRAMES) off += Math.trunc((fm * (ENV_FM_FRAMES - f)) / ENV_FM_FRAMES);
    values.push(Math.max(0, Math.min(255, cut + off)));
  }
  while (values.length > 1 && values[values.length - 1] === values[values.length - 2]) values.pop();
  const left = [0x80 | (type & 0x70)], right = [((res & 0x0f) << 4) | (mask & 0x0f)];
  cutoffRows(values, left, right);
  return { left, right };
}

/** Linear (pattern, row) stream of one channel's order list, repeats expanded, transposes ignored (they move notes, not knobs). */
function channelRows(order: Uint8Array, patterns: KnobBakeSong['patterns']): Array<[pattern: number, row: number]> {
  const out: Array<[number, number]> = [];
  let repeat = 0;
  for (let i = 0; i < order.length && order[i] !== ORDER_END; i++) {
    const e = order[i];
    if (e >= ORDER_TRANSPOSE) continue;
    if (e >= ORDER_REPEAT) { repeat = e - ORDER_REPEAT; continue; }
    const len = patterns.get(e)?.length ?? 0;
    for (let n = 0; n <= repeat; n++) for (let r = 0; r < len; r++) out.push([e, r]);
    repeat = 0;
  }
  return out;
}

/**
 * Walk the song like the player and plan the stock data that replaces the knob commands.
 * shortcut: channels of a chip advance one row per step in lock-step (same tempo, no pattern break / jump commands).
 */
export function planKnobBake(song: KnobBakeSong): KnobBakePlan {
  const model = song.model ?? 1;
  const setOf = new Map<number, KnobBakeSet>();
  for (const s of song.flatSets) for (let n = 0; n < 4; n++) setOf.set(s.slot + n, s);
  const defaults = new Map<KnobBakeSet, number[]>();
  const sweeps = new Map<KnobBakeSet, Sid303LiveEnvelope>();
  for (const s of song.flatSets) {
    const rows = sid303KnobRows(s.cfg, 1 << s.voice, song.fps);
    const live = sid303LiveEnvelope({ ...s.cfg, flat: true }, song.fps);
    if (!rows || !live) continue;
    const k = rows.right.slice(0, KNOBS);
    // The set's own flat row as installed (cutoff, resonance, type, routing) wins over the model-1 compile.
    const p = song.filterPtrs[s.slot] ?? 0;
    if (p > 0 && song.filterLeft[p - 1] >= 0x80) {
      k[7] = song.filterLeft[p - 1] & 0x70; k[1] = song.filterRight[p - 1] >> 4; k[8] = song.filterRight[p - 1] & 0x0f;
      for (let r = p; r < p + 8 && r < 255 && song.filterLeft[r] !== 0xff; r++) if (song.filterLeft[r] === 0x00) { k[0] = song.filterRight[r]; break; }
    }
    defaults.set(s, k);
    sweeps.set(s, live);
  }

  const programs: Sid303Rows[] = [];
  const programIndex = new Map<string, number>();
  const cells = new Map<string, KnobBakeCell>();
  let conflicts = 0;
  const knobPtrs = new Set<number>();
  const write = (cell: KnobBakeCell) => {
    const key = `${cell.pattern}:${cell.row}`;
    const had = cells.get(key);
    if (!had) cells.set(key, cell);
    else if (had.command !== cell.command || had.data !== cell.data) conflicts++;
  };

  for (let chip = 0; chip * 3 < song.orders.length; chip++) {
    const chans = [0, 1, 2].map((c) => chip * 3 + c).filter((c) => c < song.orders.length);
    const streams = chans.map((c) => channelRows(song.orders[c], song.patterns));
    const inst = chans.map(() => 0);
    const knobs = new Array<number>(KNOBS).fill(-1);
    let flatOnChip = false; // gplay.c gtEnvInstr[sid] >= 0
    let chain = 0; // gplay.c gtEnvChain[sid]: accents in a row on this chip
    const steps = Math.max(0, ...streams.map((s) => s.length));
    for (let t = 0; t < steps; t++) {
      const rows = streams.map((s) => s[t]);
      // Pass 0: note starts. An instrument with a filter program sets the chip's envelope set (gplay.c gtEnvInstr), before the row commands run.
      rows.forEach((at, i) => {
        if (!at) return;
        const d = song.patterns.get(at[0])!.data, o = at[1] * 4;
        if (d[o + 1]) inst[i] = d[o + 1];
        if (d[o] < FIRST_NOTE || d[o] > LAST_NOTE || !(song.filterPtrs[inst[i]] > 0)) return;
        const set = setOf.get(inst[i]);
        flatOnChip = !!set && defaults.has(set);
      });
      // Pass 1: knob commands, as the player reads them on the row (gtKnobCommand).
      rows.forEach((at) => {
        if (!at || !flatOnChip) return;
        const d = song.patterns.get(at[0])!.data, o = at[1] * 4;
        if (d[o + 2] !== SID303_KNOB_COMMAND) return;
        const ptr = d[o + 3];
        if (!ptr) knobs.fill(-1); else knobPtrs.add(ptr);
        for (let n = 0; ptr && n < 16 && ptr - 1 + n < 255; n++) {
          const code = song.filterLeft[ptr - 1 + n];
          if (code === 0x00 || code === 0xff) break;
          if (code <= KNOBS) knobs[code - 1] = song.filterRight[ptr - 1 + n];
        }
        const key = `${at[0]}:${at[1]}`;
        if (!cells.has(key)) cells.set(key, { pattern: at[0], row: at[1], command: 0, data: 0 }); // pass 2 may put a command A here
      });
      // Pass 2: notes. A note under a knob override, or an accent that builds up (2nd/3rd in a row), gets command A to the
      // baked program of the knobs in force. The accent chain follows gplay.c gtEnvChain: every note that starts the envelope counts.
      rows.forEach((at, i) => {
        if (!at) return;
        const d = song.patterns.get(at[0])!.data, o = at[1] * 4;
        const note = d[o];
        const cmd = d[o + 2], data = d[o + 3];
        // A slid note (tone portamento) does not restart the envelope; an instrument without a filter program leaves it alone.
        if (note < FIRST_NOTE || note > LAST_NOTE || cmd === TONE_PORTAMENTO || !(song.filterPtrs[inst[i]] > 0)) return;
        const set = setOf.get(inst[i]);
        const own = set && defaults.get(set);
        if (!set || !own) { chain = 0; return; }
        const normalPtrs = [song.filterPtrs[set.slot], song.filterPtrs[set.slot + 2]];
        const accent = cmd === SID303_ACCENT_COMMAND ? data !== 0 && !normalPtrs.includes(data) : ((inst[i] - set.slot) & 1) === 1;
        chain = accent ? Math.min(chain + 1, SID303_ACCENT_CHAIN) : 0;
        // shortcut: a row holding another command keeps the set's own program (no build-up there either)
        if (cmd !== 0 && cmd !== SID303_ACCENT_COMMAND && cmd !== SID303_KNOB_COMMAND) return;
        if (knobs.every((v) => v < 0) && chain < 2) return;
        const k = own.map((v, n) => (knobs[n] < 0 || (n === 7 && knobs[n] === 0) ? v : knobs[n]));
        if (accent) k[3] = sid303AccentBuildUp(k[3], chain - 1);
        // Keyed by the program bytes: knob sets that play the same filter curve share one program.
        const program = knobProgram(k, accent, model, sweeps.get(set));
        const key = `${program.left.join(',')}|${program.right.join(',')}`;
        let index = programIndex.get(key);
        if (index === undefined) { index = programs.push(program) - 1; programIndex.set(key, index); }
        const cell = { pattern: at[0], row: at[1], command: SID303_ACCENT_COMMAND, data: index };
        const had = cmd === SID303_KNOB_COMMAND ? cells.get(`${at[0]}:${at[1]}`) : undefined;
        if (had && had.command === 0) cells.set(`${at[0]}:${at[1]}`, cell); // replaces pass 1's clear of this row
        else write(cell);
      });
    }
  }
  return { programs, cells: [...cells.values()], conflicts, knobPtrs: [...knobPtrs] };
}

/**
 * Place the plan's programs in the filter table and resolve the command A data to their pointers. A program whose tail
 * is already in the table (the song's own rows, or a program placed before it) writes only its head and a jump ($FF)
 * into that tail; a program already whole in the table takes its pointer. The player follows a jump in the same frame
 * (gplay.c filter table), so the shared tail plays exactly as a copy would.
 * The knob snapshot rows the plan's B commands pointed at are free, except rows a pointer in `keepPtrs` (instrument
 * filter pointers, the A/B data left in the patterns) still reaches, jumps followed.
 * Returns the table rows to write (0-based row, left, right) and the resolved cells; null when the table is full.
 */
export function placeKnobPrograms(plan: KnobBakePlan, left: Uint8Array, right: Uint8Array, keepPtrs: number[] = []): { rows: Array<[row: number, l: number, r: number]>; cells: KnobBakeCell[] } | null {
  const used = usedRowMask(left, right, [], 0);
  const kept = new Set<number>();
  const keep = (ptr: number) => {
    for (const row of sequenceRows(left, ptr)) {
      if (kept.has(row)) return;
      kept.add(row);
      if (left[row] === 0xff && right[row]) keep(right[row]);
    }
  };
  keepPtrs.forEach(keep);
  for (const ptr of plan.knobPtrs) for (const row of sequenceRows(left, ptr)) if (!kept.has(row)) used[row] = false;
  const l = left.slice(), r = right.slice();
  const rows: Array<[number, number, number]> = [];
  const ptrs: number[] = [];
  for (const p of plan.programs) {
    const n = p.left.length;
    // Longest tail p[j..n-1] that sits in used table rows ending at row e.
    let bestJ = n, bestAt = -1;
    for (let e = 0; e < l.length; e++) {
      if (!used[e] || l[e] !== p.left[n - 1] || r[e] !== p.right[n - 1]) continue;
      let j = n - 1;
      while (j > 0 && e - (n - j) >= 0 && used[e - (n - j)] && l[e - (n - j)] === p.left[j - 1] && r[e - (n - j)] === p.right[j - 1]) j--;
      if (j < bestJ) { bestJ = j; bestAt = e - (n - 1 - j); }
    }
    if (bestJ === 0) { ptrs.push(bestAt + 1); continue; }
    // A jump row replaces the shared tail: worth it from a tail of 2 rows.
    const shared = n - bestJ >= 2;
    const head = shared ? [...p.left.slice(0, bestJ).map((v, i) => [v, p.right[i]]), [0xff, bestAt + 1]] : p.left.map((v, i) => [v, p.right[i]]);
    const start = findFreeRun(used, head.length);
    if (start < 0) return null;
    head.forEach(([a, b], i) => { used[start + i] = true; l[start + i] = a; r[start + i] = b; rows.push([start + i, a, b]); });
    ptrs.push(start + 1);
  }
  const cells = plan.cells.map((c) => (c.command === SID303_ACCENT_COMMAND ? { ...c, data: ptrs[c.data] } : c));
  return { rows, cells };
}
