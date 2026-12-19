/**
 * Puts a command into a TFMX pattern on a tick no command word starts on, by splitting the wait that covers it.
 *
 * The decoder (tfmx-wasm Chris/Pattern.cpp) reads 4-byte commands; a note+wait (0x7F <= aa < 0xC0, ee) and F3 (bb) hold
 * the track ee + 1 / bb + 1 ticks, F1 loops and F2/F8 jump to a step counted from a pattern's start, and a pattern is found
 * by its pointer. So the split wait keeps its total ticks, the longer pattern is written at the end of the module, its
 * pointer is moved there, and every F1/F2/F8 that names a later step of it is raised.
 */
import type { UADEPatternLayout } from '@/engine/uade/UADEPatternEncoder';
import { baselineOf, extraBaselineOf, type GridBaseline } from '@/lib/song/gridBaseline';
import type { Pattern } from '@/types/tracker';

type Covering = NonNullable<ReturnType<NonNullable<UADEPatternLayout['commandCovering']>>>;

export interface TFMXModuleTables {
  trackstepOffset: number;
  patternPointerTable: number;
  patternPointers: readonly number[];
  songStarts: readonly number[];
  songEnds: readonly number[];
}

/** Commands the decoder reads in one tick of one track (RECURSE_LIMIT). */
const COMMANDS_PER_TICK = 16;
const u16 = (b: Uint8Array, at: number) => (b[at] << 8) | b[at + 1];

/** The patterns the tracksteps of any song start (an EFFE 1 line jumps to the step it names). */
function trackstepPatterns(module: Uint8Array, { trackstepOffset, songStarts, songEnds }: TFMXModuleTables): Set<number> {
  const used = new Set<number>();
  songStarts.forEach((start, song) => {
    let first = start;
    for (let step = start; step <= songEnds[song]; step++) {
      const at = trackstepOffset + step * 16;
      if (at + 16 > module.length) break;
      if (u16(module, at) === 0xEFFE) {
        const target = u16(module, at + 4);
        if (u16(module, at + 2) === 1 && target < first) { first = target; step = target - 1; }
        continue;
      }
      for (let track = 0; track < 8; track++) if (module[at + track * 2] < 0x80) used.add(module[at + track * 2]);
    }
  });
  return used;
}

/** The steps the decoder can read of every pattern in use, by pattern number (a jump reads on in the pattern it names). */
function reachableSteps(module: Uint8Array, tables: TFMXModuleTables): Map<number, Set<number>> {
  const steps = new Map<number, Set<number>>();
  const todo: [number, number][] = [...trackstepPatterns(module, tables)].map((p) => [p, 0]);
  for (let next = todo.pop(); next; next = todo.pop()) {
    const [pattern, step] = next;
    const start = tables.patternPointers[pattern] ?? 0;
    const at = start + step * 4;
    if (start <= 0 || at + 4 > module.length) continue;
    let seen = steps.get(pattern);
    if (!seen) steps.set(pattern, seen = new Set());
    if (seen.has(step)) continue;
    seen.add(step);
    const aa = module[at], target = u16(module, at + 2);
    if (aa === 0xF0 || aa === 0xF4 || aa === 0xFE || aa === 0xF9) continue;
    if (aa === 0xF1) todo.push([pattern, target]);
    if (aa === 0xF2 || aa === 0xF8) todo.push([module[at + 1], target]);
    if (aa !== 0xF2) todo.push([pattern, step + 1]);
  }
  return steps;
}

/** The words that replace nothing: what to put after the (shortened) covering command, or in front of one that starts on the tick. */
function wordsFor(word: Uint8Array, remaining: number, inFront: boolean): number[][] {
  let [aa, bb, cd, ee] = word;
  const ownTicks = aa >= 0x80 && aa < 0xC0 ? ee + 1 : 0;
  if (ownTicks > 0) { aa &= 0x3F; ee = 0; }
  if (inFront) return [[aa, bb, cd, ee]];
  if (aa >= 0x40 || ee !== 0) return [[aa, bb, cd, ee], [0xF3, remaining - 1, 0, 0]];
  if (ownTicks > 0 && ownTicks < remaining) return [[aa | 0x80, bb, cd, ownTicks - 1], [0xF3, remaining - ownTicks - 1, 0, 0]];
  return [[aa | 0x80, bb, cd, remaining - 1]];
}

