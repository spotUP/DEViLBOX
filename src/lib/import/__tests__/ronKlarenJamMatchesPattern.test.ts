/**
 * Ron Klaren: a key on instrument N plays the module instrument the pattern plays for a cell showing N.
 * The keyboard plays config id - 1 on the replayer (rk_key) and the grid cell names a config id, so a cell
 * instrument must be the SetInstrument byte + 1, and the instrument must keep the replayer keyboard voice
 * (flattened to Sampler it played one waveform loop with no envelope; owner 2026-12-16, instrument 7).
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { parseRonKlarenFile } from '@lib/import/formats/RonKlarenParser';
import { dedicatedEngineSynthType } from '@lib/import/parsers/withFallback';

const SONG = resolve(__dirname, '../../../../public/data/songs/ron-klaren/astra 2.rk');

describe('Ron Klaren keyboard and pattern play the same instrument', () => {
  it('every note cell names a sounding instrument that keeps the replayer voice', () => {
    const song = parseRonKlarenFile(new Uint8Array(readFileSync(SONG)), 'astra 2.rk')!;
    let notes = 0;
    for (const p of song.patterns) for (const ch of p.channels) for (const cell of ch.rows) {
      if (cell.note <= 0) continue;
      notes++;
      const inst = song.instruments.find((i) => i.id === cell.instrument);
      expect(inst, `cell instrument ${cell.instrument}`).toBeDefined();
      // The parser hides notes on all-zero-envelope instruments, so a shown note's instrument sounds.
      expect(inst!.ronKlaren!.adsr.some((a) => a.point > 0)).toBe(true);
      expect(dedicatedEngineSynthType(inst!)).toBe('RonKlarenWasmSynth');
    }
    expect(notes).toBeGreaterThan(0);
  });
});
