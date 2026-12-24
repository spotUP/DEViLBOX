/**
 * New WaveSabre instruments were 30 to 45 dB quieter than the other synths. Runs what each synth sends through the real
 * worklet and WASM and adds the instrument volume: new instruments and presets play near the -10 dB peak every synth is
 * set to; a saved song and a Renoise import keep their level.
 */
import { afterAll, beforeAll, describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ROOT } from './workletHarness';
import { makeCustomRig, emscriptenTransform, type Rig } from '@/components/instruments/curves/__tests__/wasmRig';

vi.mock('@/utils/audio-context', async (orig) => ({
  ...(await orig<object>()),
  getDevilboxAudioContext: () => ({ createGain: () => ({ gain: { value: 1 }, connect() {}, disconnect() {} }) }),
}));
vi.mock('@engine/wasm/WASMSingletonBase', async (orig) => ({ ...(await orig<object>()), loadWASMAssets: async () => {} }));

import { buildPresetIndex, getAllPresets } from '@/components/drumpad/utils/presetLoader';
import { createOidos, createWaveSabre } from '@engine/demosceneSynths';
import { getNormalizedVolume } from '@engine/factories/volumeNormalization';
import { TunefishSynth } from '@engine/tunefish/TunefishSynth';
import { waveSabreVariantOf } from '@engine/wavesabre/waveSabreVariant';
import { applySynthTypeDefaults } from '@stores/instrument/synthTypeDefaults';
import type { InstrumentConfig, SynthType } from '@typedefs/instrument';
import { DEFAULT_FALCON_CONFIG, DEFAULT_SLAUGHTER_CONFIG, FalconParamIndex, SlaughterParamIndex } from '@typedefs/wavesabreInstrument';

type Msg = { type: string; data?: { index?: number; value?: number; params?: Record<number, number> } };
let sent: Msg[] = [];
vi.stubGlobal('AudioWorkletNode', class {
  port = {
    onmessage: null as ((e: { data: object }) => void) | null,
    postMessage: (m: Msg) => {
      if (m.type === 'init') queueMicrotask(() => this.port.onmessage?.({ data: { type: 'ready' } }));
      else sent.push(m);
    },
    close() {},
  };
  connect() {}
  disconnect() {}
});

const file = (name: string) => readFileSync(resolve(ROOT, 'public', name));
const isReady = (posted: Array<{ type?: string }>) => posted.some((m) => m.type === 'ready');
const oidosRig = (): Promise<Rig> => makeCustomRig('public/oidos/Oidos.worklet.js',
  (deliver) => deliver({ type: 'init', data: { wasmBytes: new Uint8Array(file('oidos/Oidos.wasm')) } }), isReady);
const waveSabreRig = (synthType: string): Promise<Rig> => makeCustomRig('public/wavesabre/WaveSabre.worklet.js',
  (deliver) => deliver({ type: 'init', data: { synthType, wasmBytes: {
    wasmBinary: new Uint8Array(file('wavesabre/WaveSabreSynth.wasm')), jsCode: emscriptenTransform(file('wavesabre/WaveSabreSynth.js').toString('utf8')),
  } } }), isReady);

const tunefishRig = (): Promise<Rig> => makeCustomRig('public/tunefish/Tunefish.worklet.js',
  (deliver) => deliver({ type: 'init', data: { wasmBytes: {
    wasmBinary: new Uint8Array(file('tunefish/TunefishSynth.wasm')), jsCode: file('tunefish/TunefishSynth.js').toString('utf8'),
  } } }), isReady);

/** The synth the app builds for an instrument, and its engine. */
const engineOf = (config: InstrumentConfig) => {
  if (config.synthType === 'OidosSynth') return { create: createOidos, rig: oidosRig };
  if (config.synthType === 'TunefishSynth') return { create: (c: InstrumentConfig) => new TunefishSynth(c.tunefish), rig: tunefishRig };
  return { create: createWaveSabre, rig: () => waveSabreRig(waveSabreVariantOf(config)) };
};

const instrument = (fields: Partial<InstrumentConfig>) =>
  ({ id: 1, name: 'T', type: 'synth', effects: [], volume: -12, pan: 0, ...fields }) as InstrumentConfig;
const NEW_INSTRUMENT = (key: string) => {
  const made = instrument({ synthType: 'Synth' as SynthType });
  applySynthTypeDefaults(made, key as SynthType, false);
  return made;
};
const ALL_PRESETS = getAllPresets(buildPresetIndex());
const presetsOf = (synthType: SynthType) => ALL_PRESETS.filter((p) => p.synthType === synthType && p.id.startsWith('synth-'))
  .map((p) => [p.name, instrument(p.config as Partial<InstrumentConfig>)] as const);

/** Everything the synth of this instrument sends its engine, with one held key. */
async function messages(config: InstrumentConfig, note = 62, velocity = 1): Promise<Msg[]> {
  sent = [];
  const synth = engineOf(config).create(config);
  await synth.ready();
  synth.triggerAttack(note, undefined, velocity);
  synth.dispose();
  return sent.filter((m) => ['setParameter', 'setParameters', 'setChunk', 'noteOn'].includes(m.type));
}

