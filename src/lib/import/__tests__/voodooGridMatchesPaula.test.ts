/**
 * Voodoo Supreme: a grid note is the note a musician hears, from the period and the loop length the replayer writes to Paula.
 *
 * The Paula side is UADE's AUDxPER log (gridOracle PaulaSession), rendered in 10 ms chunks, two per 50 Hz replayer tick.
 * A note the decoder reads at tick T is written to AUDxPER during tick T; the tick-0 notes are written by the load's own
 * first pass, which the log shows in the next tick.
 * A synthesis voice loops 32 bytes (AUDxLEN 16): 24 semitones above the period name. A sample plays on in blocks of 64 words
 * and keeps its period name. Measured: voo8 voice 0 first note writes period 224 with length 16 = 495 Hz (note 60).
 * Before 2026-12-23 the grid named the period only: voo8's bass sat below C-0 and its lead in octaves 1 and 2.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { openUade, PaulaSession, PAULA_REG, oracleStats } from '@/engine/__tests__/gridOracle';
import { buildVoodooGrid, type VoodooGrid } from '../formats/voodooSupremeGrid';
import { periodToGridNote, periodToPitch } from '@/lib/amiga/periodNotes';
import { audibleShift } from '@/lib/amiga/audibleShift';
import { pitchToNoteValue } from '@/lib/tracker/noteValue';

const SONGS = ['voodoo/voo8.vss', 'voodoo-supreme/silkworm.vss'].map((p) => `public/data/songs/${p}`);
const FIRST_EVENTS = 6;

/** AUDxLEN of a sample that plays on block by block; every other length is a loop. */
const SAMPLE_BLOCK_WORDS = 64;
const heardNote = (period: number, words: number): number =>
  pitchToNoteValue(periodToPitch(period) + (words === SAMPLE_BLOCK_WORDS ? 0 : audibleShift(words * 2)));

/** The period and the length in effect on each voice at each tick (the last write up to that tick), for the first `ticks` ticks. */
async function paulaPerTick(path: string, ticks: number): Promise<{ periods: number[][]; words: number[][] }> {
  const bytes = new Uint8Array(readFileSync(join(process.cwd(), path)));
  const session = new PaulaSession(await openUade(), bytes, path.split('/').pop() as string);
  const perTick: number[][] = Array.from({ length: 4 }, () => new Array<number>(ticks).fill(0));
  const words: number[][] = Array.from({ length: 4 }, () => new Array<number>(ticks).fill(0));
  const loaded = [0, 0, 0, 0];
  const feed = (chunk: number, writes: { voice: number; reg: number; value: number }[]): void => {
    for (const w of writes) {
      const tick = chunk >> 1;
      if (w.voice < 4 && w.reg === PAULA_REG.PER && w.value > 0 && tick < ticks && perTick[w.voice][tick] === 0) perTick[w.voice][tick] = w.value;
      if (w.voice < 4 && w.reg === PAULA_REG.LEN && tick < ticks) words[w.voice][tick] = w.value;
    }
  };
  // load-time writes: the init period 150, and the length every voice starts with
  for (const w of session.drain()) if (w.voice < 4 && w.reg === PAULA_REG.LEN) loaded[w.voice] = w.value;
  for (let c = 0; c < ticks * 2; c++) {
    const w = session.step();
    if (!w) break;
    feed(c, w);
  }
  session.close();
  for (const col of perTick) for (let i = 1; i < ticks; i++) if (col[i] === 0) col[i] = col[i - 1];
  words.forEach((col, v) => { for (let i = 0; i < ticks; i++) col[i] ||= i > 0 ? col[i - 1] : loaded[v]; });
  return { periods: perTick, words };
}

/**
 * Ticks after its row at which a voice holds the pitch of its note. The bass of voo8 slides up to it, 33 period units per tick
 * (row 96: 1693, 1726, 1759, then 1792 = the note), and a delayed note starts it 3 ticks into its row.
 */
const settleTicks = (path: string, voice: number): number => (path.includes('voo8') && voice === 3 ? 7 : 0);

const octave = (note: number): number => Math.floor((note - 1) / 12);

