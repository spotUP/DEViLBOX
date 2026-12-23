/**
 * Panel knobs that no running synth followed: the drums, the wavetable synth and four Tone.js knobs. Each is turned on a
 * live instance and the sound is compared with the unturned one (real Web Audio, rendered offline, no device opened).
 * That they record and play a lane is counted in panelKnobsRecordLanes.test.ts.
 */
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { installRealWebAudio } from '@/test/audio/realWebAudio';
import type { InstrumentConfig } from '@/types/instrument';

const native = vi.hoisted(() => ({ context: null as unknown }));
vi.mock('@/utils/audio-context', async (original) => ({
  ...await original<typeof import('@/utils/audio-context')>(),
  getDevilboxAudioContext: () => native.context,
  audioNow: () => 0,
}));

// The bit crusher is an AudioWorklet, which jsdom's insecure context refuses. A plain gain passes the ChipSynth through.
vi.mock('tone', async (original) => {
  const real = await original<typeof import('tone')>();
  return { ...real, BitCrusher: class extends real.Gain { readonly bits = { value: 8 }; constructor() { super(1); } } };
});

let Tone: typeof import('tone');
let core: typeof import('../factories/ToneJSSynthFactory');
let community: typeof import('../factories/CommunitySynthFactory');
let defaults: typeof import('@/types/instrument/defaults');

beforeAll(async () => {
  installRealWebAudio();
  Tone = await import('tone');
  core = await import('../factories/ToneJSSynthFactory');
  community = await import('../factories/CommunitySynthFactory');
  defaults = await import('@/types/instrument/defaults');
}, 300000);

afterEach(() => { vi.useRealTimers(); });

interface Live {
  connect(to: unknown): void;
  triggerAttack(note: string, time: number, velocity: number): void;
  applyConfig(block: unknown): void;
}
type Create = (config: InstrumentConfig) => unknown;

/** A held note, with `edit` applied to the running synth right after the strike and a second strike later. */
async function render(create: Create, synthType: string, key: string, block: object, edit?: object): Promise<Float32Array> {
  const buffer = await Tone.Offline(() => {
    const synth = create({ id: 1, name: 't', synthType, volume: -6, [key]: block } as unknown as InstrumentConfig) as Live;
    synth.connect(Tone.getDestination());
    synth.triggerAttack('A3', 0.05, 1);
    if (edit) synth.applyConfig(edit);
    synth.triggerAttack('A3', 0.6, 1);
  }, 1.1);
  return buffer.getChannelData(0).slice();
}

/** Energy of the difference over the energy of the first. */
function change(a: Float32Array, b: Float32Array): number {
  let energy = 0, difference = 0;
  for (let i = 0; i < a.length; i++) { energy += a[i] ** 2; difference += (a[i] - b[i]) ** 2; }
  expect(energy).toBeGreaterThan(1e-3);
  return difference / energy;
}

