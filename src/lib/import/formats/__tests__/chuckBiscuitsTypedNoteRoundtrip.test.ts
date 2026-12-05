/**
 * Chuck Biscuits typed-note round trip (typedNoteRoundtrip.testkit.ts; docs/FORMAT_TYPED_NOTE_GRID.md rule 4).
 * The corpus has no genuine CBA song: chuck-biscuits/chiptracker.cba is a KRIS (ChipTracker) module with a .cba name,
 * and public/templates/chuckBiscuits.cba holds no notes. The round trip waits for a real CBA song.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseChuckBiscuitsFile } from '../ChuckBiscuitsParser';

describe('Chuck Biscuits typed note round trip', () => {
  it('rejects the corpus chiptracker.cba, a KRIS module, instead of decoding garbage', () => {
    const b = new Uint8Array(readFileSync(join(process.cwd(), 'public/data/songs/chuck-biscuits/chiptracker.cba')));
    expect(parseChuckBiscuitsFile(b, 'chiptracker.cba')).toBeNull();
  });
  it.todo('round trip on a genuine CBA song (none in public/data/songs yet)');
});
