/** Graoumf Tracker 2 typed-note round trip on a real song (typedNoteRoundtrip.testkit.ts; docs/FORMAT_TYPED_NOTE_GRID.md rule 4). */
import { parseGraoumfTracker2File } from '../GraoumfTracker2Parser';
import { exportGraoumfTracker2 } from '@/lib/export/GraoumfTracker2Exporter';
import { describeTypedNoteRoundtrip } from './typedNoteRoundtrip.testkit';

describeTypedNoteRoundtrip({
  label: 'Graoumf Tracker 2',
  song: 'graoumf-tracker-2/living-on-video.gt2',
  parse: parseGraoumfTracker2File,
  save: exportGraoumfTracker2,
  byteExact: true,
});
