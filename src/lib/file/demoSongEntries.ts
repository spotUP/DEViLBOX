import { isSongByName } from '@/lib/import/FormatRegistry';
import { SAMPLE_DIR_NAMES, companionFilesIn, isDocumentFile, isNonSongAsset, partnerlessFilesIn } from '@/lib/import/companionResolver';

/**
 * The entries of one demo song folder a person can open. Companion files and sample folders are hidden; they stay
 * fetchable for their song. The manifest holds songs the app's format detection chose, so `fromManifest` files are
 * songs. The server lists the raw folder, so a file only the server knows is shown only when its name says it is a song.
 * `songsDir` is the folder below public/data/songs, '' for the top.
 */
export function demoSongEntries<T extends { name: string; isDirectory: boolean }>(
  entries: readonly T[], songsDir: string, fromManifest: (entry: T) => boolean,
): T[] {
  const listing = { siblings: entries.filter((e) => !e.isDirectory).map((e) => e.name) };
  const companions = new Set([...companionFilesIn(listing, isSongByName)].map((n) => n.toLowerCase()));
  // The manifest leaves companions out, so a song it lists (jason-page/jpn.virocop-14) has its partner on disk even when
  // no server listed the folder: only a file the server alone knows can lack one.
  const partnerless = partnerlessFilesIn(listing);
  return entries.filter((e) => {
    if (e.isDirectory) return !SAMPLE_DIR_NAMES.has(e.name.toLowerCase());
    if (companions.has(e.name.toLowerCase()) || isNonSongAsset(songsDir ? `${songsDir}/${e.name}` : e.name)) return false;
    return fromManifest(e) || (!partnerless.has(e.name) && !isDocumentFile(e.name) && isSongByName(e.name));
  });
}
