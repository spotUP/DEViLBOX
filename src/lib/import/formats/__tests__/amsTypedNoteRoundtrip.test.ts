/** Velvet Studio (AMS) typed-note round trip on a real song (typedNoteRoundtrip.testkit.ts; docs/FORMAT_TYPED_NOTE_GRID.md rule 4). */
import { parseAMSFile } from '../AMSParser';
import { exportAMS } from '@/lib/export/AMSExporter';
import { describeTypedNoteRoundtrip } from './typedNoteRoundtrip.testkit';

describeTypedNoteRoundtrip({
  label: 'Velvet Studio (AMS)',
  song: 'velvet-studio/kernel.ams',
  parse: parseAMSFile,
  save: exportAMS,
  byteExact: true,
});
