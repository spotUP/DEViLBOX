/** Composer 669 typed-note round trip on a real song (typedNoteRoundtrip.testkit.ts; docs/FORMAT_TYPED_NOTE_GRID.md rule 4). */
import { parse669File } from '../Format669Parser';
import { exportFormat669 } from '@/lib/export/Format669Exporter';
import { describeTypedNoteRoundtrip, asArrayBuffer } from './typedNoteRoundtrip.testkit';

describeTypedNoteRoundtrip({
  label: 'Composer 669',
  song: 'composer-669/fonetag.669',
  parse: (b, n) => parse669File(asArrayBuffer(b), n),
  save: exportFormat669,
  byteExact: true,
});
