import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'fs';
import { join } from 'path';
import { packSndhPrg, readSndhInfo, RUNNER_LENGTH, sndhPrgRefusal, SNDH_WORK_BSS } from '../sndhPrg';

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
      expect(dv.getUint32(10)).toBe(SNDH_WORK_BSS); // ph_blen: driver work memory past the file, cleared by TOS
      expect(dv.getUint32(14)).toBe(0); // ph_slen: no symbol table, so the relocation long follows TEXT
      expect(prg.length).toBe(28 + textLen + 4);
      // Runner gives the TPA back (Mshrink, $4A) before SNDH init, or a driver's GEMDOS Malloc returns 0 and it writes to $0.
      expect(Buffer.from(prg.subarray(28, 28 + RUNNER_LENGTH)).includes(Buffer.from([0x2f, 0x3c, 0x00, 0x4a, 0x00, 0x00, 0x4e, 0x41]))).toBe(true);
      expect(dv.getUint32(28 + textLen)).toBe(0); // no relocation
      expect(dv.getUint16(28 + 4)).toBe(info.rateHz);
      expect(dv.getUint16(28 + 6)).toBe(info.defaultSubtune);
      // The SNDH is embedded byte for byte at the runner's "sndh" label; the player screen data follows it.
      expect(prg.subarray(28 + RUNNER_LENGTH, 28 + RUNNER_LENGTH + sndh.length)).toEqual(sndh);
      const datOff = dv.getUint32(28 + 8);
      expect(datOff).toBe(RUNNER_LENGTH + sndh.length + (sndh.length & 1));
      expect(datOff + dv.getUint32(28 + 12)).toBe(textLen);
      packed++;
    }
    expect(all.length).toBe(222);
    expect(refused).toEqual([]);
    expect(packed).toBe(222);
  }, 180_000); // packs 222 SNDH files; 30 s default runs out under load

  it('refuses rates the 200 Hz runner cannot reach and non-SNDH data', () => {
    expect(sndhPrgRefusal({ timer: 'TA', rateHz: 400 })).toMatch(/200 Hz/);
    expect(() => readSndhInfo(new Uint8Array(64))).toThrow(/Not an SNDH/);
  });
});
