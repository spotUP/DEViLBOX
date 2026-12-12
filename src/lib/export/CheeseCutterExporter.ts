/**
 * CheeseCutter (.ct) writer: the loaded file with each edited sequence row written back into its C64 memory image -
 * the same bytes the live editor writes into the running engine (ccSequenceWrites). An unedited song comes back
 * byte-identical: pako's default deflate reproduces CheeseCutter's zlib stream, and unchanged rows are not touched.
 */
import pako from 'pako';
import type { TrackerSong } from '@engine/TrackerReplayer';
import type { CheeseCutterLoadPayload } from '@stores/useCheeseCutterStore';
import { ccSequenceWrites } from '@/hooks/useCheeseCutterEngine';
import { parseCheeseCutterFile } from '@/lib/import/formats/CheeseCutterParser';

const MAGIC_LEN = 3; // "CC2"

/** The edited song: the CheeseCutter store when it holds this song (edits live there), else the song's own payload. */
async function editedPayload(song: TrackerSong): Promise<CheeseCutterLoadPayload | null> {
  const { useCheeseCutterStore, cheeseCutterPayloadOf } = await import('@stores/useCheeseCutterStore');
  const st = useCheeseCutterStore.getState();
  if (st.loaded && st.sourceFile) return cheeseCutterPayloadOf(st);
  return song.cheeseCutterStoreData ?? null;
}

export async function exportCheeseCutter(
  song: TrackerSong,
  baseName: string,
): Promise<{ data: Uint8Array; filename: string; warnings: string[] } | null> {
  const edited = await editedPayload(song);
  const src = edited?.sourceFile;
  if (!edited || !src) return null;
  const original = await parseCheeseCutterFile(src.slice().buffer as ArrayBuffer, 'x.ct');
  const { addrs, values, skipped } = ccSequenceWrites(
    original.cheeseCutterStoreData!.sequences, edited.sequences, original.cheeseCutterStoreData!.sequenceAddrs ?? []);
  const warnings = skipped.length > 0
    ? [`sequence(s) ${skipped.join(', ')} grew past 64 rows or into the next sequence's bytes; their edits were not saved`]
    : [];
  if (addrs.length === 0) return { data: src.slice(), filename: `${baseName}.ct`, warnings };
  const mem = pako.inflate(src.subarray(MAGIC_LEN));
  addrs.forEach((a, i) => { mem[a] = values[i]; });
  const z = pako.deflate(mem);
  const out = new Uint8Array(MAGIC_LEN + z.length);
  out.set(src.subarray(0, MAGIC_LEN));
  out.set(z, MAGIC_LEN);
  return { data: out, filename: `${baseName}.ct`, warnings };
}
