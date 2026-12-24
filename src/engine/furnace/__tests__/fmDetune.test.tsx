/**
 * FM Detune 0 of a new instrument or a preset played as -3: the stored value is Furnace's own (0..7, 3 = none), while
 * the defaults, presets, MDX and PMD importers and the editor wrote and read it as -3..3.
 *
 * Every route is played on its chip by the shipped Furnace dispatch WASM, and the detune bits are read from the
 * multiplier and detune register the chip gets (OPN 0x30, OPM and OPZ 0x40). Register detune: 0 and 4 none, 1..3 sharp, 5..7 flat.
 */
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { DivCmd } from '@engine/furnace-dispatch/FurnaceDispatchEngine';
import { FurnaceDispatchPlatform as P } from '@engine/furnace-dispatch/platforms';
import { FurnaceChipType, type FurnaceChipEngine } from '@engine/chips/FurnaceChipEngine';
import { getDefaultFurnaceConfig } from '@engine/factories/furnaceDefaultConfig';
import { FURNACE_PRESETS } from '@constants/furnacePresets';
import { FurnaceEditor } from '@components/instruments/editors/FurnaceEditor';
import { useInstrumentStore, buildInstrumentConfig } from '@stores/useInstrumentStore';
import { encodeFurnaceInstrument } from '@lib/export/FurnaceInstrumentEncoder';
import { exportToMDX } from '@lib/export/MDXExporter';
import { FurnaceParser } from '@lib/import/formats/FurnaceParser';
import { FurnaceRegisterMapper } from '@lib/import/formats/FurnaceRegisterMapper';
import { parseMDXFile } from '@lib/import/formats/MDXParser';
import { parsePMDFile } from '@lib/import/formats/PMDParser';
import { pmdHeader } from '@lib/import/formats/PMDGrid';
import { installFurnaceFileOpsWasm, repoRoot } from '@lib/import/__tests__/furnaceFileOpsWasmHarness';
import { instrumentsFromFileWasm } from '@lib/import/wasm/FurnaceFileOps';
import { DEFAULT_FURNACE, type FurnaceConfig, type SynthType } from '@typedefs/instrument';
import type { TrackerSong } from '@engine/TrackerReplayer';

interface DispatchModule {
  _malloc(size: number): number;
  _furnace_init(rate: number): void;
  _furnace_dispatch_create(platform: number, rate: number): number;
  _furnace_dispatch_set_instrument_full(handle: number, index: number, data: number, size: number): void;
  _furnace_dispatch_cmd(handle: number, cmd: number, chan: number, v1: number, v2: number): void;
  _furnace_dispatch_tick(handle: number): void;
  _furnace_dispatch_render(handle: number, left: number, right: number, frames: number): void;
  _furnace_dispatch_reg_dump(handle: number, enable: number): void;
  _furnace_dispatch_reg_writes(handle: number, out: number, max: number): number;
}

const DIR = path.join(repoRoot, 'public/furnace-dispatch');
let wasm: DispatchModule;
let heap: () => ArrayBuffer;

beforeAll(async () => {
  const code = fs.readFileSync(path.join(DIR, 'FurnaceDispatch.js'), 'utf8');
  const factory = new Function('require', '__dirname', '__filename', `${code}; return createFurnaceDispatch;`)(
    createRequire(import.meta.url), DIR, path.join(DIR, 'FurnaceDispatch.js')) as (options: object) => Promise<DispatchModule>;
  let memory: WebAssembly.Memory | undefined;
  const binary = new Uint8Array(fs.readFileSync(path.join(DIR, 'FurnaceDispatch.wasm')));
  wasm = await factory({
    print: () => {}, printErr: () => {},
    instantiateWasm: (imports: WebAssembly.Imports, done: (instance: WebAssembly.Instance) => void) => {
      void WebAssembly.instantiate(binary, imports).then(({ instance }) => {
        memory = Object.values(instance.exports).find((e): e is WebAssembly.Memory => e instanceof WebAssembly.Memory);
        done(instance);
      });
      return {};
    },
  });
  heap = () => memory!.buffer;
  wasm._furnace_init(44100);
  installFurnaceFileOpsWasm();
}, 60_000);

const CHIPS = {
  OPN: { platform: P.YM2612, register: 0x30, stride: 4, synthType: 'FurnaceOPN' as SynthType, chipType: 0 },
  OPM: { platform: P.YM2151, register: 0x40, stride: 8, synthType: 'FurnaceOPM' as SynthType, chipType: 1 },
  OPZ: { platform: P.OPZ, register: 0x40, stride: 8, synthType: 'FurnaceOPZ' as SynthType, chipType: 22 },
};
type Chip = keyof typeof CHIPS;
const chipNames = Object.keys(CHIPS) as Chip[];

