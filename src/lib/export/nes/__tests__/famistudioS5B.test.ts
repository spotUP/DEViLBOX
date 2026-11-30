import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseFurnaceSong, type FurnaceModule } from '../../../import/formats/FurnaceSongParser';
import type { FurnaceMacro } from '../../../import/formats/furnace/FurnaceInstrumentParser';
import { AY_SYSTEM, famistudioPlayerName, furnaceToFamistudio, NES_SYSTEM } from '../famistudioSong';

const load = async (): Promise<FurnaceModule> => {
  const fur = readFileSync(path.resolve(import.meta.dirname, '../../../../../public/data/songs/furnace/nes/Famitune1.fur'));
  return parseFurnaceSong(fur.buffer.slice(fur.byteOffset, fur.byteOffset + fur.length) as ArrayBuffer);
};

const macro = (code: number, data: number[]): FurnaceMacro => ({ code, length: data.length, loop: 255, release: 255, mode: 0, type: 0, delay: 0, speed: 1, data });

/** SYNTHETIC FIXTURE (in memory, no file on disk): Famitune1 (real 2A03 song) plus an AY-3-8910 system with the given
 *  chipType flag. Furnace channel 0 (pulse 1) is copied onto AY channels 5 and 7 with one new AY instrument:
 *  wave macro 3 (tone + noise) and duty macro 10 (noise period 31 - 10 = 21). AY channel 6 stays empty. */
const withAy = (m: FurnaceModule, chipType: number): FurnaceModule => {
  const ins = m.instruments.length;
  const patterns: FurnaceModule['patterns'] = new Map(m.patterns);
  m.subsongs.forEach((_, si) => {
    for (const [key, p] of m.patterns) {
      if (!key.startsWith(`${si}_0_`)) continue;
      const rows = p.rows.map((c) => ({ ...c, instrument: c.instrument >= 0 ? ins : -1 }));
      for (const ch of [5, 7]) patterns.set(`${si}_${ch}_${key.slice(`${si}_0_`.length)}`, { ...p, channel: ch, rows });
    }
  });
  const add = <T,>(a: T[], ch5: T, empty: T): T[] => [...a.slice(0, 5), ch5, empty, ch5];
  return {
    ...m, patterns, chans: 8, systemLen: 2, systems: [NES_SYSTEM, AY_SYSTEM], systemChans: [5, 3],
    chipFlags: [m.chipFlags?.[0] ?? '', `chipType=${chipType}\n`],
    instruments: [...m.instruments, { name: 'AY', type: 6, macros: [macro(0, [15]), macro(3, [3]), macro(2, [10])], samples: [], wavetables: [] }],
    subsongs: m.subsongs.map((s) => ({ ...s, orders: add(s.orders, s.orders[0], Array(s.ordersLen).fill(0)), effectColumns: add(s.effectColumns, s.effectColumns[0], 1), channelNames: add(s.channelNames, '', ''), channelShortNames: add(s.channelShortNames, '', '') })),
  };
};

const r16 = (b: Uint8Array, at: number): number => b[at] | (b[at + 1] << 8);

describe('FamiStudio export: Sunsoft 5B (synthetic fixture)', () => {
  it('converts NES + AY chipType=2 for player-s5b: +2 header bytes, 16-byte expansion record', async () => {
    const song = furnaceToFamistudio(withAy(await load(), 2), 0, 0x2000);
    const mu = song.music;
    expect([song.chip, famistudioPlayerName(song)]).toEqual(['s5b', 'player-s5b']);
    const headerLen = 1 + 2 + 2 + 2 + 8 * 2 + 4;
    const base = r16(mu, 1) - headerLen;
    const expAt = r16(mu, 3) - base;
    expect((expAt - headerLen) % 8).toBe(0); // 2A03 records (8 bytes) sit between the header and the expansion table
    expect(r16(mu, 5)).toBe(base + song.sizes.header - 4); // sample table pointer moved to bytes 5-6
    expect(r16(mu, 7)).toBe(base + song.sizes.header + song.sizes.samples + song.sizes.envelopes); // stream 0 at bytes 7-8
    const recs = (song.sizes.header - expAt) / 16; // one record per instrument key (volume bake, tick phase copies)
    expect(Number.isInteger(recs) && recs >= 1 && recs <= 32).toBe(true);
    const rec = mu.slice(expAt, expAt + 16);
    const envAt = (k: number): number => r16(rec, k * 2) - base;
    expect([...mu.slice(envAt(3), envAt(3) + 4)]).toEqual([0xc0, 0x7f, 0, 0]); // mixer: tone + noise on = 0
    expect([...mu.slice(envAt(4), envAt(4) + 4)]).toEqual([0xc0 + 21, 0x7f, 0, 0]); // noise period 31 - 10
    expect([...rec.slice(10)]).toEqual([0, 0, 0, 0, 0, 0]); // no hardware envelope shape / period, pad
    // Chip-keyed volume: 5B channel 7 plays 0-15 like channel 5 (no VRC6 saw 0x55 shift, no /4 of the volume column), so both
    // streams hold the same ops; only the absolute jump addresses inside them differ.
    const st = (c: number): number[] => [...mu.slice(r16(mu, 7 + c * 2) - base, r16(mu, 7 + c * 2) - base + song.sizes.streams[c])];
    expect(song.channelsWithNotes[5]).toBe(true);
    const [a, b] = [st(5), st(7)];
    expect(b.length).toBe(a.length);
    expect(b.slice(0, 2)).not.toEqual([0x55, 1]);
    const at = a.findIndex((x, k) => x !== b[k]); // first difference: the address of a 0x41 (count, address lo, hi) back-reference
    expect([at > 0, a[at - 2]]).toEqual([true, 0x41]);
  }, 120_000);

  it('keeps a plain AY-3-8910 (chipType 0) lossy and the 2A03 header unchanged', async () => {
    const song = furnaceToFamistudio(withAy(await load(), 0), 0, 0x2000);
    expect([song.chip, famistudioPlayerName(song)]).toEqual([undefined, 'player']);
    expect(song.lossy.some((l) => l.startsWith(`expansion chip system ${AY_SYSTEM}`))).toBe(true);
    const base = r16(song.music, 1) - (1 + 2 + 2 + 5 * 2 + 4);
    expect(r16(song.music, 3)).toBe(base + song.sizes.header - 4);
    expect(r16(song.music, 5)).toBe(base + song.sizes.header + song.sizes.samples + song.sizes.envelopes);
  }, 120_000);

  it('maps every chip to its player', () => {
    expect(['vrc6', 'mmc5', 's5b', 'vrc7', 'fds'].map((chip) => famistudioPlayerName({ chip: chip as 'vrc6' }))).toEqual(['player-vrc6', 'player-mmc5', 'player-s5b', 'player-vrc7', 'player-fds']);
    expect(famistudioPlayerName({ chip: 'vrc6', fme7: true })).toBe('player-vrc6w');
    expect(famistudioPlayerName({ chip: 'n163', n163Channels: 4 })).toBe('player-n163-4');
    expect(famistudioPlayerName({ fme7: true })).toBe('player-fme7');
  });
});
