import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'fs';
import { join } from 'path';
import { packQuartetPrg, quartetPrgRefusal, relocOffsets, QUARTET_TEXT_LEN } from '../quartetPrg';
import { quartetStReplay } from '../quartetStReplay';
import { findQuartetSamples } from '@/lib/import/formats/QuartetParser';

const CORPUS = join(__dirname, '../../../../../public/data/songs/quartet-st');
const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((n) => (statSync(join(dir, n)).isDirectory() ? files(join(dir, n)) : [join(dir, n)]));
const STUB_LEN = 98;
const FLOOR = 565; // 571 songs: 565 packed + 6 non-200 Hz refused
const same = (a: Uint8Array, b: Uint8Array): boolean => Buffer.from(a).equals(Buffer.from(b));

describe('Quartet ST -> Atari ST .prg on the original player', () => {
  const orig = quartetStReplay();

  it('finds a .4v song\'s own <name>.set bank before the shared SMP.set', () => {
    const own = new Uint8Array([1, 2, 3]).buffer; const shared = new Uint8Array([9]).buffer;
    const comp = new Map([['SMP.set', shared], ['dir/TK E.set', own], ['Other.set', shared]]);
    expect([...(findQuartetSamples('TK E.4v', comp) ?? [])]).toEqual([1, 2, 3]);
    expect([...(findQuartetSamples('Lone.4v', comp) ?? [])]).toEqual([9]);
  });

  it('ships the original player program unchanged', () => {
    const dv = new DataView(orig.buffer);
    expect(dv.getUint16(0)).toBe(0x601a);
    expect(dv.getUint32(2)).toBe(QUARTET_TEXT_LEN);
    expect(dv.getUint32(28 + QUARTET_TEXT_LEN)).toBe(0x1a);
    expect(orig[orig.length - 1]).toBe(0);
  });

  it('packs every corpus song with its sample bank, or refuses a non-200 Hz song', () => {
    const songs = files(CORPUS).filter((f) => /\.4v$|\/qts\.[^/]*$/i.test(f));
    let packed = 0; let refused = 0;
    for (const f of songs) {
      const song = new Uint8Array(readFileSync(f));
      const dir = f.slice(0, f.lastIndexOf('/'));
      // Only the bank candidates: reading every song file of a directory per song times the test out.
      const comp = new Map(readdirSync(dir).filter((n) => /^smp\.|\.set$|^set\.smp$/i.test(n))
        .map((n) => [n, new Uint8Array(readFileSync(join(dir, n))).buffer]));
      const set = findQuartetSamples(f.split('/').pop() ?? '', comp);
      if (!set) continue;
      if (quartetPrgRefusal(song)) { refused++; expect(() => packQuartetPrg(song, set, orig)).toThrow(/200 Hz/); continue; }
      const prg = packQuartetPrg(song, set, orig);
      const dv = new DataView(prg.buffer);
      const songLen = song.length + (song.length & 1);
      const textLen = STUB_LEN + QUARTET_TEXT_LEN + songLen + set.length + (set.length & 1);
      expect(dv.getUint16(0)).toBe(0x601a);
      expect(dv.getUint32(2)).toBe(textLen);
      expect(dv.getUint32(6) + dv.getUint32(10) + dv.getUint32(14)).toBe(0);
      expect(dv.getUint32(28 + 4)).toBe(songLen); // set offset from the song start
      // Player +0 entry (bra 0x3ba4) right after the runner; song and set follow the player text.
      expect(dv.getUint32(28 + STUB_LEN)).toBe(0x60003ba2);
      expect(same(prg.subarray(28 + STUB_LEN + QUARTET_TEXT_LEN, 28 + STUB_LEN + QUARTET_TEXT_LEN + song.length), song)).toBe(true);
      expect(same(prg.subarray(28 + textLen - set.length - (set.length & 1), 28 + textLen - (set.length & 1)), set)).toBe(true);
      // Relocation table: first fixup moved by the runner, the delta bytes kept.
      expect(dv.getUint32(28 + textLen)).toBe(0x1a + STUB_LEN);
      expect(same(prg.subarray(28 + textLen + 4), orig.subarray(28 + QUARTET_TEXT_LEN + 4))).toBe(true);
      // Every relocated player long points STUB_LEN further: the player text starts after the runner (Hatari address error without).
      const fixups = relocOffsets(orig.subarray(28 + QUARTET_TEXT_LEN));
      expect(fixups.length).toBeGreaterThan(10);
      for (const at of fixups) expect(dv.getUint32(28 + STUB_LEN + at)).toBe(new DataView(orig.buffer).getUint32(28 + at) + STUB_LEN);
      packed++;
    }
    expect(packed).toBeGreaterThanOrEqual(FLOOR);
    console.log(`quartet-st prg: ${packed} packed, ${refused} refused (non-200 Hz)`);
  });
});
