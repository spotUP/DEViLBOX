import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseFurnaceSong, type FurnaceModule } from '../../../import/formats/FurnaceSongParser';
import { famistudioPlayerName, furnaceToFamistudio, n163ChannelsOf } from '../famistudioSong';
import { withN163 } from './n163Fixture';

const load = async (): Promise<FurnaceModule> => {
  const fur = readFileSync(path.resolve(import.meta.dirname, '../../../../../public/data/songs/furnace/nes/Famitune1.fur'));
  return parseFurnaceSong(fur.buffer.slice(fur.byteOffset, fur.byteOffset + fur.length) as ArrayBuffer);
};

const r16 = (b: Uint8Array, at: number): number => b[at] | (b[at + 1] << 8);
// waveSynth.cpp: data * 15 / max, two samples a byte, low nibble first (n163.cpp updateWave).
const pack = (smp: (i: number) => number): number[] => Array.from({ length: 16 }, (_, k) => smp(2 * k) | (smp(2 * k + 1) << 4));
const SAW = pack((i) => Math.floor(i * 15 / 31));
const SQUARE = pack((i) => (i < 16 ? 15 : 0));

describe('FamiStudio export: Namco 163 (synthetic fixture)', () => {
  it('maps the channels flag to the player build', () => {
    expect([0, 1, 2, 3, 4, 7].map((n) => n163ChannelsOf({ chipFlags: ['', `channels=${n}\n`] }))).toEqual([
      { furnace: 1, build: 1 }, { furnace: 2, build: 2 }, { furnace: 3, build: 4 }, { furnace: 4, build: 4 }, { furnace: 5, build: 8 }, { furnace: 8, build: 8 },
    ]);
    expect(n163ChannelsOf({ chipFlags: ['', ''] })).toEqual({ furnace: 8, build: 8 }); // Furnace default channels=7
  });

  it('converts NES + N163 (2 channels) for player-n163-2: 16-byte record with wave position, length and wave table', async () => {
    const song = furnaceToFamistudio(withN163(await load()), 0, 0x2000);
    const mu = song.music;
    expect([song.chip, song.n163Channels, famistudioPlayerName(song)]).toEqual(['n163', 2, 'player-n163-2']);
    const headerLen = 1 + 2 + 2 + 2 + 7 * 2 + 4;
    const base = r16(mu, 1) - headerLen;
    const expAt = r16(mu, 3) - base;
    expect(r16(mu, 7)).toBe(base + song.sizes.header + song.sizes.samples + song.sizes.envelopes); // stream 0 at bytes 7-8
    const recs = (song.sizes.header - expAt) / 16;
    expect(Number.isInteger(recs) && recs >= 1 && recs <= 32).toBe(true);
    const rec = mu.slice(expAt, expAt + 16);
    expect([rec[8], rec[9], ...rec.slice(12)]).toEqual([0, 32, 0, 0, 0, 0]); // wave position, length (samples), pad
    const tbl = r16(rec, 10) - base;
    const wave = (k: number): number[] => [...mu.slice(r16(mu, tbl + k * 2) - base, r16(mu, tbl + k * 2) - base + 16)];
    expect([wave(0), wave(1)]).toEqual([SAW, SQUARE]);
    // wave-index envelope: release lead byte (famistudio_do_n163_note_attack starts at index 1), then 0, then 1 held (0xc0 + value)
    const envAt = r16(rec, 6) - base;
    expect([...mu.slice(envAt, envAt + 3)]).toEqual([0x00, 0xc0, 0xc1]);
    expect(song.channelsWithNotes[5]).toBe(true);
    expect(song.lossy.filter((l) => l.startsWith('N163')), [...song.lossy].join(' | ')).toEqual([]);
  });

  it('without wave mode uploads only the first wave (one table entry, constant wave envelope)', async () => {
    const song = furnaceToFamistudio(withN163(await load(), 0), 0, 0x2000);
    const mu = song.music, base = r16(mu, 1) - (1 + 2 + 2 + 2 + 7 * 2 + 4), expAt = r16(mu, 3) - base;
    const rec = mu.slice(expAt, expAt + 16), tbl = r16(rec, 10) - base;
    expect([...mu.slice(r16(mu, tbl) - base, r16(mu, tbl) - base + 16)]).toEqual(SAW);
    expect([...mu.slice(r16(rec, 6) - base, r16(rec, 6) - base + 4)]).toEqual([0x00, 0xc0, 0x7f, 0]); // release lead byte, as the volume envelope
    expect(song.lossy.some((l) => l.startsWith('N163 wave macro without wave mode')), [...song.lossy].join(' | ')).toBe(true);
  });
});
