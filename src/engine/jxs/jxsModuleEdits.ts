/**
 * Grid edits for a JXS song playing on the JxsEngine.
 *
 * The edit is written into the file (applyJxsGridEdits) and becomes the song's
 * module, so the next load, save and export carry it. The new module is handed
 * to the engine only when it is running, by reloading it.
 */
import type { TrackerSong } from '../TrackerReplayer';
import type { LiveCellEdit } from '../replayer/liveCellEdits';
import type { JxsEdit } from '@/lib/import/formats/jxsInstrument';

export async function applyJxsModuleEdits(song: TrackerSong, edits: readonly LiveCellEdit[]): Promise<ArrayBuffer | null> {
  if (!song.jxsFileData) return null;
  const { applyJxsGridEdits } = await import('@/lib/import/formats/jxsGrid');
  const current = new Uint8Array(song.jxsFileData);
  const next = applyJxsGridEdits(current, edits, song.fileSubsongs?.current ?? 0);
  if (next === current || (next.length === current.length && next.every((b, i) => b === current[i]))) return null;
  return commitJxsModule(song, next);
}

/**
 * Make `next` the song's module: song.jxsFileData, the format store (the keyboard voice reloads when its
 * identity changes) and the running engine. Shared by grid edits and instrument edits.
 */
export async function commitJxsModule(song: TrackerSong, next: Uint8Array): Promise<ArrayBuffer> {
  const module = next.buffer.slice(next.byteOffset, next.byteOffset + next.byteLength) as ArrayBuffer;
  song.jxsFileData = module;
  const { useFormatStore } = await import('@stores/useFormatStore');
  useFormatStore.setState({ jxsFileData: module });
  const { JxsEngine } = await import('./JxsEngine');
  if (JxsEngine.hasInstance()) JxsEngine.getInstance().replaceModule(module.slice(0));
  return module;
}

/**
 * Apply an instrument edit (instrumentId is the grid's 1-based number) to the song's module and commit it.
 * Null when the song has no module or the edit changes no byte.
 */
export async function editJxsInstrument(song: TrackerSong, instrumentId: number, edit: JxsEdit): Promise<ArrayBuffer | null> {
  if (!song.jxsFileData) return null;
  const { writeJxsInstrument } = await import('@/lib/import/formats/jxsInstrument');
  const current = new Uint8Array(song.jxsFileData);
  const next = writeJxsInstrument(current, instrumentId - 1, edit);
  if (next === current) return null;
  return commitJxsModule(song, next);
}

/** A real JayTrax module: the instrument bank of a JayTrax instrument made outside a JayTrax song. */
const STANDALONE_MODULE_URL = '/data/songs/jaytrax/jbells.jxs';
let standaloneLoad: Promise<void> | null = null;

/**
 * No JayTrax song loaded: put the standalone module in the format store, the field the instrument editor and the
 * keyboard voice (JxsSynth) both read, so the instrument can be edited and heard. A song load replaces it.
 */
export function loadJxsStandaloneModule(): Promise<void> {
  standaloneLoad ??= Promise.all([fetch(STANDALONE_MODULE_URL), import('@stores/useFormatStore'), import('@/lib/import/formats/jxsInstrument')])
    .then(async ([r, { useFormatStore }, { addJxsRecords }]) => {
      if (!r.ok) throw new Error(`${STANDALONE_MODULE_URL}: HTTP ${r.status}`);
      // Record 1 of the module is named "Empty" and has flat waves: a new instrument 1 was silent.
      const buf = addJxsRecords(new Uint8Array(await r.arrayBuffer()), 0, true).buffer as ArrayBuffer;
      if (!useFormatStore.getState().jxsFileData) useFormatStore.setState({ jxsFileData: buf });
    })
    .catch((e: unknown) => { standaloneLoad = null; console.error('[jxs] standalone module load failed:', e); });
  return standaloneLoad;
}

let adding: Promise<void> = Promise.resolve();

/**
 * An instrument made in the app can have a number above the module's count: give it a record of its own, which the
 * editor edits and the keyboard voice plays. One at a time, so two new instruments do not overwrite each other's record.
 */
export function ensureJxsRecord(instrumentNumber: number): Promise<void> {
  adding = adding.then(async () => {
    const [{ useFormatStore }, { addJxsRecords }] = await Promise.all([import('@stores/useFormatStore'), import('@/lib/import/formats/jxsInstrument')]);
    const module = useFormatStore.getState().jxsFileData;
    if (!module) return;
    const current = new Uint8Array(module);
    const next = addJxsRecords(current, instrumentNumber);
    if (next === current) return;
    const song = (await import('../TrackerReplayer')).getTrackerReplayer().getSong();
    if (song?.jxsFileData === module) await commitJxsModule(song, next);
    else useFormatStore.setState({ jxsFileData: next.buffer as ArrayBuffer });
  }).catch((e: unknown) => { console.error('[jxs] no record for the new instrument:', e); });
  return adding;
}
