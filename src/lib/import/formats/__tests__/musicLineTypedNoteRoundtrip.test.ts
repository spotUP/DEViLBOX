/** MusicLine Editor typed-note round trip on a real song (typedNoteRoundtrip.testkit.ts; docs/FORMAT_TYPED_NOTE_GRID.md rule 4). */
import { parseMusicLineFile } from '../MusicLineParser';
import { exportMusicLineFile } from '@/lib/export/MusicLineExporter';
import { describeTypedNoteRoundtrip } from './typedNoteRoundtrip.testkit';

describeTypedNoteRoundtrip({
  label: 'MusicLine Editor',
  song: 'musicline-editor/drax.ml',
  parse: (b) => parseMusicLineFile(b),
  save: (s) => ({ data: exportMusicLineFile(s), warnings: [] }),
  byteExact: true,
});