/** Detune and multiplier register byte of the four operators after a note on channel 0. */
function registers(chip: Chip, furnace: FurnaceConfig): number[] {
  const { platform, register, stride } = CHIPS[chip];
  const handle = wasm._furnace_dispatch_create(platform, 44100);
  const bytes = encodeFurnaceInstrument(furnace, 'patch');
  const at = wasm._malloc(bytes.length);
  new Uint8Array(heap()).set(bytes, at);
  wasm._furnace_dispatch_set_instrument_full(handle, 0, at, bytes.length);
  wasm._furnace_dispatch_reg_dump(handle, 1);
  wasm._furnace_dispatch_cmd(handle, DivCmd.INSTRUMENT, 0, 0, 1);
  wasm._furnace_dispatch_cmd(handle, DivCmd.NOTE_ON, 0, 48, 0);
  const left = wasm._malloc(735 * 4), right = wasm._malloc(735 * 4), out = wasm._malloc(4096 * 8);
  const last = new Map<number, number>();
  for (let tick = 0; tick < 2; tick++) {
    wasm._furnace_dispatch_tick(handle);
    wasm._furnace_dispatch_render(handle, left, right, 735);
    const count = wasm._furnace_dispatch_reg_writes(handle, out, 4096);
    const writes = new Int32Array(heap(), out, count * 2);
    // OPZ sends its fine frequency to the same address with bit 7 set.
    for (let i = 0; i < count; i++) if (writes[2 * i + 1] < 0x80) last.set(writes[2 * i], writes[2 * i + 1]);
  }
  return [0, 1, 2, 3].map((op) => last.get(register + op * stride) ?? -1);
}
const detune = (chip: Chip, furnace: FurnaceConfig) => registers(chip, furnace).map((byte) => byte >> 4);

const withDetune = (furnace: FurnaceConfig, dt: number[]): FurnaceConfig =>
  ({ ...furnace, operators: furnace.operators.map((op, i) => ({ ...op, dt: dt[i] })) });

describe('FM detune reaches the chip as Furnace means it', () => {
  it.each(chipNames)('%s: a new instrument has no detune', (chip) => {
    expect(detune(chip, getDefaultFurnaceConfig(CHIPS[chip].synthType)!)).toEqual([0, 0, 0, 0]);
  });

  it.each(chipNames)('%s: stored 0, 3, 6 and 7 are flat 3, none, sharp 3 and the second none', (chip) => {
    expect(detune(chip, withDetune(getDefaultFurnaceConfig(CHIPS[chip].synthType)!, [0, 3, 6, 7]))).toEqual([7, 0, 3, 4]);
  });

  it.each(chipNames)('%s: a preset plays the signed detune of its table', (chip) => {
    // Genesis Bass: none, +3, none, -1 in the table.
    const preset = FURNACE_PRESETS.find((p) => p.name === 'Genesis Bass')!;
    expect(detune(chip, { ...preset.furnace!, chipType: CHIPS[chip].chipType } as FurnaceConfig)).toEqual([0, 3, 0, 5]);
  });

  it.each(['tfi', 'dmp', 'fui'])('a .%s patch keeps the detune of the file', async (kind) => {
    // TFI: algorithm, feedback, then ten bytes for each operator, multiplier and detune first.
    const tfi = new Uint8Array(42);
    [0, 3, 6, 4].forEach((dt, op) => tfi.set([op + 1, dt, 20, 0, 31, 8, 2, 6, 4, 0], 2 + op * 10));
    let [ins] = await instrumentsFromFileWasm(tfi.slice().buffer, 'patch.tfi');
    if (kind === 'dmp') [ins] = await instrumentsFromFileWasm(ins.dmp!.slice().buffer as ArrayBuffer, 'patch.dmp');
    const { config } = FurnaceParser.parse(ins.fui.slice().buffer as ArrayBuffer);
    expect(config.operators.map((op) => op.dt)).toEqual([0, 3, 6, 4]);
    expect(detune('OPN', config)).toEqual([7, 0, 3, 1]);
  });

  const read = (file: string) => new Uint8Array(fs.readFileSync(path.join(repoRoot, 'public/data/songs', file)));
  const key = (bytes: ArrayLike<number>) => Array.from(bytes, (b) => b & 0x7f).join(' ');

  it('voices of an MDX song reach the chip with the register bytes of the file', () => {
    const file = read('mdx/1943kaia.mdx');
    let base = 0;
    while (file[base++] !== 0x1a);
    while (file[base++] !== 0);
    const voices = new Set<string>();
    for (let at = base + (file[base] << 8 | file[base + 1]); at + 27 <= file.length; at += 27) voices.add(key(file.subarray(at + 3, at + 7)));
    // A voice number the file does not define comes back as the default patch: not a voice of the file.
    const played = parseMDXFile(file.slice().buffer).instruments
      .filter((i) => i.furnace && i.furnace.operators !== DEFAULT_FURNACE.operators).map((i) => key(registers('OPM', i.furnace!)));
    expect(played.length).toBeGreaterThan(0);
    expect(played.filter((voice) => !voices.has(voice))).toEqual([]);
  });

  it('voices of a PMD song reach the chip with the register bytes of the file', () => {
    const file = read('pmd/ah01.m');
    const voices = new Set<string>();
    for (let at = 1 + pmdHeader(file)!.voices; at + 26 <= file.length; at += 26) voices.add(key(file.subarray(at + 1, at + 5)));
    const played = parsePMDFile(file.slice().buffer).instruments
      .filter((i) => i.synthType === 'FurnaceOPNA').map((i) => key(registers('OPN', i.furnace!)));
    expect(played.length).toBeGreaterThan(0);
    expect(played.filter((voice) => !voices.has(voice))).toEqual([]);
  });

  it('an MDX export writes the register bits, not the stored value', () => {
    const song = {
      name: 'detune', numChannels: 1, initialBPM: 125, initialSpeed: 6, songPositions: [0], songLength: 1,
      patterns: [{ id: 'p0', name: 'p0', length: 1, channels: [{ rows: [{ note: 49, instrument: 1, volume: 0, effTyp: 0, eff: 0 }] }] }],
      instruments: [{ id: 1, name: 'fm', type: 'synth', furnace: withDetune(getDefaultFurnaceConfig('FurnaceOPM')!, [0, 3, 6, 7]) }],
    } as unknown as TrackerSong;
    const bytes = exportToMDX(song);
    const written = (register: number) => bytes[bytes.findIndex((b, i) => b === 0xfe && bytes[i + 1] === register) + 2];
    expect([0, 1, 2, 3].map((op) => written(0x40 + op * 8) >> 4)).toEqual([7, 0, 3, 4]);
  });

  it.each([
    ['OPN', FurnaceRegisterMapper.mapOPN2, FurnaceChipType.OPN2], ['OPM', FurnaceRegisterMapper.mapOPM, FurnaceChipType.OPM],
    ['OPZ', FurnaceRegisterMapper.mapOPZ, FurnaceChipType.OPZ],
  ] as const)('%s: the direct chip route writes the same bits', (chip, map, chipType) => {
    const last = new Map<number, number>();
    const engine = { write: (_chip: number, register: number, value: number) => { if (value < 0x80) last.set(register, value); } };
    map.call(FurnaceRegisterMapper, engine as unknown as FurnaceChipEngine, 0,
      { ...withDetune(getDefaultFurnaceConfig(CHIPS[chip].synthType)!, [0, 3, 6, 7]), chipType });
    expect([0, 1, 2, 3].map((op) => last.get(CHIPS[chip].register + op * CHIPS[chip].stride)! >> 4)).toEqual([7, 0, 3, 4]);
  });
});

