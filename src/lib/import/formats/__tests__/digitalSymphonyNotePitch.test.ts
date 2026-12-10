/**
 * Digital Symphony notes land in ProTracker's three octaves: rawNote 1 is period 856
 * (OpenMPT Load_dsym.cpp: rawNote + 47 + NOTE_MIN = its note 49 = period 856), which the
 * grid names note 13 = C-1 (periodNotes.ts). drwho_final4.dsym played three octaves high
 * when rawNote + 48 was stored.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { parseDigitalSymphonyFile } from '../DigitalSymphonyParser';
import { noteToPeriod } from '@/lib/amiga/periodNotes';

describe('Digital Symphony note pitch', () => {
  it('maps rawNote to the period OpenMPT plays', () => {
    const bytes = new Uint8Array(readFileSync(resolve(__dirname, '../../../../../public/data/songs/digital-symphony/drwho_final4.dsym')));
    const song = parseDigitalSymphonyFile(bytes, 'drwho_final4.dsym')!;
    const notes = song.patterns.flatMap((p) => p.channels.flatMap((c) => c.rows.map((r) => r.note))).filter((n) => n > 0);
    expect(notes.length).toBeGreaterThan(0);
    // Every note inside C-1..B-3, the range a Digital Symphony track can address in PT periods.
    expect(Math.min(...notes)).toBeGreaterThanOrEqual(13);
    expect(Math.max(...notes)).toBeLessThanOrEqual(48);
    expect(noteToPeriod(13)).toBe(856);
  });
});
