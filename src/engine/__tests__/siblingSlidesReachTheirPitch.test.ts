// @vitest-environment node
/**
 * Regression, Monique, RdPiano, DX7, Sfizz and K-WASUB:
 *  - a slide or arpeggio step beyond 2 semitones stopped at 2 (Monique: no slide, wheel or pedal at all)
 *  - a slide stayed on the synth, so the next note started bent
 * The real synth class drives the real worklet and the shipped wasm; the pitch is measured on the sound.
 * SLIDE_REPORT=1 prints the measured cents.
 */
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/utils/audio-context', () => ({
  getDevilboxAudioContext: () => ({ createGain: () => ({ gain: { value: 1 }, connect: () => {}, disconnect: () => {} }) }),
  /** The tests name notes by their distance from A4. */
  noteToMidi: (n: number | string) => (typeof n === 'string' ? 69 + Number(n) : n),
}));
/** The page side stays unloaded: the test connects each synth to its worklet itself. */
vi.mock('@engine/audio/loadOnce', () => ({
  addWorkletModuleOnce: () => new Promise(() => {}), fetchFile: () => new Promise(() => {}), singleLoad: () => () => new Promise(() => {}),
}));
vi.mock('@engine/wasm/WASMSingletonBase', async (original) => ({
  ...(await original<object>()), loadWASMAssets: () => new Promise(() => {}),
}));
vi.mock('@/stores/useTransportStore', () => ({ useTransportStore: { getState: () => ({ bpm: 125 }), subscribe: () => () => {} } }));

import { ROOT, inlineWorkletImports } from './workletHarness';
import { preprocessEmscriptenJS } from '@/engine/mame/mame-wasm-loader';
import { applyPitchWheel } from '@/engine/pitchWheel';
import { initVoice } from '@/engine/dx7/__tests__/dx7Harness';
import { packDX7Voice, toBulkSysex } from '@/engine/dx7/dx7sysex';
import { DX7Synth } from '@/engine/dx7/DX7Synth';
import { KWasubSynth } from '@/engine/kwasub/KWasubSynth';
import { DEFAULT_MONIQUE, MoniqueSynthEngine } from '@/engine/monique/MoniqueSynth';
import { RdPianoSynth } from '@/engine/rdpiano/RdPianoSynth';
import { SfizzSynthEngine } from '@/engine/sfizz/SfizzSynth';

const PUBLIC = resolve(ROOT, 'public');
const DX7_ROM = resolve(ROOT, 'public/roms/dx7/DX7-V1-8.OBJ');
const RD_ROMS = resolve(ROOT, 'public/rdpiano/roms');
const RATE = 48000;
const FRAMES = 128;
const hz = (semitones: number) => 440 * Math.pow(2, semitones / 12);
const buffer = (b: Uint8Array): ArrayBuffer => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;

interface Playable {
  triggerAttack(note: string, time?: number, velocity?: number): unknown;
  triggerRelease(note?: string): unknown;
  setFrequency?(hz: number, ramp?: number, noteHz?: number): void;
  midiController?(cc: number, value: number): void;
}
interface Proc {
  port: { postMessage(m: unknown): void; onmessage(e: { data: unknown }): unknown };
  process(i: unknown[], o: Float32Array[][], p: object): boolean;
}
type Send = (m: Record<string, unknown>) => void;
type Render = (seconds: number) => Float32Array;
interface Rig { dir: string; stem: string; started: string; roms: string; make(): Playable; setUp(send: Send, render: Render, synth: Playable): void | Promise<void> }

