/**
 * Delta Music 2 and Sound Control 3.x grids name each note byte by the period the replayer plays for it, and
 * Delta Music 2 synth instruments, which loop a short wave, by the pitch heard (DM2-NOTE-NAMES)
 * (KEYBOARD-OCTAVE-NO-ORACLE, 2026-12-23). Delta Music 2 showed the raw table index, two octaves high; Sound Control 3.x
 * a guess of ten notes to the octave, up to three octaves high, that showed slots 10 and 11 as no note at all.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import type { TrackerSong } from '@/engine/TrackerReplayer';
import type { TrackerCell } from '@/types/tracker';
import { openUade, PaulaNoteOns, PaulaSession } from '@/engine/__tests__/gridOracle';
import { dm2ByteToNote, dm2WaveShift, encodeDeltaMusic2Cell, noteToDm2Byte } from '@/engine/uade/encoders/DeltaMusic2Encoder';
import { encodeSoundControl3xCell, sc3xNoteToXm, xmToSc3xNote } from '@/engine/uade/encoders/SoundControlEncoder';
import { dm2NoteForKey } from '@/engine/deltamusic2/dm2KeyNote';
import { periodToGridNote } from '@/lib/amiga/periodNotes';
import { exportDeltaMusic2 } from '@/lib/export/DeltaMusic2Exporter';
import { exportSoundControl } from '@/lib/export/SoundControlExporter';
import { freqToMidi } from '@/engine/mame/MAMEPitchUtils';
import { AMIGA_PAL_FREQUENCY } from '@/engine/replayer/PeriodTables';
import { NOTE_LOWEST, noteValueName, noteValueToMidi } from '@/lib/tracker/noteValue';
import { parseDeltaMusic2File } from '../DeltaMusic2Parser';
import { parseSoundControlFile } from '../SoundControlParser';

const DM2 = ['anthrox_intro.dm2', 'asperity megademo 3.dm2'].map((f) => `public/data/songs/delta-music-2/${f}`);
const SC = ['north sea inferno ongame1.sc', 'north_sea_inferno.sc'].map((f) => `public/data/songs/soundcontrol/${f}`);
const read = (f: string) => new Uint8Array(readFileSync(f));
const cellOf = (note: number): TrackerCell => ({ note, instrument: 1, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 });

/** Every distinct module note byte a grid cell stands for, with the note the cell shows. */
function shownNotes(song: TrackerSong, bytes: Uint8Array): Map<number, number> {
  const out = new Map<number, number>();
  song.patterns.forEach((p, pi) => p.channels.forEach((ch, c) => ch.rows.forEach((cell, r) => {
    const at = song.uadePatternLayout!.getCellFileOffset!(pi, r, c);
    if (at < 0 || bytes[at] === 0) return;
    if (out.has(bytes[at])) expect(cell.note).toBe(out.get(bytes[at]));
    out.set(bytes[at], cell.note);
  })));
  return out;
}

