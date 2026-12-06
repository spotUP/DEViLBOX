/** StoneTracker typed-note round trip on a real song (typedNoteRoundtrip.testkit.ts; docs/FORMAT_TYPED_NOTE_GRID.md rule 4). */
import { parseStoneTrackerFile } from '../StoneTrackerParser';
import { exportStoneTracker } from '@/lib/export/StoneTrackerExporter';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describeTypedNoteRoundtrip } from './typedNoteRoundtrip.testkit';

// The tune plays from its sample bank beside it (<tune>.sps).
const bank = new Uint8Array(readFileSync(join(process.cwd(), 'public/data/songs/stonetracker/hypnosphere.sps')));

describeTypedNoteRoundtrip({
  label: 'StoneTracker',
  song: 'stonetracker/hypnosphere.spm',
  parse: (b, n) => parseStoneTrackerFile(b, n, bank),
  save: exportStoneTracker,
  byteExact: true,
  // A track pattern plays at several song positions; a note typed on an empty row (no word, getCellFileOffset -1) is not
  // linked to the other positions in the store, so they change only after save (ledger EDIT28-STONETRACKER-SHARED-TRACKS).
  knownLimit: 'typed note on an empty shared track row not linked to its other positions',
});