const RIGS: Record<string, Rig> = {
  Monique: {
    dir: 'monique', stem: 'Monique', started: 'ready', roms: ROOT, make: () => new MoniqueSynthEngine(),
    setUp: (_send, _render, synth) => (synth as MoniqueSynthEngine).applyConfig({ ...DEFAULT_MONIQUE }),
  },
  RdPiano: {
    dir: 'rdpiano', stem: 'RdPiano', started: 'wasmReady', roms: resolve(RD_ROMS, 'RD200_B.bin'), make: () => new RdPianoSynth(),
    setUp: (send, render) => {
      const rom = (name: string) => buffer(readFileSync(resolve(RD_ROMS, name)));
      send({ type: 'loadProgramROM', romData: rom('RD200_B.bin') });
      const set = (setIndex: number, [ic5, ic6, ic7, ic18]: string[]) =>
        send({ type: 'loadROMSet', setIndex, ic5: rom(ic5), ic6: rom(ic6), ic7: rom(ic7), ic18: rom(ic18) });
      set(0, ['mks20_15179738.BIN', 'mks20_15179737.BIN', 'mks20_15179736.BIN', 'mks20_15179757.BIN']);
      set(1, ['mks20_15179741.BIN', 'mks20_15179740.BIN', 'mks20_15179739.BIN', 'mks20_15179757.BIN']);
      send({ type: 'initMCU' });
      send({ type: 'parameter', paramId: 0, value: 0 }); // no chorus: one steady pitch
      send({ type: 'selectPatch', patchIndex: 6 });
      render(1);
    },
  },
  DX7: {
    dir: 'dx7', stem: 'DX7', started: 'wasmLoaded', roms: DX7_ROM, make: () => new DX7Synth() as unknown as Playable,
    setUp: (send, render) => {
      send({ type: 'loadFirmware', data: buffer(readFileSync(DX7_ROM)) });
      const bank = new Uint8Array(4096);
      for (let i = 0; i < 32; i++) bank.set(packDX7Voice(initVoice()), i * 128);
      send({ type: 'loadSysex', data: buffer(toBulkSysex(bank)) });
      render(0.3);
      send({ type: 'programChange', program: 0 });
      render(0.3);
    },
  },
  Sfizz: {
    dir: 'sfizz', stem: 'Sfizz', started: 'ready', roms: ROOT, make: () => new SfizzSynthEngine(),
    setUp: (_send, _render, synth) => (synth as SfizzSynthEngine).loadSFZ('<region> sample=*sine', new Map()),
  },
  KWasub: {
    dir: 'kwasub', stem: 'KWasub', started: 'ready', roms: ROOT, make: () => new KWasubSynth(),
    setUp: (send) => {
      send({ type: 'loadPreset', preset: 0 });
      // Oscillator A alone (KWasubSynth's parameter order): the preset's others sound a fifth and an octave beside it
      for (const index of [0, 9, 18, 20, 23, 24, 43, 49, 58, 79, 83, 87, 92, 100, 119, 125]) send({ type: 'setParam', index, value: 0 });
    },
  },
};

const g = globalThis as Record<string, unknown>;
afterEach(() => { for (const k of ['currentTime', 'sampleRate', 'document', 'window']) delete g[k]; });

