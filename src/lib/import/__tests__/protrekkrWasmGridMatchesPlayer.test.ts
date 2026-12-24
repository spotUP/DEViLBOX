/**
 * The ProTrekkr / NoiseTrekker grid against the engine that plays it: every note the replayer starts in the
 * first 30 s is the note the grid shows on that row, and every grid note on a played row is started.
 * One real song per format name; "unit5" uses several note columns per track.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseProTrekkrFile, protrekkrNoteToCell } from '@/lib/import/formats/ProTrekkrParser';
import { openProTrekkrSong, protrekkrModule, type ProTrekkrModule } from '@/engine/protrekkr/protrekkrGridWasm';
import { getColumnField } from '@/lib/tracker/noteColumns';
import { NOTE_OFF_VALUE, noteValueToPitch, pitchName } from '@/lib/tracker/noteValue';

const bytesOf = (file: string) => new Uint8Array(readFileSync(join(process.cwd(), 'public/data/songs', file)));
const bufferOf = (b: Uint8Array) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;

const SONGS = [
  'noisetrekker/robot-ballet.ntk',
  'noisetrekker-2/money.ntk',
  'protrekkr/primitive.ptk',
  'protrekkr-2/aulral.ptk',
  'protrekkr-2/unit5 (303s units test).ptk',
];

/** Instrument 8 is not detuned: raw 36 / 48 / 60 measure 16.4 / 32.6 / 65.7 Hz. */
const PITCH_SONG = 'protrekkr/primitive.ptk';
const PITCH_INSTRUMENT = 8;

const BLOCK = 512;

/** Fundamental of `x` at 44.1 kHz (YIN: first dip of the normalised difference). */
function fundamental(x: Float32Array): number {
  const half = x.length >> 1;
  const d = [1];
  let sum = 0;
  for (let lag = 1; lag < half; lag++) {
    let s = 0;
    for (let i = 0; i < half; i++) s += (x[i] - x[i + lag]) ** 2;
    sum += s;
    d.push(sum ? (s * lag) / sum : 1);
  }
  for (let lag = 8; lag < half - 1; lag++) {
    if (d[lag] < 0.12 && d[lag] <= d[lag + 1]) {
      const [a, b, c] = [d[lag - 1], d[lag], d[lag + 1]];
      return 44100 / (lag + (a - c) / (2 * (a - 2 * b + c)));
    }
  }
  return 0;
}

describe('ProTrekkr grid and replayer agree', () => {
  it.each(SONGS)('%s', async (file) => {
    const bytes = bytesOf(file);
    const song = await parseProTrekkrFile(bufferOf(bytes), file);
    const m = await openProTrekkrSong(bytes);
    m._ptk_log_enable(1);
    const out = m._malloc(BLOCK * 8);
    const played: string[] = [];   // rows in the order they were shown
    let energy = 0, blocks = 0;
    const limit = Math.min(30, m._ptk_duration_ms() / 1000) * 44100;
    for (let n = 0; n < limit && m._ptk_ended() === 0; n += BLOCK, blocks++) {
      m._ptk_render(out, BLOCK);
      const h = m.HEAPF32.subarray(out >> 2, (out >> 2) + BLOCK * 2);
      for (const v of h) energy += v * v;
      const here = `${m._ptk_position()} ${m._ptk_row()}`;
      if (played[played.length - 1] !== here) played.push(here);
    }
    m._free(out);
    const rms = Math.sqrt(energy / (blocks * BLOCK * 2));
    expect(rms).toBeGreaterThan(0.01);
    expect(rms).toBeLessThan(1);

    const cellAt = (pos: number, row: number, track: number) =>
      song.patterns[song.songPositions[pos]].channels[track].rows[row];
    const bad: string[] = [];
    const started = new Set<string>();
    const log = m._ptk_log_ptr() >> 2;
    const count = m._ptk_log_count();
    expect(count).toBeGreaterThan(20);
    for (let i = 0; i < count; i++) {
      const [pos, row, track, col, raw, instrument] = m.HEAP32.subarray(log + i * 6, log + i * 6 + 6);
      started.add(`${pos} ${row} ${track} ${col}`);
      const cell = cellAt(pos, row, track);
      const note = getColumnField(cell, col, 'note') ?? 0;
      const shown = getColumnField(cell, col, 'instrument') ?? 0;
      if (note !== protrekkrNoteToCell(raw)) bad.push(`${pos}:${row} track ${track} column ${col}: plays ${raw}, grid ${note}`);
      if (shown !== 0 && shown !== instrument + 1) bad.push(`${pos}:${row} track ${track}: plays instrument ${instrument + 1}, grid ${shown}`);
    }

    // The other way round; the last shown row may be cut short by the end of the render.
    for (const here of new Set(played.slice(0, -1))) {
      const [pos, row] = here.split(' ').map(Number);
      for (let track = 0; track < song.numChannels; track++) {
        if (!m._ptk_active(pos, track)) continue;
        const cell = cellAt(pos, row, track);
        for (let col = 0; col <= (cell.extraNotes?.length ?? 0); col++) {
          const note = getColumnField(cell, col, 'note') ?? 0;
          if (note && note !== NOTE_OFF_VALUE && !started.has(`${pos} ${row} ${track} ${col}`)) {
            bad.push(`${pos}:${row} track ${track} column ${col}: grid ${note} is not played`);
          }
        }
      }
    }
    expect(bad.slice(0, 5)).toEqual([]);
  });
});

