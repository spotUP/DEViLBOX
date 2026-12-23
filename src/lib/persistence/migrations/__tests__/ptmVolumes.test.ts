import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { decodePTM } from '@/lib/import/formats/PTMParser';
import { baselineOf } from '@/lib/song/gridBaseline';
import { songFile } from '@/test/songPath';
import { migratePtmVolumes } from '../ptmVolumes';

function saved() {
  const file = new Uint8Array(readFileSync(songFile('rew_vibr.ptm'))).slice().buffer;
  const fresh = decodePTM(file, 'rew_vibr.ptm').patterns;
  const patterns = structuredClone(fresh);
  patterns.forEach((p) => p.channels.forEach((c) => c.rows.forEach((cell) => { if (cell.volume) cell.volume -= 0x10; })));
  return { engine: { libopenmptFileData: file }, fresh, patterns, baseline: baselineOf(patterns) };
}

describe('a saved PTM song opens with the volumes its module plays', () => {
  it('equals a fresh load, and a second run changes nothing', () => {
    const s = saved();
    expect(s.patterns).not.toEqual(s.fresh);
    for (let run = 0; run < 2; run++) {
      migratePtmVolumes(s.patterns, s.engine, s.baseline);
      expect(s.patterns).toEqual(s.fresh);
      expect(s.baseline).toEqual(baselineOf(s.fresh));
    }
  });

  it('a volume the user typed stays', () => {
    const s = saved();
    const cell = s.patterns[0].channels[0].rows[0];
    cell.volume = 0x4F;
    migratePtmVolumes(s.patterns, s.engine, s.baseline);
    expect(cell.volume).toBe(0x4F);
  });
});
