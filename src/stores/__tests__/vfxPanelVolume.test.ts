/** VFX-PANEL-VOLUME: the instrument volume must reach the VFX output and survive a preset change, both kinds of it. */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const engine = vi.hoisted(() => ({
  instruments: new Map<number, unknown>(),
  setVolume: null as null | ((id: number, type: string, db: number | undefined) => void),
}));
const fakeEngine = vi.hoisted(() => new Proxy({
  getInstrumentKey: (id: number) => (id << 16) | 0xFFFF,
  instancesOf: (id: number) => [...engine.instruments.entries()].filter(([k]) => (k >> 16) === id).map(([, v]) => v),
  ensureInstrumentReady: async () => {},
  invalidateInstrument: (id: number) => { engine.instruments.delete((id << 16) | 0xFFFF); },
  setInstrumentVolume: (id: number, type: string, db: number | undefined) => engine.setVolume?.(id, type, db),
  updateMAMEChipParam: (id: number, key: string, value: number) => {
    (engine.instruments.get((id << 16) | 0xFFFF) as { setParam: (k: string, v: number) => void }).setParam(key, value);
  },
  instruments: engine.instruments,
}, { get: (t, k) => (k in t ? (t as Record<string | symbol, unknown>)[k] : () => undefined) }));
vi.mock('@engine/ToneEngine', () => ({ getToneEngine: () => fakeEngine }));
vi.mock('../../engine/ToneEngine', () => ({ getToneEngine: () => fakeEngine }));
vi.mock('@/utils/audio-context', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getDevilboxAudioContext: () => ({ currentTime: 0, createGain: () => ({ gain: { value: 1 }, connect() {}, disconnect() {} }) }),
}));
vi.mock('../../engine/MAMEEngine', () => ({
  MAMEEngine: { getInstance: () => ({ init: async () => {}, createInstance: () => 7, attachRenderer() {}, write() {}, setRom() {}, deleteInstance() {}, detachRenderer() {} }) },
  MAMESynthType: { VFX: 1 },
}));

import { setInstrumentVolumeOn, applyInstrumentOutputLevel } from '../../engine/instrumentOutputLevel';
import { getNormalizedVolume } from '../../engine/factories/volumeNormalization';
import { VFXSynth } from '../../engine/vfx/VFXSynth';
import { useInstrumentStore } from '../useInstrumentStore';
import type { InstrumentConfig } from '@typedefs/instrument';

engine.setVolume = (id, type, db) => setInstrumentVolumeOn(engine.instruments, id, type, db);
const presets = [
  { type: 'synth' as const, name: 'VFX A', synthType: 'MAMEVFX' as const, effects: [], volume: -10, pan: 0, parameters: { volume: 0.8 } },
  { type: 'synth' as const, name: 'VFX B', synthType: 'MAMEVFX' as const, effects: [], volume: -14, pan: 0, parameters: { volume: 0.5 } },
];
const stored = (id: number) => useInstrumentStore.getState().instruments.find((i) => i.id === id) as InstrumentConfig;
const level = (synth: VFXSynth) => 20 * Math.log10(synth.output.gain.value);

/** What InstrumentFactory does for a registry synth: the instance starts at the instrument's level. */
function sound(id: number): VFXSynth {
  const synth = new VFXSynth();
  applyInstrumentOutputLevel(synth, 'MAMEVFX', stored(id).volume);
  engine.instruments.set((id << 16) | 0xFFFF, synth);
  return synth;
}

describe('VFX instrument volume', () => {
  beforeEach(() => { useInstrumentStore.setState({ instruments: [] }); engine.instruments.clear(); });

  it('a volume move changes the output by that many dB, and a parameter preset leaves it there', () => {
    const id = useInstrumentStore.getState().createInstrument({ ...presets[0], volume: -10 } as never);
    const synth = sound(id);
    const start = level(synth);
    useInstrumentStore.getState().updateInstrument(id, { volume: -22 } as never);
    expect(level(synth)).toBeCloseTo(start - 12, 4);
    useInstrumentStore.getState().updateInstrument(id, { parameters: { ...presets[0].parameters, volume: 0.3, cutoff: 0.4 } } as never);
    expect(level(synth)).toBeCloseTo(start - 12, 4);
  });

  it('a preset loaded over it sounds at the volume the panel then shows', () => {
    const id = useInstrumentStore.getState().createInstrument({ ...presets[0], volume: -22 } as never);
    sound(id);
    const preset = presets[1];
    useInstrumentStore.getState().updateInstrument(id, { ...preset } as never);
    const now = (engine.instruments.get((id << 16) | 0xFFFF) as VFXSynth | undefined) ?? sound(id);
    expect(level(now)).toBeCloseTo(getNormalizedVolume('MAMEVFX', stored(id).volume), 4);
    expect(stored(id).volume).toBe(preset.volume);
  });
});
