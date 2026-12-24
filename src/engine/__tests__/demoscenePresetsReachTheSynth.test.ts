/**
 * Oidos and WaveSabre presets and saved edits played the default sound: creation read only the Renoise import data
 * (`xrns`), and a live edit sent the Oidos wrapper or the wrong WaveSabre variant. What the worklet receives is checked.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('@/utils/audio-context', async (importOriginal) => {
  const node = () => ({ gain: { value: 1 }, connect: vi.fn(), disconnect: vi.fn() });
  const context = { sampleRate: 48000, destination: {}, state: 'running', createGain: node, audioWorklet: { addModule: async () => undefined } };
  return { ...(await importOriginal<object>()), getDevilboxAudioContext: () => context };
});
vi.mock('@engine/audio/workletKeepalive', () => ({ connectKeepalive: vi.fn() }));
const { update } = vi.hoisted(() => ({ update: vi.fn() }));
vi.mock('@engine/ToneEngine', () => {
  const engine = new Proxy({}, { get: (_t, key) => (key === 'updateComplexSynthParameters' ? update : () => undefined) });
  return { getToneEngine: () => engine, ToneEngine: { getInstance: () => engine } };
});

import { InstrumentFactory } from '../InstrumentFactory';
import { SynthRegistry } from '../registry/SynthRegistry';
import '../registry/sdk/demoscene';
import { synthPresetToInstrumentFields } from '@/components/drumpad/utils/presetLoader';
import { OIDOS_PRESETS } from '@/constants/synthPresets/oidos';
import { WAVESABRE_FALCON_PRESETS, WAVESABRE_SLAUGHTER_PRESETS } from '@/constants/synthPresets/wavesabre';
import { getInstrumentLayout, SYNTH_LAYOUTS } from '@/constants/synthLayouts';
import { DEFAULT_OIDOS_INSTRUMENT, type OidosInstrumentConfig } from '@typedefs/oidosInstrument';
import { DEFAULT_WAVESABRE_INSTRUMENT, FalconParamIndex, SlaughterParamIndex, type WaveSabreInstrumentConfig } from '@typedefs/wavesabreInstrument';
import type { InstrumentConfig, SynthType } from '@typedefs/instrument';
import { useInstrumentStore } from '@/stores/useInstrumentStore';

type Message = { type: string; synthType?: string; data?: { index?: number; value?: number; params?: Record<string, number>; synthType?: string } };
let sent: Message[] = [];
class FakeWorkletNode {
  port = {
    onmessage: null as ((e: { data: { type: string } }) => void) | null,
    postMessage: (message: Message) => {
      sent.push(message);
      if (message.type === 'init') queueMicrotask(() => this.port.onmessage?.({ data: { type: 'ready' } }));
    },
  };
  connect() { /* fake */ }
  disconnect() { /* fake */ }
}

beforeEach(() => {
  sent = [];
  vi.stubGlobal('AudioWorkletNode', FakeWorkletNode);
  vi.stubGlobal('fetch', async () => ({ ok: true, status: 200, arrayBuffer: async () => new ArrayBuffer(8), text: async () => '' }));
});
afterEach(() => { vi.unstubAllGlobals(); });

/** What the synth ends up with: the last value sent for each parameter index, the variant and the message order. */
async function heard(create: (config: InstrumentConfig) => unknown, config: Partial<InstrumentConfig>) {
  sent = [];
  const synth = create({ id: 1, name: 'T', type: 'synth', effects: [], volume: -10, pan: 0, ...config } as InstrumentConfig);
  await (synth as { ensureInitialized: () => Promise<void> }).ensureInitialized();
  const params: Record<number, number> = {};
  for (const { type, data } of sent) {
    if (type === 'setParameter') params[data!.index!] = data!.value!;
    if (type === 'setParameters') Object.assign(params, data!.params);
  }
  return { params, variant: sent.find((m) => m.type === 'init')?.data?.synthType, order: sent.map((m) => m.type) };
}

/** Both places that build these synths. */
const BUILDERS: Array<[string, (config: InstrumentConfig) => unknown]> = [
  ['registry', (c) => SynthRegistry.get(c.synthType)!.create(c)],
  ['factory', (c) => {
    const get = vi.spyOn(SynthRegistry, 'get').mockReturnValue(undefined);
    try { return InstrumentFactory.createInstrument(c); } finally { get.mockRestore(); }
  }],
];
const fields = (synthType: SynthType, config: Record<string, unknown>) => ({ synthType, ...synthPresetToInstrumentFields(synthType, config) });

