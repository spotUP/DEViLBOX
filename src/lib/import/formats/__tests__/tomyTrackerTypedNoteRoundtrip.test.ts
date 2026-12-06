/** Tomy Tracker typed-note round trip on a real song (typedNoteRoundtrip.testkit.ts; docs/FORMAT_TYPED_NOTE_GRID.md rule 4). */
import { parseTomyTrackerFile } from '../TomyTrackerParser';
import { exportTomyTracker } from '@/lib/export/TomyTrackerExporter';
import { describeTypedNoteRoundtrip, asArrayBuffer } from './typedNoteRoundtrip.testkit';

describeTypedNoteRoundtrip({
  label: 'Tomy Tracker',
  song: 'tomy-tracker/irrepressible intro.sg',
  parse: (b, n) => parseTomyTrackerFile(asArrayBuffer(b), n),
  save: exportTomyTracker,
  byteExact: true,
});