describe('ProTrekkr pitch', () => {
  // The octave a grid note is named with is ProTrekkr's own; the sound of an undetuned instrument is measured.
  it('raw 60 is named C-5 as in ProTrekkr and sounds at 65.4 Hz', async () => {
    const bytes = bytesOf(PITCH_SONG);
    const song = await parseProTrekkrFile(bufferOf(bytes), PITCH_SONG);   // before key_open: both use the one module
    const m: ProTrekkrModule = await protrekkrModule();
    const ptr = m._malloc(bytes.length);
    m.HEAPU8.set(bytes, ptr);
    expect(m._ptk_key_open(ptr, bytes.length)).toBe(1);
    m._free(ptr);
    const out = m._malloc(4096 * 8);
    const hz = (raw: number) => {
      m._ptk_key_on(PITCH_INSTRUMENT - 1, raw, 1);
      m._ptk_render(out, 2048);
      m._ptk_render(out, 4096);
      const h = m.HEAPF32.slice(out >> 2, (out >> 2) + 8192);
      m._ptk_key_off(-1);
      for (let i = 0; i < 6; i++) m._ptk_render(out, 4096);
      return fundamental(Float32Array.from({ length: 4096 }, (_, i) => h[2 * i] + h[2 * i + 1]));
    };
    const pitch = noteValueToPitch(protrekkrNoteToCell(60))!;
    expect(pitchName(pitch + song.noteDisplayOffset!)).toBe('C-5');
    const expected = 440 * 2 ** ((pitch - 13 - 69) / 12);   // grid pitch p sounds at MIDI p - 13
    expect(expected).toBeCloseTo(65.4, 1);
    expect(Math.abs(1200 * Math.log2(hz(60) / expected))).toBeLessThan(15);
    m._free(out);
  });

  it('every raw note up to B-8 has its own grid value; C-9..B-9 sit above the grid range and read as empty', () => {
    const values = Array.from({ length: 120 }, (_, raw) => protrekkrNoteToCell(raw));
    expect(new Set(values.slice(0, 108)).size).toBe(108);
    expect(values.slice(0, 108).filter((v) => v === 0)).toEqual([]);
    expect(values.slice(108)).toEqual(new Array(12).fill(0));   // never a note-off, see protrekkrNoteToCell
    expect(values).not.toContain(NOTE_OFF_VALUE);
  });
});

describe('ProTrekkr refusals name the reason', () => {
  it('bytes that are no song', async () => {
    await expect(parseProTrekkrFile(new ArrayBuffer(400), 'x.ptk')).rejects.toThrow('x.ptk cannot be opened: not a ProTrekkr or NoiseTrekker song.');
  });
  it('a song cut short', async () => {
    const bytes = bytesOf('protrekkr-2/aulral.ptk');
    await expect(parseProTrekkrFile(bufferOf(bytes.slice(0, 3000)), 'x.ptk')).rejects.toThrow(/x\.ptk cannot be opened: the song is damaged/);
  });
});
