import { readFileSync } from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';
import { parseFurnaceSong } from '@lib/import/formats/FurnaceSongParser';
import { buildFamistudioRom, famistudioPlayerName, furnaceNesClock, furnaceTablePeriod, furnaceToFamistudio, noteTablePeriod, roundOnClock, type FamistudioMeta, type FamistudioSong } from '../famistudioSong';

const PAL = 4433618.75 * 3 / 8;

describe('FamiStudio PAL pitch mapping', () => {
  it('PAL clockSel=1 resolves to the PAL clock', () => {
    expect(furnaceNesClock({ chipFlags: ['clockSel=1\ncustomClock=0\n'] })).toBeCloseTo(PAL, 3);
  });
  it('the_best-1990 first pulse note (PAL period 224, tuning 436) lands on NTSC period 241, not an octave off', () => {
    const raw = 1789773 / (16 * 436 * 2 ** (1 / 12));
    expect(roundOnClock(raw, PAL) - 1).toBe(241);
    expect(Math.round((224 + 1) * 1789773 / PAL) - 1).toBe(241);
  });
  // A PAL 2A03 song is exported on the PAL player: NTSC cannot hold its periods 1906..2047 (NTSC 2052..2204 > 11 bits).
  it('a PAL 2A03 song (turtle_byte) takes player-pal: NES 2.0 PAL header, PAL note table, PAL periods', async () => {
    const ROOT = path.resolve(__dirname, '../../../../..'), DIR = path.join(ROOT, 'public/nes/famistudio');
    const buf = readFileSync(path.join(ROOT, 'public/data/songs/furnace/nes/turtle_byte.fur'));
    const m = await parseFurnaceSong(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer);
    const song = furnaceToFamistudio(m);
    expect(song.pal).toBe(true);
    expect(famistudioPlayerName(song)).toBe(song.fme7 ? 'player-fme7-pal' : 'player-pal');
    const name = famistudioPlayerName(song);
    const meta: FamistudioMeta = JSON.parse(readFileSync(path.join(DIR, `${name}.json`), 'utf8'));
    const rom = buildFamistudioRom(readFileSync(path.join(DIR, `${name}.nes`)), meta, song);
    expect([rom[7] & 0x0c, rom[12]]).toEqual([0x08, 1]); // NES 2.0, timing byte 12 = 1 (PAL)
    // The table in the ROM is the PAL one at the song's A-4: period = round(PAL clock / (16 f)) - 1, clamped to 11 bits.
    const a4 = m.tuning || 440, want = Array.from({ length: 97 }, (_, i) => Math.min(0x7ff, noteTablePeriod(i, a4, PAL, true)));
    expect(want[46]).toBe(Math.round(PAL / (16 * a4)) - 1);
    const bytes = [...want.map((p) => p & 0xff), ...want.map((p) => p >> 8)];
    let at = -1;
    for (let i = 16; i + bytes.length <= rom.length && at < 0; i++) if (bytes.every((b, k) => rom[i + k] === b)) at = i;
    expect(at).toBeGreaterThan(0);
    // The NTSC player refuses a PAL song (its table is the NTSC one), and an NTSC song keeps the NTSC player.
    expect(() => buildFamistudioRom(readFileSync(path.join(DIR, 'player.nes')), JSON.parse(readFileSync(path.join(DIR, 'player.json'), 'utf8')), song)).toThrow();
    expect(famistudioPlayerName({})).toBe('player');
    expect(readFileSync(path.join(DIR, 'player.nes'))[12]).toBe(0);
  });
  // one_sided_love (MMC5) and smashtv (VRC6) played whole notes one period flat or sharp of Furnace: the ROM table held exact
  // periods, Furnace halves a table of 13 rounded ones (pitchTable.cpp). C-1 to C-2 at A-440 NTSC on the 2A03:
  // 3420 3229 3047 2876 2715 2562 2419 2283 2155 2034 1920 1812 1710; bit shifted out set = round up.
  it('writes the periods of Furnace\'s rounded pitch table, not the exact ones', () => {
    const NTSC = 315e6 / 176, one = [3420, 3229, 3047, 2876, 2715, 2562, 2419, 2283, 2155, 2034, 1920, 1812];
    expect(one.map((_, i) => furnaceTablePeriod(i + 1, 0, 440, NTSC))).toEqual(one);
    expect(one.map((_, i) => furnaceTablePeriod(i + 13, 0, 440, NTSC))).toEqual([1710, 1615, 1524, 1438, 1358, 1281, 1210, 1142, 1078, 1017, 960, 906]);
    expect(noteTablePeriod(21, 440)).toBe(1077); // exact: 1077.17 - 1 = 1076
    // Between two semitones it interpolates: half way from 1078 (diff -121 >> 1 = -60) to the next note.
    expect(furnaceTablePeriod(21, 64, 440, NTSC)).toBe(1078 - 30);
    // The 12-bit VRC6 / 5B table starts an octave lower, so it rounds other notes: 4310 >> 2 = 1077.5 -> 1078, 6457 >> 2 = 1614.
    expect([furnaceTablePeriod(21, 0, 440, NTSC, 0x1000), furnaceTablePeriod(14, 0, 440, NTSC, 0x1000)]).toEqual([1078, 1614]);
    // Below the table's octave linear pitch plays the chip's limit.
    expect(furnaceTablePeriod(0, 0, 440, NTSC)).toBe(0x800);
  });
  // Measured, not computed: pulse 2 registers of Furnace dev258 (vgm export) with one E5 cell per row in turtle_byte.fur, 436 on the PAL
  // clock. 434 cells were compared, all equal; rounding the exact period is off by one on 154 of them.
  it('gives the register periods Furnace writes for notes with fine pitch', () => {
    const measured: Array<[a4: number, note: number, fine: number, period: number]> = [
      [440, 58, -31, 127], [440, 58, 0, 126], [440, 58, 3, 125], [440, 58, 23, 124], [445, 58, -32, 126],
      [445, 58, 2, 124], [445, 58, 0, 125], [436, 58, -31, 119], [436, 58, 0, 118], [436, 58, 6, 117],
      [436, 58, 30, 116], [440, 34, 32, 501], [440, 47, 32, 235], [440, 53, 32, 166], [440, 65, 32, 82],
      [440, 54, 32, 156], [440, 66, 32, 78], [440, 70, 32, 62], [440, 92, 32, 16], [440, 55, 84, 144],
      [440, 49, 12, 211], [440, 21, 116, 1022], [440, 17, 28, 1340],
    ];
    for (const [a4, note, fine, period] of measured) expect([a4, note, fine, furnaceTablePeriod(note, fine, a4, a4 === 436 ? PAL : 315e6 / 176) - 1]).toEqual([a4, note, fine, period]);
  });
  // smashtv: VRC6 pulse notes under A-1 (period 2048..3419) played period 2047, up to an octave too high.
  it('gives VRC6 pulses and 5B tones their full 12-bit period, and keeps the 2A03 at 11 bits', () => {
    const DIR = path.resolve(__dirname, '../../../../../public/nes/famistudio');
    const table = (rom: Uint8Array, want: number[], from: number): number => {
      const bytes = [...want.map((p) => p & 0xff), ...want.map((p) => p >> 8)];
      for (let i = from; i + bytes.length <= rom.length; i++) if (bytes.every((b, k) => rom[i + k] === b)) return i;
      return -1;
    };
    for (const chip of ['vrc6', 's5b'] as const) {
      const meta: FamistudioMeta = JSON.parse(readFileSync(path.join(DIR, `player-${chip}.json`), 'utf8'));
      const song = { chip, tuning: 442, music: new Uint8Array(0), dpcm: new Uint8Array(0), fme7: chip === 's5b' } as unknown as FamistudioSong;
      const rom = buildFamistudioRom(readFileSync(path.join(DIR, `player-${chip}.nes`)), meta, song);
      const NTSC = 315e6 / 176, all = Array.from({ length: 97 }, (_, i) => i);
      const at = table(rom, all.map((i) => Math.min(0x7ff, noteTablePeriod(i, 442))), 16);
      expect(at, chip).toBeGreaterThan(0);
      const tone = all.map((i) => noteTablePeriod(i, 442, NTSC, false, 0x1000));
      expect(tone[1]).toBe(Math.round(NTSC / 16 / (442 * 2 ** (-45 / 12))) - 1); // C-1: 3404, no clamp
      expect(table(rom, tone, at + 1), chip).toBeGreaterThan(at);
      if (chip === 'vrc6') expect(table(rom, all.map((i) => noteTablePeriod(i, 442, NTSC, false, 0x1000, 14)), at + 1)).toBeGreaterThan(at); // saw, tuned too
    }
  });
});
