/** StoneTracker typed-note round trip on a real song (typedNoteRoundtrip.testkit.ts; docs/FORMAT_TYPED_NOTE_GRID.md rule 4). */
import { parseStoneTrackerFile } from '../StoneTrackerParser';
import { exportStoneTracker } from '@/lib/export/StoneTrackerExporter';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { sharedCellEdits } from '@/lib/song/sharedCellEdits';
import { describeTypedNoteRoundtrip } from './typedNoteRoundtrip.testkit';

// The tune plays from its sample bank beside it (<tune>.sps).
const bank = new Uint8Array(readFileSync(join(process.cwd(), 'public/data/songs/stonetracker/hypnosphere.sps')));

describeTypedNoteRoundtrip({
  label: 'StoneTracker',
  song: 'stonetracker/hypnosphere.spm',
  parse: (b, n) => parseStoneTrackerFile(b, n, bank),
  save: exportStoneTracker,
  byteExact: true,
  // A track pattern plays at every position naming it; the editor writes all of them (propagateSharedCells), so must the test.
  linked: (song, p, before, after) => sharedCellEdits(song.uadePatternLayout!, p, before, after, song.patterns),
});
