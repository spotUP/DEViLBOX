/** Mark II typed-note round trip on a real song (typedNoteRoundtrip.testkit.ts; docs/FORMAT_TYPED_NOTE_GRID.md rule 4). */
import { parseMarkIIFile } from '../MarkIIParser';
import { exportMarkII } from '@/lib/export/MarkIIExporter';
import { describeTypedNoteRoundtrip, asArrayBuffer } from './typedNoteRoundtrip.testkit';

describeTypedNoteRoundtrip({
  label: 'Mark II',
  song: 'mark-ii/astarrsonix.mk2',
  parse: (b, n) => parseMarkIIFile(asArrayBuffer(b), n),
  save: exportMarkII,
  byteExact: true,
  // Ledger EDIT30-MARKII-EMPTY-STEP: a note typed on a step that shows none (held repeat, slide, hold) is a warning, and a
  // sequence is shared by rows at other transposes with no propagation (sharedNoteEdits keys offset:base, no translation).
  knownLimit: 'EDIT30-MARKII-EMPTY-STEP',
});
