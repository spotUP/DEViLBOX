/**
 * Owner 2026-12-17: "when for example a mod is loaded and i load some other format, i see some other theme
 * drawing before the loaded format it looks glitchy".
 * openSong applies the song (applyEditorMode) inside the load and set the file name only after the load and
 * playback start. In between the keys held no file key, so the engine format (`MOD` for many Amiga parsers) or
 * the user's theme showed on the new editor first. The theme must change once per load, to the new format's look.
 * Order of src/lib/song/openSong.ts: acquire names the file, applySong applies the song, the name is set after.
 */
import { afterEach, describe, expect, it } from 'vitest';
import type { TrackerSong } from '@/engine/TrackerReplayer';
import { useFormatStore } from '../useFormatStore';
import { useThemeStore } from '../useThemeStore';
import { useSongLoadStore } from '../useSongLoadStore';
import { activeFormatThemeKey, pt23LookRegistry } from '../formatTheme';

const songOf = (format: string): TrackerSong => ({ format } as unknown as TrackerSong);

/** The resolved look after every key change while `run` runs. */
function looksDuring(run: () => void): (string | undefined)[] {
  const seen: (string | undefined)[] = [];
  const off = useThemeStore.subscribe((s, p) => {
    if (s.activeFormatKeys !== p.activeFormatKeys) seen.push(activeFormatThemeKey(s.activeFormatKeys, pt23LookRegistry()));
  });
  try { run(); } finally { off(); }
  return seen;
}

/** The openSong order: the load is in flight with the file named, the song applies, the name lands after. */
function openFile(name: string, song: TrackerSong): void {
  useSongLoadStore.setState({ depth: 1, label: name, fileName: name });
  useFormatStore.getState().applyEditorMode(song);
  useSongLoadStore.setState({ depth: 0, label: '', fileName: null });
  useFormatStore.getState().setSourceFileName(name);
}

afterEach(() => useSongLoadStore.setState({ depth: 0, label: '', fileName: null }));

describe('loading a song of another format', () => {
  it.each([
    ['tune.hip', 'MOD'], // a MOD-engine Amiga format: the old path showed the ProTracker look first
    ['tune.xm', 'XM'],
    ['tune.it', 'IT'],
  ])('after a MOD, %s switches the theme once, straight to its own look', (name, format) => {
    openFile('before.mod', songOf('MOD'));
    const target = activeFormatThemeKey(
      [name.split('.').pop() ?? ''], pt23LookRegistry(),
    );
    const looks = looksDuring(() => openFile(name, songOf(format)));
    expect(looks, JSON.stringify(looks)).toHaveLength(1);
    expect(looks[0]).toBe(activeFormatThemeKey(useThemeStore.getState().activeFormatKeys, pt23LookRegistry()));
    if (target) expect(looks[0]).toBe(target);
  });
});
