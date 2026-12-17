/**
 * Owner 2026-12-10: "the theme used for playing ben daglish" had its panel label shadow too close to the text.
 * A Ben Daglish song got the ProTracker look: its parser reports the engine format `MOD`, and that `songFormat`
 * went on the theme keys after the file's own keys. Ben Daglish has no editor of its own (palettes.json 'No editor'),
 * so its songs got the user's theme, not the MOD look.
 * Owner 2026-12-17: every Amiga format with no look of its own takes the ProTracker layout (PT2 font), keyed by its own
 * format, never by the engine format `MOD`.
 * Keys are built by the real store subscriber (useFormatStore) from the real importer output.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseBenDaglishSIDFile } from '@/lib/import/formats/BenDaglishSIDParser';
import { parseBenDaglishFile } from '@/lib/import/formats/BenDaglishParser';
import type { TrackerSong } from '@/engine/TrackerReplayer';
import { useFormatStore } from '../useFormatStore';
import { useThemeStore } from '../useThemeStore';
import { activeFormatThemeKey, pt23LookRegistry } from '../formatTheme';
import { PT23_LAYOUT } from '../pt23Look';

const SONGS: [string, (b: ArrayBuffer, n: string) => Promise<TrackerSong>][] = [
  ['ben-daglish-sid/terramex.bds', parseBenDaglishSIDFile],
  ['ben-daglish/mickey_mouse.bd', parseBenDaglishFile],
];

describe('a loaded song of a format with no editor', () => {
  it.each(SONGS)('%s gets the Amiga layout by its own key (not the MOD fallback)', async (file, parse) => {
    const bytes = new Uint8Array(readFileSync(join(__dirname, '../../../public/data/songs', file)));
    const name = file.split('/').pop() ?? file;
    const song = await parse(bytes.slice().buffer, name);
    // Order of src/lib/song/openSong.ts: the song's state lands during the load, its file name after it.
    useFormatStore.getState().applyEditorMode(song);
    useFormatStore.getState().setSourceFileName(name);
    const keys = useThemeStore.getState().activeFormatKeys;
    expect(song.format).toBe('MOD'); // the engine format the old key path turned into the ProTracker look
    const key = activeFormatThemeKey(keys, pt23LookRegistry());
    expect(key).toBeDefined();
    expect(key).not.toBe('mod');
    expect(pt23LookRegistry().formats[key ?? '']?.platform).toBe(PT23_LAYOUT);
  });
});
