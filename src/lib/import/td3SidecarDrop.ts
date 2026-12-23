/**
 * Drag-and-drop side of the TD-3 X.dbi sidecar (the 303 sound and instrument
 * effects saved beside X.seq / X.sqs). The pairing itself stays in
 * companionResolver (multi-file drop, file browser) and songBranches (apply);
 * this only fills the two drops those paths never saw: a lone .seq and a
 * lone .dbi.
 */
import { bundledSongDir } from './companionFetch';
import { noPlayerNotice } from './FormatRegistry';
import { isTD3File } from './TD3PatternLoader';
import { acquireNeighbourCompanions } from '@/lib/song/acquireSource';
import { notify } from '@stores/useNotificationStore';
import { useFormatStore } from '@stores/useFormatStore';
import { useInstrumentStore } from '@stores/useInstrumentStore';

/** A dropped file for the TD-3 dialog. Other sequencers' .seq files go on to openSong, which refuses them by name. */
export async function isTd3Drop(file: File): Promise<boolean> {
  return isTD3File(file.name) && !noPlayerNotice(file.name, new Uint8Array(await file.arrayBuffer()));
}

/** `X.dbi` for `X.seq` / `X.sqs`. */
export function td3SidecarName(seqName: string): string {
  return seqName.replace(/\.(seq|sqs)$/i, '.dbi');
}

/**
 * The companions a dropped TD-3 pattern opens with. A .dbi dropped with it
 * wins. A lone .seq cannot reach its folder on disk, so a bundled song of the
 * same name lends its .dbi (the file browser's own lookup); with neither the
 * pattern opens on the default TB-303 and the person is told to drop the .dbi too.
 */
export async function td3DropCompanions(seq: File, dropped: File[]): Promise<File[]> {
  const want = td3SidecarName(seq.name).toLowerCase();
  if (dropped.some((f) => f.name.toLowerCase() === want)) return dropped;
  const dir = await bundledSongDir(seq.name);
  const found = dir ? await acquireNeighbourCompanions(seq.name, dir, await seq.arrayBuffer()) : undefined;
  const bundled = [...(found ?? [])].filter(([name]) => name.toLowerCase() === want).map(([name, data]) => new File([data], name));
  if (bundled.length > 0) return [...dropped, ...bundled];
  notify.warning(`${seq.name} opened with the default TB-303 sound. Drop ${td3SidecarName(seq.name)} together with it to load its saved sound and instrument effects.`);
  return dropped;
}

/**
 * A lone .dbi dropped while a TD-3 song is open is that song's sound: it
 * replaces the song's TB-303 as a preset load. Returns the result message, or
 * null when no TD-3 song with a TB-303 is open (the caller adds it as a new instrument).
 */
export async function applyDbiToLoadedTd3(file: File): Promise<string | null> {
  if (!useFormatStore.getState().td3FileData) return null;
  const target = useInstrumentStore.getState().instruments.find((i) => i.synthType === 'TB303');
  if (!target) return null;
  const { importInstrument } = await import('@/lib/export/exporters');
  const sidecar = (await importInstrument(file))?.instrument;
  if (!sidecar) throw new Error(`${file.name} is not a DEViLBOX instrument file`);
  useInstrumentStore.getState().updateInstrument(target.id, sidecar);
  return `Applied ${file.name} to the TD-3 pattern's TB-303`;
}
