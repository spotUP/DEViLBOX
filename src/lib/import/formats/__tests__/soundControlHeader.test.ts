/**
 * Sound Control header: the version is the word at 0x20 and the speed the word at 0x22 (nuade soundcontrol.c
 * identify_module, load_module). Read two bytes too late, a 4.0/5.0 module took its speed for the version and ran at
 * speed 6: the shipped template (speed 115) was drawn 19 times too slow, and a module with speed 2 was read as 3.x.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import type { TrackerSong } from '@/engine/TrackerReplayer';
import { NuadeHeadless } from '@/engine/nuade/nuadeHeadless';
import { isSoundControlFormat, parseSoundControlFile, soundControlStepMs } from '../SoundControlParser';

const load = (path: string): Uint8Array => new Uint8Array(readFileSync(path));
const TEMPLATE = 'public/templates/soundControl.sc';
const V3 = 'public/data/songs/soundcontrol/north_sea_inferno.sc';
const withWord = (bytes: Uint8Array, at: number, word: number): Uint8Array => {
  const out = bytes.slice();
  new DataView(out.buffer).setUint16(at, word);
  return out;
};
const rowMs = (s: TrackerSong): number => (s.initialSpeed * 2500) / s.initialBPM;
const songMs = (s: TrackerSong): number => s.patterns.reduce((n, p) => n + p.length, 0) * rowMs(s);
const notes = (s: TrackerSong): number[][][] => s.patterns.map((p) => p.channels.map((c) => c.rows.map((r) => r.note)));

/** Milliseconds until the real player starts the song over (render flag 1). */
async function playedMs(bytes: Uint8Array): Promise<number> {
  const nu = await NuadeHeadless.create(48000);
  nu.open(bytes, 'x.sc', 'soundcontrol');
  nu.start(0);
  let frames = 0;
  while (frames < 48000 * 120) {
    const r = nu.render(480, true);
    frames += r.frames;
    if (r.flags & 1 || !r.frames) break;
  }
  nu.close();
  return frames / 48;
}

describe('Sound Control header', () => {
  it('the template lasts as long in the grid as in the player', async () => {
    const bytes = load(TEMPLATE);
    const grid = songMs(parseSoundControlFile(bytes, 'x.sc')!);
    const played = await playedMs(bytes);
    expect(played).toBeLessThan(119000);
    expect(Math.abs(grid - played)).toBeLessThan(100);
  });

  it('the speed never decides the version', () => {
    const empty = load(TEMPLATE);
    const layout = parseSoundControlFile(empty, 'x.sc')!.uadePatternLayout!;
    const bytes = layout.growCell!(empty, 0, 2, 1, { note: 37, instrument: 1, volume: 64, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 });
    if (typeof bytes === 'string') throw new Error(bytes);
    const slow = parseSoundControlFile(withWord(bytes, 0x22, 2), 'x.sc')!;
    const song = parseSoundControlFile(bytes, 'x.sc')!;
    expect(slow.patterns[0].channels[1].rows[2].note).toBe(37);
    expect(notes(slow)).toEqual(notes(song));
    expect(rowMs(slow) / rowMs(song)).toBeCloseTo(115 / 2, 6);
    const v3 = load(V3);
    expect(notes(parseSoundControlFile(withWord(v3, 0x22, 115), 'x.sc')!)).toEqual(notes(parseSoundControlFile(v3, 'x.sc')!));
  });

  it('a version the player refuses is refused', () => {
    expect(isSoundControlFormat(load(V3))).toBe(true);
    expect(isSoundControlFormat(withWord(load(V3), 0x20, 3))).toBe(false);
    expect(isSoundControlFormat(withWord(load(TEMPLATE), 0x20, 2))).toBe(false);
  });

  it('4.0 steps speed / 187 a tick, 5.0 speed / 184', () => {
    expect(soundControlStepMs(54544, true, 187)).toBe(20);
    expect(soundControlStepMs(25572, true, 184)).toBe(20);
  });
});
