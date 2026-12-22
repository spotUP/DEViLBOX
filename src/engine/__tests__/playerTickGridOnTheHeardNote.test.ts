/**
 * A player-tick grid row starts when its notes are heard (owner 2026-12-12, eco.gray after 215eab4cad: "no drift but
 * audio and video is still offset", the row lit before its notes sounded; newtek.bsi after 452cb82187 the same). Runs
 * the real UADE worklet and WASM block by block and maps the player tick count after each block to a row the way
 * UADEEngine.subscribeToCoordinator does (playerTickGridPosition on the played rows). Every note of a shown row must
 * then be heard at the row (plus its EDx delay): a Paula note start of that voice (the worklet's per-voice counters,
 * block resolution 2.7 ms), at the period of the grid's note where the format plays the note as written.
 *
 * The check goes from the grid to Paula, because what Paula starts is not always a note:
 * - Fred Gray (nuade fredgray.c): a note sets the voice's pitch and restarts envelope and vibrato (track, note_start).
 *   The sound's own commands switch the wave on later ticks, which Paula shows as more starts inside the note, and
 *   move the pitch (octave steps, drums at a fixed pitch), so only the starts are compared here. The notes themselves
 *   are compared with the player in fredGrayGridMatchesPlayer.test.ts. Voices with a note on every row start at every
 *   row, so the wrong grids of this case are two ticks off, not a row.
 * - Future Composer BSI (nuade fcbsi.c, fcbsi_start_note): a note on an instrument of length 0 starts nothing, so only
 *   notes on an instrument with a sample are compared. In newtek.bsi that is instrument 1.
 */
import { describe, it, expect } from 'vitest';
import { join } from 'node:path';
import { readFileSync } from 'node:fs';
import { startWorklet, songBuffer, stereoOutputs } from './workletHarness';
import { parseFredGrayFile } from '@/lib/import/formats/FredGrayParser';
import { parseSteveBarrettFile } from '@/lib/import/formats/SteveBarrettParser';
import { parseFCBSIFile } from '@/lib/import/formats/FCBSIParser';
import { playerTickGridPosition, type TickGrid } from '@/lib/tracker/tickGridPosition';
import { songTickGrid } from '@engine/replayer/tickGridFollow';
import { NOTE_OFF_VALUE } from '@/lib/tracker/noteValue';
import { periodToGridNote } from '@/lib/amiga/periodNotes';
import { uadePlayerHint } from '@/lib/import/uadePlayerHint';
import { uadeTransform } from '@/engine/uade/UADEEngine';
import type { TrackerSong } from '@/engine/TrackerReplayer';

const SR = 48000;
const BLOCK = 128;
/** A start this close to the row counts as heard at it: 5 ms. */
const LATE_FRAMES = SR * 0.005;

type Case = {
  name: string; path: string; seconds: number;
  parse: (buf: ArrayBuffer, file: string) => TrackerSong | null | Promise<TrackerSong | null>;
  /** Every Paula start is a note (no wave switches inside a note), so each one must have its cell. */
  startsAreNotes?: boolean;
  /** The sound moves the pitch from its first tick: compare starts only, and prove the check with this many ticks off. */
  soundMovesPitch?: number;
};
const CASES: Case[] = [
  { name: 'Fred Gray', path: 'public/data/songs/fred-gray/eco.gray', seconds: 20, soundMovesPitch: 2, parse: parseFredGrayFile },
  { name: 'Future Composer BSI', path: 'public/data/songs/future-composer-bsi/newtek.bsi', seconds: 80, startsAreNotes: true, parse: parseFCBSIFile },
  { name: 'Steve Barrett', path: 'public/data/songs/steve-barrett/street_fighter.sb', seconds: 20, parse: parseSteveBarrettFile },
];

interface Heard { voice: number; row: number; frame: number }

