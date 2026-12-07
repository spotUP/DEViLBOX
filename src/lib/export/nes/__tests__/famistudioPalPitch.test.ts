import { readFileSync } from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';
import { parseFurnaceSong } from '@lib/import/formats/FurnaceSongParser';
import { buildFamistudioRom, famistudioPlayerName, furnaceNesClock, furnaceToFamistudio, noteTablePeriod, roundOnClock, type FamistudioMeta } from '../famistudioSong';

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
});
