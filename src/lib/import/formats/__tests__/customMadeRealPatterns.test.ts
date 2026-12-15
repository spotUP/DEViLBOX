/**
 * cm.viking_child: grid cells are the track bytes the CustomMade replayer reads (CustomMade_v1.asm lbC000304..lbC000466),
 * one cell per `nn dd` step at its start row, not notes rebuilt from played periods. Literal bytes below are read with xxd.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseCustomMadeFile } from '../CustomMadeParser';
import { RK_FX } from '../commandStreamEffectGlyphs';

const FILE = join(__dirname, '../../../../../public/data/songs/custommade/cm.viking_child');

describe('CustomMade cm.viking_child: grid = decoded track bytes', () => {
  it('pins rows of voice 0, 2 and 3 to the file bytes', async () => {
    const raw = readFileSync(FILE);
    const bytes = new Uint8Array(raw);
    const song = await parseCustomMadeFile(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer, 'cm.viking_child');
    const layout = song.uadePatternLayout!;
    const cell = (row: number, ch: number) => song.patterns[Math.floor(row / 64)].channels[ch].rows[row % 64];

    // Voice 0 track $1D79: 80 00 82 05 | 15 02 | 1C 04 | 1C 02 | 1D 02
    expect([...bytes.subarray(0x1d79, 0x1d85)]).toEqual([0x80, 0x00, 0x82, 0x05, 0x15, 0x02, 0x1c, 0x04, 0x1c, 0x02, 0x1d, 0x02]);
    const v0 = [[0, 0x15, 0x1d7d], [2, 0x1c, 0x1d7f], [6, 0x1c, 0x1d81], [8, 0x1d, 0x1d83]];
    for (const [row, byte, off] of v0) {
      // Instrument only where it changes: $82 05 once, on the first note.
      expect(cell(row, 0)).toMatchObject({ note: byte + 1, instrument: row === 0 ? 0x05 + 1 : 0 });
      expect(layout.getCellFileOffset!(Math.floor(row / 64), row % 64, 0)).toBe(off);
    }
    // Rows inside a held step stay empty (duration byte 04 at $1D80 covers rows 2..5).
    for (const row of [1, 3, 4, 5, 7]) expect(cell(row, 0).note).toBe(0);

    // Voice 3 track $1E61: 82 04 | 15 02 | 15 04, voice-list transpose $0C (playTranspose -12), cell keeps the typed byte.
    expect([...bytes.subarray(0x1e61, 0x1e67)]).toEqual([0x82, 0x04, 0x15, 0x02, 0x15, 0x04]);
    expect(cell(0, 3)).toMatchObject({ note: 0x15 + 1, instrument: 0x04 + 1 });
    expect(cell(2, 3)).toMatchObject({ note: 0x15 + 1 });
    expect(layout.playTranspose!(0, 0, 3)).toBe(0x0c - 0x18);

    // Voice 2 track $1EC4: step bytes at $1ECA / $1ECE / $1ED0 land 32 rows apart.
    expect(cell(0, 2).note).toBe(bytes[0x1eca] + 1);
    expect(cell(32, 2).note).toBe(bytes[0x1ece] + 1);
    expect(cell(64, 2).note).toBe(bytes[0x1ed0] + 1);

    // Step commands as effects: voice 0 `80 00` -> arpeggio 00; voice 2 `80 0B 82 06 84 01 15 20 80 0A 11 20`.
    expect([...bytes.subarray(0x1ec4, 0x1ece)]).toEqual([0x80, 0x0b, 0x82, 0x06, 0x84, 0x01, 0x15, 0x20, 0x80, 0x0a]);
    expect(cell(0, 0)).toMatchObject({ effTyp: RK_FX.arpeggio, eff: 0x00 });
    expect(cell(0, 2)).toMatchObject({ effTyp: RK_FX.arpeggio, eff: 0x0b, effTyp2: RK_FX.adsrSpeed, eff2: 0x01, instrument: 0x06 + 1 });
    expect(cell(32, 2)).toMatchObject({ effTyp: RK_FX.arpeggio, eff: 0x0a, effTyp2: 0, instrument: 0 });
    // Editing an argument writes its byte; an empty instrument cell writes nothing.
    const fx = layout.effectPatches!(0, 0, 2, { ...cell(0, 2), eff: 0x0c, eff2: 0x02 });
    expect(fx.patches).toEqual([[0x1ec5, 0x0c], [0x1ec9, 0x02], [0x1eca, bytes[0x1eca]]]);
    expect(layout.effectPatches!(0, 2, 0, cell(2, 0)).patches).toEqual([[0x1d7f, 0x1c]]);

    // Instrument edit: voice 0 row 0's own `82 05` argument at $1D7C takes instrument - 1; the decode then shows it.
    const ins = layout.effectPatches!(0, 0, 0, { ...cell(0, 0), instrument: 0x09 + 1 });
    expect(ins.patches).toContainEqual([0x1d7c, 0x09]);
    const edited = bytes.slice();
    for (const [at, v] of ins.patches) edited[at] = v;
    const song2 = await parseCustomMadeFile(edited.buffer as ArrayBuffer, 'cm.viking_child');
    expect(song2.patterns[0].channels[0].rows[0]).toMatchObject({ instrument: 0x09 + 1 });
    expect(song2.patterns[0].channels[0].rows[2].instrument).toBe(0);
    // Row 2 carries no `82`: an instrument there would need an inserted command, so it is refused (only the note byte is written).
    expect(layout.effectPatches!(0, 2, 0, { ...cell(2, 0), instrument: 0x09 + 1 }).patches).toEqual([[0x1d7f, 0x1c]]);
  });
});
