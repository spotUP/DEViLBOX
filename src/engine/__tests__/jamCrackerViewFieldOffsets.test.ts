/**
 * JamCrackerView writes a cell edit with setPatternCell(field = byte offset in the note).
 * The column -> offset map must match the replayer's nt_* note layout (volume edits once hit the phase byte).
 */
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { describe, expect, it } from 'vitest';
import { JC_NOTE_FIELD } from '@/engine/jamcracker/JamCrackerEngine';

describe('JamCracker view column offsets', () => {
  it('match the nt_* note layout of JamCrackerProReplay.c', () => {
    const src = readFileSync(resolve(__dirname, '../../../jamcracker-wasm/src/JamCrackerProReplay.c'), 'utf8');
    const def = (name: string) => Number(new RegExp(`#define nt_${name} (\\d+)`).exec(src)![1]);
    expect(JC_NOTE_FIELD).toEqual({
      period: def('period'), instrument: def('instr'), speed: def('speed'), arpeggio: def('arpeggio'),
      vibrato: def('vibrato'), phase: def('phase'), volume: def('volume'), porta: def('porta'),
    });
  });
});
