/** Jochen Hippel 7V typed-note round trip on a real song (typedNoteRoundtrip.testkit.ts; docs/FORMAT_TYPED_NOTE_GRID.md rule 4). */
import { parseJochenHippel7VFile } from '../JochenHippel7VParser';
import { exportTfmx7v } from '@/lib/export/Tfmx7vExporter';
import { hippelPlayedForTest } from '@/engine/__tests__/helpers/tfmxWalkHost';
import { hippelSpansFor, hippelLinkedEdits } from '@/engine/hippel/hippelLinkedCells';
import { describeTypedNoteRoundtrip, asArrayBuffer } from './typedNoteRoundtrip.testkit';

describeTypedNoteRoundtrip({
  label: 'Jochen Hippel 7V',
  song: 'hippel-7v/ghostbattle_gameover.hip7',
  parse: async (b, n) => parseJochenHippel7VFile(asArrayBuffer(b), n, await hippelPlayedForTest(b)),
  save: exportTfmx7v,
  byteExact: true,
  // A typed cell's block plays at other grid positions (0:0:1 shares ~50); the editor writes all of them, so must the test.
  linked: (song, p, before, after) => {
    const spans = song.hippelFileData ? hippelSpansFor(song.hippelFileData, song.instruments.length, song.fileSubsongs?.current ?? 0) : null;
    return spans ? hippelLinkedEdits(spans, p, before, after, song.patterns) : [];
  },
});
