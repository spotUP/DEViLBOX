/**
 * Regression: the Fred Gray grid showed the raw note-table byte (eco.gray voice 2 read "A-0" for byte 9) while the
 * replayer plays that byte plus the track routine's note offset (36 / 24 / 12 on voices 1-3), through its 48-step
 * period table. Owner 2026-12-10: "audio is fine but notes in the patterns are bogus".
 *
 * The grid now shows periodToGridNote of the Paula period the replayer sets for each byte (nw_fg_walk reports it).
 * Expected sequences: UADE playing eco.gray subsong 1, lowest note Paula holds in the 3 frames after each note tick
 * (voice 1 plays a 3-note chord arpeggio, voice 3 an octave arpeggio upward, so the lowest is the note). Voice 1's
 * second note sits on an arpeggio phase that never reaches its base in those frames; voice 3's drum-sample frames
 * (period of the kick sample) are not notes. Neither is listed differently from the grid here.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseFredGrayFile } from '@/lib/import/formats/FredGrayParser';
import { noteToPeriod } from '@/lib/amiga/periodNotes';

const raw = readFileSync('public/data/songs/fred-gray/eco.gray');
const load = async () =>
  (await parseFredGrayFile(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer, 'eco.gray'))!;

function voiceNotes(song: Awaited<ReturnType<typeof load>>, ch: number, count: number): number[] {
  const out: number[] = [];
  for (const p of song.songPositions) {
    for (const cell of song.patterns[p].channels[ch].rows) {
      if (out.length === count) return out;
      if (cell.note !== 0) out.push(cell.note);
    }
  }
  return out;
}

describe('Fred Gray grid shows the notes the replayer plays', () => {
  it('eco.gray: each voice opens with the notes UADE plays', async () => {
    const song = await load();
    expect(noteToPeriod(14)).toBe(808); // voice 2 first note: UADE period 812 (the driver's table)
    expect(voiceNotes(song, 0, 9)).toEqual([19, 19, 19, 12, 12, 12, 12, 14, 19]);
    expect(voiceNotes(song, 1, 24)).toEqual([
      14, 15, 19, 14, 15, 21, 14, 15, 22, 14, 15, 21, 14, 15, 19, 14, 14, 15, 19, 14, 15, 21, 14, 15,
    ]);
    expect(voiceNotes(song, 2, 24)).toEqual([
      -6, -6, -6, -6, -6, -6, -6, -6, -6, -6, -6, -6, -6, -6, -6, -6, -8, -8, -8, -8, -8, -8, -8, -8,
    ]);
  });
});
