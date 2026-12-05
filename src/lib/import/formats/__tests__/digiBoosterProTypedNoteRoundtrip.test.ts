/** DigiBooster Pro typed-note round trip on a real song (typedNoteRoundtrip.testkit.ts; docs/FORMAT_TYPED_NOTE_GRID.md rule 4). */
import { parseDigiBoosterProFile } from '../DigiBoosterProParser';
import { exportDigiBoosterPro } from '@/lib/export/DigiBoosterProExporter';
import { describeTypedNoteRoundtrip } from './typedNoteRoundtrip.testkit';

describeTypedNoteRoundtrip({
  label: 'DigiBooster Pro',
  song: 'digibooster-pro/invisibility.dbm',
  parse: parseDigiBoosterProFile,
  save: exportDigiBoosterPro,
});
