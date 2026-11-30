// @vitest-environment node
/**
 * A song COMPOSED on a non-Neo Geo Furnace chip (YM2612, NES, AY) takes the derived-native route,
 * and its slide, vibrato and arpeggio reach the chip from the real C++ sequencer WASM (no mocks):
 * song -> exportFurnaceModule -> parse -> FurnaceNativeData -> sequencer cells -> command log.
 * No TypeScript tick code runs here (FurnaceTickEffects / routeRowToChip are not imported).
 */
import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { TrackerSong } from '../../TrackerReplayer';
import type { InstrumentConfig } from '@typedefs/instrument';
import { DEFAULT_FURNACE } from '@/types/instrument/defaults';
import { EMPTY_CELL, type TrackerCell, type FurnaceNativeData } from '@/types/tracker';
import { composedNeoGeoSequencerRoute, externalClockChipRoute, deriveComposedNeoGeo, composedNeoGeoModuleSong } from '../composedNeoGeo';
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

/** Channel 0: note + 01 slide up, channel 1: note + 04 vibrato, channel 2: note + 00 arpeggio. */
function song(synthType: string, divInsType: number, channels: number): TrackerSong {
  const cell = (c: Partial<TrackerCell>): TrackerCell => ({ ...EMPTY_CELL, ...c });
  const lane = (effTyp: number, eff: number): TrackerCell[] =>
    Array.from({ length: ROWS }, (_, r) => cell(r === 0 ? { note: C4, instrument: 1, effTyp, eff } : { effTyp, eff }));
  const lanes = [lane(1, 0x08), lane(4, 0x48), lane(0, 0x47)];
  const pattern = {
    id: 'p0', name: 'p0', length: ROWS,
    channels: Array.from({ length: channels }, (_, ch) => ({
      id: `c${ch}`, name: `c${ch}`, muted: false, solo: false, collapsed: false, volume: 100, pan: 0, instrumentId: null, color: null,
      rows: lanes[ch] ?? Array.from({ length: ROWS }, () => cell({})),
    })),
  };
  const inst = { id: 1, name: 'voice', type: 'synth', synthType, furnace: { ...DEFAULT_FURNACE, divInsType } } as unknown as InstrumentConfig;
  return {
    name: synthType, format: 'XM', patterns: [pattern], instruments: [inst], songPositions: [0], songLength: 1,
    restartPosition: 0, numChannels: channels, initialSpeed: 6, initialBPM: 125,
  } as unknown as TrackerSong;
}

const name = (cmd: number) => FURNACE_DISPATCH_CMD_NAMES[cmd];

