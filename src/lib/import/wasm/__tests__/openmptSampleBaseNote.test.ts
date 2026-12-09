/**
 * An IT/XM/S3M sample plays at its own rate (c5Speed) on OpenMPT C-5, which
 * the grid shows as note 49 (C-4). The Sampler instrument built from it must
 * play that grid note at rate 1, the rate libopenmpt plays it at: a base
 * note of C5 played every keyboard preview and the analyzer's register an
 * octave low (bookworm's pads read as an octave under their bass).
 */
import { describe, it, expect } from 'vitest';
import { loadCorpusSong } from '@/bridge/analysis/__tests__/classifierCorpus';
import { readFileSync } from 'node:fs';
import { samplePlaybackRate } from '@engine/samplePlaybackRate';
import * as osl from '../OpenMPTSoundlib';
import { readOpenMPTSampleConfig } from '../OpenMPTConverter';
import type { InstrumentConfig } from '@typedefs/instrument';

/** FT2's C-4 rate for a sample's relative note and finetune (1/128 semitone): what libopenmpt plays it at. */
const ft2Rate = (rel: number, ft: number) => 8363 * 2 ** ((rel * 128 + ft) / 1536);

describe('OpenMPT sample base note', () => {
  it('bookworm (IT): the drum written at C-5 in the IT plays its sample at rate 1', async () => {
    const song = await loadCorpusSong('src/__tests__/fixtures/classifier-corpus/bookworm-skaven.it');
    const kick = song.instruments.find((i) => i.id === 5)!; // "Book Slap 1.BD", every hit written at IT C-5
    const written = song.patterns.flatMap((p) => p.channels.flatMap((c) => c.rows)).filter((r) => r.instrument === 5 && r.note > 0 && r.note < 97);
    expect(written.filter((r) => r.note === 49).length).toBeGreaterThan(written.length / 2);
    expect(samplePlaybackRate(kick, 49)).toBe(1);
  });

  // XM instrument n is not sample n, and c5Speed already holds RelativeTone + FineTune:
  // before, i19 read sample 19 (8363 Hz) and i25 read sample 25 with base D#4 (3 semitones low).
  it.each([
    [19, 4, -39],
    [25, 3, 12],
  ])('banana boat (XM) i%i (rel %i, ft %i) plays grid C-4 at its libopenmpt rate', async (id, rel, ft) => {
    const buf = readFileSync('src/__tests__/fixtures/classifier-corpus/banana boat ii-jogeir liljedahl.xm');
    expect(await osl.loadModule(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength))).toBe(true);
    const smp = await osl.getInstrumentSample(id);
    const info = await osl.getSampleInfo(smp);
    expect([info.relativeTone, info.fineTune]).toEqual([rel, ft]);
    const sample = (await readOpenMPTSampleConfig(smp))!;
    expect(sample.sampleRate).toBeCloseTo(ft2Rate(rel, ft), -1);
    expect(sample.detune).toBe(0);
    expect(samplePlaybackRate({ sample } as InstrumentConfig, 49, undefined, 'XM')).toBe(1);
  });
});
