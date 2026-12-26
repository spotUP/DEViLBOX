/**
 * An old song with a Wavetable instrument plays 11 dB or more too soft: before schema 39 the synth added a fixed boost and the
 * sum of its unison voices to the stored volume. The volume is converted once, on every load route, and never again.
 */
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { decompressProject } from '@/lib/projectCompression';
import { CURRENT_SCHEMA, migrateSavedProject, readStampedInstrument, stampInstrument } from '@/lib/persistence/migrations';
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

const wavetable = (id: number, volume: number, voices: number) => ({
  id, name: `WT ${id}`, type: 'synth', synthType: 'Wavetable', effects: [], volume, pan: 0,
  wavetable: { wavetableId: 'basic-saw', unison: { voices, detune: 10, stereoSpread: 50 } },
});
const song = (extra: object = {}): SavedSongFields & { schemaVersion?: number } => structuredClone({
  metadata: { name: 'old', author: '', description: '' }, bpm: 125, patterns: [createEmptyPattern()], patternOrder: [0],
  instruments: [
    wavetable(1, -20, 1), wavetable(2, -12, 4),
    { id: 3, name: 'Other', type: 'synth', synthType: 'SuperSaw', effects: [], volume: -9, pan: 0 },
  ],
  ...extra,
}) as never;
const volumes = (s: { instruments: unknown }) => (s.instruments as Array<{ volume: number }>).map((i) => i.volume);
/** 5 dB offset, a gain of 2, and the square root of the voices the synth now divides by. */
const NEW = [-20 + 11.0206, -12 + 11.0206 + 6.0206, -9];
const expectNew = (s: { instruments: unknown }) => volumes(s).forEach((v, i) => expect(v, `instrument ${i + 1}`).toBeCloseTo(NEW[i], 3));

describe('the Wavetable volume in saved songs', () => {
  beforeAll(async () => { await import('../applySong'); await import('@/lib/export/exporters'); }, 240000);

  it.each([['no schema version', {}], ['schema 38', { schemaVersion: 38 }]])('converts a song file with %s, also when it is read twice', (_label, extra) => {
    const old = song(extra);
    expectNew(savedSongToApply(old));
    expectNew(savedSongToApply(old));
  });

  it('converts a browser project once, also when it then goes through the song file reader', () => {
    const project = song({ schemaVersion: 38 });
    migrateSavedProject(project, 38);
    expectNew(project);
    expectNew(savedSongToApply(project));
    expectNew(savedSongToApply(JSON.parse(savedSongToJson(project))));
  });

  it('leaves a song saved after the repair as it is', () => {
    const now = song({ schemaVersion: CURRENT_SCHEMA });
    expect(CURRENT_SCHEMA).toBeGreaterThanOrEqual(39);
    expect(volumes(savedSongToApply(now))).toEqual([-20, -12, -9]);
    migrateSavedProject(now, CURRENT_SCHEMA);
    expect(volumes(now)).toEqual([-20, -12, -9]);
  });

  it('converts a stored single instrument once', () => {
    const old = readStampedInstrument(wavetable(2, -12, 4));
    expect(old.volume).toBeCloseTo(NEW[1], 3);
    expect(readStampedInstrument(stampInstrument(old)).volume).toBe(old.volume);
  });

  it('open, save, open, save: converted once', async () => {
    const { applySong } = await import('../applySong');
    const { songDbxBytes } = await import('@/lib/export/exporters');
    const save = () => JSON.parse(decompressProject(new Uint8Array(songDbxBytes().bytes).buffer)) as ReturnType<typeof song>;
    await applySong(savedSongToApply(song()), 'project');
    const first = save();
    expectNew(first);
    await applySong(savedSongToApply(first), 'project');
    expect(volumes(save())).toEqual(volumes(first));
  }, 60000);
});
