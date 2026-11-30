import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseFurnaceSong, type FurnaceModule } from '../../../import/formats/FurnaceSongParser';
import { famistudioPlayerName, furnaceToFamistudio } from '../famistudioSong';

/** REAL SONG: public/data/songs/furnace/nes/Byte-Sized Bop.fur (systems 0x06 NES + 0x9d VRC7, 11 channels).
 *  OPLL instruments: 0 = preset 2, 3 = custom patch (preset 0), 4 = preset 9. */
const load = async (): Promise<FurnaceModule> => {
  const fur = readFileSync(path.resolve(import.meta.dirname, '../../../../../public/data/songs/furnace/nes/Byte-Sized Bop.fur'));
  return parseFurnaceSong(fur.buffer.slice(fur.byteOffset, fur.byteOffset + fur.length) as ArrayBuffer);
};

const r16 = (b: Uint8Array, at: number): number => b[at] | (b[at + 1] << 8);

/** Custom patch registers $00-$07 as Furnace opll.cpp commitState packs them (independent copy of the formula). */
const opllRegs = (fm: NonNullable<FurnaceModule['instruments'][number]['fm']>): number[] => {
  const [mo, ca] = fm.operators;
  const r01 = (o: typeof mo): number => ((o.am ? 1 : 0) << 7) | ((o.vib ? 1 : 0) << 6) | (((o.ssg ?? 0) & 8) << 2) | ((o.ksr ? 1 : 0) << 4) | o.mult;
  return [r01(mo), r01(ca), ((mo.ksl ?? 0) << 6) | (mo.tl & 63), ((ca.ksl ?? 0) << 6) | (((fm.fms ?? 0) & 1) << 4) | (((fm.ams ?? 0) & 1) << 3) | fm.feedback,
    (mo.ar << 4) | mo.dr, (ca.ar << 4) | ca.dr, (mo.sl << 4) | mo.rr, (ca.sl << 4) | ca.rr];
};

/** 16-byte expansion records: 3 envelope pointers (vol, arp, pitch), sustain, patch << 4, 8 custom registers. */
const records = (song: ReturnType<typeof furnaceToFamistudio>): Uint8Array[] => {
  const mu = song.music;
  const headerLen = 1 + 2 + 2 + 2 + 11 * 2 + 4;
  const base = r16(mu, 1) - headerLen;
  const expAt = r16(mu, 3) - base;
  expect((expAt - headerLen) % 8).toBe(0);
  expect(r16(mu, 7)).toBe(base + song.sizes.header + song.sizes.samples + song.sizes.envelopes); // stream 0 at bytes 7-8
  const n = (song.sizes.header - expAt) / 16;
  expect(Number.isInteger(n) && n >= 1 && n <= 32).toBe(true);
  return Array.from({ length: n }, (_, i) => mu.slice(expAt + i * 16, expAt + i * 16 + 16));
};

describe('FamiStudio export: VRC7', () => {
  it('converts Byte-Sized Bop for player-vrc7: 11 channels, preset and custom patch records', async () => {
    const m = await load();
    const song = furnaceToFamistudio(m, 0, 0x2000);
    expect([song.chip, famistudioPlayerName(song)]).toEqual(['vrc7', 'player-vrc7']);
    expect(song.sizes.streams.length).toBe(11);
    expect(song.channelsWithNotes.slice(5)).toEqual([true, true, true, true, true, true]);
    expect(song.lossy.some((l) => l.startsWith('VRC7'))).toBe(false);
    const recs = records(song);
    const custom = opllRegs(m.instruments[3].fm!);
    const patches = new Set(recs.map((r) => r[7]));
    expect([...patches].sort((a, b) => a - b)).toEqual([0, 2 << 4, 9 << 4]);
    for (const r of recs) {
      expect(r[6]).toBe(0); // all three instruments have alg 0: no channel sustain bit
      expect([...r.slice(8)]).toEqual(r[7] === 0 ? custom : [0, 0, 0, 0, 0, 0, 0, 0]);
    }
  });

  it('reports drums and extra custom patches as lossy (drum plays as custom patch 0: 3 custom patches)', async () => {
    const m = await load();
    const ins = m.instruments.map((i) => ({ ...i }));
    ins[0] = { ...ins[0], fm: { ...ins[0].fm!, opllPreset: 16 } };
    const fb = (m.instruments[3].fm!.feedback + 1) & 7; // instrument 3's custom patch with another feedback: a second custom patch
    ins[4] = { ...ins[4], fm: { ...m.instruments[3].fm!, feedback: fb } };
    const song = furnaceToFamistudio({ ...m, instruments: ins }, 0, 0x2000);
    expect(song.lossy.some((l) => l.startsWith('VRC7 drum instrument'))).toBe(true);
    expect(song.lossy.some((l) => l.startsWith('VRC7 custom patches: 3 different'))).toBe(true);
    const recs = records(song);
    expect(recs.some((r) => r[7] === 0 && [...r.slice(8)].join() === opllRegs(ins[4].fm!).join())).toBe(true);
    expect(recs.every((r) => r[7] !== 16 << 4)).toBe(true); // drums play as custom patch 0, never patch byte 16 << 4
  });
});
