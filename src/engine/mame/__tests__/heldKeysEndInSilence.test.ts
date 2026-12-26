// @vitest-environment node
/**
 * Two keys held on a chip synth: the key-off carried no note, so each one released the newest key and the first ones
 * hung ("notes get stuck if i press more than one key at once", Fairlight). The keys go up here through the registry
 * hook the keyboard and the replayer use, into the real worklet and the shipped WASM.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

const clock = globalThis as unknown as { __workletClock: number };
vi.mock('@/utils/audio-context', () => ({
  getDevilboxAudioContext: () => ({
    get currentTime() { return (globalThis as unknown as { __workletClock: number }).__workletClock; },
    createGain: () => ({ connect: () => {}, gain: { value: 1 } }),
  }),
}));
import { startWorklet, stereoOutputs } from '@/engine/__tests__/workletHarness';
import { MAMEBaseSynth } from '@engine/mame/MAMEBaseSynth';
import { SynthRegistry } from '@engine/registry/SynthRegistry';
import '@engine/registry/sdk/misc';
import { applyChipParameters } from '@engine/registry/sdk/mame';
import type { InstrumentConfig } from '@typedefs/instrument';
import { ascPresetParameters } from '@engine/asc/ascPresets';
import { ASCSynth } from '@engine/asc/ASCSynth';
import { AstrocadeSynth } from '@engine/astrocade/AstrocadeSynth';
import { CEM3394Synth } from '@engine/cem3394/CEM3394Synth';
import { CMISynth } from '@engine/cmi/CMISynth';
import { ES5503Synth } from '@engine/es5503/ES5503Synth';
import { MSM5232Synth } from '@engine/msm5232/MSM5232Synth';
import { SCSPSynth } from '@engine/scsp/SCSPSynth';
import { SN76477Synth } from '@engine/sn76477/SN76477Synth';
import { SNKWaveSynth } from '@engine/snkwave/SNKWaveSynth';
import { TIASynth } from '@engine/tia/TIASynth';
import { TMS36XXSynth } from '@engine/tms36xx/TMS36XXSynth';
import { TR707Synth } from '@engine/tr707/TR707Synth';
import { UPD931Synth } from '@engine/upd931/UPD931Synth';
import { UPD933Synth } from '@engine/upd933/UPD933Synth';
import { VASynthSynth } from '@engine/vasynth/VASynthSynth';
import { YMOPQSynth } from '@engine/ymopq/YMOPQSynth';

vi.spyOn(MAMEBaseSynth.prototype as unknown as { initSynth(): void }, 'initSynth').mockImplementation(() => {});
afterEach(() => { vi.useRealTimers(); });

const RATE = 48000;
const NAME: Record<number, string> = { 60: 'C-4', 64: 'E-4', 67: 'G-4' };
const config = (synthType: string, parameters: Record<string, unknown> = {}) =>
  ({ id: 1, name: 'x', type: 'synth', synthType, volume: 0, pan: 0, effects: [], parameters }) as unknown as InstrumentConfig;
const rms = (s: Float32Array) => Math.sqrt(s.reduce((sum, v) => sum + v * v, 0) / s.length);

async function start(chip: string, type: string, Synth: new () => MAMEBaseSynth, parameters: Record<string, unknown> = {}) {
  clock.__workletClock = 0;
  const { proc, send } = await startWorklet('mame', chip, (js) => js.replaceAll('import.meta.url', '"file:///chip.js"'), chip, true);
  const synth = Object.assign(new Synth(), {
    _isReady: true, romLoaded: true, workletNode: { port: { postMessage: (m: unknown) => { void send(m); } } },
  });
  applyChipParameters(synth as unknown as Parameters<typeof applyChipParameters>[0], config(type, parameters));
  const render = (seconds: number, ticks = false) => {
    const sound = new Float32Array(Math.round(seconds * RATE / 128) * 128);
    for (let i = 0; i < sound.length; i += 128) {
      if (ticks && i % 960 < 128) synth.processTick(clock.__workletClock);
      const out = stereoOutputs(1);
      proc.process([], out);
      sound.set(out[0][0], i);
      clock.__workletClock += 128 / RATE;
    }
    return sound;
  };
  const press = (note: number) => synth.triggerAttack(NAME[note], clock.__workletClock, 1);
  const release = (note: number) => {
    SynthRegistry.get(type)!.onTriggerRelease!(synth, NAME[note], clock.__workletClock, { config: config(type) });
  };
  return { synth, render, press, release };
}

const ORDERS = [[60, 64], [64, 60], [60, 64, 67], [67, 64, 60], [64, 67, 60], [67, 60, 64]];
/** As on the owner's instrument: volume, arpeggio, pitch and panning, all looping, no release point */
const LOOPS = { macros: [[0, [127, 90]], [1, [0, 12]], [4, [0, 20]], [5, [128, 100]]].map(([type, data]) => ({ type, data, loop: 0, release: -1 })) };

