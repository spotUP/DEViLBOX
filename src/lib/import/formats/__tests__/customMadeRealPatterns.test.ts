/**
 * cm.viking_child: grid cells are the track bytes the CustomMade replayer reads (CustomMade_v1.asm lbC000304..lbC000466),
 * one cell per `nn dd` step at its start row, not notes rebuilt from played periods. Literal bytes below are read with xxd.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseCustomMadeFile } from '../CustomMadeParser';
import { RK_FX } from '../commandStreamEffectGlyphs';
import { periodToGridNote } from '@/lib/amiga/periodNotes';

/** Semitones a looped wave sounds above the name of its period: 32 bytes two octaves, 16 bytes three. */
const WAVE_32 = 24;
const WAVE_16 = 36;

const FILE = join(__dirname, '../../../../../public/data/songs/custommade/cm.viking_child');

describe('CustomMade cm.viking_child: grid = decoded track bytes', () => {
  it('pins rows of voice 0, 2 and 3 to the file bytes', async () => {
    const raw = readFileSync(FILE);
    const bytes = new Uint8Array(raw);
    const song = await parseCustomMadeFile(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer, 'cm.viking_child');
    const layout = song.uadePatternLayout!;
    const cell = (row: number, ch: number) => song.patterns[Math.floor(row / 64)].channels[ch].rows[row % 64];

    // Voice 0 and 2 play 16-byte waves (instruments 6 and 7), voice 3 a 32-byte one (instrument 5).
    expect([5, 6, 7].map((i) => song.instruments[i - 1].sample!.loopEnd)).toEqual([32, 16, 16]);

    // Voice 0 track $1D79: 80 00 82 05 | 15 02 | 1C 04 | 1C 02 | 1D 02
    expect([...bytes.subarray(0x1d79, 0x1d85)]).toEqual([0x80, 0x00, 0x82, 0x05, 0x15, 0x02, 0x1c, 0x04, 0x1c, 0x02, 0x1d, 0x02]);
    const v0 = [[0, 0x15, 0x1d7d], [2, 0x1c, 0x1d7f], [6, 0x1c, 0x1d81], [8, 0x1d, 0x1d83]];
    for (const [row, byte, off] of v0) {
      // The instrument the replayer plays ($82 05 from row 0) shows on every note, not only where it changes.
      expect(cell(row, 0)).toMatchObject({ note: byte + 1 + WAVE_16, instrument: 0x05 + 1 });
      expect(layout.getCellFileOffset!(Math.floor(row / 64), row % 64, 0)).toBe(off);
    }
    // Rows inside a held step stay empty (duration byte 04 at $1D80 covers rows 2..5).
    for (const row of [1, 3, 4, 5, 7]) expect(cell(row, 0).note).toBe(0);

    // Voice 3 track $1E61: 82 04 | 15 02 | 15 04, voice-list transpose $0C: the cell is the heard note, byte + 1 - 12 + the wave
    // (UADE period 1016 = A-0 at row 0, heard as A-2, research custommade-notes-vs-sound-2026-12-17.md), and the byte stays the stored note.
    expect([...bytes.subarray(0x1e61, 0x1e67)]).toEqual([0x82, 0x04, 0x15, 0x02, 0x15, 0x04]);
    expect(cell(0, 3)).toMatchObject({ note: 0x15 + 1 - 12 + WAVE_32, instrument: 0x04 + 1 });
    expect(cell(0, 3).note).toBe(periodToGridNote(1016) + WAVE_32);
    expect(cell(2, 3)).toMatchObject({ note: 0x15 + 1 - 12 + WAVE_32 });
    expect(layout.playTranspose).toBeUndefined();
    expect(layout.storeNote!(0, 0, 3, cell(0, 3).note)).toEqual({ note: 0x15 });

    // Voice 2 track $1EC4: step bytes at $1ECA / $1ECE / $1ED0 land 32 rows apart.
    expect(cell(0, 2).note).toBe(bytes[0x1eca] + 1 + WAVE_16);
    expect(cell(32, 2).note).toBe(bytes[0x1ece] + 1 + WAVE_16);
    expect(cell(64, 2).note).toBe(bytes[0x1ed0] + 1 + WAVE_16);

    // Step commands as effects: voice 0 `80 00` -> arpeggio 00; voice 2 `80 0B 82 06 84 01 15 20 80 0A 11 20`.
    expect([...bytes.subarray(0x1ec4, 0x1ece)]).toEqual([0x80, 0x0b, 0x82, 0x06, 0x84, 0x01, 0x15, 0x20, 0x80, 0x0a]);
    expect(cell(0, 0)).toMatchObject({ effTyp: RK_FX.arpeggio, eff: 0x00 });
    expect(cell(0, 2)).toMatchObject({ effTyp: RK_FX.arpeggio, eff: 0x0b, effTyp2: RK_FX.adsrSpeed, eff2: 0x01, instrument: 0x06 + 1 });
    expect(cell(32, 2)).toMatchObject({ effTyp: RK_FX.arpeggio, eff: 0x0a, effTyp2: 0, instrument: 0x06 + 1 });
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
    expect(song2.patterns[0].channels[0].rows[2].instrument).toBe(0x09 + 1); // the running instrument follows the edited $82
    // Row 2 carries no `82`: an instrument there would need an inserted command, so it is refused (only the note byte is written).
    expect(layout.effectPatches!(0, 2, 0, { ...cell(2, 0), instrument: 0x09 + 1 }).patches).toEqual([[0x1d7f, 0x1c]]);
  });

  it('shows the instrument on every voice 0 note and both effect columns on every channel (owner report 2026-12-17)', async () => {
    const raw = readFileSync(FILE);
    const bytes = new Uint8Array(raw);
    const song = await parseCustomMadeFile(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer, 'cm.viking_child');
    const cell = (row: number, ch: number) => song.patterns[Math.floor(row / 64)].channels[ch].rows[row % 64];
    // Every note on every voice carries the instrument the player uses (each voice's first step stores an $82).
    for (const p of song.patterns) for (const c of p.channels) for (const r of c.rows) if (r.note) expect(r.instrument).toBeGreaterThan(0);
    // Voice 0 second pass of track $1D79 (row 128) repeats its own `82 05`; track $1F16 at row 256 starts `82 00`.
    expect(cell(128, 0)).toMatchObject({ instrument: 0x05 + 1, effTyp: RK_FX.arpeggio, eff: 0x00 });
    expect(bytes[0x1f16]).toBe(0x82);
    expect(cell(256, 0).instrument).toBe(bytes[0x1f17] + 1);
    // Voice 0 track $1FAD `82 07 84 02` (row 640) and its `81 13 04 1A` portamento speed (row 704).
    expect([...bytes.subarray(0x1fad, 0x1fb1)]).toEqual([0x82, 0x07, 0x84, 0x02]);
    expect(cell(640, 0)).toMatchObject({ instrument: 0x07 + 1, effTyp: RK_FX.adsrSpeed, eff: 0x02 });
    expect(cell(704, 0)).toMatchObject({ effTyp: 3, eff: 0x04 });
    // A step holds up to two commands: every channel shows two effect columns, so voice 2 row 0's `84 01` is visible.
    for (const p of song.patterns) for (const c of p.channels) expect(c.channelMeta?.effectCols).toBe(2);
    expect(cell(0, 2)).toMatchObject({ effTyp2: RK_FX.adsrSpeed, eff2: 0x01 });
  });

  it('voice 3 list entries $1D3C..$1D60 (track $1F89, transpose $0C/$0A/$0C/$0A) start patterns 10..13 with their own transpose', async () => {
    const raw = readFileSync(FILE);
    const bytes = new Uint8Array(raw);
    const song = await parseCustomMadeFile(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer, 'cm.viking_child');
    const layout = song.uadePatternLayout!;
    // every voice list pass is 896 rows = 14 patterns; each entry starts on a pattern boundary
    expect(song.patterns.length).toBe(14);
    const u16 = (o: number) => (bytes[o] << 8) | bytes[o + 1];
    [0x1d3c, 0x1d48, 0x1d54, 0x1d60].forEach((entry, i) => {
      expect([u16(entry), u16(entry + 2)]).toEqual([u16(0x1d3c), u16(0x1d3e)]); // same track pointer in all four
      expect(u16(entry + 10)).toBe(2);
      // the heard note: stored byte + 1 + (voice-list transpose - $18) + the 32-byte wave of instrument 5
      const byte = bytes[layout.getCellFileOffset!(10 + i, 0, 3)];
      expect(song.patterns[10 + i].channels[3].rows[0].note).toBe(byte + 1 + ((u16(entry + 6) << 16) >> 16) - 0x18 + WAVE_32);
    });
    expect([10, 11, 12, 13].map((p) => u16([0x1d3c, 0x1d48, 0x1d54, 0x1d60][p - 10] + 6))).toEqual([0x0c, 0x0a, 0x0c, 0x0a]);
    // one stored track at two transposes: the cells differ by the 2 semitones you hear, the stored byte is the same
    const n = [10, 11, 12, 13].map((p) => song.patterns[p].channels[3].rows[0].note);
    expect(n[0] - n[1]).toBe(2);
    expect(n[2]).toBe(n[0]);
    expect(n[3]).toBe(n[1]);
    expect(layout.storeNote!(10, 0, 3, n[0])).toEqual(layout.storeNote!(11, 0, 3, n[1]));
  });
});
