/**
 * 0Dxx with a row number, and 0Bxx plus 0Dxx on one row, lead to the row FurnaceSequencer.cpp:416-446 and 1356-1385 use.
 * Each target exports a song with the jump exactly as the same song whose next order already starts at that row.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildFurnaceNativeData, parseFurnaceSong, toSequencerSamples, type FurnaceModule } from '../../import/formats/FurnaceSongParser';
import type { FurnacePatternCell } from '../../import/formats/furnace/FurnacePatternParser';
import { furnaceToGoatTracker } from '../c64/goatSong';
import { furnaceToHuge } from '../gb/hugeSong';
import { lintNeoGeoSong } from '../neogeo/neoGeoCompose';
import { furnaceToFamistudio } from '../nes/famistudioSong';
import { furnaceToHusic, type HusicLayout } from '../pce/husicSong';
import { furnaceToBanjo, type BanjoLayout } from '../sms/banjoSong';
import { tadInstrumentFromFurnace } from '../tad/tadProjectBuilder';
import { writeTadSong } from '../tad/tadSongWriter';
import { songToBeeperRows } from '../zx/zxBeeperData';
import { furnaceToPt3 } from '../zx/pt3Song';
import { DEFAULT_FURNACE } from '@/types/instrument/defaults';
import type { FurnaceConfig, InstrumentConfig } from '@/types/instrument';
import { EMPTY_CELL, type Pattern, type TrackerCell } from '@/types/tracker';

const pub = path.resolve(import.meta.dirname, '../../../../public');
const load = async (file: string): Promise<FurnaceModule> => {
  const b = readFileSync(path.join(pub, 'data/songs/furnace', file));
  return parseFurnaceSong(b.buffer.slice(b.byteOffset, b.byteOffset + b.length) as ArrayBuffer);
};
const json = <T,>(f: string): T => JSON.parse(readFileSync(path.join(pub, f), 'utf8')) as T;
const tad = (m: FurnaceModule, inline = false) => writeTadSong({
  inline, native: buildFurnaceNativeData(m), subsong: 0, instruments: m.instruments.map((i) => tadInstrumentFromFurnace(i.name, i)),
  samples: toSequencerSamples(m), wavetables: m.wavetables, title: 't',
});
type Fx = { type: number; value: number };
const FROM = 7, TO = 3; // the jump is on row 7 and leads to row 3

/** Orders 0, 1, 2 of the song, without its own jumps. `jump`: row 7 of order 0 jumps and the song ends after order 2.
 *  `byHand`: the same music written by hand, order 0 cut at row 7, then the rows from 3 on of each order that plays. */
function build(m: FurnaceModule, jump: Fx[], flags: Record<string, unknown>, byHand: number[] | null): FurnaceModule {
  const s = m.subsongs[0], patterns: FurnaceModule['patterns'] = new Map(), len = s.patLen;
  const empty: FurnacePatternCell = { note: 0, octave: 0, instrument: -1, volume: -1, effects: [] };
  const plain = (c: FurnacePatternCell, ch: number, r: number): FurnacePatternCell =>
    ({ ...c, effects: ch === 0 && (r === FROM || r === len - 1) ? [] : c.effects.filter((e) => ![0x0b, 0x0d, 0xff].includes(e.type)) });
  const orders = s.orders.map((list, ch) => {
    const src = [0, 1, 2].map((o) => {
      const rows = m.patterns.get(`0_${ch}_${list[o]}`)?.rows ?? [];
      return Array.from({ length: len }, (_, r) => plain(rows[r] ?? empty, ch, r));
    });
    // Rows that never play are empty in the hand-written song.
    const fill = (rows: FurnacePatternCell[]) => Array.from({ length: len }, (_, r) => rows[r] ?? empty);
    const out = byHand ? [fill(src[0].slice(0, FROM + 1)), ...byHand.map((o, i) => fill(i ? src[o] : src[o].slice(TO)))] : src;
    const put = (o: number, r: number, effects: Fx[]) => { if (ch === 0) out[o] = out[o].map((c, i) => (i === r ? { ...c, effects } : c)); };
    put(0, FROM, byHand ? [{ type: 0x0d, value: 0 }] : jump);
    if (byHand) put(1, len - 1 - TO, byHand.length > 1 ? [{ type: 0x0d, value: 0 }] : [{ type: 0x0b, value: 0 }]);
    out.forEach((rows, i) => patterns.set(`0_${ch}_${i}`, { subsong: 0, channel: ch, index: i, name: '', rows }));
    return out.map((_, i) => i);
  });
  return { ...m, patterns, subsongs: [{ ...s, orders, ordersLen: orders[0].length }], compatFlags: { ...m.compatFlags, jumpTreatment: 0, ignoreJumpAtEnd: false, ...flags } };
}

