/**
 * The TB-303 model (which mods sound and show) and the case colour are part of the instrument: a song saved and
 * opened again has both, and a song saved before they existed has neither (it plays and looks as before).
 */
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { decompressProject } from '@/lib/projectCompression';
import { createEmptyPattern } from '@/stores/useTrackerStore';
import { savedSongToApply, savedSongToJson, type SavedSongFields } from '../savedSong';

vi.mock('@/engine/ToneEngine', () => {
  const engine = new Proxy({}, { get: () => () => Promise.resolve() });
  return { getToneEngine: () => engine };
});
vi.mock('@stores/useInstrumentTypeStore', () => ({
  useInstrumentTypeStore: { getState: () => ({ resetClassified: () => {}, classifyInstruments: () => {} }) },
}));
vi.mock('@/stores/useNotificationStore', () => ({ notify: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() } }));

const STORED = { model: 'original', panelCase: 'yellowAcid', devilFish: { filterFmDepth: 0.7 } };
const song = (tb303: object): SavedSongFields => structuredClone({
  metadata: { name: 'acid', author: '', description: '' }, bpm: 125, patterns: [createEmptyPattern()], patternOrder: [0],
  instruments: [{ id: 1, name: '303', type: 'synth', synthType: 'TB303', effects: [], volume: -9, pan: 0, tb303 }],
}) as never;
const tb303 = (s: { instruments: unknown }) => (s.instruments as Array<{ tb303: Record<string, unknown> }>)[0].tb303;

describe('the TB-303 model and case in saved songs', () => {
  beforeAll(async () => { await import('../applySong'); await import('@/lib/export/exporters'); }, 240000);

  it('keeps both through the song file, with the settings of the mods the model lacks', () => {
    expect(tb303(savedSongToApply(JSON.parse(savedSongToJson(song(STORED)))))).toMatchObject(STORED);
  });

  it('adds neither to a song saved without them', () => {
    const read = tb303(savedSongToApply(JSON.parse(savedSongToJson(song({ devilFish: { filterFmDepth: 0.7 } })))));
    expect(read.model).toBeUndefined();
    expect(read.panelCase).toBeUndefined();
  });

  it('open, save, open: both are still there', async () => {
    const { applySong } = await import('../applySong');
    const { songDbxBytes } = await import('@/lib/export/exporters');
    await applySong(savedSongToApply(song(STORED)), 'project');
    const saved = JSON.parse(decompressProject(new Uint8Array(songDbxBytes().bytes).buffer)) as SavedSongFields;
    expect(tb303(saved)).toMatchObject(STORED);
    await applySong(savedSongToApply(saved), 'project');
    expect(tb303(JSON.parse(decompressProject(new Uint8Array(songDbxBytes().bytes).buffer)) as SavedSongFields)).toMatchObject(STORED);
  }, 60000);
});
