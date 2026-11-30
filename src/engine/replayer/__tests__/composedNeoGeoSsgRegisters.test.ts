// @vitest-environment node
/**
 * SSG recipes of a COMPOSED Neo Geo song measured at register level (NG-6): the song takes the derived-native
 * route, its instruments go through encodeFurnaceInstrument -> furnace_dispatch_set_instrument_full, and the
 * real YM2610 dispatch WASM plays it (seq_tick, dispatch_tick, render: the worklet's order). The SSG part's
 * writes land at addresses 0x00-0x0f (ym2610.cpp merges the AY writes with addr & 15).
 * - Noise drum on SSG 1: wave macro 2 (noise only), duty macro = noise period (reg 6 = 31 - value), falling
 *   volume macro (reg 8 per tick).
 * - 00xy arpeggio on SSG 2: tone period regs 2/3 cycle three values, one per tick.
 */
import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { TrackerSong } from '../../TrackerReplayer';
import type { InstrumentConfig } from '@typedefs/instrument';
import type { FurnaceConfig, FurnaceMacro } from '@/types/instrument/furnace';
import { DEFAULT_FURNACE } from '@/types/instrument/defaults';
import { EMPTY_CELL, type TrackerCell, type FurnaceNativeData } from '@/types/tracker';
import { composedNeoGeoSequencerRoute, deriveComposedNeoGeo, NEO_GEO_CHANNELS } from '../composedNeoGeo';
import { encodeFurnaceInstrument, DIV_INS_AY } from '@/lib/export/FurnaceInstrumentEncoder';

const dir = path.resolve(__dirname, '../../../../public/furnace-dispatch');
const RATE = 44100;
const BLOCK = 735; // one 60 Hz tick

/* eslint-disable @typescript-eslint/no-explicit-any */
async function load(): Promise<{ m: any; heap: () => ArrayBuffer }> {
  const src = readFileSync(path.join(dir, 'FurnaceDispatch.js'), 'utf8');
  const factory = new Function('module', 'exports', 'define', 'require', '__dirname', '__filename', `${src}\nreturn createFurnaceDispatch;`)(
    undefined, undefined, undefined, createRequire(import.meta.url), dir, path.join(dir, 'FurnaceDispatch.js')) as (o: object) => Promise<any>;
  let mem: WebAssembly.Memory | null = null;
  const orig = WebAssembly.instantiate;
  (WebAssembly as any).instantiate = async (...a: any[]) => {
    const r = await (orig as any)(...a);
    mem = (r.instance ?? r).exports.memory;
    return r;
  };
  let m: any;
  try { m = await factory({ wasmBinary: readFileSync(path.join(dir, 'FurnaceDispatch.wasm')), print: () => {}, printErr: () => {} }); } finally { (WebAssembly as any).instantiate = orig; }
  return { m, heap: () => mem!.buffer };
}

/** Play the derived native with its instruments uploaded; per tick, the SSG register writes (addr < 16) as [addr, val]. */
async function playRegs(native: FurnaceNativeData, instruments: FurnaceConfig[], ticks: number): Promise<number[][][]> {
  const sub = native.subsongs[0];
  const { m, heap } = await load();
  m._furnace_init(RATE);
  const h = m._furnace_dispatch_create(native.chipIds[0], RATE);
  expect(h).toBeGreaterThan(0);
  instruments.forEach((cfg, i) => {
    const bin = encodeFurnaceInstrument(cfg, `ins${i}`);
    const p = m._malloc(bin.length);
    new Uint8Array(heap()).set(bin, p);
    m._furnace_dispatch_set_instrument_full(h, i, p, bin.length);
    m._free(p);
  });
  const chans = sub.channels.length;
  m._furnace_seq_load_song(chans, sub.patLen, sub.ordersLen);
  for (let c = 0; c < chans; c++) {
    const chan = sub.channels[c];
    m._furnace_seq_set_effect_cols(c, chan.effectCols);
    for (let pos = 0; pos < sub.ordersLen; pos++) m._furnace_seq_set_order(c, pos, sub.orders[c]?.[pos] ?? 0);
    m._furnace_seq_set_channel_chip(c, native.chipIds[0], c);
    m._furnace_seq_set_channel_dispatch(c, h);
    for (const [patIdx, pat] of chan.patterns) {
      pat.rows.forEach((r, row) => {
        if (r.note !== -1) m._furnace_seq_set_cell(c, patIdx, row, 0, r.note >= 253 ? r.note : r.note + 60);
        if (r.ins !== -1) m._furnace_seq_set_cell(c, patIdx, row, 1, r.ins);
        if (r.vol !== -1) m._furnace_seq_set_cell(c, patIdx, row, 2, r.vol);
        r.effects.slice(0, chan.effectCols).forEach((e, fx) => {
          if (e.cmd !== -1) m._furnace_seq_set_cell(c, patIdx, row, 3 + fx * 2, e.cmd);
          if (e.val !== -1) m._furnace_seq_set_cell(c, patIdx, row, 4 + fx * 2, e.val);
        });
      });
    }
  }
  m._furnace_seq_set_dispatch_handle(h);
  m._furnace_seq_set_sample_rate(RATE);
  m._furnace_seq_set_divider(60);
  m._furnace_seq_set_speed(sub.speed1, sub.speed2);
  m._furnace_dispatch_reg_dump(h, 1);
  m._furnace_seq_play(0, 0);
  const outL = m._malloc(BLOCK * 4), outR = m._malloc(BLOCK * 4), wr = m._malloc(8192 * 8);
  const perTick: number[][][] = [];
  for (let t = 0; t < ticks; t++) {
    m._furnace_seq_tick();
    m._furnace_dispatch_tick(h);
    m._furnace_dispatch_render(h, outL, outR, BLOCK);
    const n = m._furnace_dispatch_reg_writes(h, wr, 8192);
    const a = new Int32Array(heap(), wr, n * 2);
    const w: number[][] = [];
    for (let j = 0; j < n; j++) if (a[2 * j] < 16) w.push([a[2 * j], a[2 * j + 1]]);
    perTick.push(w);
  }
  return perTick;
}

