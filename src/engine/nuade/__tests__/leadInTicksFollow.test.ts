/**
 * A player that runs some ticks before it reads row 0 (uadePlayerFirstTick): the row shown is the row it reads. The nuade follow
 * left those ticks out, so the playhead ran ahead of the sound by them, on every row of the song (Jeroen Tel: a whole row).
 *
 * On the first tick of each row that holds a note, the voice reports that note. The players number notes differently, so the
 * distance to the grid's number is the most frequent one of the song.
 *
 * FCBSI is the counter-case: fcbsi_start sets speed_counter to 0 and fcbsi_tick steps the voices when it drops below 0, so the
 * player reads its first row on tick 0 and the grid must not wait. The player starts the tune the grid shows: a file of
 * several tunes opens on the first one that sounds (Desire). A song with its samples in a second file gets that file.
 *
 * Thomas Hermann and MusicMaker's 4 voice replayer are called for more than the sequencer (envelope timer, audio block, the
 * second half of a tick that starts samples): the player counts its sequencer ticks itself (nuade-wasm/patches/0015).
 * MusicMaker reads its first row on tick 0, and a grid row is two of its ticks whatever speed the grid shows.
 *
 * Sound Player reads row 0 on its sixth tick. Jesper Olsen's LollyPop routine steps on a fraction (jo_accumulate), so its rows
 * last 3, 3, 3, 2 ... ticks: with 3 for every row the playhead fell further behind the sound the longer the song played.
 * That routine reads the row and leaves the voice (jo_c_tick, `continue` after step_track): the period, from which the
 * player reports its note, is written on the next tick.
 */
import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { parseModuleToSong } from '@/lib/import/parseModuleToSong';
import { GridFollow, songTickGrid, type GridFollowPosition } from '@/engine/replayer/tickGridFollow';
import { musicMakerNoteOf } from '@/lib/import/formats/MusicMakerParser';
import { NUADE_FORMATS } from '../nuadeFormats';
import { NuadeHeadless } from '../nuadeHeadless';

const RATE = 48000;
const SECONDS = 40;
/** The sample file of a song that keeps its samples apart: the local file, and the name the player asks for. */
const SAMPLES: Record<string, { path: string; name: string }> = {
  paulrobotham: { path: 'public/data/songs/paul-robotham/mdtest.ssd', name: 'dawnpatrol-sad.SSD' },
  scottjohnston: { path: 'public/data/songs/scott-johnston/smp.awesome', name: 'smp.awesome' },
  thomashermann: { path: 'public/data/songs/thomas-hermann/Thomas Hermann/smp.blueangel69', name: 'smp.blueangel69' },
};
/** The note a voice reports, as a grid note, where the player's numbers are not semitones (MusicMaker: 16 to an octave, 12 up). */
const NOTE_OF: Record<string, (note: number) => number> = { musicmaker: (n) => musicMakerNoteOf(Math.max(0, n - 12)) };

/** Ticks from the read of a row to the tick on which the player reports its note, where that is not the same tick. */
const REPORTED_AFTER: Record<string, number> = { jesperolsen: 1 };

/** The share of the notes shown that the player starts on that tick, with and without the lead-in. */
async function shares(id: string, path: string): Promise<{ first: number; follow: number; without: number; notes: number }> {
  const bytes = new Uint8Array(readFileSync(path));
  const name = path.split('/').pop()!;
  const samples = SAMPLES[id] && { name: SAMPLES[id].name, data: new Uint8Array(readFileSync(SAMPLES[id].path)) };
  const companions = samples && new Map([[samples.name, samples.data.slice().buffer]]);
  const song = await parseModuleToSong(new File([bytes.slice()], name), undefined, undefined, undefined, companions);
  const nu = await NuadeHeadless.create(RATE);
  nu.clearFiles();
  if (samples) nu.addFile(samples.name, samples.data);
  nu.open(bytes, name, id);
  expect(nu.start(song.fileSubsongs?.current ?? 0)).toBe(true);
  const ticks: number[][] = [];
  for (let frame = 0; frame < RATE * SECONDS;) {
    const r = nu.render(240, true);
    frame += r.frames;
    const s = nu.snapshot(frame);
    if (s) ticks[s.row * Math.max(1, s.speed) + s.tick] ??= s.voices.map((v) => (NOTE_OF[id] ? NOTE_OF[id](v.note) : v.note));
    if (r.flags & 1 || r.frames === 0) break;
  }
  nu.close();
  const share = (firstTick: number | undefined): { share: number; notes: number } => {
    const follow = new GridFollow();
    follow.setGrid({ ...songTickGrid(song), firstTick });
    let at: GridFollowPosition = { songPos: 0, row: 0, ticks: 0 };
    follow.onPosition((p) => { at = p; });
    const distances = new Map<number, number>();
    let notes = 0, before = '';
    ticks.forEach((_, tick) => {
      const voices = ticks[tick + (REPORTED_AFTER[id] ?? 0)];
      if (!voices) return;
      if (tick < (firstTick ?? 0)) return;
      follow.followTicks(tick);
      const now = `${at.songPos}:${at.row}`;
      if (now === before) return;
      before = now;
      const pattern = song.songPositions[at.songPos]!;
      song.patterns[pattern]!.channels.forEach((c, ch) => {
        const cell = c.rows[at.row]!;
        if (cell.note < 1 || cell.note > 96 || voices[ch] === undefined) return;
        notes++;
        const d = voices[ch]! - cell.note - (song.uadePatternLayout?.playTranspose?.(pattern, at.row, ch) ?? 0);
        distances.set(d, (distances.get(d) ?? 0) + 1);
      });
    });
    return { share: Math.max(0, ...distances.values()) / Math.max(1, notes), notes };
  };
  const withLeadIn = share(songTickGrid(song).firstTick);
  return { first: songTickGrid(song).firstTick ?? 0, follow: withLeadIn.share, notes: withLeadIn.notes, without: share(0).share };
}

describe('the row shown counts the ticks a player runs before row 0', () => {
  it.each(['jeroentel', 'stevebarrett', 'fcbsi', 'paulrobotham', 'desire', 'thomashermann', 'musicmaker',
    'soundcontrol', 'wallybeben', 'andersoland', 'scottjohnston', 'jesperolsen'])('%s', async (id) => {
    const path = NUADE_FORMATS[id]!.corpus.find((p) => existsSync(p))!;
    const r = await shares(id, path);
    console.log(`[lead-in] ${id} ${path}: first ${r.first}, ${r.notes} notes, ${r.follow.toFixed(3)} on their tick, ${r.without.toFixed(3)} without the lead-in`);
    if (id === 'fcbsi' || id === 'musicmaker' || id === 'jesperolsen') expect(r.first).toBe(0);
    else expect(r.first).toBeGreaterThan(0);
    expect(r.notes).toBeGreaterThan(20);
    expect(r.follow).toBeGreaterThan(0.9);
  }, 120000);
});
