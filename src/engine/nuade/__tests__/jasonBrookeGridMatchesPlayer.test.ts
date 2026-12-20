/**
 * Pac-Land showed a few bogus rows of its first jingle and nothing of its other nine songs, and note-offs were left out.
 * Every song of the four files plays headless in the real player: each grid note is the note the player holds on that
 * step and the period it plays is that note's, the player starts no note the grid lacks, the row shown holds it, and the
 * song ends where the grid ends.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { GridFollow, songTickGrid, type GridFollowPosition } from '@engine/replayer/tickGridFollow';
import { buildJasonBrookeGrid, jasonBrookeSubsongCount } from '@/lib/import/formats/JasonBrookeGrid';
import { parseJasonBrookeFile } from '@/lib/import/formats/JasonBrookeParser';
import { periodToGridNote } from '@/lib/amiga/periodNotes';
import { NuadeHeadless } from '../nuadeHeadless';

const SONGS = join(__dirname, '../../../../public/data/songs/jason-brooke');
const RATE = 48000;

/** `late`: ticks from a step to the tick its sound changes on (version A ticks its voices before its sequencer). */
const FILES: Array<[name: string, songs: number, late: number]> = [
  ['feud pal.jb', 1, 0], ['pacland.jb', 10, 0], ['world darts.jb', 2, 0], ['ikari warriors.jb', 3, 1],
];
const CASES = FILES.flatMap(([name, songs, late]) => Array.from({ length: songs }, (_, song) => ({ name, songs, song, late })));

/**
 * The player state (JbPlayer in third-party/nuade/include/nuade/players/jasonbrooke.h, wasm32): the snapshot has no
 * period. The note read beside it is held against the snapshot's, so a moved struct fails here and not as a wrong pitch.
 * Version B keeps a vibrato running into the next note, whose period then starts up to 5 units off its pitch: the
 * vibrato's own offset (jb_b.c `vibrato`: sum - depth / 2) is taken off the period, nothing else.
 */
const VOICES = [{ at: 236, size: 68, note: 20, period: 46 }, { at: 556, size: 56, note: 12, period: 24 }];
function readVoices(nu: NuadeHeadless, buf: number): { notes: number[]; periods: number[] } {
  const size = nu.m._nw_state_size();
  nu.m._nw_state_read(0, size, buf);
  const state = new DataView(nu.m.HEAPU8.buffer, buf, size);
  const version = state.getUint32(16, true);
  const l = VOICES[version]!;
  const at = [0, 1, 2, 3].map((v) => l.at + v * l.size);
  const vibrato = (o: number) => (version === 1 && state.getUint8(o) & 0x40 ? state.getUint8(o + 19) - (state.getUint8(o + 17) >> 1) : 0);
  return { notes: at.map((o) => state.getUint8(o + l.note)), periods: at.map((o) => state.getUint16(o + l.period, true) - vibrato(o)) };
}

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
    const played: { notes: number[]; samples: number[]; songPos: number; row: number; frame: number; state: ReturnType<typeof readVoices> }[] = [];
    const nu = await NuadeHeadless.create(RATE);
    nu.open(bytes, name, 'jasonbrooke');
    expect(nu.start(song)).not.toBe(false);
    const buf = nu.m._malloc(nu.m._nw_state_size());
    for (let frame = 0; played.length < ticks + 50;) {
      const r = nu.render(240, true);
      frame += r.frames;
      const s = nu.snapshot(frame);
      if (s) {
        const tick = s.row * Math.max(1, s.speed) + s.tick;
        follow.followTicks(tick);
        played[tick] ??= { notes: s.voices.map((v) => v.note), samples: s.voices.map((v) => v.instrument), songPos: at.songPos, row: at.row, frame, state: readVoices(nu, buf) };
      }
      if (r.flags & 1 || !r.frames) break;
    }
    nu.m._free(buf);
    nu.close();

    const wrong: string[] = [];
    let checked = 0;
    grid.placements.forEach((events, voice) => {
      for (const e of events) {
        const tick = Math.floor(e.step * stepTicks);
        const p = played[tick];
        if (!p) { wrong.push(`voice ${voice} step ${e.step}: not played`); continue; }
        const songRow = Math.floor(e.step / grid.rowSteps);
        const pos = Math.floor(songRow / 64);
        const row = songRow % 64;
        const cell = parsed.patterns[pos]!.channels[voice]!.rows[row];
        if (cell?.note !== e.note) wrong.push(`voice ${voice} step ${e.step}: cell ${cell?.note}, decoded ${e.note}`);
        if (!e.off && p.notes[voice] !== e.raw) wrong.push(`voice ${voice} step ${e.step}: plays ${p.notes[voice]}, grid ${e.raw}`);
        if (!e.off && p.state.notes[voice] !== p.notes[voice]) wrong.push(`voice ${voice} step ${e.step}: state note ${p.state.notes[voice]}, snapshot ${p.notes[voice]}`);
        const period = played[tick + late]?.state.periods[voice];
        if (!e.off && period !== undefined && periodToGridNote(period) !== e.note) wrong.push(`voice ${voice} step ${e.step}: period ${period} is note ${periodToGridNote(period)}, grid ${e.note}`);
        const shown = played[tick + late];
        if (shown && (shown.songPos !== pos || shown.row !== row)) wrong.push(`voice ${voice} step ${e.step}: position ${shown.songPos} row ${shown.row} shown, not ${pos} row ${row}`);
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
    // the song is cut into order positions of 64 rows (Pac-Land song 2 showed one position of 192 rows)
    const rows = Math.ceil(grid.steps / grid.rowSteps);
    expect(parsed.songPositions).toEqual(Array.from({ length: Math.ceil(rows / 64) }, (_, i) => i));
    expect(parsed.patterns.reduce((n, p) => n + p.length, 0)).toBe(rows);
    expect(played.length - 1).toBe(ticks); // the player's loop or stop
    // Grid time is audio time: the grid plays initialSpeed ticks a row at initialBPM (125 BPM = a 50 Hz tick), so row r
    // starts r * initialSpeed / 50 s in; the player must reach that row's tick at that point of its output (Pac-Land:
    // "the song position does not count up", 2026-12-20). Allowance: the snapshot is seen one render block late.
    const tickFrames = (RATE * 2.5) / (parsed.initialBPM ?? 125);
    const offTime: string[] = [];
    for (let r = 0; r * parsed.initialSpeed < ticks; r++) {
      const p = played[Math.floor(r * parsed.initialSpeed)];
      const due = r * parsed.initialSpeed * tickFrames;
      if (p && Math.abs(p.frame - due) > tickFrames + 240) offTime.push(`row ${r}: player at frame ${p.frame}, grid at ${due}`);
    }
    expect(offTime.slice(0, 3)).toEqual([]);
  }, 120000);
});