/** The module with `word` (a command that names its voice) playing on `tick`, or the reason it cannot. */
export function insertTFMXCommand(module: Uint8Array, tables: TFMXModuleTables, covering: Covering, tick: number, word: Uint8Array): Uint8Array | string {
  const inFront = covering.tick === tick;
  if (inFront && covering.commandsOnTick >= COMMANDS_PER_TICK) return 'the player reads no more than 16 commands on one tick';
  const words = wordsFor(word, covering.tick + covering.ticks - tick, inFront);
  const reach = reachableSteps(module, tables);

  // Every pattern that reads the covering command, by its start (patterns with one pointer are one pattern).
  const insertAt = new Map<number, number>(); // pattern start -> step the words go in at
  const lastStep = new Map<number, number>();
  for (const [pattern, steps] of reach) {
    const start = tables.patternPointers[pattern];
    const step = (covering.offset - start) / 4;
    if (!steps.has(step)) continue;
    insertAt.set(start, step + (inFront ? 0 : 1));
    let last = lastStep.get(start) ?? 0;
    for (const s of steps) if (s > last) last = s;
    lastStep.set(start, last);
  }
  if (insertAt.size === 0) return 'no pattern of the song holds the command that plays there';
  for (const last of lastStep.values()) if (last + words.length > 0xFFFF) return 'the pattern is as long as a jump can reach';

  // A step named by a jump, after the words went in. A jump to the insert step itself plays the new command too when it
  // stands in front of a command, and passes over it when it belongs to the split wait.
  const moved = (start: number, step: number) => {
    const at = insertAt.get(start);
    return at === undefined || step < at || (inFront && step === at) ? step : step + words.length;
  };

  const out = [...module];
  const setTarget = (at: number, step: number) => { out[at + 2] = step >> 8; out[at + 3] = step & 0xFF; };
  const jumps = new Map<number, number>(); // command offset -> its new step
  const copies = [...insertAt].map(([start, at]) => ({ start, at, jumps: [] as [number, number][] }));
  for (const [pattern, steps] of reach) {
    const start = tables.patternPointers[pattern];
    const copy = copies.find((c) => c.start === start);
    for (const step of steps) {
      const offset = start + step * 4, aa = module[offset];
      if (aa !== 0xF1 && aa !== 0xF2 && aa !== 0xF8) continue;
      const target = u16(module, offset + 2);
      const to = moved(aa === 0xF1 ? start : tables.patternPointers[module[offset + 1]], target);
      if (to === target) continue;
      if (copy) copy.jumps.push([step, to]);
      else if (aa === 0xF1) continue;
      else jumps.set(offset, to);
    }
  }
  for (const [offset, to] of jumps) setTarget(offset, to);

  // The pattern an earlier insert put at the end of the module grows there; any other is copied to the end.
  const only = copies.length === 1 ? copies[0].start : -1;
  const ends = only >= 0 && only + (lastStep.get(only)! + 1) * 4 === module.length
    && ![...reach].some(([p, steps]) => tables.patternPointers[p] !== only && [...steps].some((s) => tables.patternPointers[p] + s * 4 >= only));
  const base = ends ? out.splice(only) : out;
  for (const { start, at, jumps: own } of copies) {
    const bytes = ends ? base : out.slice(start, start + (lastStep.get(start)! + 1) * 4);
    for (const [step, to] of own) { bytes[step * 4 + 2] = to >> 8; bytes[step * 4 + 3] = to & 0xFF; }
    if (!inFront) bytes[(at - 1) * 4 + (bytes[(at - 1) * 4] === 0xF3 ? 1 : 3)] = tick - covering.tick - 1;
    bytes.splice(at * 4, 0, ...words.flat());
    while (out.length % 4 !== 0) out.push(0);
    const to = out.length;
    for (const byte of bytes) out.push(byte);
    tables.patternPointers.forEach((pointer, pattern) => {
      if (pointer === start) [to >>> 24, (to >>> 16) & 0xFF, (to >>> 8) & 0xFF, to & 0xFF].forEach((b, i) => { out[tables.patternPointerTable + pattern * 4 + i] = b; });
    });
  }
  return Uint8Array.from(out);
}

/**
 * Undo and redo of an insert. The history puts back the grid pattern as it was, which says nothing of the split wait, so
 * writing it cell by cell would leave the pattern longer than it was. Each insert laid out again leaves the module of both
 * sides; a grid that is the other side of one gets that module back.
 */
interface InsertStep { before: number[]; after: number[]; moduleBefore: Uint8Array; moduleAfter: Uint8Array }
// shortcut: 100 inserts are kept, raise it when the undo history holds more steps
const INSERT_STEPS = 100;
let insertSteps: InsertStep[] = [];

const patternHashes = (cells: GridBaseline, extra: GridBaseline): number[] =>
  cells.map((hashes, p) => [...hashes, ...(extra[p] ?? [])].reduce((h, v) => Math.imul(h ^ v, 0x01000193) >>> 0, 0x811c9dc5));

export function rememberTFMXInsert(before: [GridBaseline, GridBaseline], after: [GridBaseline, GridBaseline], moduleBefore: Uint8Array, moduleAfter: Uint8Array): void {
  insertSteps = [...insertSteps, { before: patternHashes(...before), after: patternHashes(...after), moduleBefore, moduleAfter }].slice(-INSERT_STEPS);
}

/** The module of the insert step whose other side `patterns` shows, with the bytes edited since (macros) kept; null when there is none. */
export function moduleOfOtherInsertSide(module: Uint8Array, laidOut: [GridBaseline, GridBaseline], patterns: readonly Pattern[]): Uint8Array | null {
  if (insertSteps.length === 0) return null;
  const was = patternHashes(...laidOut).join();
  const now = patternHashes(baselineOf(patterns), extraBaselineOf(patterns));
  if (was === now.join()) return null;
  for (const s of [...insertSteps].reverse()) {
    const undo = s.after.join() === was;
    if (!undo && s.before.join() !== was) continue;
    const [from, to] = undo ? [s.after, s.before] : [s.before, s.after];
    if (now.length !== to.length || !now.every((h, p) => h === to[p] || h === from[p])) continue;
    const [old, target] = undo ? [s.moduleAfter, s.moduleBefore] : [s.moduleBefore, s.moduleAfter];
    const out = target.slice();
    for (let i = 0; i < Math.min(module.length, old.length, out.length); i++) if (module[i] !== old[i]) out[i] = module[i];
    return out;
  }
  return null;
}
