/**
 * cm.viking_child: grid cells are the track bytes the CustomMade replayer reads (CustomMade_v1.asm lbC000304..lbC000466),
 * one cell per `nn dd` step at its start row, not notes rebuilt from played periods. Literal bytes below are read with xxd.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseCustomMadeFile } from '../CustomMadeParser';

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
      expect(cell(row, 0)).toMatchObject({ note: byte + 1, instrument: 0x05 + 1 });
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
  });
});