describe.each(BUILDERS)('demoscene synths built by the %s', (_name, create) => {
  it('every Oidos preset reaches the synth', async () => {
    for (const preset of OIDOS_PRESETS) {
      const { params } = await heard(create, fields('OidosSynth', preset.config));
      const patch = (preset.config as Partial<OidosInstrumentConfig>).synth!;
      expect(params[0], preset.name).toBe(patch.seed);
      expect(params[1], preset.name).toBe(patch.modes);
    }
  });

  it.each([['slaughter', WAVESABRE_SLAUGHTER_PRESETS, SlaughterParamIndex], ['falcon', WAVESABRE_FALCON_PRESETS, FalconParamIndex]] as const)(
    'every WaveSabre %s preset reaches its own synth', async (variant, presets, indexOf) => {
      for (const preset of presets) {
        const got = await heard(create, fields('WaveSabreSynth', preset.config));
        expect(got.variant, preset.name).toBe(variant);
        const patch = new Map<string, number>(Object.entries((preset.config as Partial<WaveSabreInstrumentConfig>)[variant]!));
        for (const [name, index] of Object.entries(indexOf)) if (index >= 0) expect(got.params[index], `${preset.name} ${name}`).toBe(patch.get(name));
      }
    });

  it('a Renoise import without own edits sends exactly its import data; an edit goes on top', async () => {
    const parameters = [0.11, 0.22, 0.33];
    const plain = await heard(create, { synthType: 'WaveSabreSynth', xrns: { synthType: 'wavesabre-slaughter', parameters } });
    expect(plain.params).toEqual({ 0: 0.11, 1: 0.22, 2: 0.33 });
    const chunk = { synthType: 'wavesabre-slaughter', parameters, parameterChunk: btoa('abcd') };
    expect((await heard(create, { synthType: 'WaveSabreSynth', xrns: chunk })).order).toEqual(['init', 'setChunk']);
    const edited = await heard(create, { synthType: 'WaveSabreSynth', xrns: chunk, wavesabre: { slaughter: { cutoff: 0.77 } } as unknown as WaveSabreInstrumentConfig });
    expect(edited.order).toEqual(['init', 'setChunk', 'setParameter']);
    expect(edited.params).toEqual({ [SlaughterParamIndex.cutoff]: 0.77 });

    const withDefaults = await heard(create, { synthType: 'WaveSabreSynth', xrns: chunk, wavesabre: DEFAULT_WAVESABRE_INSTRUMENT });
    expect(withDefaults.order).toEqual(['init', 'setChunk']);

    for (const oidos of [undefined, DEFAULT_OIDOS_INSTRUMENT]) {
      const got = await heard(create, { synthType: 'OidosSynth', xrns: { synthType: 'oidos', parameters }, oidos });
      expect(got.params).toMatchObject({ 0: 0.11, 1: 0.22, 2: 0.33 });
    }
  });
});

it('a Slaughter preset opens the Slaughter panel', () => {
  const config = fields('WaveSabreSynth', WAVESABRE_SLAUGHTER_PRESETS[1].config);
  expect(getInstrumentLayout(config as InstrumentConfig)).toBe(SYNTH_LAYOUTS.WaveSabreSlaughter);
});

describe('a live edit', () => {
  const edit = (instrument: Partial<InstrumentConfig>, updates: Partial<InstrumentConfig>) => {
    update.mockClear();
    const id = useInstrumentStore.getState().createInstrument(instrument);
    useInstrumentStore.getState().updateInstrument(id, updates);
    return update.mock.calls.at(-1)?.[1];
  };

  it('sends the flat Oidos patch', () => {
    const synth = { ...DEFAULT_OIDOS_INSTRUMENT.synth, seed: 0.9 };
    expect(edit({ synthType: 'OidosSynth', oidos: DEFAULT_OIDOS_INSTRUMENT }, { oidos: { ...DEFAULT_OIDOS_INSTRUMENT, synth } })).toEqual(synth);
  });

  it('sends a Falcon its Falcon patch', () => {
    const falcon = { ...DEFAULT_WAVESABRE_INSTRUMENT.falcon!, osc1Waveform: 0.9 };
    const base = { synthType: 'WaveSabreSynth' as const, xrns: { synthType: 'wavesabre-falcon' }, wavesabre: DEFAULT_WAVESABRE_INSTRUMENT };
    expect(edit(base, { wavesabre: { ...DEFAULT_WAVESABRE_INSTRUMENT, falcon } })).toEqual(falcon);
  });
});
