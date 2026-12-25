/**
 * Song metadata (title, artist, details, cover) survives a .dbx save and load,
 * and an older .dbx without details loads with none (and clears the previous song's).
 */
import { describe, it, expect } from 'vitest';
import { savedSongToApply, savedSongToJson } from '../savedSong';
import { useProjectStore } from '@stores/useProjectStore';
import type { ProjectMetadata } from '@typedefs/project';

const song = (metadata: ProjectMetadata) => ({
  metadata, bpm: 125, patterns: [{ id: 'a', name: 'A', length: 64, channels: [] }] as never, instruments: [],
});
const roundTrip = (metadata: ProjectMetadata) =>
  savedSongToApply(JSON.parse(savedSongToJson(song(metadata)))).metadata;

const base: ProjectMetadata = {
  id: 'p1', name: 'Space Debris', author: 'Captain', description: 'Remix',
  createdAt: '2026-01-01', modifiedAt: '2026-01-02', version: '1.0.0',
};

describe('.dbx song metadata', () => {
  it('keeps every detail, the cover and its own font', () => {
    const info = {
      album: 'Megademo', albumArtist: 'Captain', releaseDate: '1990', genre: 'Chiptune', tags: 'amiga, demo',
      composer: 'Markus Kaarlonen', license: 'CC BY 4.0', website: 'https://example.org', lyrics: 'la la',
      trackNumber: '3/12', bpm: '125', musicalKey: 'Am', language: 'fin',
      cover: { mime: 'image/png', base64: 'iVBORw0KGgo=' },
      coverFont: { name: 'Zz Own', format: 'woff2' as const, base64: 'd09GMg==' },
    };
    const m = roundTrip({ ...base, info });
    expect(m).toMatchObject({ name: 'Space Debris', author: 'Captain', description: 'Remix' });
    expect(m.info).toEqual(info);
  });

  it('loads an older .dbx (no details) with none', () => {
    expect(roundTrip(base).info).toBeUndefined();
  });

  it('a song without details clears the previous song\'s details in the store', () => {
    const store = useProjectStore.getState();
    store.setMetadata({ info: { album: 'Old', cover: { mime: 'image/jpeg', base64: 'AA==' } } });
    expect(useProjectStore.getState().metadata.info?.album).toBe('Old');
    // applySong passes the loaded song's info as-is (undefined for an old file).
    store.setMetadata({ name: 'Next', info: undefined });
    expect(useProjectStore.getState().metadata.info).toBeUndefined();
  });
});