describe('FM detune in the instrument editor', () => {
  afterEach(() => { cleanup(); vi.restoreAllMocks(); });

  /** The detune knobs of an editor on operators that all hold `stored`, and the detune the last edit gave. */
  function open(synthType: SynthType, stored: number, egt = false): { knobs: HTMLElement[]; edited: () => number[] | undefined } {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext')
      .mockImplementation(() => new Proxy({}, { get: () => () => {}, set: () => true }) as never);
    const base = getDefaultFurnaceConfig(synthType)!;
    const config = { ...base, operators: base.operators.map((op) => ({ ...op, dt: stored, egt })) };
    let after: Partial<FurnaceConfig> | undefined;
    useInstrumentStore.setState({ instruments: [buildInstrumentConfig(7, { synthType, furnace: config })] });
    render(<FurnaceEditor config={config} instrumentId={7} onChange={(update) => { after = update; }} />);
    return {
      knobs: screen.queryAllByRole('slider', { name: egt ? 'Frequency Block' : 'Detune' }),
      edited: () => after?.operators?.map((op) => op.dt),
    };
  }

  it.each(chipNames)('%s: shows no detune as 0 and stores the signed value it shows', (chip) => {
    const { knobs, edited } = open(CHIPS[chip].synthType, 3);
    expect(knobs.map((knob) => knob.getAttribute('aria-valuenow'))).toEqual(['0', '0', '0', '0']);
    fireEvent.keyDown(knobs[0], { key: 'Home' });
    expect(edited()).toEqual([0, 3, 3, 3]);
  });

  it.each(chipNames)('%s: shows an old stored 0 as the -3 it plays', (chip) => {
    expect(open(CHIPS[chip].synthType, 0).knobs[0].getAttribute('aria-valuenow')).toBe('-3');
  });

  it('OPZ: a fixed-frequency operator shows the raw block', () => {
    const { knobs, edited } = open('FurnaceOPZ', 2, true);
    expect(knobs[0].getAttribute('aria-valuenow')).toBe('2');
    fireEvent.keyDown(knobs[0], { key: 'End' });
    expect(edited()).toEqual([7, 2, 2, 2]);
  });
});
