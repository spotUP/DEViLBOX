/** Sound-FX typed-note round trip on a real song (typedNoteRoundtrip.testkit.ts; docs/FORMAT_TYPED_NOTE_GRID.md rule 4). */
import { parseSoundFXFile } from '../SoundFXParser';
import { exportSoundFX } from '@/lib/export/SoundFXExporter';
import { describeTypedNoteRoundtrip, asArrayBuffer } from './typedNoteRoundtrip.testkit';

describeTypedNoteRoundtrip({
  label: 'Sound-FX',
  song: 'soundfx/batdance.sfx',
  parse: (b, n) => parseSoundFXFile(asArrayBuffer(b), n),
  save: exportSoundFX,
});
