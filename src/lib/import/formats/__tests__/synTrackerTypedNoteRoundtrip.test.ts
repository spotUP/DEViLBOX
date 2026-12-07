/** SynTracker typed-note round trip on a real song (typedNoteRoundtrip.testkit.ts; docs/FORMAT_TYPED_NOTE_GRID.md rule 4). */
import { parseSynTrackerFile } from '../SynTrackerParser';
import { exportSynTrackerFile } from '@/lib/export/SynTrackerExporter';
import { sharedCellEdits } from '@/lib/song/sharedCellEdits';
import { describeTypedNoteRoundtrip, asArrayBuffer } from './typedNoteRoundtrip.testkit';

describeTypedNoteRoundtrip({
  label: 'SynTracker',
  song: 'syntracker/autumn melodies.synmod',
  parse: (b, n) => parseSynTrackerFile(asArrayBuffer(b), n),
  save: (s) => ({ data: exportSynTrackerFile(s), warnings: [] }),
  byteExact: true,
  // A channel's pattern block plays at every position naming it; the editor writes all of them (propagateSharedCells), so must the test.
  linked: (song, p, before, after) => sharedCellEdits(song.uadePatternLayout!, p, before, after, song.patterns),
});
