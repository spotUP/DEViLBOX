/** Maniacs of Noise typed-note round trip on a real song (typedNoteRoundtrip.testkit.ts; docs/FORMAT_TYPED_NOTE_GRID.md rule 4). */
import { buildManiacsOfNoiseGrid, MANIACS_OF_NOISE_ROWS_PER_PATTERN as R } from '../maniacsOfNoiseGrid';
import { parseManiacsOfNoiseFile } from '../ManiacsOfNoiseParser';
import { exportManiacsOfNoise } from '@/lib/export/ManiacsOfNoiseExporter';
import { sharedCellEdits } from '@/lib/song/sharedCellEdits';
import { describeTypedNoteRoundtrip, asArrayBuffer } from './typedNoteRoundtrip.testkit';

describeTypedNoteRoundtrip({
  label: 'Maniacs of Noise',
  song: 'maniacs-of-noise/gyroscope.mon',
  parse: (b, n) => parseManiacsOfNoiseFile(asArrayBuffer(b), n),
  save: exportManiacsOfNoise,
  byteExact: true,
  // A length counts tempo steps, so a note is stored only on a step of the note or rest that holds the tick.
  typeable: (song, p, ch, r) => buildManiacsOfNoiseGrid(new Uint8Array(song.uadeEditableFileData!), '')!.holds
    .some(h => h.voice === ch && p * R + r >= h.tick && p * R + r < h.tick + h.dur && (p * R + r - h.tick) % h.unit === 0),
  // A pattern played several times is one stream: the typed note shows at every play of the split item (sharedCellEdits, holds).
  linked: (song, p, before, after) => sharedCellEdits(song.uadeVariableLayout!, p, before, after, song.patterns),
});
