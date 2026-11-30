// @vitest-environment node
/**
 * A song COMPOSED on PC Engine (HuC6280 wavetable chip) takes the derived-native route: its waves are
 * the song's wave list (song.furnaceWavetables), written as .fur WAVE blocks, and its 10xx wave
 * changes reach the chip from the real C++ sequencer WASM (no mocks, no TypeScript tick code).
 */
import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { TrackerSong } from '../../TrackerReplayer';
import type { InstrumentConfig } from '@typedefs/instrument';
import { DEFAULT_FURNACE } from '@/types/instrument/defaults';
import { EMPTY_CELL, type TrackerCell, type FurnaceNativeData } from '@/types/tracker';
import { composedNeoGeoSequencerRoute, deriveComposedNeoGeo, composedNeoGeoModuleSong } from '../composedNeoGeo';
import { exportFurnaceModule } from '@/lib/export/FurnaceModuleExporter';
import { parseFurnaceSong } from '@/lib/import/formats/FurnaceSongParser';
import { FURNACE_DISPATCH_CMD_NAMES } from '@/engine/furnace-dispatch/furnaceEffectTable.gen';

const dir = path.resolve(__dirname, '../../../../public/furnace-dispatch');

interface Mod {
  getValue(ptr: number, type: string): number;
  _furnace_init(): void;
  _furnace_dispatch_create(platform: number, rate: number): number;
  _furnace_seq_load_song(ch: number, patLen: number, orders: number): void;
  _furnace_seq_set_cell(ch: number, pat: number, row: number, col: number, v: number): void;
  _furnace_seq_set_order(ch: number, order: number, pat: number): void;
  _furnace_seq_set_effect_cols(ch: number, n: number): void;
  _furnace_seq_set_channel_chip(ch: number, chip: number, sub: number): void;
  _furnace_seq_set_channel_dispatch(ch: number, h: number): void;
  _furnace_seq_set_dispatch_handle(h: number): void;
  _furnace_seq_set_sample_rate(r: number): void;
  _furnace_seq_set_divider(d: number): void;
  _furnace_seq_set_speed(a: number, b: number): void;
  _furnace_seq_play(order: number, row: number): void;
  _furnace_seq_set_ext_clock(on: number): void;
  _furnace_seq_ext_row(order: number, row: number, ticks: number): void;
  _furnace_seq_tick(): number;
  _furnace_cmd_log_enable(e: number): void;
  _furnace_cmd_log_count(): number;
  _furnace_cmd_log_get(): number;
  _free(p: number): void;
}

async function load(): Promise<Mod> {
  const src = readFileSync(path.join(dir, 'FurnaceDispatch.js'), 'utf8');
  const factory = new Function('module', 'exports', 'define', 'require', '__dirname', '__filename', `${src}\nreturn createFurnaceDispatch;`)(
    undefined, undefined, undefined, createRequire(import.meta.url), dir, path.join(dir, 'FurnaceDispatch.js')) as (o: object) => Promise<Mod>;
  return factory({ wasmBinary: readFileSync(path.join(dir, 'FurnaceDispatch.wasm')) });
}

type LogEntry = { cmd: number; chan: number; val1: number; val2: number };

