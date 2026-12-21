/**
 * SpeedySystemExporter.ts - save a Speedy System (.ss) song. Same scheme as Dave Lowe: the loaded module with each edited
 * pattern repacked over its slot, and a pattern that outgrew its slot appended at the file end with every pointer long to it
 * rewritten (value = address - marker, the layout's sectionRefs). The shared writer is DaveLoweExporter.
 *
 * An edited sample is written over its own bytes (SpeedySystemParser.writeSpeedySystemSamples).
 *
 * The replayer reads three bytes for every cell code, also for the two-byte run codes 0x90..0xFF (ss_module.c
 * ss_expand_position), and refuses the whole song when a code lies less than three bytes before the file end. A pattern
 * appended at the end that closes with a run code therefore needs a byte behind it.
 */
import type { TrackerSong } from '@/engine/TrackerReplayer';
import { exportDaveLowe, type DaveLoweExportResult } from './DaveLoweExporter';
import { writeSpeedySystemSamples } from '@/lib/import/formats/SpeedySystemParser';

export async function exportSpeedySystem(song: TrackerSong): Promise<DaveLoweExportResult> {
  const res = await exportDaveLowe(song);
  const samples = writeSpeedySystemSamples(res.data, song.instruments);
  const grew = res.data.length > (song.uadeEditableFileData?.byteLength ?? 0);
  const data = new Uint8Array(samples.data.length + (grew ? 1 : 0));
  data.set(samples.data);
  return { ...res, data, warnings: [...res.warnings, ...samples.warnings] };
}
