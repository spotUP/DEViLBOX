// @vitest-environment node
/**
 * Owner 2027-01-01: the pattern columns of a TFMX song are the Amiga's Paula voices and read "Voice N"; "Track N" is a
 * track of its arrangement. Saved songs follow, a typed name stays, other formats keep their tracks.
 */
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/engine/ToneEngine', () => {
  const engine = new Proxy({}, { get: () => () => Promise.resolve() });
  return { getToneEngine: () => engine };
});

import { songBuffer } from '@/engine/__tests__/workletHarness';
import { columnLabel } from '@/lib/tracker/channelNames';
import { CURRENT_SCHEMA, migrateSavedProject } from '@/lib/persistence/migrations';
import { savedSongToApply, type SavedSongFields } from '@/lib/song/savedSong';
import { copyTrack } from '@/engine/keyboard/commands/selection';
import { transposeTrackUp } from '@/engine/keyboard/commands/transpose';
import { useTrackerStore } from '@/stores/useTrackerStore';
import { useUIStore } from '@/stores/useUIStore';
import { parseTFMXFile } from '../TFMXParser';

const VOICES = Array.from({ length: 8 }, (_, i) => `Voice ${i + 1}`);
const parsed = () => parseTFMXFile(songBuffer('public/data/songs/tfmx/mdat.rocknroll'), 'mdat.rocknroll');
const names = (patterns: { channels: { name: string }[] }[]) => patterns.map((p) => p.channels.map((c) => c.name));

/** The song as a build before schema 42 saved it. */
function oldSave(sourceFormat = 'TFMX', typed: Record<number, string> = {}): SavedSongFields {
  const patterns = structuredClone(parsed().patterns.slice(0, 2));
  for (const p of patterns) {
    p.importMetadata = { ...p.importMetadata!, sourceFormat: sourceFormat as never };
    p.channels.forEach((c, i) => { c.name = typed[i] ?? `Track ${i + 1}`; });
  }
  return { schemaVersion: 41, metadata: { name: 'old' }, bpm: 125, patterns, patternOrder: [0, 1], instruments: [] } as unknown as SavedSongFields;
}

describe('TFMX pattern columns', () => {
  it('the importer names every column after its voice', () => {
    const { patterns } = parsed();
    expect(names(patterns)).toEqual(patterns.map(() => VOICES));
  });

  it.each([
    ['a saved project', (s: SavedSongFields) => { migrateSavedProject(s as never, 41); return savedSongToApply(s).patterns; }],
    ['a song file', (s: SavedSongFields) => savedSongToApply(s).patterns],
  ])('%s: default names become voices, a typed name stays', (_name, open) => {
    // "Track 7" on column 3 is not the importer's name of that column
    const want = ['Voice 1', 'Bass', 'Track 7', ...VOICES.slice(3)];
    expect(names(open(oldSave('TFMX', { 1: 'Bass', 2: 'Track 7' })))).toEqual([want, want]);
    const other = names(oldSave('MED').patterns);
    expect(names(open(oldSave('MED')))).toEqual(other);
  });

  it('"Track 1" typed in a song of today stays', () => {
    const song = { ...oldSave(), schemaVersion: CURRENT_SCHEMA };
    expect(names(savedSongToApply(song).patterns)[0][0]).toBe('Track 1');
  });

  it('messages about a column say its name', () => {
    useTrackerStore.setState({ patterns: parsed().patterns, currentPatternIndex: 0 });
    copyTrack();
    expect(useUIStore.getState().statusMessage).toBe('Voice 1 copied');
    transposeTrackUp();
    expect(useUIStore.getState().statusMessage).toBe('Voice 1 transposed +1');
    expect([columnLabel('', 2), columnLabel(undefined, 0), columnLabel('4', 4), columnLabel('Bass', 0)]).toEqual(['Track 3', 'Track 1', 'Track 4', 'Bass']);
  });
});
