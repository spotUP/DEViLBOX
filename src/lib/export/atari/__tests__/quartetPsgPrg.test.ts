import { describe, it, expect } from 'vitest';
import { RUNNER_LENGTH } from '../sndhPrg';
import { readdirSync, readFileSync, statSync } from 'fs';
import { join } from 'path';
import { packQuartetPsgPrg, QUARTET_PSG_RATE_HZ } from '../quartetPsgPrg';
import { quartetSongBases } from '@/lib/import/formats/quartetPsgGrid';

const CORPUS = join(__dirname, '../../../../../public/data/songs/quartet-psg');
const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((n) => (statSync(join(dir, n)).isDirectory() ? files(join(dir, n)) : [join(dir, n)]));
const RUNNER = RUNNER_LENGTH; // sndhPrgStub.s
const ADAPTER = 12;
/** Target of the bra.w at `at` in the TEXT segment. */
const bra = (dv: DataView, at: number): number => {
  expect(dv.getUint16(28 + at)).toBe(0x6000);
  return at + 2 + dv.getInt16(28 + at + 2);
};

describe('Quartet PSG -> Atari ST .prg on the song\'s own original driver', () => {
  it('packs every song of every corpus file; runner init/exit/play reach the driver\'s +0/+8/+4', () => {
    const sqts = files(CORPUS).filter((f) => /\.sqt$/i.test(f));
    let packed = 0;
    for (const f of sqts) {
      const sqt = new Uint8Array(readFileSync(f));
      const songs = quartetSongBases(sqt).length;
      expect(songs, f).toBeGreaterThan(0);
      for (let s = 0; s < songs; s++) {
        const prg = packQuartetPsgPrg(sqt, s);
        const dv = new DataView(prg.buffer);
        expect(dv.getUint16(28 + 4)).toBe(QUARTET_PSG_RATE_HZ);
        expect(dv.getUint16(28 + 6)).toBe(s); // d0 for the driver's init, 0-based
        const drv = RUNNER + ADAPTER;
        expect(bra(dv, RUNNER)).toBe(drv);
        expect(bra(dv, RUNNER + 4)).toBe(drv + 8);
        expect(bra(dv, RUNNER + 8)).toBe(drv + 4);
        expect(Buffer.from(prg.subarray(28 + drv, 28 + drv + sqt.length)).equals(Buffer.from(sqt))).toBe(true);
        packed++;
      }
      expect(() => packQuartetPsgPrg(sqt, songs)).toThrow(/outside/);
    }
    expect(sqts.length).toBeGreaterThanOrEqual(6);
    console.log(`quartet-psg prg: ${sqts.length} files, ${packed} songs packed`);
  });

  it('refuses a file without the driver entry table', () => {
    expect(() => packQuartetPsgPrg(new Uint8Array(0x100), 0)).toThrow(/entry table/);
  });
});
