/**
 * A preset saved by hand came back without its sound: only a fixed list of fields was saved, and loading it merged
 * into the sound that was there. Save, read back as text, load over another synth, compare.
 */
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { InstrumentConfig, SynthType } from '@typedefs/instrument';

vi.mock('@engine/ToneEngine', () => {
  const engine = new Proxy({}, { get: (_t, key) => (key === 'instruments' ? new Map() : () => undefined) });
  return { getToneEngine: () => engine };
});
vi.stubGlobal('fetch', () => new Promise(() => {}));

import { ALL_SYNTH_TYPES } from '@/constants/synthCategories';
import { createDefaultInstrument } from '@/stores/instrument/presetOps';
import { applySynthTypeDefaults } from '@/stores/instrument/synthTypeDefaults';
import { useInstrumentStore } from '../useInstrumentStore';
import { useNotificationStore } from '../useNotificationStore';
import { usePresetStore, type UserPreset } from '../usePresetStore';

type Fields = Record<string, unknown>;
const KEY = 'devilbox-user-presets';
const store = () => usePresetStore.getState();
const make = (fields: Fields): InstrumentConfig =>
  ({ id: 1, name: 'Mine', type: 'synth', synthType: 'Synth', effects: [], volume: -9, pan: 5, ...fields }) as unknown as InstrumentConfig;

/** Every field of InstrumentConfig, read from its source, so a new synth is in the test by itself. */
const FIELDS = (() => {
  const source = readFileSync('src/types/instrument/defaults.ts', 'utf8');
  const body = source.slice(source.indexOf('export interface InstrumentConfig {'));
  return [...body.slice(0, body.indexOf('\n}')).matchAll(/^ {2}(\w+)\??:/gm)].map((m) => m[1]);
})();
/** Fields a preset leaves out: the slot's own, and whole song files. */
const LEFT_OUT = ['id', 'isLive', 'color', 'manualInstrumentType', 'bridgeSlotId', 'uadeChipRam', 'uade', 'chiptuneModule', 'loadError'];
/** Fields with a meaning of their own, tested below or by every case here. */
const GENERAL = ['name', 'type', 'synthType', 'effects', 'volume', 'pan', 'metadata', 'sample'];
const BLOCKS = FIELDS.filter((f) => !LEFT_OUT.includes(f) && !GENERAL.includes(f));

/** What the instrument held before the preset: another synth, with a block of its own and a sample. */
const before = (): InstrumentConfig => make({
  id: 7, name: 'Before', synthType: 'PluckSynth', color: '#123456', tr909: { stale: 1 }, monk: { stale: 1 },
  sample: { url: 'data:audio/wav;base64,AAAA', baseNote: 'C-4', loop: false },
});

/** Saves, and reads the preset back from the browser storage. */
async function save(instrument: InstrumentConfig): Promise<UserPreset> {
  const id = store().savePreset(instrument, 'Kept', 'User');
  expect(id).toBeTruthy();
  await usePresetStore.persist.rehydrate();
  return store().userPresets.find((p) => p.id === id)!;
}

/** Saves, and loads the preset over `target`. */
async function saveAndLoad(instrument: InstrumentConfig, target = before()): Promise<{ saved: UserPreset; loaded: InstrumentConfig & Fields }> {
  const saved = await save(instrument);
  useInstrumentStore.setState({ instruments: [target], currentInstrumentId: target.id });
  useInstrumentStore.getState().applyPreset(target.id, saved.config);
  return { saved, loaded: useInstrumentStore.getState().instruments[0] as InstrumentConfig & Fields };
}

/** Numbers that say what the block is, or where it lies in a song: not settings. */
const MARKERS = ['cinter', 'version', 'sonixIndex', 'patch', 'block', 'instIndex'];
/** Moves the first number in `value`, so a default can not pass for the saved setting. */
function moved(value: unknown): unknown {
  let done = false;
  const walk = (v: unknown): unknown => {
    if (done) return v;
    if (typeof v === 'number') { done = true; return v + 0.25; }
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype) return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, MARKERS.includes(k) ? x : walk(x)]));
    return v;
  };
  return walk(value);
}
const errors = () => useNotificationStore.getState().notifications.filter((n) => n.type === 'error').map((n) => n.message);