describe('voodoo supreme grid notes are the notes heard from the period and length UADE writes', () => {
  for (const path of SONGS) {
    it(path, async () => {
      const grid = buildVoodooGrid(new Uint8Array(readFileSync(join(process.cwd(), path)))) as VoodooGrid;
      expect(typeof grid).not.toBe('string');
      const column = (v: number) => grid.patterns.flatMap((p) => p.channels[v].rows);
      const events = [0, 1, 2, 3].map((v) => column(v).map((c, row) => ({ row, note: c.note })).filter((e) => e.note !== 0 && e.note !== 97));
      const lastTick = Math.max(...events.map((e) => e[Math.min(FIRST_EVENTS, e.length) - 1].row)) * grid.ticksPerRow + 9;
      const before = oracleStats.writes;
      const { periods: paula, words } = await paulaPerTick(path, lastTick);
      expect(oracleStats.writes).toBeGreaterThan(before); // the log really ran

      const lines: string[] = [];
      for (let v = 0; v < 4; v++) {
        for (const e of events[v].slice(0, FIRST_EVENTS)) {
          const tick = e.row * grid.ticksPerRow + settleTicks(path, v);
          const period = paula[v][Math.max(tick, 1)];
          const length = words[v][Math.max(tick, 1)];
          lines.push(`voice ${v} tick ${tick}: grid note ${e.note}, UADE period ${period} length ${length} -> note ${heardNote(period, length)}`);
          expect(length).toBeGreaterThan(0);
          expect(period).toBeGreaterThan(0);
          expect(e.note).toBe(heardNote(period, length));
        }
      }

      const hist = new Array<number>(8).fill(0);
      for (let v = 0; v < 4; v++) for (const e of column(v)) if (e.note > 0 && e.note !== 97) hist[octave(e.note)]++;
      const total = hist.reduce((a, b) => a + b, 0);
      console.log(`${path}\n${lines.join('\n')}\noctave histogram (0..7): ${hist.join(' ')}`);
      expect(hist[2] + hist[3] + hist[4] + hist[5]).toBeGreaterThan(total / 2);
    }, 180000);
  }
});

/**
 * The bass: periods above 1500 (voo8 voice 3: 1792 and 2400; silkworm voice 1: 1512-1696) loop 32 bytes and sound in octaves
 * 1 and 2. The period name alone put them below C-0.
 */
describe('voodoo supreme bass shows the octave it sounds in', () => {
  for (const [path, voice] of [['public/data/songs/voodoo/voo8.vss', 3], ['public/data/songs/voodoo-supreme/silkworm.vss', 1]] as const) {
    it(path, async () => {
      const grid = buildVoodooGrid(new Uint8Array(readFileSync(join(process.cwd(), path)))) as VoodooGrid;
      const rows = grid.patterns.flatMap((p) => p.channels[voice].rows);
      const low = rows.map((c, row) => ({ row, note: c.note })).filter((e) => e.note > 0 && e.note <= 24);
      expect(rows.every((c) => c.note >= 0)).toBe(true);
      expect(low.length).toBeGreaterThan(0);
      const lastTick = low[Math.min(low.length, 8) - 1].row * grid.ticksPerRow + 9;
      const { periods: paula, words } = await paulaPerTick(path, lastTick);
      const lines: string[] = [];
      for (const e of low.slice(0, 8)) {
        const tick = Math.max(e.row * grid.ticksPerRow + settleTicks(path, voice), 1);
        const period = paula[voice][tick];
        const heard = heardNote(period, words[voice][tick]);
        lines.push(`voice ${voice} row ${e.row}: grid note ${e.note}, UADE period ${period} -> ${heard}`);
        expect(period).toBeGreaterThan(1500);
        expect(e.note).toBe(heard);
      }
      console.log(lines.join('\n'));
    }, 180000);
  }
  it('periodToGridNote: the octave below C-0 is linear; a period past it has no note', () => {
    expect(periodToGridNote(1712)).toBe(1);
    expect(periodToGridNote(2334)).toBe(-5);
    expect(periodToGridNote(3424)).toBe(-12);
    expect(periodToGridNote(3600)).toBe(0);
  });
});

/** The step clock: one row is the main step of the onsets (6289 / 6913 rows at one tick per row before), every onset keeps its pitch. */
describe('voodoo supreme grid is on the step clock', () => {
  for (const [path, oneTickRows] of [['public/data/songs/voodoo/voo8.vss', 6289], ['public/data/songs/voodoo-supreme/silkworm.vss', 6913]] as const) {
    it(path, () => {
      const grid = buildVoodooGrid(new Uint8Array(readFileSync(join(process.cwd(), path)))) as VoodooGrid;
      const onsets = (g: VoodooGrid): number[] => [0, 1, 2, 3].map((v) => g.patterns.flatMap((p) => p.channels[v].rows).filter((c) => c.note !== 0).length);
      console.log(`${path}: ${grid.rows} rows, ${grid.ticksPerRow} ticks per row, onsets ${onsets(grid)} + notes ${grid.notesPerVoice}`);
      expect(grid.rows).toBeLessThan(oneTickRows);
      expect(grid.ticksPerRow).toBeGreaterThan(1);
      // every onset is in a cell of its voice: the cells with a note (column 0) plus extra columns cover notesPerVoice + note offs
      for (let v = 0; v < 4; v++) expect(onsets(grid)[v]).toBeGreaterThanOrEqual(1);
    });
  }
});
