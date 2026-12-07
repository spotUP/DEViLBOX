/** Tronic typed-note round trip on a real song (typedNoteRoundtrip.testkit.ts; docs/FORMAT_TYPED_NOTE_GRID.md rule 4). */
import { parseTronicFile } from '../TronicParser';
import { exportTronic } from '@/lib/export/TronicExporter';
import { describeTypedNoteRoundtrip, asArrayBuffer } from './typedNoteRoundtrip.testkit';

describeTypedNoteRoundtrip({
  label: 'Tronic',
  song: 'tronic/crystal.dp',
  parse: (b, n) => parseTronicFile(asArrayBuffer(b), n),
  save: exportTronic,
  byteExact: true,
});
