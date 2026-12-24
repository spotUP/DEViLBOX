/**
 * The one order walk of a tracker song: the positions and rows the replayer
 * plays, in play order, with the time of each row. Shared by the DJ deck
 * (trackerMixAnalysis, songRowTimeline, beat grid) and the song analyzer
 * (Auto Dub parts and rows per beat), so both read the same played rows.
 */
import type { TrackerSong, TrackerFormat } from '@/engine/TrackerReplayer';
import type { TrackerCell } from '@/types/tracker';
import type { Pattern } from '@/types';
import type { TrackerOrderPosition } from '@/engine/dj/autodj/types';
import { PSA_FX } from '@/lib/import/formats/commandStreamEffectGlyphs';
import { breakRow, flowEffect, flowRules } from '@/lib/tracker/flowRules';
import type { PlayedRows } from '@/lib/tracker/tickGridPosition';
import { isPsycleSong, psycleRows } from '@/lib/tracker/psycleWalk';

/** What the walk reads of a song. */
export type WalkedSong = Pick<TrackerSong, 'format' | 'patterns' | 'songPositions' | 'songLength' | 'initialSpeed' | 'initialBPM'> & Partial<Pick<TrackerSong, 'uadePatternLayout' | 'playedPositions'>>;

/** Seconds per row from speed and BPM, as the replayer does it (speed ticks of 2.5/BPM s). */
export function rowSeconds(speed: number, bpm: number): number {
  const s = speed > 0 ? speed : 6;
  const b = bpm > 0 ? bpm : 125;
  return s * (2.5 / b);
}

/**
 * Flow commands in the normalised effect numbering every importer writes (the
 * S3M / IT parsers map A / T to Fxx, B to Bxx, C to Dxx) and the one numbering
 * TrackerReplayer dispatches, for every format, in all eight effect columns.
 */
const EFF_POSITION_JUMP = 0x0b;
const EFF_PATTERN_BREAK = 0x0d;
const EFF_SPEED_TEMPO = 0x0f;
const EFF_EXTENDED = 0x0e;
const EXT_PATTERN_LOOP = 0x6;
const EXT_PATTERN_DELAY = 0xe;
/** Rows a swing cycle fits in (periods of 1, 2 and 4 rows): tempo is counted at the mean speed of each such group. */
const TEMPO_GROUP_ROWS = 4;

function cellEffects(cell: TrackerCell): Array<[number, number]> {
  return [
    [cell.effTyp ?? 0, cell.eff ?? 0], [cell.effTyp2 ?? 0, cell.eff2 ?? 0],
    [cell.effTyp3 ?? 0, cell.eff3 ?? 0], [cell.effTyp4 ?? 0, cell.eff4 ?? 0],
    [cell.effTyp5 ?? 0, cell.eff5 ?? 0], [cell.effTyp6 ?? 0, cell.eff6 ?? 0],
    [cell.effTyp7 ?? 0, cell.eff7 ?? 0], [cell.effTyp8 ?? 0, cell.eff8 ?? 0],
  ];
}

export interface OrderWalk {
  /** Positions in play order (a forward Bxx skips some; a song loop ends the walk). */
  positions: TrackerOrderPosition[];
  /** Per played position, the start time of each played row: index i = pattern row startRow + i. */
  rowTimes: number[][];
  /** Seconds spent at each speed / tick-tempo pair, EEx delay included: together the length of the walk. */
  tempoSeconds: Array<{ speed: number; bpm: number; seconds: number }>;
  /** Fxx speed / tempo commands met on the walk. */
  tempoCommands: number;
  /** Per played position, the player tick each played row starts on (speed ticks a row, EEx delay included). */
  rowTicks: number[][];
  /** Where the player goes after the last walked row when the walk ended on a song loop (backward Bxx, a revisited row). */
  loopTo?: { pos: number; row: number };
  /** Player ticks of the whole walk: the tick the row after the last walked one would start on. */
  endTick: number;
}