/** Load a derived native into the sequencer the way FurnaceSequencerSerializer does, play it, return the log. */
async function playNative(native: FurnaceNativeData, ticks: number, drive?: (m: Mod) => void): Promise<LogEntry[]> {
  const sub = native.subsongs[0];
  const platform = native.chipIds[0];
  const m = await load();
  m._furnace_init();
  const h = m._furnace_dispatch_create(platform, 44100);
  expect(h).toBeGreaterThan(0);
  const chans = sub.channels.length;
  m._furnace_seq_load_song(chans, sub.patLen, sub.ordersLen);
  for (let c = 0; c < chans; c++) {
    const chan = sub.channels[c];
    m._furnace_seq_set_effect_cols(c, chan.effectCols);
    for (let pos = 0; pos < sub.ordersLen; pos++) m._furnace_seq_set_order(c, pos, sub.orders[c]?.[pos] ?? 0);
    m._furnace_seq_set_channel_chip(c, platform, c);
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
  m._furnace_seq_set_sample_rate(44100);
  m._furnace_seq_set_divider(60);
  m._furnace_seq_set_speed(sub.speed1, sub.speed2);
  m._furnace_cmd_log_enable(1);
  m._furnace_seq_play(0, 0);
  if (drive) drive(m);
  else for (let t = 0; t < ticks; t++) m._furnace_seq_tick();
  const n = m._furnace_cmd_log_count();
  const p = m._furnace_cmd_log_get();
  const raw = Array.from({ length: n * 6 }, (_, i) => m.getValue(p + i * 4, 'i32'));
  m._free(p);
  return Array.from({ length: n }, (_, i) => ({ cmd: raw[i * 6 + 1], chan: raw[i * 6 + 2], val1: raw[i * 6 + 3], val2: raw[i * 6 + 4] }));
}

const ROWS = 8;
const C4 = 49; // tracker note C-4
const saw = Array.from({ length: 32 }, (_, i) => i);
const square = Array.from({ length: 32 }, (_, i) => (i < 16 ? 31 : 0));
const WAVES = [{ data: saw, width: 32, height: 31 }, { data: square, width: 32, height: 31 }];

/** Channel 0: note + 1000 (wave 0), row 4: 1001 (wave 1). Five more silent PCE channels. */
function pceSong(furnace: object = {}): TrackerSong {
  const cell = (c: Partial<TrackerCell>): TrackerCell => ({ ...EMPTY_CELL, ...c });
  const lane0 = Array.from({ length: ROWS }, (_, r) =>
    cell(r === 0 ? { note: C4, instrument: 1, effTyp: 0x10, eff: 0 } : r === 4 ? { effTyp: 0x10, eff: 1 } : {}));
  const pattern = {
    id: 'p0', name: 'p0', length: ROWS,
    channels: Array.from({ length: 6 }, (_, ch) => ({
      id: `c${ch}`, name: `c${ch}`, muted: false, solo: false, collapsed: false, volume: 100, pan: 0, instrumentId: null, color: null,
      rows: ch === 0 ? lane0 : Array.from({ length: ROWS }, () => cell({})),
    })),
  };
  const inst = { id: 1, name: 'wave', type: 'synth', synthType: 'FurnacePCE', furnace: { ...DEFAULT_FURNACE, divInsType: 5, ...furnace } } as unknown as InstrumentConfig;
  return {
    name: 'pce', format: 'XM', patterns: [pattern], instruments: [inst], songPositions: [0], songLength: 1,
    restartPosition: 0, numChannels: 6, initialSpeed: 6, initialBPM: 125, furnaceWavetables: WAVES,
  } as unknown as TrackerSong;
}

const name = (cmd: number) => FURNACE_DISPATCH_CMD_NAMES[cmd];

describe('composed PC Engine song plays through the WASM sequencer', () => {
  it('takes the composed C++ route and writes the song waves', async () => {
    const s = pceSong();
    expect(composedNeoGeoSequencerRoute(s)).toBe(true);
    const { bytes } = exportFurnaceModule(composedNeoGeoModuleSong(s));
    const parsed = await parseFurnaceSong(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);
    expect(parsed.wavetables).toEqual(WAVES.map((w) => ({ name: '', ...w })));
  });

  it('10xx wave changes reach the PCE dispatch', async () => {
    const d = await deriveComposedNeoGeo(pceSong());
    expect(d.native.chipIds[0]).toBe(7); // DIV_SYSTEM_PCE
    const log = await playNative(d.native, ROWS * 6);
    const ch0 = log.filter((e) => e.chan === 0);
    expect(ch0.some((e) => name(e.cmd) === 'DIV_CMD_NOTE_ON')).toBe(true);
    const waves = ch0.filter((e) => name(e.cmd) === 'DIV_CMD_WAVE').map((e) => e.val1);
    expect(waves).toContain(0);
    expect(waves).toContain(1);
  });

  it('a voice holding its own legacy wavetables stays off the composed route', () => {
    expect(composedNeoGeoSequencerRoute(pceSong({ wavetables: [{ id: 0, data: [1, 2], len: 2, max: 15 }] }))).toBe(false);
  });
});
