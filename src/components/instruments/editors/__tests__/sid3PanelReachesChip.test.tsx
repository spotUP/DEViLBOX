/**
 * The SID3 panel and the wave synth section moved controls that never reached the chip: the instrument format the chip
 * takes had no place for either. Each control of the SID3 panel is moved as a user moves it, the instrument is played on
 * the shipped Furnace chip, and the register writes must differ from those of the instrument before the move.
 */
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createRequire } from 'node:module';
import { FurnaceEditor } from '../FurnaceEditor';
import { SID3Panel } from '../SID3Panel';
import { buildInstrumentConfig, useInstrumentStore } from '@stores/useInstrumentStore';
import { updateFurnaceInstrument } from '@lib/export/FurnaceInstrumentEncoder';
import { furnaceIns2 } from '@lib/export/furnaceInstrumentFiles';
import { parseInstrument } from '@lib/import/formats/furnace/FurnaceInstrumentParser';
import { BinaryReader } from '@/utils/BinaryReader';
import { presetFurnace } from '@lib/furnace/presetFurnace';
import { DivCmd } from '@/engine/furnace-dispatch/FurnaceDispatchEngine';
import { FurnaceDispatchPlatform as P } from '@/engine/furnace-dispatch/platforms';
import type { FurnaceConfig, FurnaceMacro, FurnaceSID3Config, FurnaceWaveSynthConfig } from '@typedefs/instrument';

vi.mock('@engine/ToneEngine', async (original) => ({
  ...(await original<object>()),
  getToneEngine: () => new Proxy({}, { get: () => () => undefined }),
}));
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

type Chip = Record<string, (...args: number[]) => number>;
let chip: Chip;
let memory: WebAssembly.Memory;

beforeAll(async () => {
  const dir = process.env.FURNACE_DISPATCH_DIR ?? resolve(process.cwd(), 'public/furnace-dispatch');
  const js = readFileSync(resolve(dir, 'FurnaceDispatch.js'), 'utf8');
  const factory = new Function('require', '__dirname', '__filename', `${js}; return createFurnaceDispatch;`)(
    createRequire(import.meta.url), dir, resolve(dir, 'FurnaceDispatch.js')) as (o: object) => Promise<Chip>;
  const compiled = await WebAssembly.compile(readFileSync(resolve(dir, 'FurnaceDispatch.wasm')));
  chip = await factory({
    print: () => {}, printErr: () => {},
    instantiateWasm: (imports: WebAssembly.Imports, done: (i: WebAssembly.Instance, m: WebAssembly.Module) => void) => {
      void WebAssembly.instantiate(compiled, imports).then((instance) => {
        memory = Object.values(instance.exports).find((e): e is WebAssembly.Memory => e instanceof WebAssembly.Memory)!;
        done(instance, compiled);
      });
      return {};
    },
  });
  chip._furnace_init(44100);
}, 60_000);

function give(bytes: Uint8Array, send: (at: number, length: number) => void): void {
  const at = chip._malloc(bytes.length);
  new Uint8Array(memory.buffer).set(bytes, at);
  send(at, bytes.length);
  chip._free(at);
}

/** The register writes of two notes: 12 ticks held, 4 released, 8 of a second note. */
function writes(platform: number, load: (handle: number) => void, channel = 0): string {
  const h = chip._furnace_dispatch_create(platform, 44100);
  load(h);
  chip._furnace_dispatch_reg_dump(h, 1);
  const out = chip._malloc(8 * 8192);
  const log: string[] = [];
  chip._furnace_dispatch_cmd(h, DivCmd.INSTRUMENT, channel, 0, 1);
  for (let t = 0; t < 24; t++) {
    if (t === 0 || t === 16) chip._furnace_dispatch_cmd(h, DivCmd.NOTE_ON, channel, 60, 0);
    if (t === 12) chip._furnace_dispatch_cmd(h, DivCmd.NOTE_OFF, channel, 0, 0);
    chip._furnace_dispatch_tick(h);
    const n = chip._furnace_dispatch_reg_writes(h, out, 8192);
    log.push(`${t}:${new Int32Array(memory.buffer, out, n * 2).join(',')}`);
  }
  chip._free(out);
  chip._furnace_dispatch_destroy(h);
  return log.join('\n');
}
const quietly = <T,>(run: () => T): T => { const log = vi.spyOn(console, 'log').mockImplementation(() => {}); try { return run(); } finally { log.mockRestore(); } };
const full = (config: FurnaceConfig) => (h: number): void =>
  give(quietly(() => updateFurnaceInstrument(config, 'Test', 0)), (at, n) => { chip._furnace_dispatch_set_instrument_full(h, 0, at, n); });

