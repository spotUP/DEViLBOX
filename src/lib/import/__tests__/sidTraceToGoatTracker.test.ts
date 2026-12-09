import { describe, it, expect, beforeAll } from 'vitest';
import { readFileSync } from 'node:fs';
import type { SidTrace, VoiceFrame } from '../formats/SIDParser';
import { parseGoatTrackerSng, type GTSongData } from '../formats/GoatTrackerSid';
import { loadGTUltraNode } from '../formats/sidTraceScore';
import { sidToSngWith, traceToSngWith, traceDecodeNotesWith, type SidToSng } from '../formats/sidToSng';
import type { GTUltraModule } from '@/engine/gtultra/gtUltraModule';

const CLOCK = 985248;
/** SID freq value for a MIDI note at the PAL clock. */
const freqOf = (midi: number) => Math.round(440 * 2 ** ((midi - 69) / 12) * 16777216 / CLOCK);

function frame(over: Partial<VoiceFrame>): VoiceFrame {
  return { freq: 0, pulse: 0, control: 0, ad: 0, sr: 0, cutoff: 0, resRoute: 0, modeVol: 0x0f, ...over };
}

/** Voice 0: 12 notes of 6 frames (gate 5 frames), each a major-triad arpeggio with a pulse sweep. Voices 1 and 2 silent. */
function syntheticTrace(): SidTrace {
  const v0: VoiceFrame[] = [];
  for (let n = 0; n < 12; n++) {
    const base = 48 + (n % 3);
    for (let i = 0; i < 6; i++) {
      const off = [0, 4, 7][i % 3];
      v0.push(frame({ freq: freqOf(base + off), pulse: 0x800 + i * 16, control: i < 5 ? 0x41 : 0x40, ad: 0x09, sr: 0xa0 }));
    }
  }
  const silent = v0.map(() => frame({}));
  return {
    voices: [v0, silent, silent], chipRegs: v0.map(() => new Uint8Array(32)),
    frameRate: 50, chips: 1, chipBases: [0xd400], chipModels: ['6581'], clock: CLOCK, frames: v0.length,
  };
}

/** The C converter in gtultra-wasm (sid_to_sng / trace_to_sng); song = the .sng parsed back. */
let M: GTUltraModule;
beforeAll(async () => { M = await loadGTUltraNode(); }, 60_000);
type Converted = SidToSng & { song: GTSongData };
function withSong(r: SidToSng | null): Converted {
  expect(r).not.toBeNull();
  const song = parseGoatTrackerSng(r!.sng);
  expect(song).not.toBeNull();
  return { ...r!, song: song! };
}
const fromTrace = (t: SidTrace) => withSong(traceToSngWith(M, t));
const fromFile = (path: string) => withSong(sidToSngWith(M, readFileSync(path)));
/** writeGoatTrackerSng tail: 6 setting bytes, adparam le32, multiplier le32, 3 le32, 0. */
const adparamOf = (sng: Uint8Array) => new DataView(sng.buffer, sng.byteOffset, sng.byteLength).getUint32(sng.length - 13, true);

