import { describe, it, expect } from 'vitest';
import { parseSunTronicFile, readFixture } from './sunTestUtil';
import { applySunNoteEdit } from '../sunReproject';
import { decodeSunGroup, encodeSunGroup } from '../sunGroupCodec';
import { parseSunTronicV13Score, SUN_PERIODS } from '../SunTronicV13';
import { periodToGridNote } from '@/lib/amiga/periodNotes';
import type { SunTronicNativeData } from '../sunNativeData';

describe('SunTronic edited block re-encodes (writeback)', () => {
  it('an edited note produces different bytes that decode back to the new note', () => {
    const song = parseSunTronicFile(readFixture('ready'), 'ready');
    const L = song.uadeVariableLayout!;
    const nd = song.sunTronicNative!;
    // find a pool block with a note cell
    let fp = -1, row = -1;
    for (let b = 0; b < nd.blocks.length && fp < 0; b++)
      for (let r = 0; r < nd.blocks[b].length; r++)
        if (nd.blocks[b][r].note > 0) { fp = b; row = r; break; }
    expect(fp).toBeGreaterThanOrEqual(0);

    // capture originalNote (raw, transpose=0) BEFORE applySunNoteEdit mutates the pool cell
    const originalRawNote = nd.blocks[fp][row].note;

    // The pool stores notes decoded at transpose=0 (pool table index = ~byte). The
    // replayer plays PERIODS[~byte - transpose], so the grid shows table index
    // (poolIdx - transpose) and applySunNoteEdit stores (typedIdx + transpose).
    // Expected values come straight from the PERIODS table, not from the codec.
    const idxOf = (note: number) => SUN_PERIODS.findIndex((p) => periodToGridNote(p) === note);
    const noteAt = (idx: number) => periodToGridNote(SUN_PERIODS[idx]);
    const transpose0 = nd.positions[0].transpose[0];
    const displayIdx = idxOf(originalRawNote) - transpose0;      // what the grid shows
    const editedIdx = displayIdx - 2;                            // 2 table steps = 2 semitones up
    expect(editedIdx + transpose0).toBeGreaterThanOrEqual(1);
    expect(editedIdx + transpose0).toBeLessThanOrEqual(68);
    const editedDisplayNote = noteAt(editedIdx);
    const expectedPoolNote = noteAt(editedIdx + transpose0);

    const before = Array.from(L.encoder.encodePattern(nd.blocks[fp], 0));
    applySunNoteEdit(nd, fp, row, 0, editedDisplayNote, 0); // voice=0, position=0
    // keep layout.blockRows aliased to nd.blocks (Task 10 wiring), or edit L.blockRows[fp][row] directly:
    L.blockRows![fp][row] = nd.blocks[fp][row];
    const after = Array.from(L.encoder.encodePattern(L.blockRows![fp], 0));
    expect(after).not.toEqual(before);            // edit reached the bytes

    // Decisive regression: decode `after` back and verify the edited note is present.
    // Pool is always decoded at transpose=0, so decodedNote should equal expectedPoolNote.
    // This fails if the encoder emitted zero bytes (old const sunTronicV13Encoder path)
    // or if encodeSunGroup wrote the wrong pitch.
    const rawBuf = new Uint8Array(readFixture('ready'));
    const score = parseSunTronicV13Score(rawBuf);
    const widths = { arpShift: score.arpShift, volSlideRateFromStream: score.volSlideRateFromStream };
    const numSampled = score.sampledInstruments.length;
    const afterU8 = new Uint8Array(after);

    // Walk decodeSunGroup across `after` to reach the `row`-th group.
    let pos = 0;
    let curInstr = 0;
    let decodedNote = -1;
    for (let r = 0; r <= row; r++) {
      const result = decodeSunGroup(afterU8, pos, 0, curInstr, numSampled, widths, afterU8.length);
      if (r === row) decodedNote = result.cell.note;
      curInstr = result.curInstr;
      pos = result.nextPos;
    }

    expect(decodedNote).toBe(expectedPoolNote);
  });
  it('rest edit under nonzero transpose stores pool note 0 (not negative)', () => {
    // Regression: old code stored editedNote - transpose = 0 - 5 = -5 (negative),
    // which encodeSunGroup silently drops. New code maps editedNote<=0 -> rawNote=0.
    const nd: SunTronicNativeData = {
      blocks: [[{ note: 40, instrument: 1, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 }]],
      positions: [{ blockIndex: [0, 0, 0, 0], transpose: [5, 5, 5, 5] }],
      widths: { arpShift: 4, volSlideRateFromStream: false },
      numSampled: 0,
    };
    applySunNoteEdit(nd, 0, 0, 0, 0, 0); // rest edit (editedNote=0) under transpose 5
    expect(nd.blocks[0][0].note).toBe(0); // must be 0 (rest), not -5
  });

  it('a typed note whose pool index leaves the nameable table clamps to its edge (never blank)', () => {
    // Pool index = typed index + transpose. Past index 68 (period 3424, the lowest note the
    // grid names) the edit clamps to 68; below index 0 it clamps to 0. Never a rest.
    const mk = (t: number): SunTronicNativeData => ({
      blocks: [[{ note: 40, instrument: 1, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 }]],
      positions: [{ blockIndex: [0, 0, 0, 0], transpose: [t, t, t, t] }],
      widths: { arpShift: 4, volSlideRateFromStream: false },
      numSampled: 0,
    });
    const low = mk(5);
    applySunNoteEdit(low, 0, 0, 0, periodToGridNote(SUN_PERIODS[66]), 0); // 66 + 5 = 71
    expect(low.blocks[0][0].note).toBe(periodToGridNote(SUN_PERIODS[68]));
    const high = mk(-5);
    applySunNoteEdit(high, 0, 0, 0, periodToGridNote(SUN_PERIODS[2]), 0); // 2 - 5 = -3
    expect(high.blocks[0][0].note).toBe(periodToGridNote(SUN_PERIODS[0]));
  });

  it('a typed note the period table lacks goes to the nearest table note, never to a rest', () => {
    const mk = (): SunTronicNativeData => ({
      blocks: [[{ note: 40, instrument: 1, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 }]],
      positions: [{ blockIndex: [0, 0, 0, 0], transpose: [0, 0, 0, 0] }],
      widths: { arpShift: 4, volSlideRateFromStream: false },
      numSampled: 0,
    });
    const typed = (note: number) => { const nd = mk(); applySunNoteEdit(nd, 0, 0, 0, note, 0); return nd.blocks[0][0].note; };
    expect(typed(57)).toBe(periodToGridNote(SUN_PERIODS[1]));  // no entry between indices 0 (58) and 1 (56)
    expect(typed(96)).toBe(periodToGridNote(SUN_PERIODS[0]));
    expect(typed(-12)).toBe(periodToGridNote(SUN_PERIODS[68]));
    expect(typed(97)).toBe(0);                                 // note-off is no pitch
  });

  it('a note typed on a glide row (0x94) keeps its own note byte', () => {
    const widths = { arpShift: 4, volSlideRateFromStream: false } as const;
    const glide = decodeSunGroup(Uint8Array.from([0x94, 0xdc, 0x00]), 0, 0, 1, 2, widths, 3).cell;
    expect(glide.note).toBe(0);
    const bytes = encodeSunGroup({ ...glide, note: 25, instrument: 1, sunRaw: undefined }, 0, 1, 2, widths);
    const back = decodeSunGroup(Uint8Array.from(bytes), 0, 0, 1, 2, widths, bytes.length).cell;
    expect([back.note, back.effTyp, back.eff]).toEqual([25, glide.effTyp, glide.eff]);
  });

  it('unedited blocks still encode byte-exact (verbatim path intact)', () => {
    const song = parseSunTronicFile(readFixture('ready'), 'ready');
    const L = song.uadeVariableLayout!;
    for (let fp = 0; fp < L.numFilePatterns; fp++)
      expect(Array.from(L.encoder.encodePattern(L.blockRows![fp], 0)))
        .toEqual(Array.from(L.blockRawBytes![fp]));
  });
});
