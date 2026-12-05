/** JayTrax typed-note round trip on a real song (typedNoteRoundtrip.testkit.ts; docs/FORMAT_TYPED_NOTE_GRID.md rule 4). */
import { parseJxsFile } from '../JxsParser';
import { exportJxs } from '@/lib/export/JxsExporter';
import { describeTypedNoteRoundtrip } from './typedNoteRoundtrip.testkit';

describeTypedNoteRoundtrip({
  label: 'JayTrax',
  song: 'jaytrax/popcorn.jxs',
  parse: (b, n) => parseJxsFile(b, n),
  save: exportJxs,
});
