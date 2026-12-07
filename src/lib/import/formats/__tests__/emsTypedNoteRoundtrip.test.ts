/** EMS typed-note round trip on a real song (typedNoteRoundtrip.testkit.ts; docs/FORMAT_TYPED_NOTE_GRID.md rule 4). */
import { parseEMSFile } from '../EMSParser';
import { exportEms } from '@/lib/export/EmsExporter';
import { describeTypedNoteRoundtrip, asArrayBuffer } from './typedNoteRoundtrip.testkit';

describeTypedNoteRoundtrip({
  label: 'EMS',
  song: 'ems/ballade.song.ems',
  parse: (b, n) => parseEMSFile(asArrayBuffer(b), n),
  save: exportEms,
  byteExact: true,
});
