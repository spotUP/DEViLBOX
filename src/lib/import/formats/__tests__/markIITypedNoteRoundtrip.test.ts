/** Mark II typed-note round trip on a real song (typedNoteRoundtrip.testkit.ts; docs/FORMAT_TYPED_NOTE_GRID.md rule 4). */
import { parseMarkIIFile } from '../MarkIIParser';
import { exportMarkII } from '@/lib/export/MarkIIExporter';
import { sharedCellEdits } from '@/lib/song/sharedCellEdits';
import { describeTypedNoteRoundtrip, asArrayBuffer } from './typedNoteRoundtrip.testkit';

describeTypedNoteRoundtrip({
  label: 'Mark II',
  song: 'mark-ii/astarrsonix.mk2',
  parse: (b, n) => parseMarkIIFile(asArrayBuffer(b), n),
  save: exportMarkII,
  byteExact: true,
  // A sequence plays in every row naming it, each at its own transpose; the editor writes all of them, so must the test.
  linked: (song, p, before, after) => sharedCellEdits(song.uadeVariableLayout!, p, before, after, song.patterns),
});
