import { describe, it, expect } from 'vitest';
import { RUNNER_LENGTH } from '../sndhPrg';
import { readdirSync, readFileSync, statSync } from 'fs';
import { basename, join } from 'path';
import { findSpecialFxStEntries, findSpecialFxStMusicEnable, packSpecialFxStPrg, SPECIAL_FX_ST_RATE_HZ } from '../specialFxStPrg';

const CORPUS = join(__dirname, '../../../../../public/data/songs/special-fx-st');
const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((n) => (statSync(join(dir, n)).isDirectory() ? files(join(dir, n)) : [join(dir, n)]));
const RUNNER = RUNNER_LENGTH; // sndhPrgStub.s
const ADAPTER = 12;
const bra = (dv: DataView, at: number): number => {
  expect(dv.getUint16(28 + at)).toBe(0x6000);
  return at + 2 + dv.getInt16(28 + at + 2);
};

/**
 * Entries proven by objdump against the eagleplayer's Init (lbC000226) and Play (lbC000462); for Pushover the driver's
 * own bra.w table at +6 (play) and +$a (init) points at the same routines. Every other corpus file addresses its
 * variables with abs.l game addresses (thoughts/shared/research/2026-12-12-rom-export-gaps.md, special-fx-st table).
 */
const PUSHOVER = { init: 0x21e, play: 0x46e, exit: 0x37c, songs: 1 };
const EXPECTED: Record<string, { init: number; play: number; exit: number; songs: number }> = {
  'wildwheels title.doda': { init: 0x1de, play: 0x306, exit: 0x2b6, songs: 1 },
  'wildwheels jingles.doda': { init: 0x1dc, play: 0x304, exit: 0x2b4, songs: 4 },
  'pushover menu.doda': { init: 0x21e, play: 0x452, exit: 0x36e, songs: 1 },
  ...Object.fromEntries(['aztec', 'castle', 'dungeon', 'electro', 'greek', 'japanese', 'mechanic', 'option', 'prize', 'space', 'toxcity']
    .map((n) => [`pushover ${n}.doda`, PUSHOVER])),
};

describe('Special FX ST -> Atari ST .prg on the replay ripped with the song', () => {
  const all = files(CORPUS);

  it('finds the entries in exactly the 14 position-independent builds and refuses the other 23', () => {
    expect(all.length).toBe(37);
    const found = Object.fromEntries(all.map((f) => [basename(f), findSpecialFxStEntries(new Uint8Array(readFileSync(f)))]));
    for (const [name, at] of Object.entries(found)) expect(at, name).toEqual(EXPECTED[name] ?? null);
    for (const f of all.filter((f) => !EXPECTED[basename(f)])) {
      expect(() => packSpecialFxStPrg(new Uint8Array(readFileSync(f)), 0)).toThrow(/fixed game addresses/);
    }
  });

  it('packs every song; runner init/exit/play reach the driver\'s init/reset/play, d0 is 1-based', () => {
    let packed = 0;
    for (const f of all.filter((f) => EXPECTED[basename(f)])) {
      const doda = new Uint8Array(readFileSync(f));
      const at = EXPECTED[basename(f)];
      for (let s = 0; s < at.songs; s++) {
        const dv = new DataView(packSpecialFxStPrg(doda, s).buffer);
        expect(dv.getUint16(28 + 4)).toBe(SPECIAL_FX_ST_RATE_HZ);
        expect(dv.getUint16(28 + 6)).toBe(s + 1);
        const drv = RUNNER + ADAPTER;
        expect(bra(dv, RUNNER)).toBe(drv + at.init);
        expect(bra(dv, RUNNER + 4)).toBe(drv + at.exit);
        expect(bra(dv, RUNNER + 8)).toBe(drv + at.play);
        // The module verbatim except the game's music-enable byte (Pushover $01, Wild Wheels $02), set to play.
        const enable = findSpecialFxStMusicEnable(doda);
        expect(enable, f).toBe(basename(f).startsWith('pushover') ? 1 : 2);
        const want = Buffer.from(doda);
        want[enable] |= 1;
        expect(Buffer.from(dv.buffer, 28 + drv, doda.length).equals(want)).toBe(true);
        packed++;
      }
      expect(() => packSpecialFxStPrg(doda, at.songs)).toThrow(/outside/);
    }
    expect(packed).toBe(17);
  });
});
