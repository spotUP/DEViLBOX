/** Fashion Tracker typed-note round trip on a real song (typedNoteRoundtrip.testkit.ts; docs/FORMAT_TYPED_NOTE_GRID.md rule 4). */
import { parseFashionTrackerFile } from '../FashionTrackerParser';
import { exportFashionTracker } from '@/lib/export/FashionTrackerExporter';
import { describeTypedNoteRoundtrip, asArrayBuffer } from './typedNoteRoundtrip.testkit';

describeTypedNoteRoundtrip({
  label: 'Fashion Tracker',
  song: 'fashion-tracker/ivory tover ii.ex',
  parse: (b, n) => parseFashionTrackerFile(asArrayBuffer(b), n),
  save: exportFashionTracker,
  byteExact: true,
});
