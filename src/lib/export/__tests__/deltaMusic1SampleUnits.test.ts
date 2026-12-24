/**
 * Regression: a from-scratch Delta Music 1 export wrote the sample length in words, so the sample stopped halfway, and
 * the import doubled the loop start. The original replayer (uade players/DeltaMusic1.3) reads the length and the
 * repeat start in bytes and the repeat length in words.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import type { TrackerSong } from '@/engine/TrackerReplayer';
import { exportDeltaMusic1 } from '@/lib/export/DeltaMusic1Exporter';
import { createSamplerInstrument } from '@/lib/import/formats/AmigaUtils';
import { parseDeltaMusic1File } from '@/lib/import/formats/DeltaMusic1Parser';

const FILE = 'public/data/songs/delta-music/crusaders1.dm';
const load = () => { const b = readFileSync(FILE); return new Uint8Array(b).buffer as ArrayBuffer; };
const PCM_SLOT = 5; // the song's one sample instrument, 2164 bytes

/** Export without the loaded module's bytes, the slot holding `length` frames with this loop. */
async function roundTrip(length: number, loopStart: number, loopEnd: number) {
  const song: TrackerSong = await parseDeltaMusic1File(load(), 'crusaders1.dm');
  delete song.deltaMusic1FileData;
  const pcm = Uint8Array.from({ length }, (_, i) => (i % 100) + 1);
  song.instruments[PCM_SLOT] = createSamplerInstrument(song.instruments[PCM_SLOT].id, '', pcm, 64, 8287, loopStart, loopEnd);
  const { data, warnings } = await exportDeltaMusic1(song);
  const bytes = await data.arrayBuffer(), view = new DataView(bytes);
  let at = 104;
  for (let i = 0; i < 5 + PCM_SLOT; i++) at += view.getUint32(4 + i * 4);
  const sample = (await parseDeltaMusic1File(bytes, 'x.dm')).instruments[PCM_SLOT].sample!;
  return {
    header: [24, 26, 28].map((o) => view.getUint16(at + o)),
    frames: new DataView(sample.audioBuffer!).getUint32(40, true) / 2,
    loop: [sample.loop, sample.loopStart, sample.loopEnd],
    warnings,
  };
}

describe('Delta Music 1 sample length and loop', () => {
  it('a looped sample comes back with its whole length and its loop', async () => {
    const out = await roundTrip(2000, 600, 1800);
    expect(out.header).toEqual([2000, 600, 600]);
    expect(out.frames).toBe(2000);
    expect(out.loop).toEqual([true, 600, 1800]);
  });

  it('an unlooped sample is written as the format marks it: repeat length 1', async () => {
    const out = await roundTrip(2000, 0, 0);
    expect(out.header).toEqual([2000, 0, 1]);
    expect(out.loop[0]).toBe(false);
  });

  it('a sample longer than the replayer can play is cut, with a warning', async () => {
    const out = await roundTrip(40000, 100, 40000);
    expect(out.header).toEqual([32766, 100, 16333]);
    expect(out.frames).toBe(32766);
    expect(out.warnings.some((w) => w.includes('40000'))).toBe(true);
  });

  it('a loaded song still exports byte for byte', async () => {
    const { data } = await exportDeltaMusic1(await parseDeltaMusic1File(load(), 'crusaders1.dm'));
    expect(Buffer.from(await data.arrayBuffer()).equals(Buffer.from(load()))).toBe(true);
  });
});
