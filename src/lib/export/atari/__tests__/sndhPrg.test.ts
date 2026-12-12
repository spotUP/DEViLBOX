import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'fs';
import { join } from 'path';
import { packSndhPrg, readSndhInfo, sndhPrgRefusal, SNDH_WORK_BSS } from '../sndhPrg';

const CORPUS = join(__dirname, '../../../../../public/data/songs/sndh');
const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((n) => (statSync(join(dir, n)).isDirectory() ? files(join(dir, n)) : [join(dir, n)]));

describe('SNDH -> Atari ST .prg', () => {
  it('packs every corpus SNDH on its own driver, or refuses it with a reason', () => {
    const all = files(CORPUS);
    let packed = 0; const refused: string[] = [];
    for (const f of all) {
      const sndh = new Uint8Array(readFileSync(f));
      const info = readSndhInfo(sndh);
      const why = sndhPrgRefusal(info);
      if (why) { refused.push(`${f}: ${why}`); continue; }
      const { prg } = packSndhPrg(sndh);
      const dv = new DataView(prg.buffer);
      expect(dv.getUint16(0)).toBe(0x601a);
      const textLen = dv.getUint32(2);
      expect(textLen % 2).toBe(0);
      expect(dv.getUint32(14)).toBe(SNDH_WORK_BSS); // driver work memory past the file
      expect(prg.length).toBe(28 + textLen + 4);
      expect(dv.getUint32(28 + textLen)).toBe(0); // no relocation
      expect(dv.getUint16(28 + 4)).toBe(info.rateHz);
      expect(dv.getUint16(28 + 6)).toBe(info.defaultSubtune);
      // The SNDH is embedded byte for byte at the runner's "sndh" label (runner is 254 bytes).
      expect(prg.subarray(28 + 254, 28 + 254 + sndh.length)).toEqual(sndh);
      packed++;
    }
    expect(all.length).toBe(222);
    expect(refused).toEqual([]);
    expect(packed).toBe(222);
  });

  it('refuses rates the 200 Hz runner cannot reach and non-SNDH data', () => {
    expect(sndhPrgRefusal({ timer: 'TA', rateHz: 400, subtunes: 1, defaultSubtune: 1 })).toMatch(/200 Hz/);
    expect(() => readSndhInfo(new Uint8Array(64))).toThrow(/Not an SNDH/);
  });
});
