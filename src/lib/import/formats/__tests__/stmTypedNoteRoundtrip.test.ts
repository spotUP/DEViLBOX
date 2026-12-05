/** Scream Tracker 2 typed-note round trip on a real song (typedNoteRoundtrip.testkit.ts; docs/FORMAT_TYPED_NOTE_GRID.md rule 4). */
import { parseSTMFile } from '../STMParser';
import { exportSTM } from '@/lib/export/STMExporter';
import { describeTypedNoteRoundtrip, asArrayBuffer } from './typedNoteRoundtrip.testkit';

describeTypedNoteRoundtrip({
  label: 'Scream Tracker 2',
  song: 'scream-tracker-2/slideshow i.stm',
  parse: (b, n) => parseSTMFile(asArrayBuffer(b), n),
  save: exportSTM,
  byteExact: true,
});