/** The walk of a Psycle song: its commands are not ProTracker's (psycleWalk.ts). */
function timePsyclePositions(song: WalkedSong, opts: { startPos?: number; stopAt?: ReadonlySet<number> }): OrderWalk {
  const walk: OrderWalk = { positions: [], rowTimes: [], tempoSeconds: [], tempoCommands: 0, rowTicks: [], endTick: 0 };
  const rows = psycleRows(song, opts.startPos);
  let t = 0;
  let step = rows.next();
  for (; !step.done; step = rows.next()) {
    const r = step.value;
    if (opts.stopAt?.has(r.pos)) return walk;
    let p = walk.positions.at(-1);
    // a loop or a jump starts a new played segment, as in the walk below
    if (!p || p.index !== r.pos || p.startRow + p.rows !== r.row) {
      p = { index: r.pos, patternIndex: song.songPositions[r.pos], start: t, end: t, rows: 0, startRow: r.row };
      walk.positions.push(p);
      walk.rowTimes.push([]);
      walk.rowTicks.push([]);
    }
    walk.rowTimes.at(-1)!.push(t);
    walk.rowTicks.at(-1)!.push(walk.endTick);
    t += r.seconds;
    walk.endTick += r.speed * r.stretch;
    p.rows++;
    p.end = t;
    walk.tempoCommands += r.tempoCommands;
    const tempo = walk.tempoSeconds.find((s) => s.speed === r.speed && s.bpm === r.bpm);
    if (tempo) tempo.seconds += r.seconds;
    else walk.tempoSeconds.push({ speed: r.speed, bpm: r.bpm, seconds: r.seconds });
  }
  walk.loopTo = step.value;
  return walk;
}

/**
 * Walk the order list as the replayer plays it and time every played row:
 * Fxx speed / tempo, Dxx pattern break (BCD on Amiga-period formats, as the
 * replayer reads it), Bxx position jump (a backward jump is the song loop
 * and ends the walk), F00 stop, E6x pattern loop (each pass back to the loop
 * start is a new played segment of the same order position) and EEx pattern
 * delay (the row lasts x more rows).
 *
 * Tempo time is counted per group of TEMPO_GROUP_ROWS pattern rows at the
 * group's mean speed: a swing (speed alternating row by row, F0B / F05)
 * is one tempo of 8 ticks a row, not two tempos of 11 and 5.
 */
