/** The Musical Enlightenment typed-note round trip on a real song (typedNoteRoundtrip.testkit.ts; docs/FORMAT_TYPED_NOTE_GRID.md rule 4). */
import { parseTMEFile } from '../TMEParser';
import { exportTME } from '@/lib/export/TMEExporter';
import { sharedCellEdits } from '@/lib/song/sharedCellEdits';
import { describeTypedNoteRoundtrip, asArrayBuffer } from './typedNoteRoundtrip.testkit';

describeTypedNoteRoundtrip({
  label: 'The Musical Enlightenment',
  song: 'the-musical-enlightenment/64 conversion.tme',
  parse: (b, n) => parseTMEFile(asArrayBuffer(b), n),
  save: exportTME,
  byteExact: true,
  // A track plays at every position naming it; the editor writes all of them (propagateSharedCells), so must the test.
  linked: (song, p, before, after) => sharedCellEdits(song.uadePatternLayout!, p, before, after, song.patterns),
});