const macro = (code: number, data: number[]): FurnaceMacro => ({ code, type: 0, data, loop: -1, release: -1, mode: 0 });
/**
 * Every setting in use, none at its end, so that each move of a control has a consequence. sid3.cpp takes 440 Hz as
 * center note 177: the note played here is center 168, and a center far below it drives the filter to its limit.
 */
const SID3: FurnaceSID3Config = {
  triOn: true, sawOn: false, pulseOn: true, noiseOn: true, dutyIsAbs: true, a: 3, d: 64, s: 100, sr: 5, r: 20,
  mixMode: 1, duty: 0x8123, ringMod: true, oscSync: true, phaseMod: true, specialWaveOn: true, oneBitNoise: true,
  separateNoisePitch: true, doWavetable: false, resetDuty: true, phaseModSource: 1, ringModSource: 2, syncSource: 3,
  specialWave: 7, phaseInv: 1, feedback: 9,
  filters: [0, 1, 2, 3].map((i) => ({
    enabled: true, init: true, absoluteCutoff: true, bindCutoffToNote: true, bindCutoffToNoteDir: true, bindCutoffOnNote: true,
    bindResonanceToNote: true, bindResonanceToNoteDir: true, bindResonanceOnNote: true, cutoff: 30000 + i, resonance: 100 + i,
    outputVolume: 200 + i, distortion: 10 + i, mode: 0x31, filterMatrix: 1 << i,
    bindCutoffToNoteStrength: 20, bindCutoffToNoteCenter: 170, bindResonanceToNoteStrength: 20, bindResonanceToNoteCenter: 170,
  })),
};
const busy = (sid3: FurnaceSID3Config = SID3): FurnaceConfig => ({
  ...presetFurnace('FurnaceSID3', {}), sid3,
  macros: [macro(2, [20000, 21000, 22000]), macro(4, [0, 0, 30, 60])], // pulse width, pitch
  opMacroArrays: [0, 1, 2, 3].map((op) => [macro(10, [500, 600]), ...(op === 3 ? [macro(0, [12])] : [])]), // cutoff, noise arpeggio
});

/** Mount the panel, move one control, and return the instrument after the move. */
function moved(config: FurnaceConfig, move: () => void): FurnaceConfig {
  let after = config;
  render(<SID3Panel config={config} onChange={(u) => { after = { ...after, ...u }; }} />);
  move();
  cleanup();
  return after;
}

const FILTER_SWITCHES = ['Enabled', 'Initialize', 'Low Pass', 'Band Pass', 'High Pass', 'Channel Input', 'Channel Output', 'Absolute Cutoff Macro',
  'Cutoff Follows Pitch', 'Cutoff Falls with Pitch', 'Cutoff Only on New Note', 'Resonance Follows Pitch', 'Resonance Falls with Pitch',
  'Resonance Only on New Note', ...[1, 2, 3, 4].map((n) => `Input from Filter ${n}`)];
const SWITCHES = ['Triangle', 'Saw', 'Pulse', 'Noise', 'Special Wave', 'Reset Pulse Width on New Note', 'Absolute Pulse Width Macro', '1-bit Noise',
  'Separate Noise Pitch', 'Ring Modulation', 'Oscillator Sync', 'Phase Modulation', 'Invert Left', 'Invert Right',
  ...[1, 2, 3, 4].flatMap((f) => FILTER_SWITCHES.map((s) => `Filter ${f} ${s}`))];
const KNOBS = ['Pulse Width', 'Feedback', 'Attack', 'Decay', 'Sustain', 'Sustain Rate', 'Release'];
const FILTER_KNOBS = ['Cutoff', 'Resonance', 'Output Volume', 'Distortion', 'Cutoff Center Note', 'Cutoff Strength', 'Resonance Center Note', 'Resonance Strength'];
const LISTS: Array<[string, string]> = [['Special Wave Shape', 'Clipped Saw'], ['Waveform Mix Mode', 'Bitwise XOR'],
  ['Ring Modulation Source', 'Self'], ['Oscillator Sync Source', 'Wave Channel'], ['Phase Modulation Source', 'Wave Channel']];