async function open(id: string) {
  const rig = RIGS[id];
  let frame = 0;
  Object.defineProperty(g, 'currentTime', { get: () => frame / RATE, configurable: true });
  g.sampleRate = RATE;
  let Processor!: new () => Proc;
  const scope: Record<string, unknown> = {
    AudioWorkletProcessor: class { port = { postMessage: () => {}, onmessage: null }; },
    registerProcessor: (_n: string, cls: typeof Processor) => { Processor = cls; },
  };
  const src = inlineWorkletImports(readFileSync(resolve(PUBLIC, `${rig.dir}/${rig.stem}.worklet.js`), 'utf8'), rig.dir);
  new Function(...Object.keys(scope), src)(...Object.values(scope));
  const proc = new Processor();
  const posted: Array<{ type: string; error?: string; message?: string }> = [];
  proc.port.postMessage = (m) => { posted.push(m as (typeof posted)[number]); };
  // The glue must take its worklet path, not the node one
  const versions = Object.getOwnPropertyDescriptor(process, 'versions')!;
  Object.defineProperty(process, 'versions', { ...versions, value: {} });
  try {
    proc.port.onmessage({ data: {
      type: 'init', sampleRate: RATE,
      wasmBinary: buffer(readFileSync(resolve(PUBLIC, `${rig.dir}/${rig.stem}.wasm`))),
      jsCode: preprocessEmscriptenJS(readFileSync(resolve(PUBLIC, `${rig.dir}/${rig.stem}.js`), 'utf8'), '/'),
    } });
    for (let i = 0; i < 1000 && !posted.some((m) => m.type === rig.started || m.type === 'error'); i++) await new Promise((r) => setTimeout(r, 10));
  } finally {
    Object.defineProperty(process, 'versions', versions);
  }
  expect(posted.filter((m) => m.type === 'error')).toEqual([]);
  expect(posted.some((m) => m.type === rig.started), `${id} starts`).toBe(true);

  const port = { postMessage: (data: unknown) => { void proc.port.onmessage({ data }); }, addEventListener: () => {}, removeEventListener: () => {} };
  const synth = rig.make();
  Object.assign(synth, { _worklet: { port }, workletNode: { port }, isInitialized: true, _ready: true });
  const render: Render = (seconds) => {
    const blocks = Math.round(seconds * RATE / FRAMES);
    const out = new Float32Array(blocks * FRAMES);
    for (let b = 0; b < blocks; b++, frame += FRAMES) {
      proc.process([], [[out.subarray(b * FRAMES, (b + 1) * FRAMES), new Float32Array(FRAMES)]], {});
    }
    return out;
  };
  await rig.setUp(port.postMessage, render, synth);
  render(0.1);

  /** A synth may sound in another octave than its key: the loudest one of A4 is 0 cents. */
  synth.triggerAttack('0', undefined, 0.8);
  render(0.15);
  const x = render(0.3);
  const root = [110, 220, 440, 880].reduce((a, b) => (level(x, b) > level(x, a) ? b : a));
  synth.triggerRelease('0');
  render(0.5);
  return { synth, render, port, cents: (near: number) => centsNear(render(0.3), root, near) };
}

function level(x: Float32Array, freq: number): number {
  const w = 2 * Math.PI * freq / RATE;
  let re = 0, im = 0;
  for (let i = 0; i < x.length; i++) {
    const v = x[i] * (1 - Math.cos(2 * Math.PI * i / x.length));
    re += v * Math.cos(w * i);
    im += v * Math.sin(w * i);
  }
  return Math.hypot(re, im);
}

/** Pitch in cents from `root`: the strongest tone within 300 cents of `near`, or of the unbent note. */
function centsNear(x: Float32Array, root: number, near: number): number {
  let best = 0, top = -1;
  const scan = (from: number, to: number, step: number) => {
    for (let c = from; c <= to; c += step) { const v = level(x, root * Math.pow(2, c / 1200)); if (v > top) { top = v; best = c; } }
  };
  scan(-300, 300, 10);
  scan(near - 300, near + 300, 10);
  scan(best - 10, best + 10, 1);
  expect(top, 'the synth sounds').toBeGreaterThan(0.1);
  return best;
}

/** Soft, so one run shows every pitch. */
const close = (what: string, cents: number, want: number) => {
  if (process.env.SLIDE_REPORT) console.log(`[slide] ${what}: ${cents} (${want})`);
  expect.soft(Math.abs(cents - want), `${what}: ${cents} cents, want ${want}`).toBeLessThanOrEqual(10);
};

