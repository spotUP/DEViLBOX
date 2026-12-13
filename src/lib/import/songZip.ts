/**
 * songZip - a .zip that holds ONE module plus its partner files (the SOAMC
 * Sonix rips: SOAMC/.../<tune>/smus.be + instruments/*.instr|*.ss). The song
 * is opened as if its folder had been listed: the module is the file, the
 * folder prefix is stripped, and the companions come from the same resolver
 * a directory on disk uses (gatherCompanions over the zip as its listing).
 */
import { gatherCompanions, type CompanionIO } from './companionFetch';
import { isInSampleDirectory, listingFromRelativePaths } from './companionResolver';
import { isSongByName, isSupportedByHeader } from './FormatRegistry';

export interface UnpackedSong {
  name: string;
  bytes: ArrayBuffer;
  companions: Map<string, ArrayBuffer>;
}

/** Local file header magic `PK\x03\x04`. */
export function isZipBytes(head: Uint8Array): boolean {
  return head.length >= 4 && head[0] === 0x50 && head[1] === 0x4b && head[2] === 0x03 && head[3] === 0x04;
}

const baseName = (path: string): string => path.slice(path.lastIndexOf('/') + 1);

/** The one module in the zip with its companions, or null when the zip holds no module or several. */
export async function unpackSongZip(zipBytes: ArrayBuffer): Promise<UnpackedSong | null> {
  const JSZip = (await import('jszip')).default;
  const zip = await JSZip.loadAsync(zipBytes);
  const files = new Map<string, ArrayBuffer>();
  for (const [path, entry] of Object.entries(zip.files)) {
    if (entry.dir || path.startsWith('__MACOSX/')) continue;
    files.set(path, await entry.async('arraybuffer'));
  }
  // shortcut: exactly one module per zip (all corpus zips); a zip of mdat+smpl pairs or several tunes returns null.
  const songs = [...files].filter(([path, bytes]) => !isInSampleDirectory(path)
    && (isSongByName(baseName(path)) || isSupportedByHeader(new Uint8Array(bytes), baseName(path))));
  if (songs.length !== 1) return null;
  const [songPath, bytes] = songs[0];
  const dir = songPath.slice(0, songPath.lastIndexOf('/') + 1);
  const name = baseName(songPath);
  const relPaths = [...files.keys()].filter((p) => p !== songPath && p.startsWith(dir)).map((p) => p.slice(dir.length));
  const io: CompanionIO = {
    listing: async () => listingFromRelativePaths(relPaths),
    // A song at the zip root has dir '' and gatherCompanions reads '/<key>'.
    read: async (path) => files.get(path.replace(/^\//, '')) ?? null,
  };
  const companions = await gatherCompanions(name, dir, bytes, io);
  return { name, bytes, companions };
}
