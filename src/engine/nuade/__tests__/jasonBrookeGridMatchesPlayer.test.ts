/**
 * Pac-Land showed a few bogus rows of its first jingle and nothing of its other nine songs, and note-offs were left out.
 * Every song of the four files plays headless in the real player: each grid note is the note the player holds on that
 * step, the player starts no note the grid lacks, the row shown holds it, and the song ends where the grid ends.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { GridFollow, songTickGrid, type GridFollowPosition } from '@engine/replayer/tickGridFollow';
import { buildJasonBrookeGrid, jasonBrookeSubsongCount } from '@/lib/import/formats/JasonBrookeGrid';
import { parseJasonBrookeFile } from '@/lib/import/formats/JasonBrookeParser';
import { NuadeHeadless } from '../nuadeHeadless';

const SONGS = join(__dirname, '../../../../public/data/songs/jason-brooke');
const RATE = 48000;

/** `late`: ticks from a step to the tick its sound changes on (version A ticks its voices before its sequencer). */
const FILES: Array<[name: string, songs: number, late: number]> = [
  ['feud pal.jb', 1, 0], ['pacland.jb', 10, 0], ['world darts.jb', 2, 0], ['ikari warriors.jb', 3, 1],
];
const CASES = FILES.flatMap(([name, songs, late]) => Array.from({ length: songs }, (_, song) => ({ name, songs, song, late })));

describe('Jason Brooke: the pattern grid is what the player plays', () => {
  it.each(CASES)('$name song $song', async ({ name, songs, song, late }) => {
    const bytes = new Uint8Array(readFileSync(join(SONGS, name)));
    expect(jasonBrookeSubsongCount(bytes)).toBe(songs);
    const grid = buildJasonBrookeGrid(bytes, song)!;
    const parsed = await parseJasonBrookeFile(bytes.slice().buffer, name, { count: songs, current: song, fileName: name });
    const follow = new GridFollow();
    follow.setGrid(songTickGrid(parsed));
    let at: GridFollowPosition = { songPos: 0, row: 0, ticks: 0 };
    follow.onPosition((p) => { at = p; });

    const stepTicks = grid.rowTicks / grid.rowSteps;
    const ticks = Math.floor(grid.steps * stepTicks);
    const played: { notes: number[]; samples: number[]; row: number }[] = [];
    const nu = await NuadeHeadless.create(RATE);
    nu.open(bytes, name, 'jasonbrooke');
    expect(nu.start(song)).not.toBe(false);
    for (let frame = 0; played.length < ticks + 50;) {
      const r = nu.render(240, true);
      frame += r.frames;
      const s = nu.snapshot(frame);
      if (s) {
        const tick = s.row * Math.max(1, s.speed) + s.tick;
        follow.followTicks(tick);
        played[tick] ??= { notes: s.voices.map((v) => v.note), samples: s.voices.map((v) => v.instrument), row: at.row };
      }
      if (r.flags & 1 || !r.frames) break;
    }
    nu.close();

    const wrong: string[] = [];
    let checked = 0;
    grid.placements.forEach((events, voice) => {
      for (const e of events) {
        const tick = Math.floor(e.step * stepTicks);
        const p = played[tick];
        if (!p) { wrong.push(`voice ${voice} step ${e.step}: not played`); continue; }
        const row = Math.floor(e.step / grid.rowSteps);
        const cell = parsed.patterns[0]!.channels[voice]!.rows[row];
        if (cell?.note !== e.note) wrong.push(`voice ${voice} step ${e.step}: cell ${cell?.note}, decoded ${e.note}`);
        if (!e.off && p.notes[voice] !== e.raw) wrong.push(`voice ${voice} step ${e.step}: plays ${p.notes[voice]}, grid ${e.raw}`);
        const shown = played[tick + late]?.row;
        if (shown !== undefined && shown !== row) wrong.push(`voice ${voice} step ${e.step}: row ${shown} shown, not ${row}`);
        checked++;
      }
      // A note change in the player is a note of the grid.
      const starts = new Set(events.map((e) => Math.floor(e.step * stepTicks)));
      for (let t = 1; t < Math.min(played.length, ticks); t++) {
        if (played[t] && played[t - 1] && played[t]!.notes[voice] !== played[t - 1]!.notes[voice] && !starts.has(t)) wrong.push(`voice ${voice} tick ${t}: plays ${played[t]!.notes[voice]}, no grid row`);
      }
    });
    expect(wrong.slice(0, 5)).toEqual([]);
    expect(checked).toBeGreaterThan(0);
    expect(played.length - 1).toBe(ticks); // the player's loop or stop
  }, 120000);
});
