/**
 * SynTracker grid vs the real replayer, tick by tick: every song in public/data/songs/syntracker is played by the nuade
 * C port (Nuade.wasm, syntracker.c) and at each tick the row it is playing (position, row) is looked up in the parsed
 * grid. Every voice whose grid cell holds a note must sound the period index the player chose:
 * note byte + position transpose - 1 (syntracker.c play_row), with the byte taken back from the typed grid note and
 * the transpose from the layout's playTranspose. Proves the pattern base, order lists, transposes and note mapping.
 * The name is the note heard: a synth slot (1-16) loops a 32-byte wave, 24 semitones above its period; a sample is named by its period.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { NuadeHeadless } from '@/engine/nuade/nuadeHeadless';
import { noteValueToPitch } from '@/lib/tracker/noteValue';
import { parseSynTrackerFile } from '../SynTrackerParser';

const DIR = resolve(__dirname, '../../../../../public/data/songs/syntracker');
const RATE = 48000;
const TICK_FRAMES = RATE / 50;
const MAX_TICKS = 3000; // 60 s, or until the song loops

interface Verdict { song: string; ticks: number; rowsChecked: number; notesChecked: number; mismatches: string[]; unnamedNotes: number; misnamed: string[]; waves: number }

async function checkSong(h: NuadeHeadless, name: string): Promise<Verdict> {
  const bytes = new Uint8Array(readFileSync(resolve(DIR, name)));
  const song = parseSynTrackerFile(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer, name);
  const layout = song.uadePatternLayout!;
  const v: Verdict = { song: name, ticks: 0, rowsChecked: 0, notesChecked: 0, mismatches: [], unnamedNotes: 0, misnamed: [], waves: 0 };
  const sounding = [0, 0, 0, 0];
  h.open(bytes, name, 'syntracker');
  if (!h.start(0)) throw new Error(`nuade refused ${name}`);
  let frame = 0, last = '', started = false, maxOrder = 0;
  for (let t = 0; t < MAX_TICKS; t++) {
    h.render(TICK_FRAMES); frame += TICK_FRAMES; v.ticks++;
    const s = h.snapshot(frame);
    if (!s) throw new Error(`no snapshot ${name}`);
    if (!started) started = s.voices.some((x) => x.note >= 0) || s.order !== 0 || s.row !== 0;
    if (!started) continue;
    if (s.order < maxOrder && s.order === 0) break; // looped
    maxOrder = Math.max(maxOrder, s.order);
    const key = `${s.order}:${s.row}`;
    if (key === last) continue;
    last = key;
    v.rowsChecked++;
    const pattern = song.patterns[s.order];
    if (!pattern) { v.mismatches.push(`${key} position not in grid`); continue; }
    for (let ch = 0; ch < 4; ch++) {
      const cell = pattern.channels[ch].rows[s.row];
      const off = layout.getCellFileOffset!(s.order, s.row, ch);
      const raw = bytes.subarray(off, off + 4);
      if (raw[1] >= 0x40 && raw[1] <= 0x4f) continue; // wave swap: the player ignores the note column
      if (raw[0] !== 0 && raw[1] >= 1 && raw[1] <= 32) sounding[ch] = raw[1];
      if (raw[0] !== 0 && !cell.note) { v.unnamedNotes++; continue; }
      if (!cell.note) continue;
      const byte = layout.storeNote!(s.order, s.row, ch, cell.note, cell.instrument || undefined)?.note ?? -1;
      const tr = layout.playTranspose!(s.order, s.row, ch);
      const want = Math.max(0, (((byte + tr - 1) << 24) >> 24));
      v.notesChecked++;
      // The period table is chromatic and its last entry (index 71) is 113 = B-3, pitch 48.
      const wave = sounding[ch] >= 1 && sounding[ch] <= 16;
      if (wave) v.waves++;
      if (byte + tr >= 1 && noteValueToPitch(cell.note)! + tr !== s.voices[ch].note - 23 + (wave ? 24 : 0)) v.misnamed.push(`${key} ch${ch} grid ${cell.note} ins ${sounding[ch]} player ${s.voices[ch].note}`);
      if (s.voices[ch].note !== want && v.mismatches.length < 10) v.mismatches.push(`${key} ch${ch} grid ${want} player ${s.voices[ch].note}`);
    }
  }
  h.close();
  return v;
}

describe('SynTracker grid matches the nuade replayer per tick', () => {
  const songs = readdirSync(DIR).filter((f) => !f.startsWith('.')).sort();
  it(`all ${songs.length} songs`, async () => {
    const h = await NuadeHeadless.create(RATE);
    const verdicts: Verdict[] = [];
    for (const name of songs) verdicts.push(await checkSong(h, name));
    if (process.env.SYN_VERDICTS) writeFileSync(process.env.SYN_VERDICTS, JSON.stringify(verdicts, null, 1));
    expect(verdicts.reduce((n, v) => n + v.waves, 0)).toBeGreaterThan(1000);
    for (const v of verdicts) {
      expect(v.rowsChecked, v.song).toBeGreaterThan(30);
      expect(v.mismatches, v.song).toEqual([]);
      expect(v.misnamed.slice(0, 10), v.song).toEqual([]);
      // A played note the grid cannot name gets the notice, never an empty cell.
      const reason = parseSynTrackerFile(new Uint8Array(readFileSync(resolve(DIR, v.song))).buffer as ArrayBuffer, v.song).gridUnmatchedReason;
      expect(Boolean(reason), v.song).toBe(v.unnamedNotes > 0);
    }
  }, 300_000);
});
