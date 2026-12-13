/**
 * Quartet (Amiga, qpa.*) export: the song file with the grid written back (encodeQuartetPcmSong). The sample set
 * (SMP.<song>) is a separate file the grid does not change, so only the song file is written.
 */
import type { TrackerSong } from '@engine/TrackerReplayer';
import { encodeQuartetPcmSong } from '@/lib/import/formats/quartetPcmGrid';

export function exportQuartetPcm(song: TrackerSong) {
  const { data, dropped } = encodeQuartetPcmSong(new Uint8Array(song.uadeEditableFileData!), song.patterns);
  return {
    data,
    filename: song.uadeEditableFileName?.split('/').pop() || 'qpa.song',
    warnings: dropped ? [`${dropped} cell(s) were not saved as written (Quartet holds a note, sample, volume and glide per voice; notes outside its range or other effects are dropped)`] : [],
  };
}