export function timeOrderPositions(
  song: WalkedSong,
  /** startPos: the order position play starts at (a subsong's start). stopAt: positions already played by another subsong - reaching one ends the walk (OpenMPT GetLength). */
  opts: { startPos?: number; stopAt?: ReadonlySet<number>; noExtended?: boolean } = {},
): OrderWalk {
  if (isPsycleSong(song)) return timePsyclePositions(song, opts);
  const positions: TrackerOrderPosition[] = [];
  const rowTimes: number[][] = [];
  const rowTicks: number[][] = [];
  let tick = 0;
  let songLoop: { pos: number; row: number } | undefined;
  const spent = new Map<string, { speed: number; bpm: number; seconds: number }>();
  let tempoCommands = 0;
  let speed = song.initialSpeed > 0 ? song.initialSpeed : 6;
  let bpm = song.initialBPM > 0 ? song.initialBPM : 125;
  const rules = flowRules(song);
  let t = 0;
  const length = Math.max(0, Math.min(song.songLength || song.songPositions.length, song.songPositions.length));
  const visited = new Set<string>();
  // The player's own loops, as long as the order still has the positions they name.
  const played = song.playedPositions?.every((p) => p < length) ? song.playedPositions : undefined;
  let playedIndex = played?.indexOf(opts.startPos ?? 0) ?? -1;
  let pos = opts.startPos ?? 0;
  let startRow = 0;
  let stop = false;
  // Pattern loop state per channel (E60 start, E6x count), reset on each new order position.
  let loopStart: number[] = [];
  let loopCount: number[] = [];
  let loopPass = false;
  // The tempo group being counted: its rows' tick seconds at the tick tempo.
  let group = { key: -1, ticks: 0, rows: 0, seconds: 0, bpm };
  const flushGroup = () => {
    if (group.rows === 0) return;
    const s = Math.round((group.ticks / group.rows) * 1000) / 1000;
    const k = `${s}/${group.bpm}`;
    const e = spent.get(k);
    if (e) e.seconds += group.seconds; else spent.set(k, { speed: s, bpm: group.bpm, seconds: group.seconds });
    group = { key: -1, ticks: 0, rows: 0, seconds: 0, bpm };
  };
  while (!stop && pos < length) {
    const key = `${pos}:${startRow}`;
    if (!loopPass) {
      if (playedIndex < 0 && visited.has(key)) { songLoop = { pos, row: startRow }; break; }
      if (opts.stopAt?.has(pos)) break;
      visited.add(key);
      loopStart = [];
      loopCount = [];
    }
    const patternIndex = song.songPositions[pos];
    const pattern = song.patterns[patternIndex];
    const rows = pattern?.channels?.[0]?.rows.length ?? pattern?.length ?? 64; // a geometry-only grid (songTickGrid callers) has no channels
    if (startRow >= rows) startRow = 0;
    const start = t;
    const times: number[] = [];
    const ticks: number[] = [];
    let nextPos = playedIndex >= 0 ? played![playedIndex + 1] ?? length : pos + 1;
    let nextRow = 0;
    let loopTo: number | null = null;
    for (let r = startRow; r < rows; r++) {
      let jump: number | null = null;
      let brk: number | null = null;
      let delay = 0;
      if (pattern) {
        for (let c = 0; c < (pattern.channels?.length ?? 0); c++) {
          const cell = pattern.channels[c].rows[r];
          if (!cell) continue;
          for (const [cellTyp, cellParam] of cellEffects(cell)) {
            const [typ, v] = flowEffect(rules, cellTyp, cellParam);
            if (typ === EFF_SPEED_TEMPO) {
              if (v === 0) { if (rules.f00Stops) stop = true; }
              else { tempoCommands++; if (v < 0x20) speed = v; else bpm = v; }
            } else if (typ === PSA_FX.speed) {
              if (v > 0) { tempoCommands++; speed = v; }
            } else if (typ === EFF_POSITION_JUMP) {
              jump = v;
            } else if (typ === EFF_PATTERN_BREAK) {
              brk = breakRow(rules, v);
            } else if (typ === EFF_EXTENDED && opts.noExtended) {
              continue; // the format's Exx is not ProTracker's extended set (Audio Sculpture: E starts a macro)
            } else if (typ === EFF_EXTENDED && v >> 4 === EXT_PATTERN_DELAY && rules.patternDelay) {
              delay = Math.max(delay, v & 0x0f);
            } else if (typ === EFF_EXTENDED && v >> 4 === EXT_PATTERN_LOOP) {
              const x = v & 0x0f;
              if (x === 0) { loopStart[c] = r; continue; }
              if (rules.loopNeedsStart && loopStart[c] === undefined) continue;
              if (!loopCount[c]) { loopCount[c] = x; loopTo = loopStart[c] ?? 0; }
              else if (--loopCount[c] > 0) loopTo = loopStart[c] ?? 0;
              else if (rules.loopNeedsStart) delete loopStart[c];
            }
          }
        }
      }
      if (stop) break; // F00: the song stops at this row
      const rowDt = rowSeconds(speed, bpm);
      times.push(t);
      ticks.push(tick);
      t += rowDt * (1 + delay);
      tick += speed * (1 + delay);
      const g = Math.floor(r / TEMPO_GROUP_ROWS);
      if (g !== group.key || bpm !== group.bpm) { flushGroup(); group.key = g; group.bpm = bpm; }
      group.ticks += speed; group.rows++; group.seconds += rowDt * (1 + delay);
      if (loopTo !== null) break; // E6x: the loop goes back before any break or jump of the row
      if (jump !== null || brk !== null) {
        if (jump !== null) {
          if (jump <= pos) { stop = true; songLoop = { pos: jump, row: brk ?? 0 }; } // song loop
          nextPos = jump;
        }
        nextRow = brk ?? 0;
        break;
      }
    }
    flushGroup();
    if (times.length > 0) {
      rowTimes.push(times);
      rowTicks.push(ticks);
      positions.push({ index: pos, patternIndex, start, end: t, rows: times.length, startRow });
    }
    if (loopTo !== null && !stop) {
      loopPass = true;
      startRow = loopTo;
      continue;
    }
    loopPass = false;
    if (playedIndex >= 0) playedIndex++;
    pos = nextPos;
    startRow = nextRow;
  }
  return { positions, rowTimes, tempoSeconds: [...spent.values()], tempoCommands, rowTicks, loopTo: songLoop, endTick: tick };
}

