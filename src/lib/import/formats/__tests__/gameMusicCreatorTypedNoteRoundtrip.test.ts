/** Game Music Creator typed-note round trip on a real song (typedNoteRoundtrip.testkit.ts; docs/FORMAT_TYPED_NOTE_GRID.md rule 4). */
import { parseGameMusicCreatorFile } from '../GameMusicCreatorParser';
import { exportGameMusicCreator } from '@/lib/export/GameMusicCreatorExporter';
import { describeTypedNoteRoundtrip } from './typedNoteRoundtrip.testkit';

describeTypedNoteRoundtrip({
  label: 'Game Music Creator',
  song: 'game-music-creator/knights_of_sky.gmc',
  parse: (b, n) => parseGameMusicCreatorFile(b, n),
  save: exportGameMusicCreator,
});
