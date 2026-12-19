/**
 * Speedy System and Speedy A1 System grids vs the real replayers, tick by tick (nuade C ports, Nuade.wasm). Neither player
 * reports a song position, so the test counts ticks: grid row n starts at tick n * ticks-per-row. At every tick of the
 * whole song each voice must hold the note and the sample of the last grid note that sounded on its channel, so a wrong
 * note, instrument, order entry, speed or row time shows as a mismatch from that tick on.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { NuadeHeadless } from '@/engine/nuade/nuadeHeadless';
import type { TrackerSong } from '@/engine/TrackerReplayer';
import type { TrackerCell } from '@/types';
import { parseSpeedySystemFile } from '../SpeedySystemParser';
import { parseSpeedyA1File } from '../SpeedyA1SystemParser';

const SONGS = resolve(process.cwd(), 'public/data/songs');
const RATE = 48000;
/** Both players: CIA timer 14187 at 709379 Hz (SS_TICK_LENGTH, SA1_TICK_LENGTH), not exactly 50 Hz. */
const TICK_FRAMES = RATE * 14187 / 709379;

const FORMATS = [
  {
    player: 'speedysystem', dir: 'speedy-system',
    // SnareDrum.ss is a sample that shares the extension: no SPEEDY-SYSTEM magic
    isSong: (b: Uint8Array) => String.fromCharCode(...b.subarray(0, 13)) === 'SPEEDY-SYSTEM',
    parse: parseSpeedySystemFile,
    // second byte 0xFF stops the voice, a sample number above 0x30 leaves it stopped: the old note stays (ss_module.c ss_cell_start)
    sounds: (c: TrackerCell) => c.note > 0 && c.eff !== 0xff && c.instrument > 0,
  },
  {
    player: 'speedya1system', dir: 'speedy-a1-system', isSong: () => true,
    parse: async (b: ArrayBuffer, n: string) => parseSpeedyA1File(b, n),
    sounds: (c: TrackerCell) => c.note > 0 && c.instrument > 0,
  },
];

async function check(h: NuadeHeadless, bytes: Uint8Array, name: string, player: string, song: TrackerSong, sounds: (c: TrackerCell) => boolean) {
  h.open(bytes, name, player);
  if (!h.start(0)) throw new Error(`nuade refused ${name}`);
  const mismatches: string[] = [];
  const held = Array.from({ length: 4 }, () => ({ note: -1, instrument: -1 }));
  // sample in the middle of each tick
  let frame = 0, ticks = 0, notes = 0;
  for (const pos of song.songPositions) {
    const pattern = song.patterns[pos];
    for (let row = 0; row < pattern.length; row++) {
      for (let tick = 0; tick < song.initialSpeed; tick++) {
        const middle = Math.round((ticks + 0.5) * TICK_FRAMES);
        h.render(middle - frame);
        frame = middle;
        const s = h.snapshot(frame);
        if (!s) throw new Error(`no snapshot ${name}`);
        for (let ch = 0; ch < 4; ch++) {
          const cell = pattern.channels[ch].rows[row];
          if (tick === 0 && sounds(cell)) { held[ch] = { note: cell.note - 1, instrument: cell.instrument - 1 }; notes++; }
          const v = s.voices[ch];
          if (held[ch].note < 0) continue;
          if ((v.note !== held[ch].note || v.instrument !== held[ch].instrument) && mismatches.length < 10) {
            mismatches.push(`${pos}:${row}.${tick} ch${ch} grid ${held[ch].note}/${held[ch].instrument} player ${v.note}/${v.instrument}`);
          }
        }
        ticks++;
      }
    }
  }
  h.close();
  return { mismatches, ticks, notes };
}

describe.each(FORMATS)('$player grid matches the nuade replayer per tick', ({ player, dir, isSong, parse, sounds }) => {
  const names = readdirSync(resolve(SONGS, dir)).filter((f) => !f.startsWith('.') && isSong(new Uint8Array(readFileSync(resolve(SONGS, dir, f))))).sort();

  it('finds its songs', () => expect(names.length).toBeGreaterThan(0));

  it.each(names)('%s', async (name) => {
    const bytes = new Uint8Array(readFileSync(resolve(SONGS, dir, name)));
    const song = await parse(bytes.slice().buffer, name);
    const r = await check(await NuadeHeadless.create(RATE), bytes, name, player, song, sounds);
    console.log(`TICKEXACT ${player} ${name}: ticks=${r.ticks} notes=${r.notes} mismatches=${r.mismatches.length}`);
    expect(r.mismatches).toEqual([]);
    expect(r.notes).toBeGreaterThan(1000);
  }, 300_000);
});