describe('trace_to_sng / sid_to_sng (gtultra-wasm)', () => {
  it('turns an arpeggio with a pulse sweep into wave and pulse table rows', () => {
    const r = fromTrace(syntheticTrace());
    expect(r.framesPerRow).toBe(6);
    expect(r.noteCount).toBe(12);
    const wave = r.song.tables[0];
    // GT skips the tables on the note-init frame: row 0 is the frame after the gate rise
    // (+4 semitones), then +7, 0, +4, +7 with the gate fall on the last frame.
    expect(wave.left.slice(0, 6)).toEqual([0x41, 0x41, 0x41, 0x41, 0x40, 0xff]);
    expect(wave.right.slice(0, 5)).toEqual([4, 7, 0, 4, 7]);
    const pulse = r.song.tables[1];
    expect(pulse.left[0]).toBe(0x88);
    expect(pulse.right[0]).toBe(0x10);
    expect(pulse.left[1]).toBe(4);
    expect(pulse.right[1]).toBe(16);
    const ins = r.song.instruments[1];
    expect(ins.ad).toBe(0x09);
    expect(ins.sr).toBe(0xa0);
    expect(ins.ptr[0]).toBeGreaterThan(0);
    expect(r.song.patterns[0][0][2]).toBe(0x0f);
    expect(r.song.patterns[0][0][3]).toBe(6);
  });

  it('converts a real compiled SID trace', () => {
    const r = fromFile('public/data/songs/sid/eco-fog-goattracker2.sid');
    expect(r.noteCount).toBeGreaterThan(8);
    expect(r.song.orderlists[0]).toHaveLength(3);
  });

  it('models the GoatTracker 2 hard restart and finds the filter owner of a real GT2 tune', () => {
    const r = fromFile('public/data/songs/sid/eco-fog-goattracker2.sid');
    // The trace gates off with AD 0f SR 00 before each note: GT2's default hard restart.
    expect(adparamOf(r.sng)).toBe(0x0f00);
    const used = r.song.instruments.slice(1).filter((i) => i.ptr[0] > 0);
    expect(used.some((i) => (i.gatetimer & 0xc0) === 0 && (i.gatetimer & 0x3f) > 0)).toBe(true);
    // Routing starts a frame after the owner's gate rise: the filter program is kept.
    expect(r.song.instruments.some((i) => i.ptr[2] > 0)).toBe(true);
  });

  it('picks a pattern length that fits every row of a tune whose repeats do not align to 32 rows', () => {
    // At 32 rows this tune needs more than the 208 unique patterns GT allows.
    const r = fromFile('public/data/songs/sid/jch-tyne-cheesecutter2.sid');
    expect(r.song.patterns.length).toBeLessThanOrEqual(208);
    const patRows = r.song.patterns[0].length;
    for (const order of r.song.orderlists[0]) {
      // Orderlist entries up to the loop marker (0xff) cover the whole song.
      const entries = order.filter((_, k) => k < order.length - 2);
      expect(entries.length * patRows).toBeGreaterThanOrEqual(r.rows);
    }
  });
});

describe('segmentNotes restrike', () => {
  it('starts a note at each held pitch under one held gate', () => {
    const midis = [48, 55, 52, 60];
    const frames: VoiceFrame[] = [];
    for (const m of midis) for (let i = 0; i < 400; i++) frames.push(frame({ freq: freqOf(m), control: 0x41, ad: 0x08, sr: 0xf0 }));
    for (let i = 0; i < 4000; i++) frames.push(frame({ freq: freqOf(60), control: 0x41, ad: 0x08, sr: 0xf0 }));
    const silent = frames.map(() => frame({}));
    const trace: SidTrace = {
      voices: [frames, silent, silent], chipRegs: [], frameRate: 50, chips: 1, chipBases: [0xd400], chipModels: ['6581'], clock: CLOCK, frames: frames.length,
    };
    const notes = traceDecodeNotesWith(M, trace)!.notes;
    expect(notes.map((n) => n.start)).toEqual([0, 400, 800, 1200]);
    expect(notes.slice(1).every((n) => n.restrike)).toBe(true);
  });
});

describe('sidToGoatTrackerSng (import wiring)', () => {
  it('turns a real SID into .sng bytes that parse back, named like the TS converter', () => {
    const r = withSong(sidToSngWith(M, readFileSync('public/data/songs/sid/eco-fog-goattracker2.sid'), 'Fog'));
    expect(r.noteCount).toBeGreaterThan(0);
    expect(r.song.name).toBe('Fog');
    expect(withSong(sidToSngWith(M, readFileSync('public/data/songs/sid/eco-fog-goattracker2.sid'))).song.name).toBe('Imported SID');
  });
});