/** The grid's notes as the playhead shows them, and what Paula did. */
async function listen(c: Case) {
  const file = c.path.split('/').pop()!;
  const song = (await c.parse(new Uint8Array(readFileSync(join(process.cwd(), c.path))).slice().buffer as ArrayBuffer, file))!;
  const grid: TickGrid = {
    speed: song.initialSpeed, songPositions: song.songPositions, patternLengths: song.patterns.map((p) => p.length),
    loopFrom: song.restartPosition ?? 0, passTicks: song.uadePassTicks, firstTick: song.uadePlayerFirstTick,
  };
  const played = songTickGrid(song).played;
  if (played) grid.played = played;

  const { proc, send } = await startWorklet('uade', 'UADE', async (code) => uadeTransform(code), 'UADE');
  await send({ type: 'load', buffer: songBuffer(c.path), filenameHint: uadePlayerHint(file), skipScan: true, subsong: 0, pinSubsong: false });
  await send({ type: 'play' });
  const w = proc._wasm as {
    _uade_wasm_get_note_start_counts(p: number): void; _uade_wasm_get_channel_snapshot(p: number): void;
    _uade_wasm_get_player_tick_count(): number; _malloc(n: number): number; HEAPU32: Uint32Array;
  };
  const counts = w._malloc(16), snapshot = w._malloc(64);

  const visits: { tick: number; songPos: number; row: number }[] = []; // a shown row and the tick count that showed it
  const tickFrame: number[] = [];                                     // tick count -> first frame of its first block
  const starts: number[][] = [[], [], [], []];
  const periods: number[][] = [[], [], [], []];                       // per block
  let lastKey = -1, lastTick = 0;
  let prev = [0, 0, 0, 0];
  for (let frame = 0; frame < SR * c.seconds; frame += BLOCK) {
    proc.process([], stereoOutputs(9));
    const ticks = w._uade_wasm_get_player_tick_count();
    while (lastTick < ticks) tickFrame[++lastTick] = frame;
    if (ticks > 0) {
      const at = playerTickGridPosition(ticks, grid);
      const k = at.songPos * 10_000 + at.row;
      if (k !== lastKey) { lastKey = k; visits.push({ tick: ticks, songPos: at.songPos, row: at.row }); }
    }
    w._uade_wasm_get_note_start_counts(counts);
    w._uade_wasm_get_channel_snapshot(snapshot);
    const now = Array.from(w.HEAPU32.subarray(counts >> 2, (counts >> 2) + 4));
    for (let v = 0; v < 4; v++) {
      if (now[v] > prev[v]) starts[v].push(frame);
      periods[v].push(w.HEAPU32[(snapshot >> 2) + v * 4]);
    }
    prev = now;
  }

  const startsAt = (v: number, frame: number) => starts[v].some((s) => s >= frame - BLOCK && s <= frame + LATE_FRAMES);
  /** Every note of the shown rows with whether it is heard there; `late` shows each row that many rows late (negative: early). */
  const notes = (late: number, ticksOff = 0): (Heard & { heard: boolean })[] => {
    const out: (Heard & { heard: boolean })[] = [];
    // The first shown row is lit before the player's first note, so it has no start of its own to compare.
    for (let i = Math.max(1, 1 - late); i < visits.length && i + late < visits.length; i++) {
      const pattern = song.patterns[song.songPositions[visits[i].songPos]];
      for (let v = 0; v < Math.min(4, pattern.channels.length); v++) {
        const cell = pattern.channels[v].rows[visits[i].row];
        if (!cell?.note || cell.note === NOTE_OFF_VALUE) continue;
        if (c.startsAreNotes && song.instruments[(cell.instrument ?? 0) - 1]?.synthType !== 'Sampler') continue;
        const delay = cell.effTyp === 0x0e && cell.eff >> 4 === 0x0d ? cell.eff & 0x0f : 0;
        const frame = tickFrame[visits[i + late].tick + delay + ticksOff];
        if (frame === undefined || frame / BLOCK + 2 >= periods[v].length) continue;
        // The period is read two blocks on: the interrupt that wrote it has ended by then.
        const heard = startsAt(v, frame) && (c.soundMovesPitch !== undefined || periodToGridNote(periods[v][frame / BLOCK + 2]) === cell.note);
        out.push({ voice: v, row: i, frame, heard });
      }
    }
    return out;
  };
  return { notes, starts, firstNoteRow: tickFrame[visits[1].tick] };
}

const share = (list: { heard: boolean }[]) => list.filter((n) => n.heard).length / list.length;

describe('player-tick grid rows start when their notes are heard', { timeout: 300_000 }, () => {
  for (const c of CASES) {
    it(`${c.name}: the notes of the row the playhead shows are heard as it starts`, async () => {
      const { notes, starts, firstNoteRow } = await listen(c);
      const onTime = notes(0), off = c.soundMovesPitch;
      const late = off ? notes(0, off) : notes(1), early = off ? notes(0, -off) : notes(-1);
      const lastQuarter = onTime.slice(-Math.ceil(onTime.length / 4));
      const missed = onTime.filter((n) => !n.heard);
      console.info(`[heardNote] ${c.name}: ${onTime.length} notes, heard at their row ${share(onTime).toFixed(3)}, last quarter ${share(lastQuarter).toFixed(3)}, wrong grid late ${share(late).toFixed(3)}, early ${share(early).toFixed(3)}; missed (voice/row) ${missed.slice(0, 12).map((n) => `${n.voice}/${n.row}`).join(' ')}`);
      expect(onTime.length).toBeGreaterThan(40);
      expect(share(onTime)).toBeGreaterThan(0.9);
      expect(share(lastQuarter)).toBeGreaterThan(0.9);
      expect(share(late), 'a late grid must fail').toBeLessThan(0.7);
      expect(share(early), 'an early grid must fail').toBeLessThan(0.7);
      if (c.startsAreNotes) {
        const lost = starts.flatMap((list, v) => list.filter((s) => s >= firstNoteRow
          && !list.includes(s - BLOCK) // one start can count in two blocks that follow each other
          && !onTime.some((n) => n.voice === v && s >= n.frame - BLOCK && s <= n.frame + LATE_FRAMES)).map((s) => `${v}@${s}`));
        expect(lost, 'a heard note without a cell').toEqual([]);
      }
    });
  }
});
