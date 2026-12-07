/** EMS v6 typed-note round trip on a real song (typedNoteRoundtrip.testkit.ts; docs/FORMAT_TYPED_NOTE_GRID.md rule 4). */
import { parseEMSv6File } from '../EMSv6Parser';
import { exportEmsV6 } from '@/lib/export/EmsV6Exporter';
import { describeTypedNoteRoundtrip, asArrayBuffer } from './typedNoteRoundtrip.testkit';

describeTypedNoteRoundtrip({
  label: 'EMS v6',
  song: 'ems/perception.ems',
  parse: (b, n) => parseEMSv6File(asArrayBuffer(b), n),
  save: exportEmsV6,
  byteExact: true,
  // Ledger EDIT30-EMSV6-EMPTY-ROW: an empty cell is a row inside a note's duration; typing there must split the event
  // (insert a command, relocate the pattern offset table). The exporter patches bytes in place only.
  knownLimit: 'EDIT30-EMSV6-EMPTY-ROW',
});
