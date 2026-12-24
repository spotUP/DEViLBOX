import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseSynthPackFile } from '@/lib/import/formats/SynthPackParser';
import { baselineOf, extraBaselineOf } from '@/lib/song/gridBaseline';
import { savedSongToApply, type SavedSongFields } from '@/lib/song/savedSong';
import type { Pattern } from '@/types/tracker';

const NAME = 'centerbase_soft.osp';
const b = readFileSync(`public/data/songs/synth-pack/${NAME}`);
const fresh = parseSynthPackFile(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer, NAME);

/** A saved project of the song; `fileOrder`: as the old importer showed it, channel 3 the file's column 3. */
function project(fileOrder: boolean, field: 'nuade' | 'uadeEditable') {
  const patterns: Pattern[] = structuredClone(fresh.patterns);
  if (fileOrder) for (const { channels: c } of patterns) [c[2].rows, c[3].rows] = [c[3].rows, c[2].rows];
  return {
    metadata: {}, bpm: 125, patterns, instruments: [],
    nativeEngineData: { [`${field}FileData`]: b.toString('base64') },
    nativeEngineMeta: { [`${field}FileName`]: NAME },
    gridBaseline: baselineOf(patterns), gridBaselineExtra: extraBaselineOf(patterns),
  } as unknown as SavedSongFields & Required<Pick<SavedSongFields, 'gridBaseline' | 'gridBaselineExtra'>>;
}
const rowsOf = (patterns: Pattern[]) => patterns.map((p) => p.channels.map((c) => c.rows));
/** A pattern and row where channel 3 plays a note and channel 4 does not play the same. */
const at = fresh.patterns.flatMap((p, k) => p.channels[2].rows.map((c, r) => ({ k, r, c, d: p.channels[3].rows[r] })))
  .find(({ c, d }) => c.note > 0 && c.note !== d.note)!;

describe('a SynthPack project saved with channels 3 and 4 in file order', () => {
  it.each(['nuade', 'uadeEditable'] as const)('opens like a fresh load, its edit on the note it changed (%s)', (field) => {
    const saved = project(true, field);
    saved.patterns[at.k].channels[3].rows[at.r].note = at.c.note + 1; // the old importer showed this note on channel 4
    const want = structuredClone(fresh.patterns);
    want[at.k].channels[2].rows[at.r].note = at.c.note + 1;
    expect(rowsOf(savedSongToApply(saved).patterns)).toEqual(rowsOf(want));
    expect(saved.gridBaseline).toEqual(baselineOf(fresh.patterns));
    expect(saved.gridBaselineExtra).toEqual(extraBaselineOf(fresh.patterns));
  });

  it('a project saved in the new order stays as it is', () => {
    const saved = project(false, 'nuade');
    saved.patterns[at.k].channels[2].rows[at.r].note = at.c.note + 1;
    const want = structuredClone(saved.patterns);
    expect(rowsOf(savedSongToApply(saved).patterns)).toEqual(rowsOf(want));
    expect(saved.gridBaseline).toEqual(baselineOf(fresh.patterns));
  });
});