describe('a knob turned on the running synth is heard', () => {
  const cases: Array<[string, () => { create: Create; type: string; key: string; block: object; edit: object }]> = [
    ['kick pitch', () => drum('kick', { pitch: 160 })],
    ['kick drive, from none', () => drum('kick', { drive: 100 }, { drive: 0 })],
    ['ChipSynth vibrato depth', () => tone(core.createChipSynth, 'ChipSynth', 'chipSynth', defaults.DEFAULT_CHIP_SYNTH,
      { vibrato: { ...defaults.DEFAULT_CHIP_SYNTH.vibrato, depth: 80 } })],
    ['PWMSynth width', () => tone(core.createPWMSynth, 'PWMSynth', 'pwmSynth', defaults.DEFAULT_PWM_SYNTH, { pulseWidth: 10 })],
    ['FormantSynth morph', () => tone(community.createFormantSynth, 'FormantSynth', 'formantSynth', defaults.DEFAULT_FORMANT_SYNTH,
      { vowelMorph: { ...defaults.DEFAULT_FORMANT_SYNTH.vowelMorph, amount: 100 } })],
  ];
  const tone = (create: Create, type: string, key: string, block: object, turned: object) =>
    ({ create, type, key, block, edit: { ...block, ...turned } });
  const drum = (drumType: 'kick', turned: object, start: object = {}) => {
    const base = defaults.DEFAULT_DRUM_MACHINE;
    const block = { ...base, drumType, [drumType]: { ...base[drumType], ...start } };
    return tone(core.createDrumMachine, 'DrumMachine', 'drumMachine', block, { [drumType]: { ...block[drumType], ...turned } });
  };

  for (const [name, make] of cases) {
    it(name, async () => {
      const { create, type, key, block, edit } = make();
      const plain = await render(create, type, key, block);
      expect(change(plain, await render(create, type, key, block, edit))).toBeGreaterThan(0.02);
    }, 60000);
  }

  it('hi-hat tone, metal and decay reach the voice', async () => {
    const base = { ...defaults.DEFAULT_DRUM_MACHINE, drumType: 'hihat' as const };
    const hat = core.createDrumMachine({ id: 1, synthType: 'DrumMachine', drumMachine: base } as unknown as InstrumentConfig) as unknown as
      { applyConfig(block: unknown): void; options: Record<string, unknown> };
    hat.applyConfig({ ...base, hihat: { tone: 100, decay: 400, metallic: 90 } });
    expect(hat.options).toMatchObject({ resonance: 8000, modulationIndex: 62, envelope: { decay: 0.4 } });
  });
});

describe('Wavetable', () => {
  const RATE = 44100;
  const start = async () => {
    const context = new OfflineAudioContext(2, RATE, RATE);
    native.context = context;
    const { WavetableSynth } = await import('../WavetableSynth');
    const synth = new WavetableSynth(structuredClone(defaults.DEFAULT_WAVETABLE));
    synth.output.connect(context.destination);
    return { synth, sound: async () => (await context.startRendering()).getChannelData(0).slice() };
  };

  it('cutoff moves a held note', async () => {
    const plain = await start();
    plain.synth.triggerAttack('A3', 0.01);
    const turned = await start();
    // each synth took its own context at its creation
    turned.synth.triggerAttack('A3', 0.01);
    turned.synth.applyConfig({ filter: { ...defaults.DEFAULT_WAVETABLE.filter, cutoff: 200 } });
    expect(change(await plain.sound(), await turned.sound())).toBeGreaterThan(0.02);
  });

  it('a new note plays the new envelope and unison count', async () => {
    const { synth } = await start();
    synth.applyConfig({
      envelope: { attack: 300, decay: 20, sustain: 40, release: 50 }, unison: { voices: 3.2, detune: 20, stereoSpread: 100 },
    });
    synth.triggerAttack('A3', 0.01);
    expect(synth.readVoice()?.env).toEqual({ attack: 0.3, decay: 0.02, sustain: 0.4, release: 0.05 });
    expect((synth as unknown as { lastVoice: { oscillators: unknown[] } }).lastVoice.oscillators).toHaveLength(3);
  });

  it('a note after a released one still sounds', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    const { synth, sound } = await start();
    synth.triggerAttack('A3', 0.01);
    synth.triggerRelease('A3', 0.05);
    vi.advanceTimersByTime(1000);
    synth.triggerAttack('A3', 0.5);
    vi.useRealTimers();
    const tail = (await sound()).subarray(RATE * 0.6);
    expect(tail.reduce((sum, v) => sum + v * v, 0)).toBeGreaterThan(1);
  });
});

it('a running grain player takes size, overlap and detune', async () => {
  const { updateComplexSynthParameters } = await import('../tone/SynthParameterUpdates');
  const grains = { grainSize: 0.1, overlap: 0.5, detune: 0 };
  updateComplexSynthParameters(
    { instruments: new Map([[1, grains]]), instrumentIdFromKey: (key: number) => key } as unknown as Parameters<typeof updateComplexSynthParameters>[0],
    1, { grainSize: 250, grainOverlap: 0, detune: 700 },
  );
  expect(grains).toEqual({ grainSize: 0.25, overlap: 0, detune: 700 });
});
