/** Art of Noise typed-note round trip on a real song (typedNoteRoundtrip.testkit.ts; docs/FORMAT_TYPED_NOTE_GRID.md rule 4). */
import { parseArtOfNoiseFile } from '../ArtOfNoiseParser';
import { exportArtOfNoise } from '@/lib/export/ArtOfNoiseExporter';
import { describeTypedNoteRoundtrip } from './typedNoteRoundtrip.testkit';

describeTypedNoteRoundtrip({
  label: 'Art of Noise',
  song: 'art-of-noise/action_section.aon',
  parse: parseArtOfNoiseFile,
  save: exportArtOfNoise,
  byteExact: true,
});
