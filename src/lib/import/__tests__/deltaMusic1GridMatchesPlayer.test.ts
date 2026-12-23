/**
 * Regression: the Delta Music 1.0 grid did not show the notes the replayer plays.
 *
 * Symptom (tools/uade-audit/gridVsPaula.ts on crusaders1.dm): bass lines below
 * C-1 read as a run of C-1s. The parser named a DM1 period through
 * ProTracker's three octaves only (periodToPtNote clamps to C-1..B-3), so
 * 904, 960 and 1076 all became C-1. Paula plays them two, three and five
 * semitones lower. DM1's table also skips 1016, so no fixed index offset
 * names it right. The pattern codec (decodeCell/encodeCell) and the exporter
 * each carried a third naming, index + 36.
 *
 * DeltaMusic1Notes.ts now holds the table and the one mapping both ways
 * (named by the period played, periodNotes 428 = C-2). Parser, codec and
 * exporter all use it.
 *
 * DM1-WAVE-NAMES (2026-12-24): a synth instrument loops a 32-byte wave, so its notes sound two octaves above the
 * period's name; they carry the name of the pitch heard, as in Delta Music 2.
 *
 * The expected sequences were read from UADE's Paula write log while the real
 * replayer played the file (gridVsPaula note-on rules). Synth voices restart
 * their waveform on every tick, so Paula repeats a held pitch; both sides
 * collapse consecutive repeats.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';
import { parseDeltaMusic1File } from '../formats/DeltaMusic1Parser';
import { DM1_PERIODS, dm1IndexToNote, dm1WaveShift, noteToDM1Index } from '../formats/DeltaMusic1Notes';
import { dm1NoteForKey } from '@/engine/deltamusic1/dm1KeyNote';
import { AMIGA_PAL_FREQUENCY } from '@/engine/replayer/PeriodTables';
import { freqToMidi } from '@/engine/mame/MAMEPitchUtils';
import { periodToGridNote } from '@/lib/amiga/periodNotes';
import { exportDeltaMusic1 } from '@/lib/export/DeltaMusic1Exporter';
import { baselineOf, setGridBaseline } from '@/lib/song/gridBaseline';
import { noteValueToMidi } from '@/lib/tracker/noteValue';
import type { TrackerSong } from '@/engine/TrackerReplayer';

async function load(rel: string): Promise<TrackerSong> {
  const raw = readFileSync(join(process.cwd(), rel));
  const ab = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer;
  const song = await parseDeltaMusic1File(ab, rel.split('/').pop() ?? rel);
  moduleBytes.set(song, new Uint8Array(ab));
  return song;
}
const moduleBytes = new WeakMap<TrackerSong, Uint8Array>();

/** A channel's notes in song order, consecutive repeats collapsed. */
// The pitch Paula plays: the grid shows the typed note byte, the player adds the track transpose (playTranspose)
// in period-index steps. The byte is read from the module: Paula's pitch is the period's name, without the wave shift.
function channelPitches(song: TrackerSong, ch: number, count: number): number[] {
  const layout = song.uadePatternLayout, bytes = moduleBytes.get(song);
  if (!layout?.getCellFileOffset || !layout.playTranspose || !bytes) throw new Error('layout incomplete');
  const cellOffset = layout.getCellFileOffset.bind(layout);
  const out: number[] = [];
  for (const p of song.songPositions) {
    song.patterns[p].channels[ch].rows.forEach((cell, row) => {
      if (out.length === count || cell.note <= 0 || cell.note >= 97) return;
      const typed = bytes[cellOffset(p, row, ch) + 1];
      const wave = dm1WaveShift(song.instruments[cell.instrument - 1]?.deltaMusic1);
      expect(dm1IndexToNote(typed, wave)).toBe(cell.note);
      const heard = dm1IndexToNote((typed + (layout.playTranspose?.(p, row, ch) ?? 0)) & 0xff);
      if (heard !== out[out.length - 1]) out.push(heard);
    });
    if (out.length === count) return out;
  }
  return out;
}

