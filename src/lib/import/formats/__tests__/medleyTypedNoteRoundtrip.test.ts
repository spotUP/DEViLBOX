/** Medley typed-note round trip on a real song (typedNoteRoundtrip.testkit.ts; docs/FORMAT_TYPED_NOTE_GRID.md rule 4). */
import { parseMedleyFile } from '../MedleyParser';
import { exportMedley } from '@/lib/export/MedleyExporter';
import { describeTypedNoteRoundtrip, asArrayBuffer } from './typedNoteRoundtrip.testkit';

describeTypedNoteRoundtrip({
  label: 'Medley',
  song: 'medley/combat.mso',
  parse: (b, n) => parseMedleyFile(asArrayBuffer(b), n),
  save: exportMedley,
  byteExact: true,
  // Ledger EDIT31-MEDLEY-EMPTY-ROW: an empty row is a tick inside a note's duration of the track stream; typing there must split the
  // event and change the stream length. The exporter patches note bytes in place only and warns.
  knownLimit: 'EDIT31-MEDLEY-EMPTY-ROW',
});
