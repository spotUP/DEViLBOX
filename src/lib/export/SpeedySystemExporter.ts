/**
 * SpeedySystemExporter.ts - save a Speedy System (.ss) song. Same scheme as Dave Lowe: the loaded module with each edited
 * pattern repacked over its slot, and a pattern that outgrew its slot appended at the file end with every pointer long to it
 * rewritten (value = address - marker, the layout's sectionRefs). The shared writer is DaveLoweExporter.
 *
 * The replayer reads three bytes for every cell code, also for the two-byte run codes 0x90..0xFF (ss_module.c
 * ss_expand_position), and refuses the whole song when a code lies less than three bytes before the file end. A pattern
 * appended at the end that closes with a run code therefore needs a byte behind it.
 */
import type { TrackerSong } from '@/engine/TrackerReplayer';
import { exportDaveLowe, type DaveLoweExportResult } from './DaveLoweExporter';

export async function exportSpeedySystem(song: TrackerSong): Promise<DaveLoweExportResult> {
  const res = await exportDaveLowe(song);
  if (res.data.length <= (song.uadeEditableFileData?.byteLength ?? 0)) return res;
  const data = new Uint8Array(res.data.length + 1);
  data.set(res.data);
  return { ...res, data };
}
