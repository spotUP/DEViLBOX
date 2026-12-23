/**
 * Which of the files in a folder drop are the module's companions.
 *
 * A folder drop hands over every file in the folder. Registering them all
 * "worked" — the player only opens what it asks for — but a folder of eight
 * SynthPack tunes pushed seven other songs into the WASM filesystem beside
 * the one `smp.set` that mattered. The resolver picks; the rest stay out.
 *
 * When the resolver names nothing but files were dropped, everything is kept
 * as before: the user chose those files, and a format the rules do not know
 * must not lose the samples it came with.
 */

import { FILE_DIALOG_EXTENSIONS, PROJECT_JSON_EXTENSIONS, isCompanionFile } from '@/lib/file/fileDialogExtensions';
import { isSupportedByHeader, isSupportedFormat } from './FormatRegistry';
import { companionRelativeName } from './companionRelativeName';
import { listingFromRelativePaths, resolveCompanions } from './companionResolver';

export interface PickedCompanions {
  /** The files to register, keyed by the relative name the replayer opens. */
  files: Array<{ key: string; file: File }>;
  /** True when the resolver named nothing and every dropped file was kept. */
  keptAll: boolean;
}

export function pickCompanionsFromDrop(mainFile: File, dropped: File[]): PickedCompanions {
  const named = dropped.map(file => ({ key: companionRelativeName(mainFile, file), file }));
  const listing = listingFromRelativePaths(named.map(n => n.key));
  const resolved = resolveCompanions(mainFile.name, listing);
  if (resolved.companions.length === 0) {
    return { files: named, keptAll: named.length > 0 };
  }
  const byName = new Map(named.map(n => [n.key.toLowerCase(), n.file]));
  const files = resolved.companions.flatMap(key => {
    const source = resolved.sources[key];
    const file = byName.get((source ?? key).toLowerCase());
    // The player opens some banks under the song's name (mdtest.ssd as dawnpatrol-sad.SSD): the file carries that name on.
    return file ? [{ key, file: source ? new File([file], key) : file }] : [];
  });
  return { files, keptAll: false };
}

const extensionOf = (filename: string): string => filename.slice(filename.lastIndexOf('.')).toLowerCase();

function isSupportedFile(filename: string): boolean {
  const lower = filename.toLowerCase();
  // endsWith, not the last dot: some extensions are two parts (.tfmx1.5).
  if (FILE_DIALOG_EXTENSIONS.some((e) => lower.endsWith(e))) return true;
  // Also check prefix-based formats (e.g. sog.*, mcmd.*, hip.*)
  return isSupportedFormat(lower);
}

/**
 * Pick the main song file from a drop. Name-based support first; then a header
 * fallback for extensionless Amiga rips (SunTronic V1.3 "Delirium" songs ship as
 * `newest_play`, `paradroid.final`, etc. — the name reveals nothing, the DELIRIUM
 * magic is unambiguous). Reads only the header of each name-rejected candidate.
 */
export async function pickMainFile(dropped: File[]): Promise<File | undefined> {
  const companion = await Promise.all(dropped.map(isCompanionFile));
  const candidates = dropped.filter((_, i) => !companion[i]);
  // A .json beside a song is usually its metadata, so it is main only when the drop holds nothing else to load
  const isProjectJson = (f: File) => PROJECT_JSON_EXTENSIONS.includes(extensionOf(f.name));
  const files = candidates.filter((f) => !isProjectJson(f));
  // An .sfz drop carries its .wav samples, which are supported files too: the .sfz is the main file
  // A TD-3 .seq/.sqs drop carries its .dbi sidecar: the pattern is the main file, never the instrument
  const byName = files.find((f) => /\.sfz$/i.test(f.name)) ?? files.find((f) => /\.(seq|sqs)$/i.test(f.name)) ?? files.find((f) => isSupportedFile(f.name));
  if (byName) return byName;
  for (const f of files) {
    try {
      const head = new Uint8Array(await f.slice(0, 0x1000).arrayBuffer()); // 8 Voices needs 0xD00
      if (isSupportedByHeader(head, f.name)) return f;
    } catch { /* unreadable candidate — skip */ }
  }
  return companion.includes(true) ? undefined : candidates.find(isProjectJson);
}