describe('Delta Music 1.0 grid plays what the replayer plays', () => {
  it('names DM1 pitches by the period they play (856 = C-1 = 13; the table skips 1016)', () => {
    expect(dm1IndexToNote(36)).toBe(13); // 856
    expect(dm1IndexToNote(35)).toBe(12); // 904
    expect(dm1IndexToNote(34)).toBe(11); // 960 - the table skips 1016
    expect(dm1IndexToNote(33)).toBe(9);  // 1076
    expect(dm1IndexToNote(25)).toBe(1);  // 1712 = C-0
    expect(dm1IndexToNote(80)).toBe(48); // past 71 the table holds 113
    for (let i = 25; i <= 71; i++) expect(noteToDM1Index(dm1IndexToNote(i))).toBe(i);
  });

  it('crusaders1.dm: each voice opens with the notes Paula plays', async () => {
    const song = await load('public/data/songs/delta-music/crusaders1.dm');
    expect(channelPitches(song, 0, 16)).toEqual([45, 38, 43, 38, 41, 38, 40, 41, 45, 38, 43, 38, 41, 38, 40, 41]);
    expect(channelPitches(song, 1, 16)).toEqual([14, 26, 14, 38, 14, 12, 38, 17, 16, 14, 38, 14, 12, 38, 17, 16]);
    expect(channelPitches(song, 2, 16)).toEqual([21, 22, 34, 36, 33, 26, 29, 26, 34, 33, 29, 26, 22, 26, 29, 26]);
    expect(channelPitches(song, 3, 4)).toEqual([26, 34, 33, 34]);
  });

  it('triplex1.dm: voice 3 opens with the notes Paula plays', async () => {
    const song = await load('public/data/songs/delta-music/triplex1.dm');
    expect(channelPitches(song, 3, 8)).toEqual([41, 48, 41, 48, 41, 48, 41, 48]);
  });

  it('the pattern codec names a cell like the grid and writes every note byte back', async () => {
    const song = await load('public/data/songs/delta-music/crusaders1.dm');
    const layout = song.uadePatternLayout;
    if (!layout?.decodeCell) throw new Error('layout incomplete');
    // Note byte 35 (period 904): B-0 (12) for the sample (stored instrument 5), B-2 (36) for the wave (2); byte kept.
    for (const [stored, note] of [[5, 12], [2, 36]]) {
      const cell = layout.decodeCell(new Uint8Array([stored, 35, 0, 0]));
      expect(cell.note).toBe(note);
      expect([...layout.encodeCell(cell)]).toEqual([stored, 35, 0, 0]);
      // An edited cell (no carrier) writes the index that plays its note.
      expect(layout.encodeCell({ ...cell, period: undefined })[1]).toBe(35);
    }
  });
});

const SONGS = ['crusaders1.dm', 'triplex1.dm'].map((f) => `public/data/songs/delta-music/${f}`);

