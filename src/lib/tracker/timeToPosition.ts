/**
 * Song time to tracker position and back (songTimeAt): the (songPos, row) a song reaches after `ms` of playback.
 *
 * Walks the song order from the start exactly as the replayer advances it: a row lasts
 * `speed * 2.5 / bpm` seconds (ticks of 2.5/bpm), Fxx sets speed (1-31) or tempo (32+),
 * Bxx jumps to an order, Dxx breaks to a row of the next order (BCD or hex per format: flowRules).
 * A jump back to an order already played ends the walk (the song loops there), so a time
 * past the song's end holds the last row reached.
 *
 * E6x pattern loops (per channel: E60 marks the start row, E6n loops back n times) and EEx
 * pattern delay (formats per flowRules: the row lasts x extra rows of time, effects are not re-read on the
 * repeats) follow TrackerReplayer.advanceRow / processRowForSynths (pBreakFlag, pattDelTime).
 */
import { PSA_FX } from '@/lib/import/formats/commandStreamEffectGlyphs';
import { breakRow, flowEffect, flowRules, type FlowRules } from '@/lib/tracker/flowRules';
import { isPsycleSong, psycleRows } from '@/lib/tracker/psycleWalk';
import type { TrackerSong } from '@engine/TrackerReplayer';
import type { TrackerCell } from '@/types/tracker';

/** Rules when the caller passes none: a ProTracker-style Amiga song. */
const MOD_RULES: FlowRules = flowRules({ format: 'MOD' });

export type TimedSong = Pick<TrackerSong, 'initialSpeed' | 'initialBPM' | 'songPositions' | 'patterns' | 'songLength'>;

export interface SongPosition { songPos: number; pattPos: number }

/** A position with the timing in force there: speed (ticks per row) and BPM after the row's own Fxx. */
export interface SongState extends SongPosition { speed: number; bpm: number }

type EffectPair = [number | undefined, number | undefined];

export function effectsOf(cell: TrackerCell): EffectPair[] {
  const pairs: EffectPair[] = [[cell.effTyp, cell.eff]];
  const c = cell as unknown as Record<string, number | undefined>;
  for (let i = 2; i <= 8; i++) pairs.push([c[`effTyp${i}`], c[`eff${i}`]]);
  return pairs;
}

export function songPositionAtMs(song: TimedSong, ms: number, rules: FlowRules = MOD_RULES): SongPosition {
  const { songPos, pattPos } = songStateAtMs(song, ms, rules);
  return { songPos, pattPos };
}

/** songPositionAtMs plus the speed and BPM the walk holds at that row (Fxx earlier in the song). */
export function songStateAtMs(song: TimedSong, ms: number, rules: FlowRules = MOD_RULES): SongState {
  let remaining = Math.max(0, ms);
  let at: SongState = { songPos: 0, pattPos: 0, speed: song.initialSpeed || 6, bpm: song.initialBPM || 125 };
  for (const { ms: rowMs, ...row } of songRows(song, rules)) {
    at = row;
    if (remaining < rowMs) break;
    remaining -= rowMs;
  }
  return at;
}

/**
 * The way back: when the song first reaches a position, in ms from its start. A row the song skips (Dxx) gives the
 * first row it plays there. Null when the song never comes to the position.
 */
export function songTimeAt(song: TimedSong, songPos: number, pattPos: number, rules: FlowRules = MOD_RULES): (SongState & { ms: number }) | null {
  let ms = 0;
  let first: (SongState & { ms: number }) | null = null;
  for (const { ms: rowMs, ...row } of songRows(song, rules)) {
    if (row.songPos === songPos) {
      if (row.pattPos === pattPos) return { ...row, ms };
      first ??= { ...row, ms };
    }
    ms += rowMs;
  }
  return first;
}

