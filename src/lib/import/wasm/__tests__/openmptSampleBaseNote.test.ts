/**
 * An IT/XM/S3M sample plays at its own rate (c5Speed) on OpenMPT C-5, which
 * the grid shows as note 49 (C-4). The Sampler instrument built from it must
 * play that grid note at rate 1, the rate libopenmpt plays it at: a base
 * note of C5 played every keyboard preview and the analyzer's register an
 * octave low (bookworm's pads read as an octave under their bass).
 */
import { describe, it, expect } from 'vitest';
import { loadCorpusSong } from '@/bridge/analysis/__tests__/classifierCorpus';
import { samplePlaybackRate } from '@engine/samplePlaybackRate';

describe('OpenMPT sample base note', () => {
  it('bookworm (IT): the drum written at C-5 in the IT plays its sample at rate 1', async () => {
    const song = await loadCorpusSong('src/__tests__/fixtures/classifier-corpus/bookworm-skaven.it');
    const kick = song.instruments.find((i) => i.id === 5)!; // "Book Slap 1.BD", every hit written at IT C-5
    const written = song.patterns.flatMap((p) => p.channels.flatMap((c) => c.rows)).filter((r) => r.instrument === 5 && r.note > 0 && r.note < 97);
    expect(written.filter((r) => r.note === 49).length).toBeGreaterThan(written.length / 2);
    expect(samplePlaybackRate(kick, 49)).toBe(1);
  });
});
