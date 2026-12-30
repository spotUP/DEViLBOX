/**
 * Sonix SNX and TINY grids name each note by the pitch the driver plays for its number (SONIX-DRIVER-NOTE-NAMES,
 * 2026-12-23). They showed the number itself, 11 semitones high, so every C read as B.
 */
import { describe, it, expect } from 'vitest';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import type { TrackerCell } from '@/types/tracker';
import { encodeSnxVoiceStream, encodeTinyVoiceStream, gridToSonixNumber, sonixNumberToGrid } from '@/engine/uade/encoders/SonixMusicDriverEncoder';
import { noteValueName } from '@/lib/tracker/noteValue';
import { decodeSonixStreams, parseSnxVoiceStream, parseSonixFile } from '../SonixMusicDriverParser';

const DIR = 'public/data/songs/sonix';
const SONGS = [
  'snx/Stellar 7/title.snx', 'snx/A-10 Tank Killer/winning.snx', 'snx/Rise Of The Dragon/bar 1.snx',
  'tiny/It Came From The Desert/maintitle.tiny', 'tiny/Where in the USA is Carmen Sandiego/tiny.ingame 01',
].map((f) => join(DIR, f));
const SCORES = readdirSync(join(DIR, 'scores/- unknown')).filter((f) => f.endsWith('.smus')).slice(0, 3).map((f) => join(DIR, 'scores/- unknown', f));

const read = (f: string) => { const b = readFileSync(f); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer; };
function companions(song: string): Map<string, ArrayBuffer> {
  const dir = join(dirname(song), 'Instruments');
  return new Map(existsSync(dir) ? readdirSync(dir).map((n) => [`Instruments/${n}`, read(join(dir, n))]) : []);
}
const cellOf = (note: number): TrackerCell => ({ note, instrument: 1, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 });

/** The driver's period (sonix.c snx_note_to_period): 0xD5C8 * ratio >> (octave + 17), number 36 lowest, 107 highest. */
const RATIO = [0x8000, 0x78d1, 0x7209, 0x6ba2, 0x6598, 0x5fe4, 0x5a82, 0x556e, 0x50a3, 0x4c1c, 0x47d6, 0x43ce];
const periodOf = (n: number) => Math.floor((0xd5c8 * RATIO[n % 12]) / 2 ** (Math.floor(n / 12) - 3 + 17));
/** Name of a frequency, A = 440 Hz as A-4. */
const nameOfHz = (hz: number) => {
  const midi = Math.round(69 + 12 * Math.log2(hz / 440));
  return `${['C-', 'C#', 'D-', 'D#', 'E-', 'F-', 'F#', 'G-', 'G#', 'A-', 'A#', 'B-'][midi % 12]}${Math.floor(midi / 12) - 1}`;
};

/** The note numbers of a voice stream in play order, read straight from the module. */
function numbersIn(stream: Uint8Array): number[] {
  const out: number[] = [];
  for (let i = 0; i + 1 < stream.length; i += 2) {
    if (stream[i] === 0xff && stream[i + 1] === 0xff) break;
    if (stream[i] > 0 && stream[i] < 0x80) out.push(stream[i]);
  }
  return out;
}

