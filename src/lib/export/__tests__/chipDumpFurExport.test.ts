// Chip dumps stay read-only; their edits export as a .fur for the same chip (owner 2026-12-12, nativeExportRouter 'chipDumpFur').
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseModuleToSong } from '@/lib/import/parseModuleToSong';
import { exportNativeSong } from '@/lib/export/nativeExportRouter';

const SONGS = path.resolve(__dirname, '../../../../public/data/songs');

describe.each([
  ['mdx/1943kaia.mdx', 'Yamaha YM2151'],
  // VGM left out: under node, parseModuleToSong loads it on GmeSynth (no Furnace chip), so no .fur route.
])('%s exports its edits as .fur', (rel, chipName) => {
  it('an edited cell is in the reloaded .fur', async () => {
    // MDX has its own byte-exact route (mdxNoteEdit.test.ts); without its layout it is any chip dump, which this route covers.
    const song = { ...await parseModuleToSong(new File([readFileSync(path.join(SONGS, rel))], path.basename(rel))), uadePatternLayout: undefined };
    const pi = song.songPositions[0];
    const cell = song.patterns[pi].channels[0].rows[3];
    const edited = cell.note === 49 ? 50 : 49; // a note the cell does not hold yet
    cell.note = edited;
    const r = await exportNativeSong(song);
    expect(r?.filename.endsWith('.fur')).toBe(true);
    expect(r?.warnings[0]).toContain(chipName);
    const back = await parseModuleToSong(new File([r!.data.slice()], r!.filename));
    expect(back.patterns[back.songPositions[0]].channels[0].rows[3].note).toBe(edited);
  }, 60_000);
});
