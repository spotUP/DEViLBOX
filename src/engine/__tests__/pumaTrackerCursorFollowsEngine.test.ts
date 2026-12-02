/**
 * Owner report 2026-12-02: "puma is missing notes in all channels", with the grid proven equal to the notes the player
 * starts. The cursor ran on the tracker's own clock (the PumaTracker worklet posted no position) and Play at a later
 * position started the engine at the top of the song, so the notes heard landed on rows they do not belong to.
 * The worklet now posts the replayer's own order index and row, and seeks to the grid row's frame on a start away from
 * the top. Pinned here: every row the engine reports begins on the grid clock's tick for that row, and a seek to a
 * later position reports that position's first row within one tick.
 */
import { describe, it, expect } from 'vitest';
import { startWorklet, songBuffer, stereoOutputs } from './workletHarness';
import { parsePumaTrackerFile } from '@/lib/import/formats/PumaTrackerParser';
import { gridStartFrame } from '@/engine/replayer/gridStartFrame';

const PATH = 'public/data/songs/pumatracker/st-castle.puma';
const SAMPLES_PER_TICK = 48000 / 50;
const QUANTUM = 128;

type Position = { type?: string; position?: number; row?: number };

describe('PumaTracker cursor follows the replayer', { timeout: 120_000 }, () => {
  it('reports each row at the grid clock frame of that row', async () => {
    const song = await parsePumaTrackerFile(songBuffer(PATH), PATH);
    const { proc, send, posted } = await startWorklet('pumatracker', 'PumaTracker', undefined, 'Pumatracker');
    await send({ type: 'loadModule', moduleData: songBuffer(PATH) });
    const last = Math.min(4, song.songPositions.length);
    const wrong: string[] = [];
    let reports = 0;
    for (let quantum = 0; quantum < 4000; quantum++) {
      proc.process([], stereoOutputs(1));
      for (const m of posted.splice(0) as Position[]) {
        if (m.type !== 'position') continue;
        if (m.position! >= last) { quantum = Infinity; break; }
        reports++;
        const expected = gridStartFrame(song, m.position!, m.row!, 48000)!;
        const rendered = (quantum + 1) * QUANTUM;
        // The row's first tick ran inside this quantum: its start lies within the frames this quantum rendered.
        if (expected >= rendered || expected < rendered - QUANTUM - SAMPLES_PER_TICK) {
          wrong.push(`position ${m.position} row ${m.row}: reported by frame ${rendered}, grid row starts at ${expected}`);
        }
      }
    }
    expect(reports, 'rows reported').toBeGreaterThan(64);
    expect(wrong).toEqual([]);
  });

  it('a start at a later position reports that position first', async () => {
    const song = await parsePumaTrackerFile(songBuffer(PATH), PATH);
    const { proc, send, posted } = await startWorklet('pumatracker', 'PumaTracker', undefined, 'Pumatracker');
    await send({ type: 'loadModule', moduleData: songBuffer(PATH) });
    const target = Math.min(3, song.songPositions.length - 1);
    expect(target, 'fixture has several positions').toBeGreaterThan(0);
    await send({ type: 'seekFrames', frame: gridStartFrame(song, target, 0, 48000) });
    posted.splice(0);
    // The seek lands on the row's start; the replayer's tick for it runs within one tick, row 31 before it sounding on.
    for (let q = 0; q <= Math.ceil(SAMPLES_PER_TICK / QUANTUM); q++) proc.process([], stereoOutputs(1));
    const seen = (posted as Position[]).filter((m) => m.type === 'position').map((m) => [m.position, m.row]);
    expect(seen.find(([p]) => p === target), 'target position reached within one tick').toEqual([target, 0]);
    expect(seen.filter(([p]) => p !== target).every(([p, r]) => p === target - 1 && r === 31)).toBe(true);
  });
});
