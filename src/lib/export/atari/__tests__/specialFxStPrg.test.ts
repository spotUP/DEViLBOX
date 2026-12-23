import { describe, it, expect } from 'vitest';
import { RUNNER_LENGTH } from '../sndhPrg';
import { readdirSync, readFileSync, statSync } from 'fs';
import { basename, join } from 'path';
import { findSpecialFxStEntries, findSpecialFxStMusicEnable, packSpecialFxStPrg, SPECIAL_FX_ST_RATE_HZ, specialFxStCommandTableRepair } from '../specialFxStPrg';

const CORPUS = join(__dirname, '../../../../../public/data/songs/special-fx-st');
const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((n) => (statSync(join(dir, n)).isDirectory() ? files(join(dir, n)) : [join(dir, n)]));
const RUNNER = RUNNER_LENGTH; // sndhPrgStub.s
const bra = (dv: DataView, at: number): number => {
  expect(dv.getUint16(28 + at)).toBe(0x6000);
  return at + 2 + dv.getInt16(28 + at + 2);
};

/**
 * [init, play, exit, songs, game address of the module's first byte], read from the disassembly. Per-tick proof that the
 * packed program writes the YM as the replay at its game address does: tools/special-fx-st-check/check.mts.
 */
type Entry = [init: number, play: number, exit: number, songs: number, gameBase: number];
const same = (names: string[], e: Entry): Record<string, Entry> => Object.fromEntries(names.map((n) => [`${n}.doda`, e]));
const robocop2 = (gameBase: number): Entry => [0x1cc, 0x332, 0x2e6, 2, gameBase];
const EXPECTED: Record<string, Entry> = {
  'wildwheels title.doda': [0x1de, 0x306, 0x2b6, 1, 0],
  'wildwheels jingles.doda': [0x1dc, 0x304, 0x2b4, 4, 0],
  'pushover menu.doda': [0x21e, 0x452, 0x36e, 1, 0],
  ...same(['aztec', 'castle', 'dungeon', 'electro', 'greek', 'japanese', 'mechanic', 'option', 'prize', 'space', 'toxcity']
    .map((n) => `pushover ${n}`), [0x21e, 0x46e, 0x37c, 1, 0]),
  'batmanthemovie.doda': [0x226, 0x444, 0x36a, 10, 0x6d400],
  'battlecommand.doda': [0x236, 0x45e, 0x37e, 1, 0x2f0c],
  'darkman.doda': [0x1fc, 0x47a, 0x35e, 4, 0x14d8a],
  'elf.doda': [0x1e8, 0x330, 0x2d2, 1, 0x41000],
  'headoverheels.doda': [0x20a, 0x458, 0x370, 8, 0x24390],
  'hudsonhawk.doda': [0x21e, 0x43c, 0x362, 15, 0x10000],
  'lostpatrol.doda': [0x20c, 0x416, 0x354, 2, 0x7d5a],
  'operationthunderbolt.doda': [0x1ce, 0x40c, 0x340, 1, 0x943c],
  'parasolstars.doda': [0x208, 0x41e, 0x348, 5, 0x4a9c],
  'robocop2 final.doda': robocop2(0x608ec),
  'robocop2 firing.doda': robocop2(0x21990),
  'robocop2 puzzle.doda': robocop2(0x154f2),
  'robocop2 river.doda': robocop2(0x4336a),
  'robocop2 tokugawa.doda': robocop2(0x4588e),
  'terminator2.doda': [0x1fc, 0x45c, 0x34e, 3, 0xc0ee],
  'lethalweapon.doda': [0x208, 0x484, 0x348, 6, 0x11f2],
  'onestepbeyond.doda': [0x226, 0x470, 0x388, 1, 0x9f6c],
  'addamsfamily.doda': [0x226, 0x462, 0x388, 11, 0x7054],
  'newzealandstory.doda': [0x220, 0x438, 0x36e, 12, 0xe800],
  'voyager.doda': [0x210, 0x454, 0x366, 1, 0],
  'hook.doda': [0x208, 0x440, 0x36a, 7, 0x42d5a],
  'navyseals.doda': [0x1fc, 0x4b6, 0x39a, 7, 0xe896],
};

/** Text offsets the .prg's GEMDOS relocation table names. */
function fixups(dv: DataView): number[] {
  let i = 28 + dv.getUint32(2);
  let at = dv.getUint32(i);
  const out: number[] = [];
  if (!at) return out;
  for (out.push(at), i += 4; dv.getUint8(i); i++) {
    if (dv.getUint8(i) === 1) at += 254;
    else out.push((at += dv.getUint8(i)));
  }
  return out;
}

describe('Special FX ST -> Atari ST .prg on the replay ripped with the song', () => {
  const all = files(CORPUS).filter((f) => f.endsWith('.doda'));

  it('finds the entries of every ripped build and refuses a file without the replay', () => {
    const found = Object.fromEntries(all.map((f) => {
      const at = findSpecialFxStEntries(new Uint8Array(readFileSync(f)));
      return [basename(f), at && [at.init, at.play, at.exit, at.songs, at.gameBase]];
    }));
    expect(found).toEqual(EXPECTED);
    expect(() => packSpecialFxStPrg(new Uint8Array(4096), 0)).toThrow(/were not found/);
  });

  it('packs every song; the runner reaches init/exit/play and every game address is relocated into the module', () => {
    let packed = 0;
    for (const f of all) {
      const doda = new Uint8Array(readFileSync(f));
      const src = new DataView(doda.buffer, doda.byteOffset, doda.length);
      const [init, play, exit, songs, gameBase] = EXPECTED[basename(f)];
      const { a6Relative, relocs } = findSpecialFxStEntries(doda)!;
      const table = specialFxStCommandTableRepair(doda);
      expect(table.entries.length, f).toBe(basename(f) === 'battlecommand.doda' ? 13 : 0);
      for (let s = 0; s < songs; s++) {
        const dv = new DataView(packSpecialFxStPrg(doda, s).buffer);
        expect(dv.getUint16(28 + 4)).toBe(SPECIAL_FX_ST_RATE_HZ);
        expect(dv.getUint16(28 + 6)).toBe(s + 1);
        const drv = RUNNER + (a6Relative ? 36 : 12);
        [init, exit, play].forEach((to, k) => {
          const at = bra(dv, RUNNER + 4 * k);
          if (!a6Relative) { expect(at).toBe(drv + to); return; }
          expect(dv.getUint16(28 + at)).toBe(0x4dfa); // lea module-gameBase(pc),a6
          expect(at + 2 + dv.getInt16(28 + at + 2)).toBe(drv - gameBase);
          expect(bra(dv, at + 4)).toBe(drv + to);
        });
        // The module, except the game's music-enable byte, the relocated addresses and the repaired command table.
        const want = Buffer.from(doda);
        want[findSpecialFxStMusicEnable(doda, gameBase)] |= 1;
        for (const o of relocs) want.writeUInt32BE(src.getUint32(o) - gameBase + drv, o);
        for (const o of table.entries) want.writeUInt16BE(src.getUint16(o) + table.by, o);
        expect(Buffer.from(dv.buffer, 28 + drv, doda.length).equals(want), f).toBe(true);
        expect(fixups(dv), f).toEqual(relocs.map((o) => drv + o));
        packed++;
      }
      expect(() => packSpecialFxStPrg(doda, songs)).toThrow(/outside/);
    }
    expect(packed).toBe(122);
  });
});