const ROWS = 8;
const C4 = 49;
const SSG1 = 4, SSG2 = 5; // FM 0-3, SSG 4-6, ADPCM-A 7-12, ADPCM-B 13
const macro = (code: number, data: number[]): FurnaceMacro => ({ code, type: 0, data, loop: -1, release: -1, mode: 0 });
const NOISE_VOL = [15, 13, 11, 9, 7, 5, 3, 1, 0];
const NOISE_PERIOD = 27; // duty macro value: reg 6 = 31 - 27 = 4 (high, bright noise: snare / hat)
const noiseDrum: FurnaceConfig = { ...DEFAULT_FURNACE, divInsType: DIV_INS_AY, macros: [macro(0, NOISE_VOL), macro(2, [NOISE_PERIOD]), macro(3, [2])] };
const tone: FurnaceConfig = { ...DEFAULT_FURNACE, divInsType: DIV_INS_AY, macros: [] };

function song(): TrackerSong {
  const cell = (c: Partial<TrackerCell>): TrackerCell => ({ ...EMPTY_CELL, ...c });
  const lanes: Record<number, TrackerCell[]> = {
    [SSG1]: Array.from({ length: ROWS }, (_, r) => cell(r === 0 ? { note: C4, instrument: 1 } : {})),
    [SSG2]: Array.from({ length: ROWS }, (_, r) => cell(r === 0 ? { note: C4, instrument: 2, effTyp: 0, eff: 0x47 } : { effTyp: 0, eff: 0x47 })),
  };
  const pattern = {
    id: 'p0', name: 'p0', length: ROWS,
    channels: Array.from({ length: NEO_GEO_CHANNELS }, (_, ch) => ({
      id: `c${ch}`, name: `c${ch}`, muted: false, solo: false, collapsed: false, volume: 100, pan: 0, instrumentId: null, color: null,
      rows: lanes[ch] ?? Array.from({ length: ROWS }, () => cell({})),
    })),
  };
  const inst = (id: number, furnace: FurnaceConfig) => ({ id, name: `i${id}`, type: 'synth', synthType: 'FurnaceOPNB', furnace }) as unknown as InstrumentConfig;
  return {
    name: 'ssg', format: 'XM', patterns: [pattern], instruments: [inst(1, noiseDrum), inst(2, tone)], songPositions: [0], songLength: 1,
    restartPosition: 0, numChannels: NEO_GEO_CHANNELS, initialSpeed: 6, initialBPM: 125,
  } as unknown as TrackerSong;
}

describe('composed Neo Geo SSG recipes at register level, shipped WASM', () => {
  it('noise drum on SSG 1 and 00xy arpeggio on SSG 2', async () => {
    const s = song();
    expect(composedNeoGeoSequencerRoute(s)).toBe(true);
    const d = await deriveComposedNeoGeo(s);
    const byId = new Map(s.instruments.map((i) => [i.id, i.furnace as FurnaceConfig]));
    const regs = await playRegs(d.native, d.instrumentIds.map((id) => byId.get(id)!), ROWS * 6);
    const last = (t: number, addr: number) => { const w = regs[t].filter((x) => x[0] === addr); return w.length ? w[w.length - 1][1] : undefined; };
    const series = (addr: number) => regs.map((_, t) => last(t, addr));
    const vol8 = series(8), mix7 = series(7), noise6 = series(6), lo2 = series(2), hi3 = series(3);
    console.log('[NG-6] SSG regs per tick: r8', vol8.join(','), '| r7', mix7.map((v) => v?.toString(2)).join(','),
      '| r6', noise6.join(','), '| r2', lo2.join(','), '| r3', hi3.join(','));

    // Noise drum: mixer tone off (bit 0 set), noise on (bit 3 clear) on SSG 1; noise period 31 - 27.
    const mix = mix7.filter((v) => v !== undefined).pop()!;
    expect(mix & 1).toBe(1);
    expect(mix & 8).toBe(0);
    expect(noise6.filter((v) => v !== undefined)).toContain(31 - NOISE_PERIOD);
    // Volume macro reaches reg 8 tick by tick, falling to 0.
    const vols = vol8.filter((v) => v !== undefined) as number[];
    expect(vols.length).toBeGreaterThanOrEqual(5);
    for (let i = 1; i < vols.length; i++) expect(vols[i]).toBeLessThanOrEqual(vols[i - 1]);
    expect(vols[0]).toBeGreaterThan(8);
    expect(vols[vols.length - 1] & 15).toBe(0);

    // Arpeggio: the SSG 2 tone period (regs 2 + 3) takes three values, cycling every tick.
    let held = 0;
    const period = regs.map((_, t) => { const lo = lo2[t], hi = hi3[t]; if (lo !== undefined || hi !== undefined) held = ((hi ?? held >> 8) << 8) | (lo ?? held & 255); return held; });
    const distinct = new Set(period.slice(6).filter((p) => p > 0));
    expect(distinct.size).toBe(3);
    // Periods fall as pitch rises: note > note + 4 > note + 7 (ratio about 2^(7/12) = 1.50).
    const [p0, p4, p7] = [...distinct].sort((a, b) => b - a);
    expect(p0 / p7).toBeGreaterThan(1.45);
    expect(p0 / p7).toBeLessThan(1.55);
    expect(p0 / p4).toBeGreaterThan(1.22);
    expect(p0 / p4).toBeLessThan(1.30);
  });
});
