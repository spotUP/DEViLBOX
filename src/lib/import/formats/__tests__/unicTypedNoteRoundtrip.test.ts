/** UNIC Tracker typed-note round trip on a real song (typedNoteRoundtrip.testkit.ts; docs/FORMAT_TYPED_NOTE_GRID.md rule 4). */
import { parseUNICFile } from '../UNICParser';
import { exportUNIC } from '@/lib/export/UNICExporter';
import { describeTypedNoteRoundtrip, asArrayBuffer } from './typedNoteRoundtrip.testkit';

describeTypedNoteRoundtrip({
  label: 'UNIC',
  song: 'unic-tracker/african dreams.unic',
  parse: (b, n) => parseUNICFile(asArrayBuffer(b), n),
  save: exportUNIC,
  byteExact: true,
});
