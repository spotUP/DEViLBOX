/** Farandole Composer typed-note round trip on a real song (typedNoteRoundtrip.testkit.ts; docs/FORMAT_TYPED_NOTE_GRID.md rule 4). */
import { parseFARFile } from '../FARParser';
import { exportFAR } from '@/lib/export/FARExporter';
import { describeTypedNoteRoundtrip, asArrayBuffer } from './typedNoteRoundtrip.testkit';

describeTypedNoteRoundtrip({
  label: 'Farandole Composer',
  song: 'farandole-composer/m31.far',
  parse: (b, n) => parseFARFile(asArrayBuffer(b), n),
  save: exportFAR,
  byteExact: true,
});
