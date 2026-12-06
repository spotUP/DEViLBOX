/** Zound Monitor typed-note round trip on a real song (typedNoteRoundtrip.testkit.ts; docs/FORMAT_TYPED_NOTE_GRID.md rule 4). */
import { parseZoundMonitorFile } from '../ZoundMonitorParser';
import { exportZoundMonitor } from '@/lib/export/ZoundMonitorExporter';
import { describeTypedNoteRoundtrip, asArrayBuffer } from './typedNoteRoundtrip.testkit';

describeTypedNoteRoundtrip({
  label: 'Zound Monitor',
  song: 'zoundmonitor/sonjavanveen.sng',
  parse: (b, n) => parseZoundMonitorFile(asArrayBuffer(b), n),
  save: exportZoundMonitor,
  // Parts are shared by table rows, but the grid bakes table noteadd/instradd into cells and the layout has no
  // propagateSharedCells, so a typed note reaches other positions only after save (ledger EDIT28-ZOUND-SHARED-PARTS).
  knownLimit: 'shared parts not linked; table noteadd/instradd baked into cells',
});
