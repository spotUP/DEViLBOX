/**
 * Owner test 2026-12-06 (cytax-docdiskintro instrument 5): the FC editor showed an empty arpeggio table while
 * the instrument's frequency macro held E2 0A | 00 03 07 00 03 07 03 07 00 | E0 03. The editor tables must be
 * read from the imported macro bytes, and an edit must patch those bytes (the ones the replayer plays).
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseFCFile } from '@/lib/import/formats/FCParser';
import { decodeFCFreqMacro, fcEntryFreqMacro } from '@/engine/uade/chipRamEncoders';
import { fcEditTables, makeArpeggioCellChange, makeSynthMacroCellChange } from '../fcAdapter';
import type { FCConfig } from '@/types/instrument';

const CYTAX_5 = [0xE2, 0x0A, 0, 3, 7, 0, 3, 7, 3, 7, 0, 0xE0, 0x03, ...new Array(51).fill(0)];

describe('FC editor arpeggio and synth tables come from the frequency macro', () => {
  it('decodes the cytax instrument 5 macro into its arpeggio and wave step', () => {
    expect(decodeFCFreqMacro(CYTAX_5)).toEqual({
      synthTable: [{ waveNum: 0, transposition: 0, effect: 1 }],
      arpTable: [0, 3, 7, 0, 3, 7, 3, 7, 0],
    });
  });

  it('an arp edit patches the macro byte and nothing else', () => {
    const cfg = { synthTable: [], arpTable: [], freqMacroIndex: 5, freqMacros: { 5: CYTAX_5 } } as unknown as FCConfig;
    let update: Partial<FCConfig> = {};
    makeArpeggioCellChange(cfg, (u) => { update = u; })(0, 2, 'semitone', 12);
    const after = fcEntryFreqMacro({ ...cfg, ...update });
    const expected = [...CYTAX_5];
    expected[4] = 12; // arp row 2 = the third transpose byte (after E2 0A 00 03)
    expect(after).toEqual(expected);
    expect(update.arpTable).toEqual([0, 3, 12, 0, 3, 7, 3, 7, 0]);
  });

  it('a synth wave edit rewrites the wave opcode in place, keeping the loop', () => {
    const cfg = { synthTable: [], arpTable: [], freqMacroIndex: 5, freqMacros: { 5: CYTAX_5 } } as unknown as FCConfig;
    let update: Partial<FCConfig> = {};
    makeSynthMacroCellChange(cfg, (u) => { update = u; })(0, 0, 'waveNum', 3);
    const after = fcEntryFreqMacro({ ...cfg, ...update });
    expect(after.slice(0, 13)).toEqual([0xE2, 13, 0, 3, 7, 0, 3, 7, 3, 7, 0, 0xE0, 0x03]);
  });

  for (const f of ['public/data/songs/future-composer-1.3/adept.smod', 'public/data/songs/future-composer-1.4/anthrox.fc']) {
    it(`${f}: every imported instrument's editor tables match its entry freq macro`, () => {
      const b = readFileSync(f);
      const song = parseFCFile(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer, f);
      let withArp = 0;
      for (const inst of song.instruments) {
        const fc = inst.fc;
        if (!fc?.freqMacros) continue;
        const bytes = fc.freqMacros[fc.freqMacroIndex ?? 0];
        const decoded = decodeFCFreqMacro(bytes);
        expect(fcEditTables(fc)).toEqual(decoded);
        expect(fc.arpTable).toEqual(decoded.arpTable);
        if (decoded.arpTable.some((v) => v !== 0)) withArp++;
      }
      expect(withArp, 'instruments whose macro holds a non-zero arpeggio').toBeGreaterThan(0);
    });
  }
});
