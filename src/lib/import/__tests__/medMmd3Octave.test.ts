/**
 * OctaMED MMD3 octave. UADE cannot play MMD3, so the oracle is OpenMPT's MED loader (third-party/openmpt-master/soundlib/
 * Load_med.cpp: `if(version > 2) transpose -= 24`): the same raw note byte sits 24 semitones below its MMD0-2 reading.
 * Our MMD2 reading is Paula-measured (medMmd0OctavePaula.test.ts, base 12), so MMD3 = MMD2 - 24 on every cell, before
 * the plain-sample octave fold. OpenMPT folds every version (Load_med.cpp NoteMap loop, offset NOTE_MIDDLEC + 36 with the
 * MIX flag = grid 61), after the MMD3 -24: the MMD2 reading of a high note folds to 49..60, the MMD3 one never reaches 61.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseMEDFile, medNotePitch } from '@/lib/import/formats/MEDParser';
import { medSoundedNote } from '@/lib/import/formats/medSoundedNote';

const file = join(process.cwd(), 'public/data/songs/octamed-mmd3/bounty hunter - outro (remixed).mmd3');
const bytes = (magic: string) => {
  const b = new Uint8Array(readFileSync(file));
  for (let i = 0; i < 4; i++) b[i] = magic.charCodeAt(i);
  return b;
};
const load = (magic: string) => parseMEDFile(bytes(magic).buffer as ArrayBuffer, 'x.' + magic.toLowerCase());
const notes = (s: ReturnType<typeof load>) => s.patterns.flatMap((p) => p.channels.flatMap((c) => c.rows.map((r) => r.note)));

describe('OctaMED MMD3 octave (OpenMPT oracle)', () => {
  it('bounty hunter: every MMD3 note is the MMD2 reading minus 24; MMD3 sounds in C-1..C-3', () => {
    const s3 = load('MMD3'), m3 = notes(s3), m2 = notes(load('MMD2'));
    expect(m3.length).toBe(m2.length);
    let n = 0;
    m3.forEach((v, i) => { if (v > 0 && v < 97) { expect(m2[i]).toBe(v + 24); n++; } });
    expect(n).toBeGreaterThan(2000);
    const pitch = medNotePitch(bytes('MMD3'));
    const sounded: number[] = [];
    for (const p of s3.patterns) for (const c of p.channels) {
      let inst = 0;
      for (const r of c.rows) {
        if (r.instrument) inst = r.instrument;
        if (r.note > 0 && r.note < 97) sounded.push(medSoundedNote(r.note, pitch(inst)));
      }
    }
    expect([Math.min(...sounded), Math.max(...sounded)]).toEqual([13, 48]);
  });
});
