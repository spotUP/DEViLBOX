/** CDFM Composer 670 typed-note round trip on a real song (typedNoteRoundtrip.testkit.ts; docs/FORMAT_TYPED_NOTE_GRID.md rule 4). */
import { parseCDFM67File } from '../CDFM67Parser';
import { exportCDFM67 } from '@/lib/export/CDFM67Exporter';
import { describeTypedNoteRoundtrip } from './typedNoteRoundtrip.testkit';

describeTypedNoteRoundtrip({
  label: 'CDFM Composer 670',
  song: 'composer-670-cdfm/amnesia_credits.c67',
  parse: (b, n) => parseCDFM67File(b, n),
  save: exportCDFM67,
  // An FM instrument cannot play on a PCM channel; the first empty cell is on PCM channel 1.
  sameChannel: true,
});