describe('composed song on a non-Neo Geo Furnace chip plays through the WASM sequencer', () => {
  const chips: Array<[synth: string, divInsType: number, channels: number]> = [
    ['FurnaceOPN', 1, 6], // YM2612, DIV_INS_FM
    ['FurnaceNES', 34, 5], // DIV_INS_NES
    ['FurnaceAY', 6, 3], // DIV_INS_AY
    ['FurnaceGB', 2, 4], // DIV_INS_GB
  ];
  for (const [synth, divInsType, channels] of chips) {
    it(`${synth}: slide, vibrato and arpeggio reach the chip`, async () => {
      const s = song(synth, divInsType, channels);
      expect(composedNeoGeoSequencerRoute(s)).toBe(true);
      const d = await deriveComposedNeoGeo(s);
      expect(d.native.subsongs[0].channels.length).toBe(channels);
      expect(d.instrumentIds).toEqual([1]);
      const log = await playNative(d.native, ROWS * 6);
      const on = (ch: number, cmd: string) => log.filter((l) => l.chan === ch && name(l.cmd) === cmd);
      const summary = [0, 1, 2].map((ch) => `ch${ch}: ${[...new Set(log.filter((l) => l.chan === ch).map((l) => name(l.cmd)))].join(',')}`).join(' | ');
      // 01xx: the sequencer slides the pitch every tick (NOTE_PORTA toward the slide target).
      expect(on(0, 'DIV_CMD_NOTE_PORTA').length, summary).toBeGreaterThan(2);
      // 04xy: per-tick pitch offsets of both signs.
      const vib = new Set(on(1, 'DIV_CMD_PITCH').map((l) => l.val1));
      expect(vib.size, summary).toBeGreaterThan(2);
      // 00xy: legato steps through note, +4, +7.
      const arp = new Set(on(2, 'DIV_CMD_LEGATO').map((l) => l.val1));
      expect(arp.size, summary).toBeGreaterThanOrEqual(2);
    });
  }

  it('keeps SNES and wavetable voices off the route (the writer cannot hold BRR samples or waves yet)', () => {
    expect(composedNeoGeoSequencerRoute(song('FurnaceSNES', 29, 8))).toBe(false);
    const gb = song('FurnaceNES', 34, 5);
    gb.instruments = [{ ...gb.instruments[0], furnace: { ...DEFAULT_FURNACE, divInsType: 34, wavetables: [{ id: 0, data: [1, 2], len: 2, max: 15 }] } } as unknown as InstrumentConfig];
    expect(composedNeoGeoSequencerRoute(gb)).toBe(false);
    const mixed = song('FurnaceNES', 34, 5);
    mixed.instruments = [...mixed.instruments, { id: 2, name: 'x', synthType: 'Sampler' } as unknown as InstrumentConfig];
    expect(composedNeoGeoSequencerRoute(mixed)).toBe(false);
  });

  it('FurnaceGB: the envelope and hardware sequence reach the module', async () => {
    const s = song('FurnaceGB', 2, 4);
    const gb = { envVol: 9, envDir: 1, envLen: 3, soundLen: 20, hwSeq: [{ cmd: 1, data: 5 }] };
    s.instruments = [{ ...s.instruments[0], furnace: { ...DEFAULT_FURNACE, divInsType: 2, gb } } as unknown as InstrumentConfig];
    const { bytes } = exportFurnaceModule(composedNeoGeoModuleSong(s));
    const parsed = await parseFurnaceSong(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);
    expect(parsed.systems[0]).toBe(0x04);
    expect(parsed.instruments[0].gb).toMatchObject({ envVol: 9, envDir: 1, envLen: 3, soundLen: 20, hwSeqLen: 1, hwSeq: [{ cmd: 1, data: 5 }] });
  });

  for (const synth of ['FurnaceOPN', 'FurnaceNES', 'FurnaceAY', 'FurnaceGB']) {
    it(`${synth}: a voice made without a config plays the chip default`, async () => {
      const s = song(synth, 0, 3);
      s.instruments = [{ id: 1, name: 'voice', type: 'synth', synthType: synth } as unknown as InstrumentConfig];
      expect(composedNeoGeoSequencerRoute(s)).toBe(true);
      const d = await deriveComposedNeoGeo(s);
      expect(d.instrumentIds).toEqual([1]);
      const log = await playNative(d.native, ROWS * 6);
      expect(log.filter((l) => l.chan === 0 && name(l.cmd) === 'DIV_CMD_NOTE_ON').length).toBe(1);
    });
  }

  /** NES voice (id 1) beside a ToneEngine synth (id 2) on six song channels: the chip has five. */
  function mixedSong(): TrackerSong {
    const s = song('FurnaceNES', 34, 6);
    s.instruments = [...s.instruments, { id: 2, name: 'lead', type: 'synth', synthType: 'MonoSynth' } as unknown as InstrumentConfig];
    return s;
  }
  const put = (s: TrackerSong, ch: number, row: number, c: Partial<TrackerCell>) => {
    s.patterns[0].channels[ch].rows[row] = { ...EMPTY_CELL, ...c };
  };

  it('a ToneEngine synth beside the chip: the chip plays its own cells only', async () => {
    const s = mixedSong();
    put(s, 0, 4, { note: C4, instrument: 2 }); // synth takes over channel 0: the chip note there ends
    put(s, 5, 0, { note: C4, instrument: 2 }); // past the chip's last channel
    expect(composedNeoGeoSequencerRoute(s)).toBe(true);
    const d = await deriveComposedNeoGeo(s);
    expect(d.instrumentIds).toEqual([1]);
    expect(d.native.subsongs[0].channels.length).toBe(5);
    const log = await playNative(d.native, ROWS * 6);
    const summary = [...new Set(log.map((l) => `${l.chan}:${name(l.cmd)}`))].join(',');
    expect(log.filter((l) => l.chan === 0 && name(l.cmd) === 'DIV_CMD_NOTE_ON').length, summary).toBe(1);
    expect(log.filter((l) => l.chan === 0 && name(l.cmd) === 'DIV_CMD_NOTE_OFF').length, summary).toBeGreaterThan(0);
    expect(log.filter((l) => l.chan >= 5).length, summary).toBe(0);
  });

  it('a mixed song stays off the route when the chip cannot hold it', () => {
    const voice = mixedSong();
    put(voice, 5, 0, { note: C4, instrument: 1 }); // chip voice past the chip's last channel
    expect(composedNeoGeoSequencerRoute(voice)).toBe(false);
    const speed = mixedSong();
    put(speed, 5, 0, { effTyp: 0x0f, eff: 3 }); // speed change on a channel the sequencer has not got
    expect(composedNeoGeoSequencerRoute(speed)).toBe(false);
    const imported = mixedSong();
    imported.libopenmptFileData = new ArrayBuffer(4); // an imported module plays on libopenmpt
    expect(composedNeoGeoSequencerRoute(imported)).toBe(false);
  });

  // Runs once the FurnaceDispatch WASM carries the external-clock exports (built 2026-11-26).
  const hasExtClock = readFileSync(path.join(dir, 'FurnaceDispatch.js'), 'utf8').includes('_furnace_seq_ext_row');
  it.skipIf(!hasExtClock)('external clock: the chip plays only the rows the host names, and its effects still tick', async () => {
    const s = song('FurnaceNES', 34, 5);
    s.instruments = [...s.instruments, { id: 2, name: 'drum', synthType: 'Sampler' } as unknown as InstrumentConfig];
    put(s, 0, 1, { note: C4 + 2, instrument: 1 });
    put(s, 3, 0, { note: C4, instrument: 2 }); // the Sampler's cell: libopenmpt plays it, not the chip
    expect(composedNeoGeoSequencerRoute(s)).toBe(false);
    expect(externalClockChipRoute(s)).toBe(true);
    const d = await deriveComposedNeoGeo(s);
    expect(d.instrumentIds).toEqual([1]);
    const tick = (m: Mod, n: number) => { for (let t = 0; t < n; t++) m._furnace_seq_tick(); };
    const log = await playNative(d.native, 0, (m) => {
      m._furnace_seq_set_ext_clock(1);
      tick(m, 24); // no row named yet: silence (a free-running sequencer plays rows 0-3 here)
      m._furnace_seq_ext_row(0, 0, 6);
      tick(m, 18); // three rows long: the sequencer must not walk on to row 1 by itself
      m._furnace_seq_ext_row(0, 1, 6);
      tick(m, 6);
    });
    const on = (ch: number, cmd: string) => log.filter((l) => l.chan === ch && name(l.cmd) === cmd);
    const summary = [...new Set(log.map((l) => `${l.chan}:${name(l.cmd)}`))].join(',');
    expect(on(0, 'DIV_CMD_NOTE_ON').length, summary).toBe(2); // row 0 once, row 1 once
    expect(on(0, 'DIV_CMD_NOTE_PORTA').length, summary).toBeGreaterThan(2); // 01xx slides every tick, in C++
    expect(new Set(on(1, 'DIV_CMD_PITCH').map((l) => l.val1)).size, summary).toBeGreaterThan(2); // 04xy vibrato
    expect(on(3, 'DIV_CMD_NOTE_ON').length, summary).toBe(0);
  });

  it.skipIf(!hasExtClock)('external clock: a Furnace voice swapped into an imported XM follows the module rows, effects in C++', async () => {
    // Imported XM: 8 channels, sample instruments libopenmpt plays, instrument 1 swapped to FurnaceNES.
    const s = song('FurnaceNES', 34, 8);
    s.instruments = [s.instruments[0], ...[2, 3].map((id) => ({ id, name: `smp${id}`, synthType: 'Sampler' }) as unknown as InstrumentConfig)];
    (s as unknown as { libopenmptFileData: ArrayBuffer }).libopenmptFileData = new ArrayBuffer(16);
    put(s, 0, 3, { note: C4, instrument: 2 }); // sample cell on a chip channel: libopenmpt's, not the chip's
    put(s, 0, 7, { note: C4, instrument: 3 }); // sample cell past the chip's last channel
    expect(composedNeoGeoSequencerRoute(s)).toBe(false); // a module song stays on libopenmpt
    expect(externalClockChipRoute(s)).toBe(true);
    const d = await deriveComposedNeoGeo(s);
    expect(d.instrumentIds).toEqual([1]);
    expect(d.native.subsongs[0].channels.length).toBe(5);
    const log = await playNative(d.native, 0, (m) => {
      // seq_play already logged one DIV_CMD_GET_VOLMAX query per channel; nothing may follow it.
      const atPlay = m._furnace_cmd_log_count();
      m._furnace_seq_set_ext_clock(1);
      for (let t = 0; t < 12; t++) m._furnace_seq_tick(); // no row named: silence
      expect(m._furnace_cmd_log_count()).toBe(atPlay);
      for (const row of [0, 1]) { // the module names rows 0 and 1, 6 ticks each
        m._furnace_seq_ext_row(0, row, 6);
        for (let t = 0; t < 6; t++) m._furnace_seq_tick();
      }
    });
    const on = (ch: number, cmd: string) => log.filter((l) => l.chan === ch && name(l.cmd) === cmd);
    const summary = [...new Set(log.map((l) => `${l.chan}:${name(l.cmd)}`))].join(',');
    expect(on(0, 'DIV_CMD_NOTE_ON').length, summary).toBe(1);
    expect(on(0, 'DIV_CMD_NOTE_PORTA').length, summary).toBeGreaterThan(2); // 01xx per tick, in C++
    expect(new Set(on(1, 'DIV_CMD_PITCH').map((l) => l.val1)).size, summary).toBeGreaterThan(2); // 04xy vibrato
    expect(on(3, 'DIV_CMD_NOTE_ON').length, summary).toBe(0);
  });
});