/** Each synth of the registry that starts with a block of its own. */
const SYNTHS = ALL_SYNTH_TYPES.filter((t) => t !== 'UADESynth' && t !== 'ChiptuneModule').flatMap((type) => {
  const fresh = createDefaultInstrument(1);
  fresh.synthType = type;
  applySynthTypeDefaults(fresh, type, false);
  const own = Object.keys(fresh).filter((k) => BLOCKS.includes(k) && fresh[k as keyof InstrumentConfig] && typeof fresh[k as keyof InstrumentConfig] === 'object');
  return own.length > 0 ? [{ type, fresh, own }] : [];
});

beforeEach(() => {
  localStorage.removeItem(KEY);
  usePresetStore.setState({ userPresets: [], rippedPresets: [], recentPresetIds: [] });
  useNotificationStore.setState({ notifications: [] });
});

describe('a saved preset brings its sound back', () => {
  it('finds the fields and the synths to test', () => {
    expect(BLOCKS).toEqual(expect.arrayContaining(['zynaddsubfx', 'zynaddsubfxXml', 'dx7', 'furnace', 'lfo', 'pitchEnvelope', 'parameters']));
    expect(BLOCKS.length).toBeGreaterThan(100);
    expect(SYNTHS.length).toBeGreaterThan(100);
  });

  it.each(SYNTHS.map((s) => [s.type, s] as [SynthType, typeof s]))('%s: every block of the instrument, over another synth', async (_type, { fresh, own }) => {
    const instrument = { ...fresh, name: 'Mine', ...Object.fromEntries(own.map((k) => [k, moved(fresh[k as keyof InstrumentConfig])])) } as InstrumentConfig & Fields;
    const { loaded } = await saveAndLoad(instrument);
    for (const key of own) if (key !== 'tb303') expect(loaded[key], key).toMatchObject(JSON.parse(JSON.stringify(instrument[key])) as object);
    expect(loaded.synthType).toBe(instrument.synthType);
    expect(loaded.volume).toBe(instrument.volume);
    for (const key of ['tr909', 'monk']) if (!own.includes(key)) expect(loaded, key).not.toHaveProperty(key);
  });

  it.each(BLOCKS)('field %s is saved', async (field) => {
    const saved = await save(make({ [field]: { mark: 0.5 } }));
    expect((saved.config as unknown as Fields)[field]).toEqual({ mark: 0.5 });
  });

  it('loads over the same synth without the settings the preset does not have', async () => {
    const target = make({ synthType: 'ZynAddSubFX', zynaddsubfx: { addVolume: 0.1, padVolume: 0.9 }, zynaddsubfxXml: '<old/>', lfo: { enabled: true } });
    const { loaded } = await saveAndLoad(make({ synthType: 'ZynAddSubFX', zynaddsubfx: { addVolume: 0.7 } }), target);
    expect(loaded.zynaddsubfx).toEqual({ addVolume: 0.7 });
    expect(loaded).not.toHaveProperty('zynaddsubfxXml');
    expect(loaded).not.toHaveProperty('lfo');
  });

  it('leaves what belongs to the slot on the instrument', async () => {
    const target = make({ id: 7, color: '#123456', synthType: 'AmigaHybridSynth', amigaHybrid: { kind: 1, params: [9], patch: 640, period: 124 } });
    const { saved, loaded } = await saveAndLoad(make({ color: '#ffffff', synthType: 'AmigaHybridSynth', amigaHybrid: { kind: 2, params: [1, 2], patch: 128, period: 161 } }), target);
    expect(saved.config).not.toHaveProperty('color');
    expect(loaded).toMatchObject({ id: 7, color: '#123456', amigaHybrid: { kind: 2, params: [1, 2], patch: 640, period: 161 } });
  });

  it('keeps the effects of the instrument when an imported preset names none', () => {
    const effect = { id: 'fx-1', type: 'Reverb', enabled: true, wet: 50, parameters: {} };
    useInstrumentStore.setState({ instruments: [make({ effects: [effect] })] });
    useInstrumentStore.getState().applyPreset(1, { name: 'Bank', type: 'synth', synthType: 'DX7' } as InstrumentConfig);
    expect(useInstrumentStore.getState().instruments[0].effects).toMatchObject([{ type: 'Reverb', wet: 50 }]);
  });
});

