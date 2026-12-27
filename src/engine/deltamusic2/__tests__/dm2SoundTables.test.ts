/**
 * Regression: what the replayer inside every Delta Music 2 song reads (addresses are those of that replayer).
 * The sound table wraps at 64 (0x66a), so it runs on into the next record; the table delay is a whole byte (0x624);
 * a volume that falls to the last level reads on past its table (0x6fa); a sample plays once in full before its repeat, which is set a tick later (0x4a6-0x4e4); the loop position of a
 * track counts bytes, two per entry (0x528). The player wrapped at 48, masked the delay with 7, held the last volume level, cut the sample at the
 * end of its repeat and read the loop position as entries.
 * Init (0x36c-0x3aa) gives every voice the first instrument and leaves the rest of its record as saved, so a voice
 * sounds before its first note. The player kept it silent until then.
 * A synth of length 0 writes AUDxLEN 0, 65536 words to Paula (0x662), where the player was silent. The noise goes on from
 * the seed in the file (0x3cc) and is stored high byte first (0x3e0); the player began at 0 and stored it low byte first.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { renderTicks, risingEdges, FPT, SR } from '@/engine/__tests__/keyboardPreviewHarness';
import { loadSharedWorkletScripts, startWorklet } from '@/engine/__tests__/workletHarness';
import { emscriptenTransform } from '@/components/instruments/curves/__tests__/wasmRig';

const TRACKS = 0xbca + 64 * 16 + 16;

interface Song { data: Uint8Array; view: DataView; blocks: number; first: number; inst: number; waves: number; samples: number }

/**
 * anthrox_intro.dm2 emptied: channel 1 plays block 0 once and then the empty block 1; instrument 2 is a held synth.
 * The first instrument, which every voice has until its first note, is silent. Instrument 1 is that same record: the
 * offsets start at number 1 (0x56c) and its offset is 0, so a played instrument of its own starts at number 2.
 */
async function load(edit: (song: Song) => void) {
  const data = new Uint8Array(readFileSync('public/data/songs/delta-music-2/anthrox_intro.dm2'));
  const view = new DataView(data.buffer, data.byteOffset);
  const trackBytes = [0, 1, 2, 3].map((i) => view.getUint16(TRACKS - 14 + i * 4));
  const blocks = TRACKS + trackBytes.reduce((a, b) => a + b, 0) + 4;
  const offsets = blocks + view.getUint32(blocks - 4);
  const first = offsets + 256;
  const inst = first + view.getUint16(offsets + 2);
  const waves = offsets + 256 + view.getUint16(offsets + 254) + 4;
  const samples = waves + view.getUint32(waves - 4) + 64 + 32;
  for (let at = TRACKS; at < blocks - 4; at += 2) data.set([1, 0], at);
  data[TRACKS] = 0;
  data.fill(0, blocks, offsets);
  data.set([37, 2, 0, 0], blocks);
  data.fill(0, first, first + 88);
  data.fill(0, inst, inst + 88);
  view.setUint16(inst, 16);
  data.fill(255, inst + 6, inst + 21); // full level at once, held
  for (const [wave, level] of [[1, 40], [2, 100]]) { // square waves
    const at = waves + wave * 256;
    data.fill(level, at, at + 16);
    data.fill(256 - level, at + 16, at + 32);
  }
  expect(inst).toBeGreaterThanOrEqual(first + 88); // a record of its own
  edit({ data, view, blocks, first, inst, waves, samples });
  loadSharedWorkletScripts();
  const { proc, send } = await startWorklet('deltamusic2', 'DeltaMusic2', emscriptenTransform);
  await send({ type: 'loadModule', moduleData: data.buffer });
  return { proc, send, buffer: data.buffer };
}

async function play(ticks: number, edit: (song: Song) => void): Promise<Float32Array> {
  const { proc, send } = await load(edit);
  await send({ type: 'play' });
  return renderTicks(proc, ticks);
}

const VOICE_4 = 0x954; // its record in the player, which init resets only in part

/** No note anywhere; the first instrument is a held synth, and voice 4 was saved on note 49. */
function noNotes({ data, view, blocks, first }: Song): void {
  data.fill(0, blocks, blocks + 4);
  view.setUint16(first, 16);
  data.fill(255, first + 6, first + 21);
  data[first + 39] = 255; // one table step for the whole test
  data.set([1, 2, 0xff, 1], first + 40);
  data[VOICE_4 + 28] = 49;
}

const peak = (pcm: Float32Array): number => pcm.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
/** The first tick that is louder than wave 1 can be, counted from the first sound; -1 when there is none. */
function firstLoudTick(pcm: Float32Array): number {
  const start = pcm.findIndex((v) => v !== 0), quiet = peak(pcm.subarray(start, start + 2 * FPT));
  const loud = pcm.findIndex((v) => Math.abs(v) > quiet * 1.5);
  return loud < 0 ? -1 : (loud - start) / FPT;
}

