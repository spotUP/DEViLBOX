/** Medley typed-note round trip on a real song (typedNoteRoundtrip.testkit.ts; docs/FORMAT_TYPED_NOTE_GRID.md rule 4). */
import { parseMedleyFile } from '../MedleyParser';
import { exportMedley } from '@/lib/export/MedleyExporter';
import { sharedCellEdits } from '@/lib/song/sharedCellEdits';
import { describeTypedNoteRoundtrip, asArrayBuffer } from './typedNoteRoundtrip.testkit';

describeTypedNoteRoundtrip({
  label: 'Medley',
  song: 'medley/combat.mso',
  parse: (b, n) => parseMedleyFile(asArrayBuffer(b), n),
  save: exportMedley,
  byteExact: true,
  // A track played several times is one stream: the typed note shows at every play of the split item (sharedCellEdits, holds).
  linked: (song, p, before, after) => sharedCellEdits(song.uadeVariableLayout!, p, before, after, song.patterns),
});