describe('Delta Music 2', () => {
  const periodOf = (bytes: Uint8Array, index: number) => (bytes[0xae2 + index * 2] << 8) | bytes[0xae3 + index * 2];

  it.each(DM2)('%s: a sample note is named after its period, a wave note after the pitch heard, and its key plays it', async (f) => {
    const bytes = read(f);
    expect(periodOf(bytes, 49)).toBe(428);
    const song = parseDeltaMusic2File(bytes, f)!;
    let waves = 0, samples = 0;
    song.patterns.forEach((p, pi) => p.channels.forEach((ch, c) => ch.rows.forEach((cell, r) => {
      const at = song.uadePatternLayout!.getCellFileOffset!(pi, r, c);
      if (at < 0 || bytes[at] === 0) return;
      const inst = song.instruments[bytes[at + 1]], head = inst.uadeChipRam!.instrBase;
      const period = periodOf(bytes, bytes[at]), loop = ((bytes[head] << 8) | bytes[head + 1]) * 2;
      const where = `position ${pi} channel ${c} row ${r}, instrument ${cell.instrument}`;
      if (bytes[head + 38] === 0xff || loop < 8) {
        samples++;
        expect(cell.note, where).toBe(periodToGridNote(period));
      } else {
        waves++;
        expect(noteValueToMidi(cell.note), where).toBe(Math.round(freqToMidi(AMIGA_PAL_FREQUENCY / (period * loop))));
      }
      expect(dm2NoteForKey(noteValueToMidi(cell.note)!, dm2WaveShift(inst.deltaMusic2)), where).toBe(bytes[at]);
    })));
    expect(waves).toBeGreaterThan(50);
    expect(samples).toBeGreaterThan(0);
    expect(new Uint8Array(await (await exportDeltaMusic2(song)).data.arrayBuffer())).toEqual(bytes);
    expect([dm2ByteToNote(49), dm2ByteToNote(25), dm2ByteToNote(0)]).toEqual([25, 1, 0]);
  });

  it('anthrox_intro.dm2 shows no note in the octave below C-0 ("c+1")', () => {
    const names = parseDeltaMusic2File(read(DM2[0]), 'x.dm2')!.patterns.map((p) => p.channels.map((ch) => ch.rows.filter((c) => c.note !== 0).map((c) => noteValueName(c.note))));
    const bass = new Set(names.flatMap((p) => p[0]));
    console.log('[dm2] names per channel', [0, 1, 2, 3].map((c) => [...new Set(names.flatMap((p) => p[c]))].join(' ')));
    expect(bass).toEqual(new Set(['A-1', 'A#1', 'C-2', 'D-2', 'C-3']));
    expect(names.flat(2).filter((n) => /^[a-z]/.test(n ?? ''))).toEqual([]);
  });

  it('every byte survives an edit beside it, every grid note comes back, a note past the table is refused', () => {
    for (let b = 0; b <= 84; b++) expect(encodeDeltaMusic2Cell(cellOf(dm2ByteToNote(b)), Uint8Array.of(b, 0, 0, 0))[0]).toBe(b);
    for (let b = 13; b <= 84; b++) expect(noteToDm2Byte(dm2ByteToNote(b))).toBe(b);
    const layout = parseDeltaMusic2File(read(DM2[0]), 'x.dm2')!.uadePatternLayout!;
    // Instrument 2 loops 16 bytes (36 semitones up), instrument 5 is a sample.
    const refusal = (note: number, instrument: number) => layout.effectPatches!(0, 0, 0, { ...cellOf(note), instrument }).refusal ?? null;
    for (const [note, instrument] of [[60, 5], [96, 2], [13, 2]]) expect(refusal(note, instrument), `note ${note}`).toBeNull();
    for (const [note, instrument] of [[61, 5], [96, 5], [97, 5], [97, 2], [12, 2]]) expect(refusal(note, instrument), `note ${note}`).toMatch(/Delta Music 2 player has no/);
    expect(layout.encodeCell({ ...cellOf(25), instrument: 2 })[0]).toBe(13);
    expect(layout.encodeCell({ ...cellOf(25), instrument: 5 })[0]).toBe(49);
  });

  it('a key plays the byte the grid stores for it', () => {
    for (const note of [NOTE_LOWEST, 1, 25, 60]) expect(dm2NoteForKey(noteValueToMidi(note)!)).toBe(noteToDm2Byte(note));
    expect([dm2NoteForKey(107), dm2NoteForKey(107, 36), dm2NoteForKey(0, 36), dm2NoteForKey(24 + 11 + 1, 36)]).toEqual([84, 84, 1, 13]);
  });

  it('a song written from the grid alone holds the same note bytes', async () => {
    const song = parseDeltaMusic2File(read(DM2[1]), 'x.dm2')!;
    delete song.deltaMusic2FileData;
    const out = new Uint8Array(await (await exportDeltaMusic2(song)).data.arrayBuffer());
    const back = parseDeltaMusic2File(out, 'x.dm2')!;
    const notes = (s: TrackerSong) => s.songPositions.flatMap((p) => s.patterns[p].channels.map((ch) => ch.rows.map((c) => c.note)));
    expect(notes(back)).toEqual(notes(song));
  });
});