describe('Delta Music 2 tables and samples', () => {
  it('the sound table runs on to step 64, into the record that follows', async () => {
    const at = firstLoudTick(await play(70, ({ data, inst }) => {
      data.fill(1, inst + 40, inst + 88);
      data.fill(2, inst + 88, inst + 104);
    }));
    expect(at).toBeGreaterThan(47);
    expect(at).toBeLessThan(49.5);
  });

  it('a table delay above 7 is kept', async () => {
    const at = firstLoudTick(await play(40, ({ data, inst }) => {
      data[inst + 39] = 20;
      data.set([1, 2, 0xff, 1], inst + 40);
    }));
    expect(at).toBeGreaterThan(20);
    expect(at).toBeLessThan(22.5);
  });

  it('a fall to the last volume level goes on into the vibrato table', async () => {
    const pcm = await play(70, ({ data, inst }) => {
      data.set([255, 255, 0, 20, 200, 0, 20, 150, 0, 20, 100, 0, 20, 60, 0, 8, 200, 0], inst + 6);
      data.set([1, 0xff, 0], inst + 40);
    });
    expect(peak(pcm.subarray(60 * FPT)) / peak(pcm)).toBeCloseTo(50 / 63, 1); // level 200, not 60
  });

  it('a sample plays to its end before the repeat takes over', async () => {
    const pcm = await play(40, ({ data, view, inst, samples }) => {
      view.setUint16(inst, 500);
      view.setUint16(inst + 4, 1); // the usual "no repeat": one word, which the replayer clears
      data[inst + 38] = 0xff;
      data.fill(100, samples, samples + 1000);
    });
    const heard = pcm.filter((v) => Math.abs(v) > 0.01).length / SR;
    expect(heard).toBeCloseTo(1000 / (3546895 / 856), 2);
    expect(peak(pcm.subarray(30 * FPT))).toBe(0);
  });

  it('a repeat length of 0 is 65536 words: the sample again, then the samples behind it', async () => {
    let behind = 0;
    const pcm = await play(200, ({ data, view, inst, samples }) => {
      view.setUint16(inst, 500);
      view.setUint16(inst + 4, 0);
      data[inst + 38] = 0xff;
      data.fill(0, samples);
      data.fill(100, samples, samples + 1000);
      data.fill(50, data.length - 1000); // the last bytes of the module
      behind = data.length - samples;
    });
    const rate = 3546895 / 856;
    const start = pcm.findIndex((v) => v !== 0), loud = peak(pcm);
    const level = (byte: number): number => Math.abs(pcm[start + Math.round((byte / rate) * SR)]) / loud;
    expect(level(500)).toBeCloseTo(1, 1);
    expect(level(1500)).toBeCloseTo(1, 1); // second pass, the sample again
    expect(level(2500)).toBe(0); // on into the file behind it
    expect(level(1000 + behind - 500)).toBeCloseTo(0.5, 1); // the end of the module
    expect(level(1000 + behind + 500)).toBe(0); // unknown memory, silent here
  });

  it('a synth of length 0 plays 65536 words: its wave, the waves behind it, then the samples', async () => {
    let end = 0;
    const pcm = await play(200, ({ data, view, inst, waves }) => {
      view.setUint16(inst, 0);
      data.set([1, 0xff, 0], inst + 40);
      data.fill(0, waves + 256);
      data.fill(100, waves + 256, waves + 512); // wave 1
      data.fill(50, waves + 512, waves + 768); // wave 2
      data.fill(50, data.length - 1000); // the last bytes of the module
      end = data.length - waves - 256;
    });
    const rate = 3546895 / 856;
    const loud = peak(pcm);
    expect(loud).toBeGreaterThan(0);
    const start = pcm.findIndex((v) => v !== 0);
    const level = (byte: number): number => Math.abs(pcm[start + Math.round((byte / rate) * SR)]) / loud;
    expect(level(128)).toBeCloseTo(1, 1);
    expect(level(384)).toBeCloseTo(0.5, 1);
    expect(level(1000)).toBe(0); // the emptied waves
    expect(level(end - 500)).toBeCloseTo(0.5, 1);
    expect(level(end + 500)).toBe(0); // unknown memory, silent here
  });

  it.each([['0', 0], ['the one saved in the file', 0x796ea685]])('the noise in wave 0 has the bytes of the original, from seed %s', async (_, seed) => {
    const TICKS = 6;
    const pcm = await play(TICKS, ({ data, view, blocks, inst }) => {
      view.setUint32(0xbb6, seed);
      data[blocks] = 1; // period 6848: about 10 bytes a tick, no byte heard twice
      view.setUint16(inst, 32);
      data.fill(0, inst + 40, inst + 88);
    });
    // 0x3cc-0x3e6: 16 longwords a tick, high byte first
    const waves: Int8Array[] = [];
    let noise = seed;
    for (let tick = 0; tick < TICKS; tick++) {
      const wave = new DataView(new ArrayBuffer(64));
      for (let i = 0; i < 16; i++) {
        noise = ((((noise << 7) | (noise >>> 25)) + 0x6eca756d) ^ 0x9e59a92b) >>> 0;
        wave.setUint32(i * 4, noise);
      }
      waves.push(new Int8Array(wave.buffer));
    }
    let xy = 0, xx = 0, yy = 0;
    for (let i = 0; i < pcm.length; i++) {
      const byte = Math.floor((i / SR) * (3546895 / 6848));
      const expected = waves[Math.min(TICKS - 1, Math.floor(i / FPT))][byte];
      xy += pcm[i] * expected; xx += pcm[i] ** 2; yy += expected ** 2;
    }
    expect(xx).toBeGreaterThan(0);
    expect(Math.abs(xy) / Math.sqrt(xx * yy)).toBeGreaterThan(0.95);
  });

  it('a repeat that goes past the end of its sample reads on into the next one', async () => {
    const pcm = await play(60, ({ data, view, inst, samples }) => {
      view.setUint16(inst, 500);
      view.setUint16(inst + 2, 1000);
      view.setUint16(inst + 4, 500);
      data[inst + 38] = 0xff;
      data.fill(100, samples, samples + 1000);
      data.fill(50, samples + 1000, samples + 2000);
    });
    expect(peak(pcm.subarray(50 * FPT)) / peak(pcm)).toBeCloseTo(0.5, 1);
  });

  it('a track loops to its loop position, given in bytes', async () => {
    const pcm = await play(350, ({ data, view, blocks, inst }) => {
      expect([view.getUint16(TRACKS - 16), view.getUint16(TRACKS - 14)]).toEqual([36, 40]); // entry 18 of 20
      data[0xbbb] = 0; // a row every tick
      data[TRACKS + 36] = 2;
      data.set([49, 2, 0, 0], blocks + 2 * 64);
      data.set([1, 0xff, 0], inst + 40);
    });
    const edges = (from: number): number => risingEdges(pcm.subarray(from * FPT, (from + 12) * FPT));
    expect(edges(323) / edges(2)).toBeCloseTo(2, 1); // after the wrap still the octave of entry 18
  });

  it('a voice without a note yet plays the first instrument at the note saved in the file', async () => {
    const pcm = await play(50, noNotes);
    expect(Math.abs(risingEdges(pcm) - 3546895 / 428 / 32)).toBeLessThan(5); // one second at period 428, a wave of 32 bytes
  });

  it('a voice without a note yet goes on from the table step and vibrato saved in the file', async () => {
    const clean = await play(50, noNotes);
    const saved = await play(50, (song) => {
      noNotes(song);
      song.data[VOICE_4 + 23] = 1; // table step 1: the louder wave
      song.view.setUint16(VOICE_4 + 40, 428); // vibrato: period 428 + 428, an octave down
    });
    expect(peak(clean)).toBeGreaterThan(0);
    expect(peak(saved) / peak(clean)).toBeCloseTo(2.5, 1);
    expect(risingEdges(saved) / risingEdges(clean)).toBeCloseTo(0.5, 1);
  });

  it('a voice without a note yet stays silent when the first instrument is at volume 0', async () => {
    const pcm = await play(50, (song) => {
      noNotes(song);
      song.data.fill(0, song.first + 6, song.first + 21);
      song.view.setUint16(VOICE_4 + 32, 255); // a saved volume is not kept: init clears it (0x38a)
    });
    expect(peak(pcm)).toBe(0);
  });

  it('after a stop the song starts with the same voices again', async () => {
    const { proc, send } = await load(noNotes);
    await send({ type: 'play' });
    const before = renderTicks(proc, 50);
    await send({ type: 'stop' });
    await send({ type: 'play' });
    expect(peak(before)).toBeGreaterThan(0);
    expect(renderTicks(proc, 50)).toEqual(before);
  });

  it('a keyboard note does not bring in the first instrument', async () => {
    const { proc, send, buffer } = await load((song) => {
      noNotes(song);
      song.data.fill(0, song.inst + 6, song.inst + 21); // instrument 2 is silent
    });
    await send({ type: 'previewLoad', buffer });
    await send({ type: 'noteOn', key: 2, instrument: 2, note: 49 });
    expect(peak(renderTicks(proc, 30))).toBe(0);
    await send({ type: 'noteOn', key: 0, instrument: 0, note: 49 });
    expect(peak(renderTicks(proc, 30))).toBeGreaterThan(0);
  });
});