describe('bytes in a preset', () => {
  it('brings a SunVox patch and typed arrays back as bytes', async () => {
    const patchData = new Uint8Array([1, 2, 250]).buffer;
    const { loaded } = await saveAndLoad(make({ synthType: 'SunVoxSynth', sunvox: { patchData, patchName: 'x' }, rawBinaryData: new Uint8Array([7, 8]) }));
    expect(loaded.sunvox).toBeDefined();
    expect(new Uint8Array(loaded.sunvox!.patchData as ArrayBuffer)).toEqual(new Uint8Array([1, 2, 250]));
    expect(loaded.rawBinaryData).toEqual(new Uint8Array([7, 8]));
  });

  it('keeps a small sample with its loop, once, and without its place in the song file', async () => {
    const audioBuffer = new Uint8Array(3000).fill(65).buffer;
    const url = `data:audio/wav;base64,${btoa('A'.repeat(3000))}`;
    const { saved, loaded } = await saveAndLoad(make({
      type: 'sample', synthType: 'Sampler', parameters: { sampleUrl: url },
      sample: { audioBuffer, url, baseNote: 'C-3', loop: true, loopStart: 4, loopEnd: 90, uadeSamplePtr: 4096, sourceInstrumentId: 3 },
    }));
    expect(JSON.stringify(saved.config).length).toBeLessThan(5000);
    expect(loaded.sample).toMatchObject({ url, baseNote: 'C-3', loop: true, loopStart: 4, loopEnd: 90 });
    expect(new Uint8Array(loaded.sample!.audioBuffer!)).toEqual(new Uint8Array(audioBuffer));
    expect(loaded.sample).not.toHaveProperty('uadeSamplePtr');
    expect(loaded.sample).not.toHaveProperty('sourceInstrumentId');
  });

  it.each([
    ['a sample too long for the browser storage', { type: 'sample', synthType: 'Sampler', sample: { url: '', audioBuffer: new ArrayBuffer(2_000_000) } }],
    ['a sample that is only an address in this tab', { type: 'sample', synthType: 'Sampler', sample: { url: 'blob:http://localhost/1' } }],
    ['a whole song file', { synthType: 'UADESynth', uade: { fileData: new ArrayBuffer(8) } }],
  ])('says so and saves nothing: %s', (_name, fields) => {
    expect(store().savePreset(make(fields), 'Kept', 'User')).toBeNull();
    expect(errors()).toHaveLength(1);
    expect(store().userPresets).toHaveLength(0);
  });

  it('a full browser storage loses no preset and says so', () => {
    store().savePreset(make({}), 'First', 'User');
    const stored = localStorage.getItem(KEY);
    expect(stored).toContain('First');
    const storage = usePresetStore.persist.getOptions().storage!;
    const full = JSON.stringify(store().userPresets).length;
    usePresetStore.persist.setOptions({ storage: { ...storage, setItem: (key, value) => {
      if (JSON.stringify((value.state as { userPresets: UserPreset[] }).userPresets).length > full) throw new DOMException('full', 'QuotaExceededError');
      return storage.setItem(key, value);
    } } });
    let result: unknown = 'threw';
    try { result = store().savePreset(make({}), 'Second', 'User'); } catch { /* judged below */ }
    usePresetStore.persist.setOptions({ storage });
    expect(result).toBeNull();
    expect(errors()).toHaveLength(1);
    expect(store().userPresets.map((p) => p.name)).toEqual(['First']);
    expect(localStorage.getItem(KEY)).toBe(stored);
  });
});
