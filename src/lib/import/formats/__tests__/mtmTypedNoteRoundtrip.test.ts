/** MultiTracker typed-note round trip on a real song (typedNoteRoundtrip.testkit.ts; docs/FORMAT_TYPED_NOTE_GRID.md rule 4). */
import { parseMTMFile } from '../MTMParser';
import { exportMTM } from '@/lib/export/MTMExporter';
import { describeTypedNoteRoundtrip, asArrayBuffer } from './typedNoteRoundtrip.testkit';

describeTypedNoteRoundtrip({
  label: 'MultiTracker',
  song: 'multi-tracker/anonymous in 4ce.mtm',
  parse: (b, n) => parseMTMFile(asArrayBuffer(b), n),
  save: exportMTM,
  byteExact: true,
});
