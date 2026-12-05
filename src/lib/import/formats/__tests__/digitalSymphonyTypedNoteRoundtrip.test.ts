/** Digital Symphony typed-note round trip on a real song (typedNoteRoundtrip.testkit.ts; docs/FORMAT_TYPED_NOTE_GRID.md rule 4). */
import { parseDigitalSymphonyFile } from '../DigitalSymphonyParser';
import { exportDigitalSymphony } from '@/lib/export/DigitalSymphonyExporter';
import { describeTypedNoteRoundtrip } from './typedNoteRoundtrip.testkit';

describeTypedNoteRoundtrip({
  label: 'Digital Symphony',
  song: 'digital-symphony/drwho_final4.dsym',
  parse: parseDigitalSymphonyFile,
  save: (s) => ({ data: exportDigitalSymphony(s), warnings: [] }),
});