const CHIPS: Array<[string, string, new () => MAMEBaseSynth]> = [
  ['CMI', 'MAMECMI', CMISynth], ['ASC', 'MAMEASC', ASCSynth], ['Astrocade', 'MAMEAstrocade', AstrocadeSynth],
  ['CEM3394', 'CEM3394', CEM3394Synth], ['ES5503', 'MAMEES5503', ES5503Synth], ['ES5503', 'MAMEDOC', ES5503Synth],
  ['MSM5232', 'MAMEMSM5232', MSM5232Synth], ['SCSP', 'SCSP', SCSPSynth], ['SNKWave', 'MAMESNKWave', SNKWaveSynth],
  ['TIA', 'MAMETIA', TIASynth], ['TMS36XX', 'MAMETMS36XX', TMS36XXSynth], ['UPD931', 'MAMEUPD931', UPD931Synth],
  ['UPD933', 'MAMEUPD933', UPD933Synth], ['VASynth', 'MAMEVASynth', VASynthSynth], ['YMOPQ', 'MAMEYMOPQ', YMOPQSynth],
];

describe.each([['without macros', {}], ['with looping macros', LOOPS]] as const)('several keys held, %s', (_label, parameters) => {
  it.each(CHIPS)('%s (%s) is silent when the last key is up, in every order', async (chip, type, Synth) => {
    for (const order of ORDERS) {
      const { render, press, release } = await start(chip, type, Synth, parameters);
      const ticks = 'macros' in parameters;
      for (const note of [...order].sort()) { press(note); render(0.02, ticks); }
      const held = rms(render(0.2, ticks));
      expect(held, 'sounds').toBeGreaterThan(1e-4);
      for (const note of order) { release(note); render(0.1, ticks); }
      render(8, ticks); // the uPD933 fades for seconds
      expect(rms(render(0.2, ticks)) / held, `${order.map((n) => NAME[n])}`).toBeLessThan(0.002);
    }
  });
});

it.each([['CMI', 'MAMECMI', CMISynth], ['ASC', 'MAMEASC', ASCSynth]] as const)('%s: the keys still down keep sounding', async (chip, type, Synth) => {
  for (const order of ORDERS) {
    const { render, press, release } = await start(chip, type, Synth);
    order.forEach(press);
    render(0.3);
    for (const note of order.slice(0, -1)) {
      release(note);
      render(1);
      expect(rms(render(0.2)), `${NAME[note]} up`).toBeGreaterThan(0.005);
    }
  }
});

describe('key-offs sent to the chip', () => {
  const posts = (Synth: new () => MAMEBaseSynth) => {
    clock.__workletClock = 0;
    const offs: unknown[] = [];
    const synth = Object.assign(new Synth(), {
      _isReady: true, romLoaded: true,
      workletNode: { port: { postMessage: (m: { type: string; note?: number }) => { if (/off$/i.test(m.type)) offs.push(m.note ?? m.type); } } },
    });
    return { synth, offs };
  };

  it('two keys tapped shorter than the minimum gate are both released', () => {
    vi.useFakeTimers();
    const { synth, offs } = posts(ASCSynth);
    synth.triggerAttack(60);
    synth.triggerAttack(64);
    synth.releaseNote(60);
    synth.releaseNote(64);
    vi.advanceTimersByTime(100);
    expect(offs).toEqual([60, 64]);
  });

  it.each([['SN76477', SN76477Synth, 0], ['TR-707', TR707Synth, 'allNotesOff']] as const)('%s, one sound for all keys, stops with the newest one', (_n, Synth, off) => {
    const { synth, offs } = posts(Synth);
    synth.triggerAttack(60, 0);
    synth.triggerAttack(64, 0);
    synth.releaseNote(60, 1);
    expect(offs).toEqual([]);
    synth.releaseNote(64, 1);
    expect(offs).toEqual([off]);
  });
});

describe('Apple Sound Chip knobs stored with the instrument', () => {
  it('Attack fades in, Release leaves a tail', async () => {
    const play = async (parameters: Record<string, number>) => {
      const { render, press, release } = await start('ASC', 'MAMEASC', ASCSynth, parameters);
      press(60);
      const early = rms(render(0.05));
      const full = rms(render(2.5).subarray(-9600));
      release(60);
      render(0.2);
      return { early: early / full, tail: rms(render(0.1)) / full };
    };
    const short = await play({ _program: 0, ...ascPresetParameters(0) });
    const long = await play({ _program: 0, ...ascPresetParameters(0), attack: 1, release: 1 });
    console.log('[ASC]', JSON.stringify({ short, long }));
    expect(short.early).toBeGreaterThan(0.8);
    expect(long.early).toBeLessThan(0.1);
    expect(short.tail).toBeLessThan(0.001);
    expect(long.tail).toBeGreaterThan(0.4);
  });

  it('the knob values of each program are the program', async () => {
    for (let program = 0; program < 8; program++) {
      const sound = async (parameters: Record<string, number>) => {
        const { render, press, release } = await start('ASC', 'MAMEASC', ASCSynth, parameters);
        press(60);
        const on = render(0.1);
        release(60);
        return [...on, ...render(0.1)];
      };
      const a = await sound({ _program: program });
      const b = await sound(ascPresetParameters(program));
      expect(Math.max(...a.map((v, i) => Math.abs(v - b[i]))), `program ${program}`).toBeLessThan(1e-4);
    }
  });
});
