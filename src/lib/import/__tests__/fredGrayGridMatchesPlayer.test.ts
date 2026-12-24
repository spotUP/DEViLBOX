/**
 * Regression: the Fred Gray grid showed the raw note-table byte (eco.gray voice 2 read "A-0" for byte 9) while the
 * replayer plays that byte plus the track routine's note offset (36 / 24 / 12 on voices 1-3), through its 48-step
 * period table. Owner 2026-12-10: "audio is fine but notes in the patterns are bogus".
 *
 * The grid shows the pitch of the Paula period the replayer sets for each byte (nw_fg_walk reports it), 36 semitones
 * higher for the 16-byte waves: Paula loops them as one cycle, so that is the note heard.
 * Expected sequences: UADE playing eco.gray subsong 1, lowest note Paula holds in the 3 frames after each note tick
 * (voice 1 plays a 3-note chord arpeggio, voice 3 an octave arpeggio upward, so the lowest is the note). Voice 1's
 * second note sits on an arpeggio phase that never reaches its base in those frames; voice 3's drum-sample frames
 * (period of the kick sample) are not notes. Neither is listed differently from the grid here.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseFredGrayFile } from '@/lib/import/formats/FredGrayParser';
import { noteToPeriod } from '@/lib/amiga/periodNotes';
import { isPitchedNote, noteValueToPitch } from '@/lib/tracker/noteValue';

const raw = readFileSync('public/data/songs/fred-gray/eco.gray');
const load = async (waveNames = true) =>
  (await parseFredGrayFile(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer, 'eco.gray', waveNames))!;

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
    expect(noteToPeriod(50 - 36)).toBe(808); // voice 2 first note: UADE period 812 (the driver's table)
    expect(voiceNotes(song, 0, 9)).toEqual([55, 55, 55, 48, 48, 48, 48, 50, 55]);
    expect(voiceNotes(song, 1, 24)).toEqual([
      50, 51, 55, 50, 51, 57, 50, 51, 58, 50, 51, 57, 50, 51, 55, 50, 50, 51, 55, 50, 51, 57, 50, 51,
    ]);
    // Voice 3 mixes a wave with a sample, so its period names are compared; the next test adds the wave's octaves.
    expect(voiceNotes(await load(false), 2, 24)).toEqual([
      -6, -6, -6, -6, -6, -6, -6, -6, -6, -6, -6, -6, -6, -6, -6, -6, -8, -8, -8, -8, -8, -8, -8, -8,
    ]);
  });

  it.each(['eco', 'stargoose', 'victoryroad', 'blacklamp'])('%s.gray: every note is the pitch heard, a 16-byte wave 36 above its period, a sample at its period', async (name) => {
    const file = readFileSync(`public/data/songs/fred-gray/${name}.gray`);
    const bytes = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer;
    const [song, byPeriod] = [(await parseFredGrayFile(bytes, `${name}.gray`))!, (await parseFredGrayFile(bytes, `${name}.gray`, false))!];
    let waves = 0;
    const wrong: string[] = [];
    song.patterns.forEach((p, pi) => p.channels.forEach((ch, ci) => ch.rows.forEach((cell, r) => {
      const old = byPeriod.patterns[pi].channels[ci].rows[r].note;
      if (!isPitchedNote(cell.note) || !isPitchedNote(old)) return;
      const inst = song.instruments.find((i) => i.id === cell.instrument);
      const wave = inst?.sample?.loopEnd === 16;
      if (wave) waves++;
      // A period under the grid's lowest note (pitch -11) had no name: the old grid showed its stored byte.
      if (wave && noteValueToPitch(cell.note)! - 36 < -11) return;
      if (noteValueToPitch(cell.note)! - noteValueToPitch(old)! !== (wave ? 36 : 0)) wrong.push(`${pi}:${ci}:${r} ins ${cell.instrument} ${old} -> ${cell.note}`);
    })));
    expect(waves).toBeGreaterThan(50);
    expect(wrong.slice(0, 10), `${wrong.length} notes`).toEqual([]);
    for (const i of song.instruments) expect(i.metadata?.modPlayback?.relativeNote ?? 0, `instrument ${i.id}`).toBe(i.sample?.loopEnd === 16 ? -36 : 0);
  });
});
