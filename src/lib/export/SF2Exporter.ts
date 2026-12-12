/**
 * SID Factory II (.sf2) writer: the loaded PRG with the editor's edited sequences, order lists, instrument and
 * table bytes written back into its C64 memory image (writeSF2File, the same writer as the editor's Ctrl+S).
 * An unedited song comes back byte-identical.
 */
import type { TrackerSong } from '@engine/TrackerReplayer';
import type { SF2LoadPayload } from '@stores/useSF2Store';
import { writeSF2File } from '@/engine/sf2/SF2Engine';

/** The edited song: the SF2 store when it holds a song (edits live there), else the song's own payload. */
async function editedPayload(song: TrackerSong): Promise<SF2LoadPayload | null> {
  const { useSF2Store, sf2PayloadOf } = await import('@stores/useSF2Store');
  const st = useSF2Store.getState();
  if (st.loaded && st.rawFileData) return sf2PayloadOf(st);
  return song.sf2StoreData ?? null;
}

export async function exportSF2(
  song: TrackerSong,
  baseName: string,
): Promise<{ data: Uint8Array; filename: string; warnings: string[] } | null> {
  const p = await editedPayload(song);
  if (!p?.rawFileData || !p.musicData) return null;
  const { data, skipped } = writeSF2File(p);
  const warnings = skipped.length > 0
    ? [`${skipped.join(', ')} grew past its slot in the driver's memory; those edits were not saved`]
    : [];
  return { data, filename: `${baseName}.sf2`, warnings };
}
