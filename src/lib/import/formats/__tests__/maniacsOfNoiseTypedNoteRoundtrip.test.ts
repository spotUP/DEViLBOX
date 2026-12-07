/** Maniacs of Noise typed-note round trip on a real song (typedNoteRoundtrip.testkit.ts; docs/FORMAT_TYPED_NOTE_GRID.md rule 4). */
import { parseManiacsOfNoiseFile } from '../ManiacsOfNoiseParser';
import { exportManiacsOfNoise } from '@/lib/export/ManiacsOfNoiseExporter';
import { describeTypedNoteRoundtrip, asArrayBuffer } from './typedNoteRoundtrip.testkit';

describeTypedNoteRoundtrip({
  label: 'Maniacs of Noise',
  song: 'maniacs-of-noise/gyroscope.mon',
  parse: (b, n) => parseManiacsOfNoiseFile(asArrayBuffer(b), n),
  save: exportManiacsOfNoise,
  byteExact: true,
  // Ledger EDIT31-MON-EMPTY-ROW: an empty row is a tick inside a note's duration of the block stream; typing there must split the
  // event and change the block length. The exporter patches bytes in place only and warns (maniacsOfNoiseRoundtrip.test.ts).
  knownLimit: 'EDIT31-MON-EMPTY-ROW',
});
