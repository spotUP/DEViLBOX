/**
 * ProTrekkr 303 steps in the grid: the step <-> cell mapping keeps every tone and flag, the order walk finds the
 * steps the replayer plays, and a 303 step edit (field edits) round-trips through the exporter.
 * Real song: protrekkr-2/unit5 (303s units test).ptk.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseProTrekkrFile } from '@/lib/import/formats/ProTrekkrParser';
import { buildProTrekkrFile } from '@/lib/export/ProTrekkrExporter';
import { openProTrekkrSong } from '@/engine/protrekkr/protrekkrGridWasm';
import { useFormatStore } from '@stores/useFormatStore';
import { setProTrekkrField } from '@/engine/protrekkr/protrekkrFieldEdits';
import { cellToPtk303Step, ptk303StepToCell, readPtk303File, simulatePtk303 } from '../protrekkr303Projection';

const FILE = 'protrekkr-2/unit5 (303s units test).ptk';
const bufferOf = () => {
  const b = readFileSync(join(process.cwd(), 'public/data/songs', FILE));
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
};
const base = { instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 };

describe('ProTrekkr 303 grid', () => {
  beforeEach(() => useFormatStore.setState((s) => { s.protrekkrFieldEdits = {}; }));

  it('maps every tone and flag combination to a cell and back', () => {
    for (let tone = 0; tone <= 12; tone++) {
      for (let flags = 0; flags < 32; flags++) {
        if ((flags & 12) === 12) continue; // up and down together: not a real step
        if ((flags & 12) && !(flags & 16)) continue; // octave bits on a rest are not shown
        const cell = { ...base, ...ptk303StepToCell(tone, flags) };
        const back = cellToPtk303Step(cell, tone, flags);
        // Top C with an octave bit has a second spelling (tone 0 an octave up); both play the same pitch.
        const pitch = (t: number, f: number) => t + (f & 4 ? 12 : 0) - (f & 8 ? 12 : 0);
        expect(back.flags & 19).toBe(flags & 19);
        if (flags & 16) expect(pitch(back.tone, back.flags)).toBe(pitch(tone, flags));
        else expect(back.tone).toBe(tone);
      }
    }
  });

  it('finds the steps each fired unit plays', async () => {
    const song = await parseProTrekkrFile(bufferOf(), FILE);
    const file = readPtk303File(await openProTrekkrSong(new Uint8Array(bufferOf())));
    const order = song.songPositions;
    const { steps, used } = simulatePtk303(song.patterns, order, song.numChannels, file);
    expect(used.some(Boolean)).toBe(true);
    const rows = steps.get(order[0])!;
    const u = used[0] ? 0 : 1;
    expect(rows[u].some((s) => s !== null)).toBe(true);
  });

  it('exports an unedited song with the same 303 data, and an edited step as written', async () => {
    const song = await parseProTrekkrFile(bufferOf(), FILE);
    const original = readPtk303File(await openProTrekkrSong(new Uint8Array(bufferOf())));
    const plain = readPtk303File(await openProTrekkrSong(await buildProTrekkrFile(song)));
    expect(plain).toEqual(original);

    const i = 0 * 512 + 0 * 16 + 3;
    const next = cellToPtk303Step({ ...base, note: 0, flag1: 1, flag2: 2 }, original.tone[i], original.flags[i]);
    setProTrekkrField('303.tone', i, 7);
    setProTrekkrField('303.flags', i, (next.flags | 16) >>> 0);
    const edited = readPtk303File(await openProTrekkrSong(await buildProTrekkrFile(song)));
    expect(edited.tone[i]).toBe(7);
    expect(edited.flags[i]).toBe((next.flags | 16) >>> 0);
    expect(edited.tone.filter((_, k) => k !== i)).toEqual(original.tone.filter((_, k) => k !== i));
  });
});