describe('Sonix note names', () => {
  it('a number is named after the driver period: 36 = C-2, a 128-byte cycle at 65 Hz', () => {
    for (let n = 36; n <= 107; n++) expect(noteValueName(sonixNumberToGrid(n)), `number ${n}`).toBe(nameOfHz(3546895 / (periodOf(n) * 4)));
    expect([sonixNumberToGrid(36), sonixNumberToGrid(107), sonixNumberToGrid(127)]).toEqual([25, 96, 96]);
    for (let n = 1; n <= 107; n++) expect(gridToSonixNumber(sonixNumberToGrid(n))).toBe(n);
    expect([gridToSonixNumber(0), gridToSonixNumber(97), gridToSonixNumber(-12)]).toEqual([0, 0, 0]);
  });

  it('the Sonix engine plays that pitch, from the song and from a key', async () => {
    const src = readFileSync('public/sonix/Sonix.js', 'utf8');
    const create = new Function('require', '__dirname', '__filename', `${src};return createSonix;`)(createRequire(import.meta.url), resolve('public/sonix'), resolve('public/sonix/Sonix.js')) as (o: object) => Promise<Record<string, (...a: number[]) => number> & { HEAPU8: Uint8Array; HEAPF32: Float32Array }>;
    const m = await create({ wasmBinary: readFileSync('public/sonix/Sonix.wasm') });
    const rate = 44100, frames = rate;
    for (const n of [36, 45, 48, 60, 67]) {
      m._sonix_set_sample_rate(rate);
      expect(m._sonix_init_scratch(1)).toBe(0);
      m._sonix_synth_set_is_synth(0, 1);
      m._sonix_synth_set_vol_params(0, 255, 0);
      m._sonix_synth_set_filter_params(0, 0, 0, 0);
      m._sonix_synth_set_blend_params(0, 0, 0);
      m._sonix_synth_set_env_params(0, 0, 0, 0, 0, 0);
      m._sonix_synth_set_slide_rate(0, 0);
      const table = m._malloc(128);
      for (let i = 0; i < 128; i++) m.HEAPU8[table + i] = (i < 64 ? 100 : -100) & 0xff;
      m._sonix_synth_set_wave(0, table);
      for (let j = 0; j < 4; j++) { m._sonix_synth_set_eg_level(0, j, 255); m._sonix_synth_set_eg_rate(0, j, 255); }
      const out = m._malloc(frames * 4);
      expect(m._sonix_render_synth_note(0, n, 255, frames, out)).toBe(frames);
      const pcm = m.HEAPF32.slice(out >> 2, (out >> 2) + frames);
      const ups: number[] = [];
      for (let i = rate / 4; i < frames; i++) if (pcm[i - 1] <= 0 && pcm[i] > 0) ups.push(i);
      const hz = (rate * (ups.length - 1)) / (ups[ups.length - 1] - ups[0]);
      console.log(`[sonix] number ${n}: ${hz.toFixed(1)} Hz, grid ${noteValueName(sonixNumberToGrid(n))}`);
      expect(nameOfHz(hz)).toBe(noteValueName(sonixNumberToGrid(n)));
    }
  });

  it.each(SONGS)('%s: the grid shows the names of the numbers in the module, an edit writes the typed one', (f) => {
    const song = decodeSonixStreams(new Uint8Array(read(f)), f, companions(f))!;
    const { blockRows, blockRawBytes, encoder, formatId } = song.uadeVariableLayout!;
    let checked = 0;
    blockRows!.forEach((rows, v) => {
      const shown = rows.filter((c) => c.note !== 0).map((c) => c.note);
      const numbers = numbersIn(blockRawBytes![v]);
      // An SNX row keeps the first of several notes inside it, so the shown notes are a subsequence there.
      let i = 0;
      for (const n of numbers) if (i < shown.length && shown[i] === sonixNumberToGrid(n)) i++;
      expect(i, `voice ${v}`).toBe(shown.length);
      if (formatId === 'sonixMusicDriverTiny') expect(shown).toEqual(numbers.map(sonixNumberToGrid));
      checked += i;
      expect(numbersIn(encoder.encodePattern(rows, v)).map(sonixNumberToGrid)).toEqual(shown);
    });
    expect(checked).toBeGreaterThan(20);
    // The samplers sound the driver's sample rate at C (period 428).
    for (const s of song.instruments.filter((x) => x.synthType === 'Sampler')) {
      expect([s.sample!.baseNote, s.sample!.sampleRate]).toEqual(['C3', 8287]);
    }
  });

  it.each(SCORES)('%s: a score already had the right names', async (f) => {
    const song = await parseSonixFile(read(f), f, companions(f));
    const bytes = new Uint8Array(read(f));
    const numbers = new Set<number>();
    for (let i = 12; i + 8 <= bytes.length;) {
      const size = new DataView(bytes.buffer).getUint32(i + 4);
      if (String.fromCharCode(...bytes.subarray(i, i + 4)) === 'TRAK') for (let j = i + 8; j + 1 < i + 8 + size; j += 2) if (bytes[j] > 0 && bytes[j] < 0x80) numbers.add(bytes[j]);
      i += 8 + size + (size & 1);
    }
    const shown = new Set(song.patterns.flatMap((p) => p.channels.flatMap((ch) => ch.rows.map((c) => c.note))).filter((n) => n !== 0 && n < 97));
    expect(shown.size).toBeGreaterThan(3);
    const names = new Set([...numbers].map(sonixNumberToGrid));
    expect([...shown].filter((n) => !names.has(n))).toEqual([]);
  });

  it('the octave below C-0 is written, and a row without a playable note keeps its time', () => {
    const snx = encodeSnxVoiceStream([cellOf(-11), cellOf(97), cellOf(-12), cellOf(25)], 0);
    expect(numbersIn(snx)).toEqual([1, 36]);
    expect(parseSnxVoiceStream(snx, 0, snx.length).map((c) => c.note)).toEqual([-11, 0, 0, 25]);
    // Three warm-up words, the default instrument (a Tiny score names it before its first note), number 1, rest 1, rest 1, number 36, end.
    expect([...encodeTinyVoiceStream([cellOf(-11), cellOf(97), cellOf(-12), cellOf(25)], 0)])
      .toEqual([0, 0, 0, 0, 0, 0, 0x81, 0, 1, 1, 0x80, 1, 0x80, 1, 36, 1, 0xff, 0xff]);
  });
});
