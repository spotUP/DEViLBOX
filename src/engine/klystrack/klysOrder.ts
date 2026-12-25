/**
 * An edited order list written into a klystrack song.
 *
 * A klystrack song has no order list: every channel has its own sequence of (song row, pattern) entries, and the player
 * (mus_advance_tick, music.c) starts a pattern at the row its entry sits on and lets it run on until the channel's next
 * entry. An order position is one sequence step (klysSequenceSteps). Playing the steps in another order is moving the
 * entries that start in each step. A pattern can only start at its first row, so an order that needs a channel to enter a
 * pattern in the middle, or to stop one early, has no form in the file and is refused.
 */
import type { KlysNativeData, KlysNativeSeqEntry } from '@/types/tracker';
import { FX_LOOP_PATTERN, FX_SKIP_PATTERN, klysPlayedRows, klysSequenceSteps, klysWindowAt, walkKlysRows } from '@/components/klystrack/klysAdapter';

/** NUM_SEQUENCES of klystrack (mused.h): the most entries of one channel. */
export const KLYS_MAX_ENTRIES = 2048;
const MAX_ROW = 0xFFFF; // positions and song_length are Uint16
const FX_SET_SPEED = 0x0F00;

export type KlysReorder = Pick<KlysNativeData, 'sequences' | 'songLength' | 'loopPoint'>;

/** The entry a channel is in at `row`, and how far into it (the player's walk: the last entry at or before the row). */
function entryAt(entries: readonly KlysNativeSeqEntry[], row: number): { entry: KlysNativeSeqEntry; offset: number } | null {
  let entry: KlysNativeSeqEntry | null = null;
  for (const e of entries) if (e.position <= row && (!entry || e.position >= entry.position)) entry = e;
  return entry && { entry, offset: row - entry.position };
}

/** The song with its sequence steps played in `order` (step numbers of `native`), or why the file cannot hold it. */
export function reorderKlysSong(native: KlysNativeData, order: readonly number[]): KlysReorder | { refused: string } {
  const steps = klysSequenceSteps(native);
  if (order.length === 0) return { refused: 'a klystrack song needs at least one position' };
  if (order.some((s) => steps[s] === undefined)) return { refused: 'a klystrack position plays the patterns its channels start there, a new pattern has no place in the order' };
  if (steps[steps.length - 1] >= native.songLength) return { refused: 'this klystrack song has positions after its end' };

  const lengthOf = (s: number): number => (steps[s + 1] ?? native.songLength) - steps[s];
  const starts: number[] = [];
  let row = steps[0];
  for (const s of order) { starts.push(row); row += lengthOf(s); }
  if (row > MAX_ROW) return { refused: `a klystrack song holds at most ${MAX_ROW} rows` };

  const sequences = native.sequences.map(({ entries }) => ({
    entries: order.flatMap((s, i) => entries.filter((e) => e.position >= steps[s] && e.position < steps[s] + lengthOf(s)).map((e) => ({ ...e, position: e.position - steps[s] + starts[i] }))),
  }));
  if (sequences.some((q) => q.entries.length > KLYS_MAX_ENTRIES)) return { refused: `a klystrack channel holds at most ${KLYS_MAX_ENTRIES} patterns` };

  const commands = (p: number): number[] => native.patterns[p]?.steps.map((x) => x.command) ?? [];
  const loops = new Set(native.patterns.map((_, p) => p).filter((p) => commands(p).some((c) => (c & 0xFF00) === FX_LOOP_PATTERN)));
  const sounds = (at: ReturnType<typeof entryAt>): boolean =>
    !!at && (at.offset < (native.patterns[at.entry.pattern]?.numSteps ?? 0) || loops.has(at.entry.pattern));

  // Even and odd song rows have their own speed: a position moved by an odd number of rows would swap them.
  const swing = native.songSpeed !== native.songSpeed2 || native.patterns.some((_, p) => commands(p).some((c) =>
    (c & 0xFF00) === FX_SET_SPEED && (c & 0xF0) !== 0 && ((c >> 4) & 0xF) !== (c & 0xF)));

  const played = klysPlayedRows(native).rows;
  const skips = native.patterns.some((_, p) => commands(p).some((c) => (c & 0xFF00) === FX_SKIP_PATTERN));
  for (let i = 0; i < order.length; i++) {
    const from = steps[order[i]];
    if (swing && (from ^ starts[i]) & 1) {
      return { refused: `position ${i + 1} would start on an ${starts[i] & 1 ? 'odd' : 'even'} row, where klystrack swaps the two speeds of this song` };
    }
    if (skips) continue; // compared row by row below
    for (let ch = 0; ch < native.channels; ch++) {
      // No entry starts inside a step, so the entry at its first row is the one for all its rows.
      const was = entryAt(native.sequences[ch]?.entries ?? [], from);
      const now = entryAt(sequences[ch]?.entries ?? [], starts[i]);
      if (!sounds(was) && !sounds(now)) continue;
      if (was && now && was.offset === now.offset && was.entry.pattern === now.entry.pattern && was.entry.noteOffset === now.entry.noteOffset) continue;
      return { refused: sounds(was)
        ? `channel ${ch + 1} is in the middle of a pattern at position ${i + 1}, and klystrack can only start a pattern at its first row`
        : `a pattern of channel ${ch + 1} would play on into position ${i + 1}, where the channel is silent` };
    }
  }

  // A Skip Pattern command moves the whole song by what is left of its pattern: play the new song and compare every row.
  if (skips) {
    const at = (rows: typeof played, row: number): string => JSON.stringify(rows.get(row) ?? null);
    const now = walkKlysRows({ ...native, sequences, songLength: row }).rows;
    const lengths = order.map((s) => klysWindowAt(native, steps, steps[s]).length);
    const wrong = order.findIndex((s, i) => Array.from({ length: lengths[i] }, (_, r) => r).some((r) => at(played, steps[s] + r) !== at(now, starts[i] + r)));
    const total = lengths.reduce((n, l) => n + l, 0) + [...now.keys()].filter((r) => r < steps[0]).length;
    if (wrong >= 0 || now.size !== total) {
      return { refused: `the Skip Pattern commands of this klystrack song would make position ${(wrong >= 0 ? wrong : order.length - 1) + 1} play other rows` };
    }
  }

  // The loop start stays at its position number, like the restart position of the other formats.
  const loopStep = Math.max(0, steps.filter((s) => s <= native.loopPoint).length - 1);
  const loopAt = Math.min(loopStep, order.length - 1);
  const loopOffset = native.loopPoint - steps[loopStep];
  const loopPoint = native.loopPoint < steps[0] ? native.loopPoint : starts[loopAt] + (loopOffset < lengthOf(order[loopAt]) ? loopOffset : 0);
  return { sequences, songLength: row, loopPoint };
}