for (const id of Object.keys(RIGS)) {
  describe.skipIf(!existsSync(RIGS[id].roms))(id, () => {
    it('reaches slides of 2, 7 and 11 semitones, and each next note starts in tune', async () => {
      const { synth, render, cents } = await open(id);
      for (const semitones of [2, 7, -7, 11, 0]) {
        synth.triggerAttack('0', undefined, 0.8);
        render(0.15);
        close(`${id} note before slide ${semitones}`, cents(0), 0);
        synth.setFrequency?.(hz(semitones), 0, hz(0));
        render(0.1);
        close(`${id} slide ${semitones}`, cents(semitones * 100), semitones * 100);
        synth.triggerRelease('0');
        render(0.4);
      }
    }, 120000);

    it('counts a slide from the note of its own channel', async () => {
      const { synth, render, cents } = await open(id);
      synth.triggerAttack('0', undefined, 0.8);
      render(0.1);
      synth.setFrequency?.(hz(5), 0, hz(-2));
      render(0.1);
      close(`${id} other channel's slide of 7`, cents(700), 700);
    }, 120000);

    it('keeps the range of the hand wheel, over a slide and the next note', async () => {
      const { synth, render, cents } = await open(id);
      synth.triggerAttack('-5', undefined, 0.8);
      expect(applyPitchWheel([synth], 1), 'the wheel reaches the synth').toBe(true);
      synth.setFrequency?.(hz(-6), 0, hz(-5));
      render(0.1);
      synth.triggerRelease('-5');
      render(0.4);
      // The DX7 measures 0: its bend range is the player's function data, which a slide must not touch
      const range = id === 'DX7' ? 0 : 200;
      for (const [bend, want] of [[1, range], [-1, -range], [0, 0]]) {
        applyPitchWheel([synth], bend);
        synth.triggerAttack('0', undefined, 0.8);
        render(0.15);
        close(`${id} wheel ${bend}`, cents(want), want);
        synth.triggerRelease('0');
        render(0.4);
      }
    }, 120000);
  });
}

it('Sfizz keeps the bend range an sfz writes, for text and for files', async () => {
  const { synth, render, port, cents } = await open('Sfizz');
  const sfz = '<group> bend_up=1200 bend_down=-1200\n<region>sample=*sine';
  const load = [
    () => (synth as SfizzSynthEngine).loadSFZ(sfz, new Map()),
    () => {
      port.postMessage({ type: 'writeFiles', files: [{ path: '/sfz/test/a.sfz', data: buffer(new TextEncoder().encode(sfz)) }] });
      port.postMessage({ type: 'loadSfzFile', path: '/sfz/test/a.sfz' });
    },
  ];
  for (const start of load) {
    start();
    synth.triggerAttack('0', undefined, 0.8);
    applyPitchWheel([synth], 1);
    render(0.1);
    close('Sfizz wheel, range 12', cents(1200), 1200);
    synth.setFrequency?.(hz(-7), 0, hz(0));
    render(0.1);
    close('Sfizz wheel, range 12, and slide -7', cents(500), 500);
    synth.setFrequency?.(hz(0), 0, hz(0));
    synth.triggerRelease('0');
    render(0.3);
  }
}, 120000);

it('Monique holds a released note while the sustain pedal is down', async () => {
  const rms = (x: Float32Array): number => Math.sqrt(x.reduce((s, v) => s + v * v, 0) / x.length);
  const play = async (pedal: boolean) => {
    const { synth, render } = await open('Monique');
    if (pedal) synth.midiController?.(64, 127);
    synth.triggerAttack('0', undefined, 0.8);
    render(0.5);
    if (pedal) synth.triggerRelease('0');
    return { synth, render, levels: Array.from({ length: 8 }, () => rms(render(0.25))) };
  };
  // The oscillators beat: a held key itself swings between 0.008 and 0.077, so it is the measure, not a fixed level
  const key = await play(false);
  const pedal = await play(true);
  expect(Math.max(...key.levels)).toBeGreaterThan(0.05);
  pedal.levels.forEach((v, i) => expect(Math.abs(v / key.levels[i] - 1), `quarter second ${i}: ${v}, held key ${key.levels[i]}`).toBeLessThan(0.05));
  pedal.synth.midiController?.(64, 0);
  pedal.render(2);
  expect(rms(pedal.render(0.3))).toBeLessThan(Math.max(...key.levels) * 0.01);
}, 60000);
