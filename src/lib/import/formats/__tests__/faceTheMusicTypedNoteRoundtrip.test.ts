/** Face the Music typed-note round trip on a real song (typedNoteRoundtrip.testkit.ts; docs/FORMAT_TYPED_NOTE_GRID.md rule 4). */
import { parseFaceTheMusicFile } from '../FaceTheMusicParser';
import { exportFaceTheMusic } from '@/lib/export/FaceTheMusicExporter';
import { describeTypedNoteRoundtrip } from './typedNoteRoundtrip.testkit';

describeTypedNoteRoundtrip({
  label: 'Face the Music',
  song: 'face-the-music/staticoscillations.ftm',
  parse: (b, n) => parseFaceTheMusicFile(b, n),
  save: exportFaceTheMusic,
});
