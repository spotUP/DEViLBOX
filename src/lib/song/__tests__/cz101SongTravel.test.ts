/**
 * A CZ-101 instrument carries its own patch, so a saved song plays the same sound on a browser whose
 * User library is empty, and the patch is listed there afterwards (once, by content).
 * Goes through the real project save (serializeProjectToBlob) and load (loadProjectFromObject).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('@/engine/ToneEngine', () => {
  const engine = {
    releaseAll: vi.fn(), disposeAllInstruments: vi.fn(), preloadInstruments: vi.fn(async () => {}),
    invalidateInstrument: vi.fn(), setBPM: vi.fn(), ensureInstrumentReady: vi.fn(),
  };
  return { getToneEngine: () => engine };
});
vi.mock('@/stores/useNotificationStore', () => ({ notify: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() } }));
vi.mock('@/lib/modland/ModlandDetector', () => ({ checkModlandFile: vi.fn(async () => ({ found: true })), markKnownSource: vi.fn(), isKnownSource: () => true }));
vi.mock('@/lib/songdb', () => ({ computeSongDBHash: () => '', lookupSongDB: async () => null }));
vi.mock('@stores/useInstrumentTypeStore', () => ({
  useInstrumentTypeStore: { getState: () => ({ resetClassified: () => {}, classifyInstruments: () => {} }) },
}));

import { setDevilboxAudioContext } from '@/utils/audio-context';
import { encodeCzSysex, czToneBytes, czToneToBase64, CZ101_TONE_NAME_PARAM, CZ101_TONE_PARAM, decodeCzTone, czToneFromBase64 } from '@engine/cz101/cz101Sysex';
import { CZ101_PRESET_BANK } from '@engine/cz101/cz101Presets';
import { usePresetStore } from '@stores/usePresetStore';
import { addCz101Tones, listCz101Patches, migrateLegacyCz101Patches } from '@stores/cz101UserPatches';
import { CZ101_LEGACY_STORE_KEY } from '@/lib/persistence/migrations/cz101UserPatchesToPresets';
import { czToneFromPatch } from '@engine/cz101/cz101Sysex';
import type { CZPatch } from '@engine/cz101/cz101Types';

setDevilboxAudioContext({ sampleRate: 44100, currentTime: 0 } as unknown as AudioContext);

const PATCH: CZPatch = {
  ...CZ101_PRESET_BANK[0].patch,
  name: 'Travel',
  octave: 1,
  line2: { ...CZ101_PRESET_BANK[0].patch.line1, detune: 700 },
};
const TONE = czToneToBase64(czToneBytes(encodeCzSysex(PATCH)));

const emptyLibrary = () => usePresetStore.setState({ userPresets: [] });

async function saveWithCzInstrument(): Promise<unknown> {
  const { useInstrumentStore } = await import('@/stores/useInstrumentStore');
  const { serializeProjectToBlob } = await import('@hooks/useProjectPersistence');
  const { decompressProject } = await import('@/lib/projectCompression');
  useInstrumentStore.getState().loadInstruments([{
    id: 1, name: 'CZ Travel', type: 'synth', synthType: 'CZ101', effects: [], volume: -8, pan: 0,
    parameters: { _program: 0, [CZ101_TONE_PARAM]: TONE, [CZ101_TONE_NAME_PARAM]: 'Travel', volume: 0.8 },
  } as never], { skipPreload: true });
  await Promise.resolve();
  const blob = serializeProjectToBlob();
  return JSON.parse(decompressProject(await blob.arrayBuffer()));
}

describe('a CZ-101 instrument travels inside a saved song', { timeout: 120000 }, () => {
  beforeEach(emptyLibrary);

  it('the saved project holds the tone bytes, and loading it on an empty library restores the instrument and lists the patch once', async () => {
    const saved = await saveWithCzInstrument() as { instruments: { parameters: Record<string, unknown> }[]; schemaVersion: number };
    expect(saved.instruments[0].parameters[CZ101_TONE_PARAM]).toBe(TONE);

    // another browser: nothing in the User library, no instrument loaded
    emptyLibrary();
    const { useInstrumentStore } = await import('@/stores/useInstrumentStore');
    useInstrumentStore.getState().loadInstruments([], { skipPreload: true });
    await Promise.resolve();
    expect(listCz101Patches()).toEqual([]);

    const { loadProjectFromObject } = await import('@hooks/useProjectPersistence');
    expect(await loadProjectFromObject(structuredClone(saved))).toBe(true);
    await Promise.resolve();

    const loaded = useInstrumentStore.getState().instruments.find((i) => i.synthType === 'CZ101')!;
    const parameters = loaded.parameters as Record<string, unknown>;
    expect(parameters[CZ101_TONE_PARAM]).toBe(TONE);
    expect(decodeCzTone(czToneFromBase64(parameters[CZ101_TONE_PARAM] as string)).patch.line2?.detune).toBeCloseTo(700, -1);
    expect(listCz101Patches().map((p) => [p.name, p.tone])).toEqual([['Travel', TONE]]);

    // loading it a second time does not list it twice
    expect(await loadProjectFromObject(structuredClone(saved))).toBe(true);
    await Promise.resolve();
    expect(listCz101Patches().length).toBe(1);
  });

  it('a library entry of another name for the same sound is not duplicated, and keeps its own name', () => {
    addCz101Tones([{ name: 'My Name', tone: TONE }]);
    addCz101Tones([{ name: 'Travel', tone: TONE }]);
    expect(listCz101Patches().map((p) => p.name)).toEqual(['My Name']);
  });

  it('the retired library in localStorage (v1 decoded patches, v2 tone bytes) moves into the presets once', () => {
    // 'New' must be a different sound: presets are keyed by content, so the same tone under a second name is not listed
    const OTHER = czToneToBase64(czToneFromPatch({ ...PATCH, line2: { ...CZ101_PRESET_BANK[0].patch.line1, detune: 300 } }));
    const data: Record<string, string> = { [CZ101_LEGACY_STORE_KEY]: JSON.stringify({ version: 1, state: { patches: [{ id: 3, name: 'Old', patch: PATCH }, { id: 4, name: 'New', tone: OTHER }] } }) };
    const storage = { getItem: (k: string) => data[k] ?? null, removeItem: (k: string) => { delete data[k]; } } as unknown as Storage;
    migrateLegacyCz101Patches(storage);
    expect(listCz101Patches().map((p) => [p.name, p.tone])).toEqual([['Old', TONE], ['New', OTHER]]);
    expect(data[CZ101_LEGACY_STORE_KEY]).toBeUndefined();
    migrateLegacyCz101Patches(storage); // second run: nothing left to move
    expect(listCz101Patches().length).toBe(2);
  });
});