describe('Sound Control 3.x', () => {
  it('names a byte by the replayer table: base[slot] >> (2 + octave), silent from 0x80 up', () => {
    // 0xd600 >> 7 = 428 = C-2; slot 12 (0x6b00) is the next C; slots 13-15 hold period 0.
    expect([0x50, 0x5b, 0x5c, 0x60, 0x30, 0x7b].map(sc3xNoteToXm)).toEqual([25, 36, 37, 37, 1, 60]);
    expect([0, 0x5d, 0x5f, 0x80, 0xff].map(sc3xNoteToXm)).toEqual([0, 0, 0, 0, 0]);
    expect([0x20, 0x1b].map(sc3xNoteToXm)).toEqual([NOTE_LOWEST, NOTE_LOWEST]);
  });

  it('every byte survives an edit beside it, every grid note comes back, a note past the table is refused', () => {
    for (let b = 0; b < 256; b++) expect(encodeSoundControl3xCell(cellOf(sc3xNoteToXm(b)), Uint8Array.of(b, 8, 0, 0))[0]).toBe(b);
    for (let n = NOTE_LOWEST; n <= 60; n++) if (n) expect(sc3xNoteToXm(xmToSc3xNote(n)), `note ${n}`).toBe(n);
    const layout = parseSoundControlFile(read(SC[0]), 'x.sc')!.uadePatternLayout!;
    expect(layout.storeNote!(0, 0, 0, 36)).toEqual({ note: 36 });
    for (const note of [61, 97]) expect(layout.storeNote!(0, 0, 0, note), `note ${note}`).toBeNull();
  });

  it.each(SC)('%s: no note is dropped, slots 10 and 11 included', (f) => {
    const bytes = read(f);
    const shown = shownNotes(parseSoundControlFile(bytes, f)!, bytes);
    expect([...shown.keys()].some((b) => (b & 15) >= 10)).toBe(true);
    for (const [byte, note] of shown) expect(note, `byte ${byte.toString(16)}`).not.toBe(0);
  });

  it('the grid shows the notes UADE plays', { timeout: 120000 }, async () => {
    const bytes = read(SC[1]);
    const song = parseSoundControlFile(bytes, 'north_sea_inferno.sc')!;
    const session = new PaulaSession(await openUade(), bytes, 'north_sea_inferno.sc', { logBeforeLoad: false });
    const rule = new PaulaNoteOns('armed');
    const played: number[][] = [[], [], [], []];
    for (let c = 0; c < 3000; c++) for (const w of session.step() ?? []) {
      const period = rule.push(w);
      if (period !== null) played[w.voice].push(periodToGridNote(period));
    }
    session.close();
    // Per voice: the grid's notes in order are found in order among the notes UADE started (which also restarts loops).
    let checked = 0;
    for (let v = 0; v < 4; v++) {
      const grid = song.songPositions.flatMap((p) => song.patterns[p].channels[v].rows.map((r) => r.note)).filter((n) => n !== 0);
      let g = 0;
      for (const n of played[v]) if (n === grid[g]) g++;
      console.log(`[sc] voice ${v}: UADE ${played[v].length} note-ons, ${g} grid notes matched in order; ${played[v].slice(0, 12)} | ${grid.slice(0, 12)}`);
      if (played[v].length === 0) continue;
      expect(g / played[v].length, `voice ${v}`).toBeGreaterThan(0.95);
      checked += g;
    }
    expect(checked).toBeGreaterThan(50);
  });

  it('a song written from the grid alone starts every voice on the same note', async () => {
    const song = parseSoundControlFile(read(SC[0]), 'x.sc')!;
    delete song.soundControlFileData;
    const out = await exportSoundControl(song);
    expect(out.warnings.filter((w) => w.includes('range'))).toEqual([]);
    const back = parseSoundControlFile(new Uint8Array(await out.data.arrayBuffer()), 'x.sc')!;
    // First notes only, in voices that hold one: the grid-only export has its own row timing, a limit of 256 tracks
    // and gives silent voices a track with notes (ledger row SOUNDCONTROL-GRID-ONLY-EXPORT).
    const notes = (s: TrackerSong) => s.patterns.slice(0, 8).map((p) => p.channels.map((ch) => ch.rows.find((c) => c.note !== 0)?.note ?? 0));
    expect(new Set(notes(song).flat()).size).toBeGreaterThan(5);
    const wanted = notes(song);
    expect(notes(back).map((p, i) => p.map((n, v) => (wanted[i][v] ? n : 0)))).toEqual(wanted);
  });
});
