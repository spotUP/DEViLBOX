/**
 * An old .dbx with a ZynAddSubFX instrument plays at another level: saved before schema 32 its volumes were decibels from
 * 0 to 1, and song files carried no schema version to tell. They are converted once, on read, and never again.
 */
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { decompressProject } from '@/lib/projectCompression';
import { CURRENT_SCHEMA, migrateSavedProject } from '@/lib/persistence/migrations';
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

const OLD = { addVolume: 0.5, subVolume: 0.8, addVoice1Volume: 0, addVoice2Volume: 0.5, addVoice3Volume: 0 };
/** The same levels on the knobs of today: 0.8 + (127 v - 101.6) * 0.625 dB for a part, 1 + 60 (v - 1) dB for a voice. */
const NEW = { addVolume: (101.6 - 0.3 / 0.625) / 127, subVolume: 0.8, addVoice1Volume: 59 / 60, addVoice2Volume: 1 - 0.5 / 60, addVoice3Volume: 0 };

const oldSong = (extra: object = {}): SavedSongFields & { schemaVersion?: number } => structuredClone({
  metadata: { name: 'old', author: '', description: '' }, bpm: 125, patterns: [createEmptyPattern()], patternOrder: [0],
  instruments: [{ id: 1, name: 'Zyn', type: 'synth', synthType: 'ZynAddSubFX', effects: [], volume: -8, pan: 0, zynaddsubfx: OLD }],
  ...extra,
}) as never;

type Song = { instruments: unknown };
const volumes = (song: Song) => (song.instruments as Array<{ zynaddsubfx: Record<string, number> }>)[0].zynaddsubfx;
const expectNew = (song: Song) => {
  for (const [key, value] of Object.entries(NEW)) expect(volumes(song)[key], key).toBeCloseTo(value, 9);
};

describe('ZynAddSubFX volumes in saved songs', () => {
  beforeAll(async () => { await import('../applySong'); await import('@/lib/export/exporters'); }, 240000);

  it.each([['no schema version', {}], ['schema 31', { schemaVersion: 31 }]])('converts a song file with %s, also when it is read twice', (_label, extra) => {
    const song = oldSong(extra);
    expectNew(savedSongToApply(song));
    expectNew(savedSongToApply(song));
  });

  it('gives a file without a version none of the older steps', () => {
    const dubRole = 'bass'; // step 31 deletes it from mixer channels
    const song = savedSongToApply(oldSong({ mixer: { channels: [{ dubRole }] } }));
    expect(song.extras?.mixer).toEqual({ channels: [{ dubRole }] });
  });

  it('leaves a browser project that was already converted alone', () => {
    const project = oldSong({ schemaVersion: 31 });
    migrateSavedProject(project, 31);
    expectNew(project);
    expectNew(savedSongToApply(project));
    expectNew(savedSongToApply(JSON.parse(savedSongToJson(project))));
  });

  it('open, save, open, save: converted once, and every file says which schema it holds', async () => {
    const { applySong } = await import('../applySong');
    const { songDbxBytes } = await import('@/lib/export/exporters');
    const save = () => JSON.parse(decompressProject(new Uint8Array(songDbxBytes().bytes).buffer)) as ReturnType<typeof oldSong>;
    await applySong(savedSongToApply(oldSong()), 'project');
    const first = save();
    expect(first.schemaVersion).toBe(CURRENT_SCHEMA);
    expectNew(first);
    await applySong(savedSongToApply(first), 'project');
    const second = save();
    expect(second.schemaVersion).toBe(CURRENT_SCHEMA);
    expect(volumes(second)).toEqual(volumes(first));
  }, 60000);
});
