/**
 * openUserSong - a person gave the app a song: a drop, or a pick in a file
 * browser. One function for every such opener (App's drop handler and file
 * browser, the FT2 toolbar's browser): openSong with an interactive origin,
 * which shows the import dialog only when the file has a real choice (owner
 * decision D1), then the outcome told once.
 */
import { classifySong, openSong } from '@/lib/song/openSong';
import { isCompanionFile } from '@/lib/file/fileDialogExtensions';
import { addSonixInstruments } from '@/lib/song/addSonixInstruments';
import { isAudioFile, loadFile } from '@/lib/file/UnifiedFileLoader';
import { presetFileExtensions } from '@/lib/presetImport';
import { notify } from '@/stores/useNotificationStore';

export async function openUserSong(
  file: File,
  origin: 'drop' | 'filebrowser',
  companions: Map<string, ArrayBuffer> | undefined,
  fail: (message: string) => void,
  /** The `modland:`/`hvsc:` rating key when the file came from one of those browsers. */
  sourceKey?: string,
): Promise<void> {
  try {
    // The file dialog offers everything a drop takes, so what is not a song goes where a drop sends it.
    if (await isCompanionFile(file)) return await addSonixInstruments([file]);
    // Only the loader's own kinds: a song that needs its partner file also classifies as null.
    const name = file.name.toLowerCase();
    const loaderName = /\.(dbi|dbpat|sunsynth|xml|json)$/.test(name) || isAudioFile(name)
      || presetFileExtensions().some((ext) => name.endsWith(ext));
    if (loaderName && !(await classifySong(file))) {
      const result = await loadFile(file, { companionFiles: companions, origin });
      if (result.success === false) fail(result.error);
      else if (result.success === true && result.message) notify.success(result.message);
      return;
    }
    const opened = await openSong({ kind: 'file', file, companions }, { origin, interactive: true, sourceKey });
    if (opened.ok) {
      if (!opened.notified) notify.success(opened.message);
    } else if (!opened.cancelled) {
      fail(opened.error || `Could not load ${file.name}`);
    }
  } catch (err) {
    console.error(`[openUserSong] ${origin} load threw:`, err);
    fail(`${file.name}: ${err instanceof Error ? err.message : String(err)}`);
  }
}