/** Every row in the order the song plays it, with how long it lasts; Infinity when the song stops there. */
function* songRows(song: TimedSong, rules: FlowRules): Generator<SongState & { ms: number }> {
  if (isPsycleSong(song)) {
    for (const r of psycleRows(song)) yield { songPos: r.pos, pattPos: r.row, speed: r.speed, bpm: r.bpm, ms: r.seconds * 1000 };
    return;
  }
  let speed = song.initialSpeed || 6;
  let bpm = song.initialBPM || 125;
  const visited = new Set<number>();
  let songPos = 0;
  let row = 0;
  const last = Math.min(song.songLength, song.songPositions.length);
  // Replayer state: pBreakPos is shared by Dxx and E6x and reset only at an order change.
  let pBreakPos = 0;
  let pBreakFlag = false;
  let posJumpFlag = false;
  let jumpTo: number | null = null;
  let pattDelTime = 0;
  let pattDelTime2 = 0;
  let repeatingRow = false;
  let stopHere = false;
  let entered = true; // a new order position, not an E6x loop back to row 0
  const loopStart: number[] = [];
  const loopCount: number[] = [];

  // Bound the walk: a jump into the middle of an order already played could cycle without row 0.
  for (let steps = 0; songPos < last && steps < 1_000_000; steps++) {
    // The replayer plays a position without a pattern as 64 empty rows (TrackerReplayer.advanceRow).
    const pattern = song.patterns[song.songPositions[songPos]];
    const length = pattern?.length ?? 64;
    if (row === 0 && entered) {
      if (visited.has(songPos)) break;
      visited.add(songPos);
      if (rules.loopNeedsStart) loopStart.length = 0; // dss.c clears the starts at a new position
    }
    entered = false;
    if (row >= length) { songPos++; row = 0; entered = true; continue; }

    if (!repeatingRow) {
      pattern?.channels.forEach((ch, chIdx) => {
        const cell = ch.rows[row];
        if (!cell) return;
        for (const [cellTyp, cellParam] of effectsOf(cell)) {
          if (cellParam === undefined) continue;
          const [typ, param] = flowEffect(rules, cellTyp ?? 0, cellParam);
          if (typ === 0xF && param > 0) { if (param < 32) speed = param; else bpm = param; }
          else if (typ === PSA_FX.speed) { if (param > 0) speed = param; }
          else if (typ === 0xF && rules.f00Stops) stopHere = true;
          else if (typ === 0xB) { jumpTo = param; posJumpFlag = true; }
          else if (typ === 0xD) { pBreakPos = breakRow(rules, param); posJumpFlag = true; }
          else if (typ === 0xE) {
            const sub = (param >> 4) & 0xF;
            const val = param & 0xF;
            if (sub === 0x6) {
              if (val === 0) loopStart[chIdx] = row;
              else if (rules.loopNeedsStart && loopStart[chIdx] === undefined) continue;
              else if (!loopCount[chIdx]) { loopCount[chIdx] = val; pBreakPos = loopStart[chIdx] ?? 0; pBreakFlag = true; }
              else if (--loopCount[chIdx] > 0) { pBreakPos = loopStart[chIdx] ?? 0; pBreakFlag = true; }
              else { loopCount[chIdx] = 0; if (rules.loopNeedsStart) delete loopStart[chIdx]; }
            } else if (sub === 0xE && rules.patternDelay && val > 0) pattDelTime = val + 1; // FT2 / PT: x more rows
          }
        }
      });
    }

    yield { songPos, pattPos: row, speed, bpm, ms: stopHere ? Infinity : (speed * 2500) / bpm };
    if (stopHere) return; // F00: the song stops on this row

    // Row advance, in the replayer's order: row++, pattern delay, E6x loop, then order change.
    row++;
    repeatingRow = false;
    if (rules.patternDelay) {
      if (pattDelTime > 0) { pattDelTime2 = pattDelTime; pattDelTime = 0; }
      if (pattDelTime2 > 0 && --pattDelTime2 > 0) { row--; repeatingRow = true; }
    }
    if (pBreakFlag) { pBreakFlag = false; row = pBreakPos; if (rules.loopNeedsStart) pBreakPos = 0; } // FT2 alone starts the next pattern on the loop row
    if (row >= length || posJumpFlag) {
      row = pBreakPos;
      pBreakPos = 0;
      songPos = jumpTo !== null ? jumpTo : songPos + 1;
      jumpTo = null;
      posJumpFlag = false;
      repeatingRow = false;
      entered = true;
    }
  }
}
