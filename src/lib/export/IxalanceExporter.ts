/**
 * IxalanceExporter.ts - the loaded .ixs file with the grid's notes and instruments saved into it.
 * The re-pack runs in wasm (ixs_grid.cpp ixs_edit_save); this file hands the grid over and
 * writes an edited song order into the unpacked body.
 */
import type { TrackerSong } from '@/engine/TrackerReplayer';
import { ixalanceEdited } from '@/engine/ixalance/ixalanceEditWasm';
import { packIxs, unpackIxs, writeOrder } from './orderTables';

export async function exportAsIxalance(song: TrackerSong, baseName: string): Promise<{ data: Uint8Array; filename: string; warnings: string[] } | null> {
  const src = song.ixsFileData;
  if (!src) return null;
  const { data, warnings } = await ixalanceEdited(new Uint8Array(src), song.patterns);
  const saved = await unpackIxs(data);
  const { bytes, refused } = writeOrder(saved.module, (await unpackIxs(new Uint8Array(src))).module, 'ixalance', song);
  if (refused) warnings.push(refused);
  if (bytes !== saved.module) return { data: await packIxs({ ...saved, module: bytes }), filename: `${baseName}.ixs`, warnings };
  return { data, filename: `${baseName}.ixs`, warnings };
}
