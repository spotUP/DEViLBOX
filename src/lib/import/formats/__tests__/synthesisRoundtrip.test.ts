/**
 * Regression: Synthesis (.syn) write-back transposed every note by two octaves.
 *
 * The parser decodes a note byte with synNoteToXM (xm = noteIdx - 36), but the encoder
 * reversed it as `noteIdx = xmNote + 12` instead of `+ 36`, so every note cell was rewritten
 * 24 semitones (two octaves) too low — a corrupted file for any unedited note. The encoder now
 * uses the correct inverse (xmNote + 36).
 *
 * Known limitation (unexercised): decodeCell clamps decoded notes to XM 1-96, so note indices
 * outside 37-132 are not byte-exact. No fixture exercises them and the format has no public
 * source, so a verbatim carrier would be unverifiable.
 *
 * Fixture: public/data/songs/synthesis/space sound.syn (committed real module).
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { parseSynthesisFile } from '../SynthesisParser';
import { getCellFileOffset } from '@engine/uade/UADEPatternEncoder';
import { periodToGridNote } from '@/lib/amiga/periodNotes';

const FIXTURE = join(process.cwd(), 'public/data/songs/synthesis/space sound.syn');

describe('Synthesis pattern codec', () => {
  it('encodeCell is a byte-exact inverse of decodeCell over the whole pattern region', () => {
    const b = readFileSync(FIXTURE);
    const raw = new Uint8Array(b.buffer, b.byteOffset, b.byteLength);
    const song = parseSynthesisFile(raw, 'space sound.syn');
    expect(song, 'parser returned a song').toBeTruthy();
    const layout = song!.uadePatternLayout;
    expect(layout, 'layout present').toBeTruthy();
    if (!layout || !layout.decodeCell || !layout.encodeCell) {
      throw new Error('layout incomplete');
    }

    let checked = 0;
    let sawNote = false; // at least one real note cell — the previously-transposed case
    for (let p = 0; p < layout.numPatterns; p++) {
      for (let r = 0; r < layout.rowsPerPattern; r++) {
        for (let c = 0; c < layout.numChannels; c++) {
          const off = getCellFileOffset(layout, p, r, c);
          // 0 is the layouts' "no cell here" (350df1492 gave Synthesis a real
          // getCellFileOffset; a row past a voice's track returns 0, the file header).
          if (off < layout.patternDataFileOffset || off + layout.bytesPerCell > raw.length) continue;
          const orig = raw.subarray(off, off + layout.bytesPerCell);
          if ((orig[0] ?? 0) > 0) sawNote = true;
          const re = layout.encodeCell(layout.decodeCell(orig));
          expect([...re], `cell p${p} r${r} c${c} @${off}`).toEqual([...orig]);
          checked++;
        }
      }
    }
    expect(checked).toBeGreaterThan(0);
    expect(sawNote, 'fixture has at least one note cell').toBe(true);
  });
});

describe('Synthesis blank template: instrument 0 is audible on a key', () => {
  it('has volume 64 and a 32-byte sine cycle (volume 0 kept a key silent)', () => {
    const t = new Uint8Array(readFileSync('public/templates/synthesis.syn'));
    // Instrument record at 0xCC: waveform, synthesis flag, waveform length word, repeat word, volume.
    expect(t[0xcc + 1]).toBe(1);
    expect((t[0xcc + 2] << 8) | t[0xcc + 3]).toBe(32);
    expect(t[0xcc + 6]).toBe(64);
    // Waveform 0 at 0x204: one 32-byte cycle with a positive and a negative peak.
    const wave = Int8Array.from(t.subarray(0x204, 0x204 + 32), (b) => (b << 24) >> 24);
    expect(Math.max(...wave)).toBeGreaterThan(100);
    expect(Math.min(...wave)).toBeLessThan(-100);
  });
});

// The player's table (third-party/nuade/players/synthesis/synthesis.c) is full for indexes 1..108: 25 = 3424 ... 49 = 856.
describe('Synthesis notes below C-0 keep their pitch', () => {
  const layout = parseSynthesisFile(new Uint8Array(readFileSync('public/data/songs/synthesis/space_sound.syn')), 'space_sound.syn')!.uadePatternLayout!;
  const line = (idx: number) => new Uint8Array([idx, 1, 0x20, 0]);

  it('names index 25..36 c_1..b_1 and stores them back', () => {
    for (let idx = 25; idx <= 36; idx++) {
      const cell = layout.decodeCell!(line(idx));
      expect(cell.note, `index ${idx}`).toBe(periodToGridNote(3424 / 2 ** ((idx - 25) / 12)));
      expect(layout.encodeCell(cell, line(idx))[0]).toBe(idx);
    }
  });

  it('does not show a deeper note as C-0, and another edit of its cell keeps the stored byte', () => {
    const cell = layout.decodeCell!(line(24));
    expect(cell.note).toBe(0);
    expect(layout.encodeCell({ ...cell, instrument: 2 }, line(24))[0]).toBe(24);
    expect(layout.encodeCell({ ...cell, note: 13 }, line(24))[0]).toBe(49);
    expect(layout.encodeCell({ ...cell, note: 0 }, line(49))[0]).toBe(0); // deleting a shown note still works
  });
});
