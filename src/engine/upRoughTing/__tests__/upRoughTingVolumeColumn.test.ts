/** The volume column of a Ting note, from the cell through the app's replayer, UpRoughTingSynth, the real worklet and the wasm. */
import { beforeAll, describe, expect, it } from 'vitest';
import { installRealWebAudio } from '@/test/audio/realWebAudio';
import { startWorklet } from '@engine/__tests__/workletHarness';
import { compressProject } from '@/lib/projectCompression';
import type { TingSongMessages } from '../../../../tools/ting-song-messages';

const PAD = 25; // the note of pad 0, MIDI 36
const RATE = 48000, TONE = 24000, EVERY = 8, ROW = 0.12; // a note each EVERY rows, seconds a row at 125 BPM and speed 6
const tone = Int16Array.from({ length: TONE / 10 }, (_, i) => Math.round(20000 * Math.sin((2 * Math.PI * 500 * i) / TONE)));
const pcm = Buffer.from(tone.buffer).toString('base64');
let messagesOf: (bytes: ArrayBuffer, seconds: number, passes?: number) => Promise<TingSongMessages>;

beforeAll(async () => {
  installRealWebAudio(); // before Tone
  ({ tingSongMessages: messagesOf } = await import('../../../../tools/ting-song-messages'));
}, 120_000);

/** The peak of each note, one after the other in one channel. */
async function peaks(notes: object[]): Promise<number[]> {
  const length = notes.length * EVERY, empty = { note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 };
  const rows = Array.from({ length }, (_, row) => (row % EVERY ? empty : { ...empty, note: PAD, instrument: 1, ...notes[row / EVERY] }));
  const kit = { pad: { 0: { sound: 1 } }, sounds: [{ number: 1, name: 'tone', rate: TONE, channels: 1, pcm }] };
  const song = compressProject(JSON.stringify({
    format: 'devilbox-song', version: '1.0.0', schemaVersion: 39, metadata: { id: 'x', name: 'x' }, bpm: 125, patternOrder: [0],
    patterns: [{ id: 'a', name: 'A', length, channels: [{ id: 'c', name: 'c', muted: false, solo: false, volume: 80, pan: 0, instrumentId: null, color: null, rows }] }],
    instruments: [{ id: 1, name: 'Kit', type: 'synth', synthType: 'UpRoughTing', effects: [], volume: -16, pan: 0, upRoughTing: kit }],
  }));
  const { messages } = (await messagesOf(song, 60, 1)).parts[0];
  const { upRoughTingValues } = await import('../UpRoughTingSynth');

  const clock = globalThis as { __workletClock?: number };
  clock.__workletClock = 0;
  const { proc, send } = await startWorklet('up-rough-ting', 'UpRoughTing', undefined, 'UpRoughTing', true);
  await send({ type: 'set', values: upRoughTingValues(kit as never) });
  await send({ type: 'sounds', sounds: [{ number: 1, rate: TONE, channels: 1, pcm: tone }] });
  const found = notes.map(() => 0);
  let next = 0;
  for (let at = 0; at < length * ROW * RATE; at += 128) {
    clock.__workletClock = at / RATE;
    while (next < messages.length && messages[next].at <= at / RATE) await send(messages[next++].message);
    const out = [new Float32Array(128), new Float32Array(128)];
    proc.process([], [out]);
    const n = Math.min(notes.length - 1, Math.floor(at / RATE / (EVERY * ROW)));
    for (const v of out[0]) found[n] = Math.max(found[n], Math.abs(v));
  }
  delete clock.__workletClock;
  return found;
}

describe('the volume column of an Up Rough Ting note', () => {
  it('sets how hard the pad is hit, as the volume command does, also for a delayed note; an empty column is a full hit', async () => {
    const { midiVolumeColumn } = await import('@/stores/useMIDIStore');
    const column = (velocity: number) => ({ volume: midiVolumeColumn(velocity) }), command = (eff: number) => ({ effTyp: 0xc, eff });
    const delay = { effTyp: 0xe, eff: 0xd2 };
    const names = ['empty', '127', '64', '20', 'C20 (64)', 'C0A (20)', '64 delayed', 'empty again'];
    const found = await peaks([{}, column(127), column(64), column(20), command(32), command(10), { ...column(64), ...delay }, {}]);
    const dB = found.map((v) => 20 * Math.log10(v / found[0]));
    console.log(names.map((name, i) => `${name}: peak ${found[i].toFixed(4)}, ${dB[i].toFixed(2)} dB`).join('\n'));
    expect(found[0]).toBeGreaterThan(0.05);
    expect(dB[1]).toBeCloseTo(0, 1);
    // Points of the velocity curve in upRoughTingPlay.test.ts: 16 = -15.4 dB, 32 = -9.8, 64 = -4.5
    expect(Math.abs(dB[2] + 4.5)).toBeLessThan(0.5);
    expect(dB[3]).toBeLessThan(-9.8);
    expect(dB[3]).toBeGreaterThan(-15.4);
    expect(dB[2]).toBeCloseTo(dB[4], 1);
    expect(dB[3]).toBeCloseTo(dB[5], 1);
    expect(dB[6]).toBeCloseTo(dB[2], 1);
    expect(dB[7]).toBeCloseTo(0, 1);
  }, 120_000);
});