/** The engine values the instrument ends up with. */
const engineValues = async (config: InstrumentConfig) =>
  Object.assign({}, ...(await messages(config)).map((m) => m.data?.params ?? (m.type === 'setParameter' ? { [m.data!.index!]: m.data!.value } : {}))) as Record<number, number>;

/** Peak of one key held for two seconds, in dB, at the instrument's output. */
async function level(config: InstrumentConfig, note = 62, velocity = 1): Promise<number> {
  const rig = await engineOf(config).rig();
  for (const m of await messages(config, note, velocity)) await rig.send(m);
  const peak = (await rig.render(2)).audio.reduce((p, v) => Math.max(p, Math.abs(v)), 0);
  return 20 * Math.log10(Math.max(peak, 1e-9)) + getNormalizedVolume(config.synthType, config.volume);
}

/** The level every synth is calibrated to (src/test-runner.ts). */
const TARGET_DB = -10;
/** A one voice Falcon with Gain and instrument volume both at their highest is 9 dB under the target. */
const FALCON_TOP_DB = -19;

describe('new WaveSabre instruments and presets', () => {
  it.each([['WaveSabreSlaughter', NEW_INSTRUMENT('WaveSabreSlaughter')], ['WaveSabreFalcon', NEW_INSTRUMENT('WaveSabreFalcon')], ...presetsOf('WaveSabreSynth')] as const)(
    '%s plays near the level of the other synths', async (name, config) => {
      const db = await level(config);
      console.log(`[MEASURED] ${name}: ${db.toFixed(1)} dB`);
      expect(db).toBeGreaterThan(waveSabreVariantOf(config) === 'falcon' ? FALCON_TOP_DB - 0.5 : TARGET_DB - 6);
      expect(db).toBeLessThan(TARGET_DB + 6);
    });
});

describe('WaveSabre songs from before', () => {
  const old = { synthType: 'falcon' as const, falcon: { ...DEFAULT_FALCON_CONFIG }, slaughter: { ...DEFAULT_SLAUGHTER_CONFIG } };
  const GAIN = { falcon: FalconParamIndex.gain, slaughter: SlaughterParamIndex.gain };

  it.each([['falcon', -43], ['slaughter', -23.3]] as const)('a saved %s keeps its level, with or without a stored patch', async (variant, before) => {
    const xrns = { synthType: `wavesabre-${variant}` };
    for (const wavesabre of [old, undefined]) {
      const saved = instrument({ synthType: 'WaveSabreSynth', xrns, wavesabre });
      expect((await engineValues(saved))[GAIN[variant]]).toBe(0.5);
      expect(Math.abs((await level(saved)) - before)).toBeLessThan(1);
    }
  });

  it.each(['falcon', 'slaughter'] as const)('a Renoise %s import plays only its own values, also beside the default patch', async (variant) => {
    const xrns = { synthType: `wavesabre-${variant}`, parameters: [0.11, 0.22, 0.33] };
    for (const wavesabre of [undefined, old, NEW_INSTRUMENT('WaveSabreFalcon').wavesabre]) {
      const imported = instrument({ synthType: 'WaveSabreSynth', volume: 0, xrns, wavesabre });
      expect(await engineValues(imported)).toEqual({ 0: 0.11, 1: 0.22, 2: 0.33 });
      expect(getNormalizedVolume('WaveSabreSynth', imported.volume)).toBe(0);
    }
  });
});

describe('Oidos and Tunefish', () => {
  // Tunefish seeds its oscillator phases from the clock, which moves a peak by up to 12 dB: a still clock gives one answer.
  beforeAll(() => { vi.spyOn(Date, 'now').mockReturnValue(1000); vi.spyOn(performance, 'now').mockReturnValue(1000); });
  afterAll(() => { vi.restoreAllMocks(); });

  it.each([['new Oidos', NEW_INSTRUMENT('OidosSynth')], ['new Tunefish', NEW_INSTRUMENT('TunefishSynth')],
    ...presetsOf('OidosSynth').map(([name, config]) => ['Oidos ' + name, config] as const),
    ...presetsOf('TunefishSynth').map(([name, config]) => ['Tunefish ' + name, config] as const)] as const)(
    '%s plays near the level of the other synths', async (name, config) => {
      const db = await level(config);
      console.log(`[MEASURED] ${name}: ${db.toFixed(1)} dB`);
      expect(Math.abs(db - TARGET_DB)).toBeLessThan(config.synthType === 'TunefishSynth' ? 8 : 6.5);
    });

  it('an Oidos key played at half velocity is half as loud, as in the original', async () => {
    const init = NEW_INSTRUMENT('OidosSynth');
    expect((await level(init, 62, 1)) - (await level(init, 62, 0.5))).toBeCloseTo(6.02, 1);
  });
});
