/** UltraTracker typed-note round trip on a real song (typedNoteRoundtrip.testkit.ts; docs/FORMAT_TYPED_NOTE_GRID.md rule 4). */
import { parseULTFile } from '../ULTParser';
import { exportULT } from '@/lib/export/ULTExporter';
import { describeTypedNoteRoundtrip, asArrayBuffer } from './typedNoteRoundtrip.testkit';

describeTypedNoteRoundtrip({
  label: 'UltraTracker',
  song: 'ultra-tracker/seasons.ult',
  parse: (b, n) => parseULTFile(asArrayBuffer(b), n),
  save: exportULT,
});