describe('Delta Music 1.0 waves are named by the pitch heard', () => {
  it.each(SONGS)('%s: grid, key, typed note and export agree on every note byte', async (f) => {
    const song = await load(f), bytes = moduleBytes.get(song)!, layout = song.uadePatternLayout!;
    const u32 = (at: number) => new DataView(bytes.buffer, bytes.byteOffset).getUint32(at);
    // Instrument headers behind the track and block sections, from the file itself.
    const heads: number[] = [];
    let at = 104 + [4, 8, 12, 16, 20].reduce((n, o) => n + u32(o), 0);
    for (let i = 0; i < 20; i++) { heads.push(at); at += u32(24 + i * 4); }
    let waves = 0, samples = 0;
    song.patterns.forEach((p, pi) => p.channels.forEach((ch, c) => ch.rows.forEach((cell, r) => {
      const off = layout.getCellFileOffset!(pi, r, c);
      if (off < 0 || bytes[off + 1] === 0) return;
      const byte = bytes[off + 1], head = heads[bytes[off]], period = DM1_PERIODS[byte];
      const where = `position ${pi} channel ${c} row ${r}, instrument ${cell.instrument}, byte ${byte}`;
      if (bytes[head + 14] !== 0) {
        samples++;
        expect(cell.note, where).toBe(periodToGridNote(period));
      } else {
        waves++;
        const loop = (bytes[head + 24] << 8) | bytes[head + 25];
        expect(noteValueToMidi(cell.note), where).toBe(Math.round(freqToMidi(AMIGA_PAL_FREQUENCY / (period * loop))));
      }
      expect(dm1NoteForKey(noteValueToMidi(cell.note)!, dm1WaveShift(song.instruments[cell.instrument - 1].deltaMusic1)), where).toBe(byte);
      expect(layout.storeNote!(pi, r, c, cell.note, cell.instrument), where).toEqual({ period: byte });
    })));
    console.log(`[dm1] ${f}: ${waves} wave notes, ${samples} sample notes`);
    expect(waves).toBeGreaterThan(50);
    expect(samples).toBeGreaterThan(0);
    const exported = async () => new Uint8Array(await (await exportDeltaMusic1(song)).data.arrayBuffer());
    setGridBaseline(baselineOf(song.patterns));
    expect(await exported()).toEqual(bytes);
    // Every cell taken as edited: the names alone write the module's own bytes back.
    setGridBaseline(baselineOf(song.patterns).map((hashes) => hashes.map((h) => h ^ 1)));
    expect(await exported()).toEqual(bytes);
  });

  it('a typed note reaches the export as the byte that sounds it, a note past the table is refused', async () => {
    const song = await load(SONGS[0]), bytes = moduleBytes.get(song)!, layout = song.uadePatternLayout!;
    const refusal = (note: number, instrument: number) =>
      layout.effectPatches!(0, 0, 0, { note, instrument, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 }).refusal ?? null;
    // Instrument 3 is a wave, 6 a sample. A-0 (10) and A-2 (34) sit at the period the table skips.
    for (const [note, instrument] of [[25, 6], [49, 3], [72, 3], [48, 6], [34, 6]]) expect(refusal(note, instrument), `note ${note}`).toBeNull();
    for (const [note, instrument] of [[10, 6], [34, 3], [49, 6], [73, 3]]) expect(refusal(note, instrument), `note ${note}`).toMatch(/Delta Music 1 player has no/);
    const p = song.songPositions[0];
    const isWaveNote = (x: { note: number; instrument: number }) => x.note > 0 && dm1WaveShift(song.instruments[x.instrument - 1]?.deltaMusic1) === 24;
    const c = song.patterns[p].channels.findIndex((ch) => ch.rows.some(isWaveNote));
    const r = song.patterns[p].channels[c].rows.findIndex(isWaveNote);
    const at = layout.getCellFileOffset!(p, r, c);
    // C-4 of a wave is period 428 = byte 48. The editor writes a cell to every place its shared block plays.
    setGridBaseline(baselineOf(song.patterns));
    song.patterns.forEach((pat, pi) => pat.channels.forEach((ch, ci) => {
      if (layout.getCellFileOffset!(pi, r, ci) === at) ch.rows[r] = { ...ch.rows[r], note: 49 };
    }));
    const out = new Uint8Array(await (await exportDeltaMusic1(song)).data.arrayBuffer());
    expect(out[at + 1]).toBe(48);
    expect([...out].filter((b, i) => b !== bytes[i]).length).toBe(1);
  });

  it.each(SONGS)('%s: a song written from the grid alone keeps its notes, waves and wave length', async (f) => {
    const song = await load(f);
    delete song.deltaMusic1FileData;
    const back = await parseDeltaMusic1File(await (await exportDeltaMusic1(song)).data.arrayBuffer(), 'x.dm');
    const notes = (s: TrackerSong) => s.songPositions.flatMap((p) => s.patterns[p].channels.map((ch) => ch.rows.map((x) => x.note)));
    expect(notes(back)).toEqual(notes(song));
    const synths = (s: TrackerSong) => s.instruments.slice(0, 8).filter((i) => i.synthType === 'DeltaMusic1Synth' && i.deltaMusic1?.sampleData).map((i) => i.deltaMusic1);
    expect(synths(back)).toEqual(synths(song));
  });
});