describe('the SID3 panel', () => {
  it('is in the editor of a new SID3 instrument', () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => new Proxy({}, { get: () => () => {}, set: () => true }) as never);
    const furnace = presetFurnace('FurnaceSID3', {});
    useInstrumentStore.setState({ instruments: [buildInstrumentConfig(7, { synthType: 'FurnaceSID3', furnace })] });
    render(<FurnaceEditor config={furnace} instrumentId={7} onChange={() => {}} />);
    expect(screen.getByRole('button', { name: 'Filter 4 Enabled' })).toBeTruthy();
  });

  it('has no control without a test here', () => {
    render(<SID3Panel config={busy()} onChange={() => {}} />);
    expect(screen.getAllByRole('slider')).toHaveLength(KNOBS.length + 4 * FILTER_KNOBS.length);
    expect(screen.getAllByRole('button')).toHaveLength(SWITCHES.length + 1 + LISTS.length); // and Wavetable Channel
  });

  it('changes what the chip gets with every switch, knob and list', () => {
    const before = writes(P.SID3, full(busy()));
    expect(writes(P.SID3, full(busy()))).toBe(before);
    const dead: string[] = [];
    const check = (name: string, move: () => void): void => {
      if (writes(P.SID3, full(moved(busy(), move))) === before) dead.push(name);
    };
    for (const name of SWITCHES) check(name, () => { fireEvent.click(screen.getByRole('button', { name })); });
    const turn = (name: string, nth = 0) => () => { fireEvent.keyDown(screen.getAllByRole('slider', { name })[nth], { key: 'End' }); };
    for (const name of KNOBS) check(name, turn(name));
    for (const f of [0, 1, 2, 3]) for (const name of FILTER_KNOBS) check(`Filter ${f + 1} ${name}`, turn(name, f));
    for (const [title, choice] of LISTS) check(title, () => {
      const holder = screen.getByTitle(title);
      fireEvent.click(holder.closest('button')!);
      fireEvent.click(screen.getAllByText(choice).at(-1)!);
    });
    expect(dead).toEqual([]);
  }, 120_000);

  it('puts the instrument on the wavetable of the seventh channel with Wavetable Channel', () => {
    const on = moved(busy(), () => { fireEvent.click(screen.getByRole('button', { name: 'Wavetable Channel' })); });
    expect(on.sid3?.doWavetable).toBe(true);
    expect(writes(P.SID3, full(on), 6)).not.toBe(writes(P.SID3, full(busy()), 6));
  });

  it('keeps every setting through save and load, on the chip too', () => {
    const file = quietly(() => furnaceIns2('Test', busy(), 'FurnaceSID3'));
    const copy = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer;
    const loaded = quietly(() => parseInstrument(new BinaryReader(copy)));
    expect(loaded.fm?.sid3).toEqual(SID3);
    const fromFile = writes(P.SID3, () => give(file, (at, n) => { chip._furnace_dispatch_load_ins2(0, at, n); }));
    expect(fromFile).toBe(writes(P.SID3, full(busy())));
  });
});

describe('the N163 wave places per channel', () => {
  const n163 = { wave: 0, wavePos: 0, waveLen: 32, waveMode: 0, perChPos: true, chPos: Array<number>(8).fill(0), chLen: Array<number>(8).fill(32) };
  const at = (change: Partial<typeof n163>) => writes(P.N163, full({ ...presetFurnace('FurnaceN163', {}), n163: { ...n163, ...change } }));
  it.each(['chPos', 'chLen'] as const)('%s of the played channel reaches the chip, that of another channel does not', (field) => {
    const own = [...n163[field]], other = [...n163[field]];
    own[0] = 64; other[1] = 64;
    expect(at({ [field]: own })).not.toBe(at({}));
    expect(at({ [field]: other })).toBe(at({}));
  });
});

describe('the wave synth call', () => {
  it('leaves the rest of the instrument alone', () => {
    const ws: FurnaceWaveSynthConfig = { enabled: true, wave1: 0, wave2: 0, rateDivider: 1, effect: 1, oneShot: false, global: false, speed: 0, param1: 1, param2: 0, param3: 0, param4: 0 };
    const config: FurnaceConfig = { ...presetFurnace('FurnacePCE', {}), macros: [macro(0, [31, 20, 10, 5])] };
    const bytes = new Uint8Array(16);
    bytes.set([1, 1, 2, 0, 1], 8); // rate divider, effect, enabled, speed, first parameter
    const later = writes(P.PCE, (h) => { full(config)(h); give(bytes, (at, n) => { chip._furnace_dispatch_set_wavesynth(h, 0, at, n); }); });
    expect(later).toBe(writes(P.PCE, full({ ...config, ws })));
    expect(later).not.toBe(writes(P.PCE, full(config)));
  });
});
