/**
 * Voices8Exporter.ts - write an 8 Voices (Shining 1989) song back to its own file.
 *
 * Every grid edit is written into the song file as it is made (voices8ModuleEdits, C++
 * voices8_encode_cell). The instruments (the file's 36 sample slots, id = slot + 1) are written
 * in here by C++ (voices8WithSamples): name and sample. An unedited song exports byte-identical.
 * A sample edit reaches the engine at the next play through this export (editedModuleForPlay).
 */
import type { TrackerSong } from '@/engine/TrackerReplayer';
import { voices8EditModule, voices8WithSamples, VOICES8_SLOTS } from '@/engine/voices8/voices8Wasm';
import { samplePcm8 } from './chipRamSamplePatch';

export interface Voices8ExportResult { data: Blob; filename: string; warnings: string[] }

export async function exportVoices8(song: TrackerSong): Promise<Voices8ExportResult> {
  const src = song.voices8FileData;
  if (!src) throw new Error('8 Voices export needs the song file it was loaded from');
  const slots = song.instruments.flatMap((inst) => {
    const pcm = inst.id >= 1 && inst.id <= VOICES8_SLOTS ? samplePcm8(inst.sample) : null;
    return pcm ? [{ slot: inst.id - 1, name: inst.name, pcm }] : [];
  });
  const bytes = voices8WithSamples(await voices8EditModule(), new Uint8Array(src), slots);
  const base = (song.name || 'untitled').replace(/[^a-zA-Z0-9_-]/g, '_');
  return { data: new Blob([bytes.slice().buffer as ArrayBuffer], { type: 'application/octet-stream' }), filename: base, warnings: [] };
}