const player = readFileSync(path.join(pub, 'pce/player.pce'));
const targets: Array<[string, string, (m: FurnaceModule) => unknown]> = [
  ['NES', 'nes/The Cheetahmen.fur', (m) => { const r = furnaceToFamistudio(m); return [[...r.music], [...r.dpcm]]; }],
  ['PT3', 'ay8910/Second_Addition.fur', (m) => [...furnaceToPt3(m).module]],
  ['Master System', 'sn7/gg_silver_surfer_st1.fur', (m) => [...furnaceToBanjo(m, 0, json<BanjoLayout>('sms/player.json')).bytes]],
  ['Game Boy', 'gameboy/Pleasure_of_Tension.fur', (m) => furnaceToHuge(m)],
  ['C64', 'c64/Hellcharger.fur', (m) => furnaceToGoatTracker(m, 0).song],
  ['PC Engine', 'pce/Ma-Da-Ra.fur', (m) => [...furnaceToHusic(m, 0, player, json<HusicLayout>('pce/player.json')).rom]],
  ['SNES', 'snes/tetristheme.fur', // 62.5 Hz is a whole TAD timer (no rounded tick); inline, since subroutines are cut by row number.
    (m) => tad({ ...m, subsongs: [{ ...m.subsongs[0], hz: 62.5 }] }, true).mml],
];
const B2 = { type: 0x0b, value: 2 }, D3 = { type: 0x0d, value: TO };

describe('jumps to a row in the console exports', () => {
  it.each(targets)('%s: 0D03 starts the next order at row 3', async (_n, file, run) => {
    const m = await load(file);
    expect(run(build(m, [D3], {}, null))).toEqual(run(build(m, [], {}, [1, 2])));
  }, 60000);
  it.each(targets)('%s: 0B02 with 0D03 starts order 2 at row 3', async (_n, file, run) => {
    const m = await load(file);
    expect(run(build(m, [B2, D3], {}, null))).toEqual(run(build(m, [], {}, [2])));
  }, 60000);
  it.each(targets)('%s: with jump treatment 2 the same row starts the next order at row 3', async (_n, file, run) => {
    const m = await load(file);
    expect(run(build(m, [B2, D3], { jumpTreatment: 2 }, null))).toEqual(run(build(m, [], {}, [1, 2])));
  }, 60000);
});

const beeperSong = (positions: number[], jump: Partial<TrackerCell>, compatFlags = {}) => {
  const pattern = (id: number, note: number, last: Partial<TrackerCell> = {}): Pattern => ({
    id: `p${id}`, name: '', length: 16,
    channels: [0, 1, 2, 3, 4].map((ch) => ({ id: `c${ch}`, name: '', muted: false, solo: false, collapsed: false, volume: 100, pan: 0, instrumentId: null, color: null,
      rows: Array.from({ length: 16 }, (_, r) => ({ ...EMPTY_CELL, ...(ch === 0 ? { note: note + r, instrument: 1 } : {}), ...(ch === 0 && r === FROM ? last : {}) })) })),
  });
  const furnace = { ...DEFAULT_FURNACE, chipType: 0xca } as FurnaceConfig;
  const inst = { id: 1, name: 'Beep', type: 'synth', synthType: 'FurnaceZXBEEPER', furnace } as unknown as InstrumentConfig;
  return { name: 't', patterns: [pattern(0, 40, jump), pattern(1, 60)], instruments: [inst], songPositions: positions, initialSpeed: 6, initialBPM: 125, hz: 50, compatFlags };
};

describe('ZX beeper walk', () => {
  it('0D03 starts the next order at row 3', () => {
    const t = (x: ReturnType<typeof beeperSong>) => songToBeeperRows(x).rows.reduce((n, r) => n + r.iters, 0);
    const row = t(beeperSong([1], {})) / 16;
    expect(t(beeperSong([0, 1], { effTyp: 0x0d, eff: TO })) / row).toBeCloseTo(8 + 13, 1);
  });
});

describe('flags that had no loss line', () => {
  const cut = { effTyp: 0xec, eff: 1 };
  it('ZX beeper names a set flag', () => {
    expect(songToBeeperRows(beeperSong([0, 1], cut, { oneTickCut: true })).warnings.join()).toContain('oneTickCut');
    expect(songToBeeperRows(beeperSong([0, 1], cut)).warnings.join()).not.toContain('compatibility flag');
  });
  it('Neo Geo names a set flag', () => {
    const lint = (flags: object) => lintNeoGeoSong({ ...beeperSong([0, 1], cut), compatFlags: flags } as Parameters<typeof lintNeoGeoSong>[0]).join();
    expect(lint({ oneTickCut: true })).toContain('oneTickCut');
    expect(lint({})).not.toContain('compatibility flag');
  });
  it('SNES names a set flag', async () => {
    const m = build(await load('snes/tetristheme.fur'), [{ type: 0x04, value: 0x34 }, { type: 0x0b, value: 0 }], {}, null); // a vibrato runs into the loop
    expect(tad({ ...m, compatFlags: { ...m.compatFlags, loopModality: 0 } }).warnings.join()).toContain('loopModality');
  });
  it('C64 names linearPitch 0 and NES names oldSampleOffset, only when a row meets them', async () => {
    const c64 = await load('c64/Hellcharger.fur'), nes = await load('nes/The Cheetahmen.fur');
    const lines = (m: FurnaceModule, fx: Fx[], flags: object) => { const x = build(m, fx, { ...flags }, null); return (m === c64 ? furnaceToGoatTracker(x, 0) : furnaceToFamistudio(x)).lossy.join(); };
    expect(lines(c64, [{ type: 0x01, value: 4 }], { linearPitch: 0 })).toContain('linearPitch');
    expect(lines(c64, [{ type: 0x01, value: 4 }], { linearPitch: 1 })).not.toContain('linearPitch');
    expect(lines(nes, [{ type: 0x91, value: 1 }, { type: 0x92, value: 1 }], { oldSampleOffset: true })).toContain('oldSampleOffset');
    expect(lines(nes, [], { oldSampleOffset: true })).not.toContain('oldSampleOffset');
  });
});
