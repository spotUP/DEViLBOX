import { isSongByName } from '@/lib/import/FormatRegistry';
import { SAMPLE_DIR_NAMES, isDocumentFile, isNonSongAsset, nonSongFilesIn } from '@/lib/import/companionResolver';

/**
 * The entries of one demo song folder a person can open. Companion files and sample folders are hidden; they stay
 * fetchable for their song. The manifest holds songs the app's format detection chose, so `fromManifest` files are
 * songs. The server lists the raw folder, so a file only the server knows is shown only when its name says it is a song.
 * `songsDir` is the folder below public/data/songs, '' for the top.
 */
export function demoSongEntries<T extends { name: string; isDirectory: boolean }>(
  entries: readonly T[], songsDir: string, fromManifest: (entry: T) => boolean,
): T[] {
  const nonSongs = nonSongFilesIn({ siblings: entries.filter((e) => !e.isDirectory).map((e) => e.name) }, isSongByName);
  return entries.filter((e) => {
    if (e.isDirectory) return !SAMPLE_DIR_NAMES.has(e.name.toLowerCase());
    if (nonSongs.has(e.name.toLowerCase()) || isNonSongAsset(songsDir ? `${songsDir}/${e.name}` : e.name)) return false;
    return fromManifest(e) || (!isDocumentFile(e.name) && isSongByName(e.name));
  });
}
