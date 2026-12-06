/** Quadra Composer typed-note round trip on a real song (typedNoteRoundtrip.testkit.ts; docs/FORMAT_TYPED_NOTE_GRID.md rule 4). */
import { parseQuadraComposerFile } from '../QuadraComposerParser';
import { exportQuadraComposer } from '@/lib/export/QuadraComposerExporter';
import { describeTypedNoteRoundtrip, asArrayBuffer } from './typedNoteRoundtrip.testkit';

describeTypedNoteRoundtrip({
  label: 'Quadra Composer',
  song: 'quadra-composer/synth_corn.emod',
  parse: (b, n) => parseQuadraComposerFile(asArrayBuffer(b), n),
  save: exportQuadraComposer,
});
