/**
 * An old ZynAddSubFX preset plays at another level: saved before schema 32 its volumes were decibels from 0 to 1.
 * They are converted once, wherever the preset comes from, and never again.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CURRENT_SCHEMA } from '@/lib/persistence/migrations';
import { instrumentConfigToNKSPreset, nksPresetToInstrumentConfig } from '@/midi/performance/presetIntegration';
import type { InstrumentConfig } from '@typedefs/instrument';
import { usePresetStore, type UserPreset } from '../usePresetStore';

vi.mock('@/engine/ToneEngine', () => {
  const engine = new Proxy({}, { get: () => () => Promise.resolve() });
  return { getToneEngine: () => engine };
});

const KEY = 'devilbox-user-presets';
const OLD = { addVolume: 0.5, subVolume: 0.8, addVoice1Volume: 0, addVoice2Volume: 0.5, addVoice3Volume: 0 };
/** The same levels on the knobs of today: 0.8 + (127 v - 101.6) * 0.625 dB for a part, 1 + 60 (v - 1) dB for a voice. */
const NEW = { addVolume: (101.6 - 0.3 / 0.625) / 127, subVolume: 0.8, addVoice1Volume: 59 / 60, addVoice2Volume: 1 - 0.5 / 60, addVoice3Volume: 0 };

const zyn = (volumes: object): InstrumentConfig =>
  structuredClone({ id: 1, name: 'Zyn', type: 'synth', synthType: 'ZynAddSubFX', effects: [], volume: -8, pan: 0, zynaddsubfx: volumes }) as never;
const preset = (id: string, volumes: object, extra: object = {}): UserPreset => {
  const { id: _id, ...config } = zyn(volumes);
  void _id;
  return { id, name: id, category: 'User', synthType: 'ZynAddSubFX', tags: [], createdAt: 1, updatedAt: 1, config, ...extra } as UserPreset;
};
const volumes = (config: object) => (config as { zynaddsubfx: Record<string, number> }).zynaddsubfx;
const expectNew = (config: object) => {
  for (const [key, value] of Object.entries(NEW)) expect(volumes(config)[key], key).toBeCloseTo(value, 9);
};
const store = () => usePresetStore.getState();
/** What the browser holds, as text. */
const stored = () => localStorage.getItem(KEY) ?? '';
async function open(text: string): Promise<void> {
  localStorage.setItem(KEY, text);
  await usePresetStore.persist.rehydrate();
}

describe('ZynAddSubFX volumes in user presets', () => {
  beforeEach(() => { usePresetStore.setState({ userPresets: [], rippedPresets: [], recentPresetIds: [] }); });

  it('converts stored presets of version 3 once: open, save, open again keeps the values', async () => {
    await open(JSON.stringify({ version: 3, state: { userPresets: [preset('a', OLD)], rippedPresets: [preset('b', OLD)], recentPresetIds: [] } }));
    expectNew(store().userPresets[0].config);
    expectNew(store().rippedPresets[0].config);
    store().addToRecent('a'); // any change writes the store
    const saved = stored();
    await open(saved);
    expect(JSON.parse(saved).version).toBe(11);
    expectNew(store().userPresets[0].config);
    expectNew(store().rippedPresets[0].config);
  });

  it('leaves a preset of another synth as it was', async () => {
    const other = { ...preset('c', {}), synthType: 'Synth', config: { name: 'c', type: 'synth', synthType: 'Synth', effects: [], volume: -8, pan: 0 } };
    await open(JSON.stringify({ version: 3, state: { userPresets: [other], rippedPresets: [] } }));
    expect(store().userPresets[0].config).toEqual(other.config);
  });

  it('converts presets from a JSON file or the account by their own stamp', () => {
    store().importPresets([preset('old', OLD), preset('s31', OLD, { schemaVersion: 31 }), preset('now', NEW, { schemaVersion: CURRENT_SCHEMA }), preset('newer', NEW, { schemaVersion: CURRENT_SCHEMA + 1 })]);
    for (const p of store().userPresets) expectNew(p.config);
    expect(store().userPresets.map((p) => p.schemaVersion)).toEqual([CURRENT_SCHEMA, CURRENT_SCHEMA, CURRENT_SCHEMA, CURRENT_SCHEMA + 1]);
    // Exported and imported again.
    store().importPresets(JSON.parse(JSON.stringify(store().exportPresets())) as UserPreset[]);
    for (const p of store().userPresets) expectNew(p.config);
  });

  it('stamps every new preset, so that its volumes are never converted', () => {
    store().savePreset(zyn(NEW), 'saved', 'User');
    store().addImportedPresets([{ name: 'xiz', synthType: 'ZynAddSubFX', config: zyn(NEW), attribution: {} }]);
    store().harvestFromSong([zyn(NEW)], 'song');
    const all = [...store().userPresets, ...store().rippedPresets];
    expect(all).toHaveLength(3);
    expect(all.map((p) => p.schemaVersion)).toEqual([CURRENT_SCHEMA, CURRENT_SCHEMA, CURRENT_SCHEMA]);
    usePresetStore.setState({ userPresets: [], rippedPresets: [] });
    store().importPresets(all.slice(1));
    for (const p of store().userPresets) expectNew(p.config);
  });

  it('converts an old .nksf preset once and leaves a new one alone', () => {
    const old = instrumentConfigToNKSPreset(zyn(OLD));
    old.blob = new TextEncoder().encode(JSON.stringify(zyn(OLD))).buffer as ArrayBuffer; // as written before the stamp
    const read = nksPresetToInstrumentConfig(old, 1);
    expectNew(read);
    const again = nksPresetToInstrumentConfig(instrumentConfigToNKSPreset(read), 1);
    expect(again).toEqual(read);
  });
});
