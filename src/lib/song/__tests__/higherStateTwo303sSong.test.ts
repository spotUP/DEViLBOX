/** Higher State with one 303 per channel (tools/build-higher-state-dbx.ts): the TD-3 pattern, then the owner's sheet. */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { decompressProject } from '@/lib/projectCompression';
import { xmNoteToString } from '@/lib/xmConversions';
import { matchTB303Preset } from '@/constants/tb303Presets';
import { cellHasTd3Flag } from '@engine/td3Step';
import { savedSongToApply } from '../savedSong';

const bytes = readFileSync(join(process.cwd(), 'public/data/songs/devilbox/Josh Wink - Higher State Of Consciousness (Two 303s).dbx'));
const song = savedSongToApply(JSON.parse(decompressProject(new Uint8Array(bytes).buffer)));

describe('Higher State Of Consciousness (Two 303s).dbx', () => {
  it('plays the two patterns in turn, half the song each, each on its own 303, both with the owner\'s knobs', () => {
    const lines = song.patterns.map((p) => p.channels.map((c) => c.rows.map((r) =>
      (r.note ? xmNoteToString(r.note) + (cellHasTd3Flag(r, 1) ? 'A' : '') + (cellHasTd3Flag(r, 2) ? 'S' : '') : '.')).join(' ')));
    const silent = Array(16).fill('.').join(' ');
    expect(lines).toEqual([
      ['G-2S G-3 G-2 . . G-2 B-2 G-2 B-2 G-2 . B-2 G-2 . . B-2', silent],
      [silent, 'G-2AS E-2 G-2AS G-2S E-2 G-2 B-2 G-2 B-2 G-2AS G-2 B-2 G-2AS G-2S E-2 B-2'],
    ]);
    expect(song.order).toEqual([0, 0, 0, 0, 1, 1, 1, 1]);
    song.patterns.forEach(({ channels }, i) =>
      expect(new Set(channels[i].rows.filter((r) => r.note).map((r) => r.instrument))).toEqual(new Set([i + 1])));
    expect(song.instruments.map((i) => i.tb303!.oscillator.type)).toEqual(['sawtooth', 'square']);
    expect(matchTB303Preset(song.instruments[0].tb303)).toBe('303 Higher State');
    expect(song.instruments[1].tb303!.filter).toEqual(song.instruments[0].tb303!.filter);
    expect([song.bpm, song.speed]).toEqual([134, 6]);
    // Each 303 has its own pedal and echo; nothing on the master.
    for (const inst of song.instruments) expect(inst.effects.map((e) => e.type)).toEqual(['Distortion', 'SpaceEcho']);
    expect(song.extras!.masterEffects).toEqual([]);
  });
});
