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
  it('every note cell names an instrument that keeps the replayer voice, and only the empty slot is silent', () => {
    const song = parseRonKlarenFile(new Uint8Array(readFileSync(SONG)), 'astra 2.rk')!;
    let notes = 0, silent = 0;
    for (const p of song.patterns) for (const ch of p.channels) for (const cell of ch.rows) {
      if (cell.note <= 0) continue;
      notes++;
      const inst = song.instruments.find((i) => i.id === cell.instrument);
      expect(inst, `cell instrument ${cell.instrument}`).toBeDefined();
      // A note on the empty slot (instrument 0 of the module, all envelope points 0) ends the note before it, so it is shown. Any other sounds.
      if (inst!.ronKlaren!.adsr.every((a) => a.point === 0)) { silent++; expect(cell.instrument).toBe(1); }
      expect(dedicatedEngineSynthType(inst!)).toBe('RonKlarenWasmSynth');
    }
    expect(notes - silent).toBeGreaterThan(0);
  });
});
