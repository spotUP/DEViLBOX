/**
 * tools/render-song-offline.ts, a .dbx song: the Up Rough Ting gets the notes of the song through the app's own replayer
 * and synth, and what cannot be played is named. The song is made here: a tone on pad 1, patterns of 8 and 4 rows.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { installRealWebAudio } from '@/test/audio/realWebAudio';
import { compressProject } from '@/lib/projectCompression';
import { TING_FX } from '@/lib/import/formats/commandStreamEffectGlyphs';
import { RATE, level, measure, playTingSong } from '../../../tools/render-song-offline';
import type { TingSongMessages } from '../../../tools/ting-song-messages';

const TONE = 24000, HZ = 500;
const pcm = Int16Array.from({ length: TONE / 10 }, (_, i) => Math.round(20000 * Math.sin((2 * Math.PI * HZ * i) / TONE)));
const cell = (more: object = {}) => ({ note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0, ...more });
const PAD = 25; // MIDI 36
/** The rows of a channel: `at` names the cells that hold something. */
const channel = (id: number, length: number, at: Record<number, object>) =>
  ({ id: `c${id}`, name: `${id}`, muted: false, solo: false, volume: 80, pan: 0, instrumentId: null, color: null, rows: Array.from({ length }, (_, i) => cell(at[i])) });

function file(extra: object = {}): ArrayBuffer {
  const ting = { id: 1, name: 'Kit', type: 'synth', synthType: 'UpRoughTing', effects: [], volume: -16, pan: 0, upRoughTing: { pad: { 0: { sound: 1 }, 1: { sound: 1, playMode: 1 } }, sounds: [{ number: 1, name: 'tone', rate: TONE, channels: 1, pcm: Buffer.from(pcm.buffer).toString('base64') }] } };
  const other = { id: 2, name: 'Lead', type: 'synth', synthType: 'Synth', effects: [], volume: -12, pan: 0 };
  return compressProject(JSON.stringify({
    format: 'devilbox-song', version: '1.0.0', schemaVersion: 39, metadata: { id: 'x', name: 'x' }, bpm: 125, patternOrder: [1, 0],
    patterns: [
      { id: 'a', name: 'A', length: 8, channels: [
        channel(0, 8, { 0: { note: PAD, instrument: 1 }, 4: { note: PAD, instrument: 1, effTyp: 0xc, eff: 32 } }),
        channel(1, 8, { 2: { note: PAD + 1, instrument: 1, effTyp2: TING_FX.key, eff2: 72 }, 3: { note: 97 }, 5: { note: 49, instrument: 2, effTyp: 4, eff: 0x11 } }),
      ] },
      { id: 'b', name: 'B', length: 4, channels: [channel(0, 4, { 1: { effTyp: 0xf, eff: 3 } }), channel(1, 4, {})] },
    ],
    instruments: [ting, other], ...extra,
  }));
}

let messagesOf: (bytes: ArrayBuffer, seconds: number, passes?: number) => Promise<TingSongMessages>;
beforeAll(async () => {
  installRealWebAudio(); // before Tone
  ({ tingSongMessages: messagesOf } = await import('../../../tools/ting-song-messages'));
}, 300_000);

const TICK = 0.02;
const START = TICK * (6 + 3 * 3); // pattern B: one row of speed 6, then F03 makes the other three 3 ticks long

describe('the Ting part of a .dbx song', () => {
  it('sends the notes of the order at the times of the replayer', async () => {
    const { parts, notes, passes, passSeconds } = await messagesOf(file(), 10, 1);
    expect([parts.length, notes, passes]).toEqual([1, 3, 1]);
    expect(parts[0].gainDb).toBe(-6); // -16 of the instrument, +10 of the synth type
    expect(passSeconds).toBeCloseTo(START + 8 * 3 * TICK, 6);
    const played = parts[0].messages.map((m) => m.message).filter((m) => String(m.type).startsWith('note')).map((m) => [m.type, m.note, m.pitch, m.velocity, Math.round((m.time as number) / TICK)]);
    const row = (n: number): number => 15 + 3 * n; // in ticks
    expect(played).toEqual([
      ['noteOn', 36, undefined, 127, row(0)],
      ['noteOn', 37, 72, 127, row(2)],
      ['noteOff', 37, 72, undefined, row(3)], ['noteOff', 37, 72, undefined, row(3)], // the replayer releases twice on a note off
      ['noteOff', 36, undefined, undefined, row(4)],
      ['noteOn', 36, undefined, 64, row(4)],
    ]);
    expect(parts[0].messages.map((m) => m.message.type).slice(0, 2)).toEqual(['set', 'sounds']);
    expect(parts[0].messages.filter((m) => m.message.type === 'clock')).toHaveLength(12);
  }, 60_000);

  it('names what it does not play', async () => {
    const { notPlayed } = await messagesOf(file({ masterEffects: [{ id: 'm', type: 'Reverb' }] }), 10, 1);
    expect(notPlayed).toEqual(['instrument 2 Lead (Synth): 1 cells, first A channel 2 row 5', 'effect 4: 1 cells, first A channel 2 row 5', 'master effects: 1']);
  }, 60_000);

  it('plays whole passes that fit the time, and mutes as the mixer does', async () => {
    const song = await messagesOf(file({ mixer: { channels: [{ volume: 1, pan: 0, muted: true, soloed: false }, { volume: 1, pan: 0, muted: false, soloed: false }] } }), 2.6);
    expect(song.passes).toBe(3); // the first pass takes 0.78 s
    expect(song.notes).toBe(3); // one pass has one note on channel 2
  }, 60_000);

  it('the worklet sounds each note at its time, at the level of the instrument', async () => {
    const sound = await playTingSong(await messagesOf(file(), 10, 1));
    const first = sound.left.findIndex((v) => Math.abs(v) > 0.001) / RATE;
    expect(first).toBeGreaterThanOrEqual(START - 0.001);
    expect(first).toBeLessThan(START + 0.004);
    expect(sound.notes).toContain('Kit: instrument level -6.0 dB');
    const loud = level(sound, -6);
    expect(measure(loud).peakDb).toBe(-6);
    expect(loud.notes.at(-1)).toMatch(/^levelled by .* dB to a peak of -6 dB$/);
  }, 60_000);

  it('refuses a song without a Ting', async () => {
    await expect(messagesOf(file({ instruments: [] }), 1)).rejects.toThrow(/no Up Rough Ting/);
  });
});
