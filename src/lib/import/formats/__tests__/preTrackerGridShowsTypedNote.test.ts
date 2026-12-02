/**
 * Owner rule 2026-12-01 (docs/FORMAT_TYPED_NOTE_GRID.md): the grid shows the typed note. A PreTracker position adds a
 * per-channel transpose (importMetadata.prtTransposeMap) at play time; it is never folded into the cell. File note 61 is
 * note off (pretracker.c NOTE_OFF_PITCH): the grid shows XM note off (97) and it encodes back to 61.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { parsePreTrackerFile, PRT_NOTE_OFF } from '../PreTrackerParser';
import { encodePreTrackerCell } from '@/lib/export/PreTrackerExporter';

function ab(f: string): ArrayBuffer { const b = readFileSync(f); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer; }

const F = 'public/data/songs/pretracker/the little things.prt';

describe('PreTracker grid shows the typed note, not the transposed pitch', () => {
  it(`${F}: one track shows the same notes under every position transpose, and encodes back to its bytes`, async () => {
    const song = await parsePreTrackerFile(ab(F), F);
    const byTrack = new Map<number, string>();
    let transposed = 0;
    song.patterns.forEach((pat, p) => {
      const meta = pat.importMetadata as { prtTrackMap?: number[]; prtTransposeMap?: number[] } | undefined;
      pat.channels.forEach((chan, ch) => {
        const track = meta?.prtTrackMap?.[ch] ?? 0;
        if (!track) return;
        const notes = chan.rows.map((c) => c.note).join(',');
        if (meta?.prtTransposeMap?.[ch] && /[1-9]/.test(notes)) transposed++;
        const at = byTrack.get(track);
        if (at === undefined) byTrack.set(track, notes);
        else expect(notes, `position ${p} ch ${ch}`).toBe(at);
        for (const c of chan.rows) if (c.note > 0) expect(encodePreTrackerCell(c)[0] & 0x3F).toBe(c.note === 97 ? PRT_NOTE_OFF : c.note - 12);
      });
    });
    expect(transposed, 'fixture must carry a non-zero position transpose on a note').toBeGreaterThan(0);
  });
});

describe('PreTracker stored pitches 62/63', () => {
  it('62 and 63 are pitches in pretracker.c (only 0 and 0x3D are special) and encode back; XM 73 never becomes note off', () => {
    const cell = (note: number) => ({ note, instrument: 1, effTyp: 0, eff: 0 });
    expect(encodePreTrackerCell(cell(74))[0] & 0x3F).toBe(62);
    expect(encodePreTrackerCell(cell(75))[0] & 0x3F).toBe(63);
    expect(encodePreTrackerCell(cell(96))[0] & 0x3F).toBe(63);
    expect(encodePreTrackerCell(cell(73))[0] & 0x3F).toBe(60);
    expect(encodePreTrackerCell(cell(97))[0] & 0x3F).toBe(PRT_NOTE_OFF);
  });
});
