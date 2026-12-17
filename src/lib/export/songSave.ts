/**
 * Save (toolbar Save button, NavBar Save, Ctrl/Cmd+S): the one door that writes the song to a file.
 *
 * - After Save As, Save writes the format picked there (.dbx, Native, or MOD / XM / IT / S3M).
 * - Otherwise Save writes the song's own format through the native export router (the registry the Export
 *   dialog's Native mode and the MCP export_native use) and .dbx when the song has no native exporter, or when
 *   its file is a note exchange that cannot hold the song (TD-3 .seq, MIDI): those are written by Export only.
 * - A native write that would lose data (a confirmed format violation, or any exporter warning such as
 *   "instruments left out" or "rows dropped") saves .dbx instead and says so in one line.
 */
import { saveProjectToStorage } from '@hooks/useProjectPersistence';
import { getSaveAsFormat } from '@/lib/persistence/explicitSave';
import { hasAnyConfirmedFormatViolation, loadedFormatLimits } from '@/lib/formatCompatibility';
import { notify } from '@stores/useNotificationStore';
import { useTrackerStore } from '@stores/useTrackerStore';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { useProjectStore } from '@stores/useProjectStore';
import { exportSong } from './exporters';
import { downloadBytes } from './Cinter4ModSave';
import { exportModuleFile, exportNativeFile, nativeExportAvailableForLiveSong, nativeFileHoldsLiveSong } from './moduleExportService';

/** Export dialog modes Save can repeat after Save As; any other pick (audio, ROM, chip dump) leaves Save automatic. */
export const SAVE_AS_REPEATABLE_MODES: ReadonlySet<string> = new Set(['song', 'native', 'mod', 'xm', 'it', 's3m']);

type OpenMptFormat = 'mod' | 'xm' | 'it' | 's3m';
const isOpenMptFormat = (f: string | null): f is OpenMptFormat => f === 'mod' || f === 'xm' || f === 'it' || f === 's3m';

function writeDbx(): string {
  exportSong({ prettify: true });
  return '.dbx';
}

function dbxInstead(reason: string): string {
  notify.warning(`Saved as .dbx: ${reason}`, 6000);
  return writeDbx();
}

/** The song's own format, or .dbx when it has none or the native file would lose data. Returns what was written. */
async function writeNative(): Promise<string> {
  const { patterns } = useTrackerStore.getState();
  const { instruments } = useInstrumentStore.getState();
  const isCinterSong = instruments.some((i) => (i.parameters as Record<string, unknown> | undefined)?.cinter === 1);
  if (isCinterSong) {
    // A re-loadable full MOD with the Cinter voices rendered; the crunched .cinter4 is an Export, not a Save.
    const res = await exportNativeFile({ cinterMode: 'save' });
    if (res) { downloadBytes(res.data, res.filename); return res.filename; }
    return writeDbx();
  }
  if (patterns[0]?.importMetadata?.sourceFormat === 'MOD') {
    const { holdsEnhancedSample } = await import('@lib/audio/enhanceAllSamples');
    const n = instruments.filter(holdsEnhancedSample).length;
    if (n > 0) return dbxInstead(`${n} enhanced sample${n === 1 ? '' : 's'} hold 16-bit audio that .mod would cut to 8-bit`);
  }
  // A TD-3 .seq or MIDI file cannot hold the song (other channels, instruments, effects): those are Exports only.
  if (!(await nativeExportAvailableForLiveSong()) || !(await nativeFileHoldsLiveSong())) return writeDbx();
  if (hasAnyConfirmedFormatViolation()) {
    return dbxInstead(`the song no longer fits ${loadedFormatLimits()?.name ?? 'its format'}`);
  }
  let res;
  try {
    res = await exportNativeFile();
  } catch (e) {
    return dbxInstead(e instanceof Error ? e.message : String(e));
  }
  if (!res) return writeDbx();
  if (res.warnings.length > 0) return dbxInstead(res.warnings[0]);
  downloadBytes(res.data, res.filename);
  for (const c of res.companions ?? []) downloadBytes(c.data, c.name);
  return res.filename;
}

/** Write the song to a file by the rules above. Returns the written file name (or '.dbx'). */
export async function writeSongFile(): Promise<string> {
  const choice = getSaveAsFormat();
  if (choice === 'song') return writeDbx();
  if (isOpenMptFormat(choice)) {
    const name = useProjectStore.getState().metadata.name || 'song';
    const res = await exportModuleFile({ format: choice, moduleName: name });
    const filename = `${name.replace(/[^a-zA-Z0-9._-]/g, '_')}.${choice}`;
    downloadBytes(new Uint8Array(await res.data.arrayBuffer()), filename);
    res.warnings.forEach((w) => notify.warning(w));
    return filename;
  }
  return writeNative();
}

/** Save: browser storage plus the file. */
export async function saveSong(): Promise<void> {
  try {
    const saved = await saveProjectToStorage({ explicit: true });
    const written = await writeSongFile();
    notify.success(`${saved ? 'Saved & downloaded' : 'Downloaded'} ${written}`, 2000);
  } catch (error) {
    console.error('Failed to save:', error);
    notify.error('Failed to save');
  }
}
