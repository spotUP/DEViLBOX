/**
 * Future Composer BSI instruments play from the keyboard: every instrument the song uses loads as a sampler holding
 * the module's own PCM (nw_fcbsi_walk's fcbsi_instrument_pcm records), with its loop.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseFCBSIFile } from '@/lib/import/formats/FCBSIParser';
import { fcBsiWalk } from '@/engine/nuade/nuadeFcBsiWalk';

const NAME = 'song.bsi';
const raw = readFileSync(`public/data/songs/future-composer-bsi/${NAME}`);
const bytes = new Uint8Array(raw);

describe('Future Composer BSI keyboard instruments', () => {
  it('every used instrument with a sample is a sampler over its module PCM and loop', async () => {
    const w = (await fcBsiWalk(bytes))!;
    expect(w.samples.length).toBe(64);
    const song = (await parseFCBSIFile(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer, NAME))!;
    const used = new Set(w.notes.map((n) => n.instrument));
    expect(used.size).toBeGreaterThan(0);
    // An instrument of length 0 starts no sample in fcbsi.c (fcbsi_start_note), so it has no PCM to play.
    const sampled = [...used].filter((i) => w.samples[i] !== null);
    expect(sampled.length).toBeGreaterThan(0);
    for (const i of sampled) {
      const s = w.samples[i]!;
      expect(s.at + s.length).toBeLessThanOrEqual(bytes.length);
      const inst = song.instruments[i];
      expect(inst.id).toBe(i + 1);
      expect(inst.synthType).toBe('Sampler');
      expect(inst.sample!.audioBuffer!.byteLength).toBeGreaterThan(s.length);
      expect(inst.sample!.loop).toBe(s.loopLength > 0 && s.loopStart + s.loopLength > 2);
      if (s.loopLength > 0) {
        expect(inst.sample!.loopEnd).toBe(s.loopStart + s.loopLength);
      } else {
        expect(inst.sample!.loopEnd).toBe(s.length);
      }
    }
  });
});
