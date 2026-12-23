/**
 * GlueMon 0xFE (note off) showed as an empty cell, so a typed note-off was gone after a reload; Synthesis 0x7F (note stop)
 * showed as the note G-7 and a typed note-off wrote a byte past the player's period table. Players: gluemon.c start_note,
 * synthesis.c (note == 0x7f mutes the channel).
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseGlueMonFile } from '@/lib/import/formats/GlueMonParser';
import { parseSynthesisFile } from '@/lib/import/formats/SynthesisParser';
import { patchModuleByLayout } from '@/lib/export/layoutPatch';
import type { TrackerSong } from '@/engine/TrackerReplayer';
import { baselineOf, setGridBaseline } from '@/lib/song/gridBaseline';

const read = (f: string): Uint8Array => new Uint8Array(readFileSync(`public/data/songs/${f}`));

const FORMATS: Array<[string, string, number, (b: Uint8Array) => TrackerSong]> = [
  ['GlueMon', 'gluemon/gnu-song.glue', 0xfe, (b) => parseGlueMonFile(b.slice().buffer, 'gnu-song.glue')],
  ['Synthesis', 'synthesis/space sound.syn', 0x7f, (b) => parseSynthesisFile(b, 'space sound.syn')!],
];

describe('note off', () => {
  it.each(FORMATS)('%s: a typed note-off is stored as the player\'s own byte and reads back', (_n, file, byte, parse) => {
    const bytes = read(file);
    const song = parse(bytes);
    const layout = song.uadePatternLayout!;
    setGridBaseline(baselineOf(song.patterns));
    expect(patchModuleByLayout(bytes, layout, song.patterns).bytes).toEqual(bytes);
    const row = song.patterns[0].channels[0].rows.findIndex((c) => c.note > 0 && c.note < 97);
    const cell = song.patterns[0].channels[0].rows[row];
    song.patterns[0].channels[0].rows[row] = { ...cell, note: 97 };
    const out = patchModuleByLayout(bytes, layout, song.patterns).bytes;
    expect(out[layout.getCellFileOffset?.(0, row, 0) ?? layout.patternDataFileOffset + row * 4]).toBe(byte);
    expect(parse(out).patterns[0].channels[0].rows[row].note).toBe(97);
  });

  it('refuses what the players have no byte for: a Synthesis note above B-5, a note-off in the GlueMon drum lane', () => {
    const syn = parseSynthesisFile(read('synthesis/space sound.syn'), 'space sound.syn')!;
    const cell = syn.patterns[0].channels[0].rows[0];
    expect(syn.uadePatternLayout!.effectPatches!(0, 0, 0, { ...cell, note: 91 }).refusal).toMatch(/B-5/);
    expect(syn.uadePatternLayout!.effectPatches!(0, 0, 0, { ...cell, note: 72 }).refusal).toBeFalsy();
    const songs = ['gnu-song.glue', 'memphis.glue'].map((f) => parseGlueMonFile(read(`gluemon/${f}`).slice().buffer, f));
    const refusals = songs.map((s) => s.uadePatternLayout!.effectPatches!(0, 0, 3, { ...s.patterns[0].channels[3].rows[0], note: 97 }).refusal);
    expect(refusals.some(Boolean)).toBe(true);
    expect(songs[0].uadePatternLayout!.effectPatches!(0, 0, 0, { ...songs[0].patterns[0].channels[0].rows[0], note: 97 }).refusal).toBeFalsy();
  });
});