/**
 * Start positions of the subsongs of an order-list song (MOD / XM / S3M / IT), by OpenMPT's rule
 * (Snd_fx.cpp GetLength with GetLengthTarget(true), RowVisitor::GetFirstUnvisitedRow): walk from
 * position 0; the first order position no walk has played starts the next subsong, whose walk ends
 * where it reaches a position already played; repeat until every position is played.
 * Index 0 is always 0; a song with one subsong returns [0].
 */
export function orderSubsongStarts(song: WalkedSong): number[] {
  const length = Math.max(0, Math.min(song.songLength || song.songPositions.length, song.songPositions.length));
  const played = new Set<number>();
  const starts: number[] = [];
  for (let start = 0; start >= 0 && start < length;) {
    starts.push(start);
    const { positions } = timeOrderPositions(song, { startPos: start, stopAt: played });
    played.add(start); // a walk that plays nothing (F00 on row 0) still claims its start
    for (const p of positions) played.add(p.index);
    start = -1;
    for (let i = 0; i < length; i++) if (!played.has(i)) { start = i; break; }
  }
  return starts.length ? starts : [0];
}

const ORDER_SUBSONG_FORMATS: ReadonlySet<string> = new Set<TrackerFormat>(['MOD', 'XM', 'IT', 'S3M']);

/**
 * The subsongs of an order-list song as the current order list and patterns give them, or null
 * for one. The single source of the format store's orderSubsongs: computed at load and again on
 * every order or pattern edit (a Bxx / Dxx moves the starts), never cached from the load.
 * `current` stays selected while it still exists, else falls back to subsong 1.
 * `layout` is the song's own: a format with its own effect numbers has no Bxx / Dxx (flowRules.ts).
 */
export function orderSubsongsOf(patterns: Pattern[], order: number[], current = 0, layout?: TrackerSong['uadePatternLayout'] | null): { starts: number[]; current: number } | null {
  const format = patterns[0]?.importMetadata?.sourceFormat;
  if (!format || !ORDER_SUBSONG_FORMATS.has(format) || order.length < 2) return null;
  // Speed and BPM time the rows; they never move a start, so the defaults serve.
  const starts = orderSubsongStarts({ format: format as TrackerFormat, patterns, songPositions: order, songLength: order.length, initialSpeed: 6, initialBPM: 125, uadePatternLayout: layout ?? undefined });
  return starts.length > 1 ? { starts, current: current < starts.length ? current : 0 } : null;
}

/**
 * The order a song loops to at its end while an order-list subsong plays: that subsong's start.
 * Undefined for subsong 1 (index 0), no subsongs, or a start past the song length, so the
 * player keeps the song's own restart position.
 */
export function orderSubsongLoopStart(
  subs: { starts: number[]; current: number } | null | undefined,
  songLength: number,
): number | undefined {
  if (!subs || subs.current <= 0) return undefined;
  const start = subs.starts[subs.current];
  return start !== undefined && start < songLength ? start : undefined;
}

/**
 * The walk as the rows a player plays, with the tick each starts on (tickGridPosition's `played`): a player that
 * reports only its tick count follows the song's Dxx / Bxx / Fxx this way. Null when the walk is the plain grid
 * (no flow command moves it), so the caller keeps the cheaper pattern-after-pattern mapping.
 */
export function playedRowsOf(song: WalkedSong, opts: { noExtended?: boolean; loopFrom?: number } = {}): PlayedRows | null {
  const walk = timeOrderPositions(song, { noExtended: opts.noExtended });
  const songPos: number[] = [];
  const row: number[] = [];
  const tick: number[] = [];
  let plain = walk.tempoCommands === 0 && walk.positions.length === song.songPositions.length;
  walk.positions.forEach((p, i) => {
    if (p.index !== i || p.startRow !== 0 || p.rows !== (song.patterns[p.patternIndex]?.length ?? 64)) plain = false;
    walk.rowTicks[i].forEach((t, r) => { songPos.push(p.index); row.push(p.startRow + r); tick.push(t); });
  });
  if (plain || tick.length === 0) return null;
  const target = walk.loopTo ?? (opts.loopFrom !== undefined ? { pos: opts.loopFrom, row: 0 } : null);
  const loopIndex = target ? songPos.findIndex((p, i) => p === target.pos && row[i] === target.row) : -1;
  return { songPos, row, tick, endTick: walk.endTick, loopIndex };
}
