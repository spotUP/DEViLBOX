/** EMS v6 typed-note round trip on a real song (typedNoteRoundtrip.testkit.ts; docs/FORMAT_TYPED_NOTE_GRID.md rule 4). */
import { parseEMSv6File } from '../EMSv6Parser';
import { exportEmsV6 } from '@/lib/export/EmsV6Exporter';
import { sharedCellEdits } from '@/lib/song/sharedCellEdits';
import { describeTypedNoteRoundtrip, asArrayBuffer } from './typedNoteRoundtrip.testkit';

describeTypedNoteRoundtrip({
  label: 'EMS v6',
  song: 'ems/perception.ems',
  parse: (b, n) => parseEMSv6File(asArrayBuffer(b), n),
  save: exportEmsV6,
  byteExact: true,
  // A pattern played several times is one stream: the typed note shows at every play (sharedCellEdits, holds).
  linked: (song, p, before, after) => sharedCellEdits(song.uadeVariableLayout!, p, before, after, song.patterns),
});
