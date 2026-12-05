/**
 * A restored ProTracker MOD keeps its 'mod' pattern layout (2026-12-05).
 *
 * Owner: sharing the restored session's MOD said "not loaded from a ProTracker
 * module". The layout MODParser sets holds functions and is never saved; the
 * restore kept the song as saved ("no stored module bytes": the MOD's bytes sit
 * in originalModuleData, not in an engine field), so the layout came back null.
 * The restore now re-decodes from originalModuleData, the parse a fresh load runs.
 */
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { songFile } from '../../../test/songPath';

vi.mock('@/engine/ToneEngine', () => {
  const engine = {
    releaseAll: vi.fn(), disposeAllInstruments: vi.fn(), preloadInstruments: vi.fn(async () => {}),
    invalidateInstrument: vi.fn(), setBPM: vi.fn(),
  };
  return { getToneEngine: () => engine };
});
vi.mock('@stores/useInstrumentTypeStore', () => ({
  useInstrumentTypeStore: { getState: () => ({ resetClassified: () => {}, classifyInstruments: () => {} }) },
}));

const NAME = 'world class dub.mod';

describe('restoring a saved MOD', () => {
  it('brings back the MOD pattern layout the fresh load had, with the edited cell kept', async () => {
    const { parseModuleToSong } = await import('@/lib/import/parseModuleToSong');
    const { baselineOf } = await import('@/lib/song/gridBaseline');
    const { makeEmptyTestSnapshot, applySavedProject } = await import('@hooks/useProjectPersistence');
    const { useFormatStore } = await import('@stores/useFormatStore');
    const { useTrackerStore } = await import('@stores/useTrackerStore');
    const { songLayoutFormatId } = await import('@lib/formats/EditableFormatRegistry');

    const raw = readFileSync(songFile(NAME));
    const bytes = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer;
    const song = await parseModuleToSong(new File([bytes], NAME));
    expect(songLayoutFormatId(song)).toBe('mod');

    const patterns = structuredClone(song.patterns);
    const baseline = baselineOf(patterns);
    patterns[0].channels[0].rows[2] = { ...patterns[0].channels[0].rows[2], note: 37 };

    // As the save writes a libopenmpt MOD: bytes in originalModuleData, no engine field, no layout.
    const project = makeEmptyTestSnapshot() as unknown as Record<string, unknown>;
    Object.assign(project, {
      patterns,
      instruments: song.instruments,
      patternOrder: song.songPositions,
      bpm: song.initialBPM,
      trackerFormat: 'MOD',
      originalModuleData: { base64: Buffer.from(raw).toString('base64'), format: 'MOD' },
      gridBaseline: baseline,
    });
    delete project.nativeEngineData;
    delete project.nativeEngineMeta;
    delete project.nativeCompanionFiles;

    expect(await applySavedProject(project as never, { fromRecovery: true })).toBe(true);

    const f = useFormatStore.getState();
    expect(songLayoutFormatId({ uadePatternLayout: f.uadePatternLayout ?? undefined, uadeVariableLayout: f.uadeVariableLayout ?? undefined })).toBe('mod');
    expect(useTrackerStore.getState().patterns[0].channels[0].rows[2].note).toBe(37);
  }, 60000);
});
