/** EasyTrax (.etx) export: the loaded module with every grid cell written back over its stored bytes (easyTraxLayout). */
import type { TrackerSong } from '@/engine/TrackerReplayer';
import { patchEasyTraxModule } from '@/lib/import/formats/easyTraxLayout';

export interface EasyTraxExportResult {
  data: Uint8Array;
  filename: string;
  warnings: string[];
}

export async function exportEasyTrax(song: TrackerSong): Promise<EasyTraxExportResult> {
  const bytes = patchEasyTraxModule(song);
  if (!bytes) throw new Error('EasyTrax export needs the module the song was loaded from');
  const base = (song.name || 'module').replace(/[\\/:*?"<>|]/g, '_');
  return { data: new Uint8Array(bytes), filename: `${base}.etx`, warnings: [] };
}
