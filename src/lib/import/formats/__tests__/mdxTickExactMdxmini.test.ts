/**
 * MDX: the notes, voices, volumes and note-offs of the grid against the track state of the player this app plays MDX
 * with (the shipped public/mdxmini WASM), in every tick up to the loop. The corpus holds one real song.
 * A grid row is several ticks: an event shows on the row its tick falls in.
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { songFile } from '@/test/songPath';
import { parseMDXFile } from '../MDXParser';

const DIR = resolve(process.cwd(), 'public/mdxmini');
const TRACKS = 9;
/** Word offsets in MDX_DATA, counted from mml_data_offset (mdxmini mdx.h: 256 voices of 73 words lie between). */
const MDX = { tracks: 16, totalCount: 18710, track: 18712, trackWords: 1051 };
const TRACK = { counter: 1, gate: 2, voice: 3, volumeNormal: 5, note: 6, loops: 1037 };

interface MdxminiModule {
  HEAPU8: Uint8Array;
  _malloc(n: number): number;
  _mdxmini_wasm_init(rate: number): void;
  _mdxmini_wasm_load(p: number, n: number): number;
  _mdxmini_wasm_render(p: number, frames: number): number;
}

interface PlayedNote { tick: number; track: number; note: number; voice: number; volume: number; tied: boolean }

async function playerTrace(song: Uint8Array): Promise<{ notes: PlayedNote[]; offs: Array<[number, number]>; ticks: number }> {
  const holder: { exports: unknown } = { exports: {} };
  new Function('module', 'exports', 'require', '__dirname', '__filename', readFileSync(resolve(DIR, 'Mdxmini.js'), 'utf8'))(
    holder, holder.exports, createRequire(import.meta.url), DIR, resolve(DIR, 'Mdxmini.js'));
  const m = await (holder.exports as (o: object) => Promise<MdxminiModule>)({ wasmBinary: readFileSync(resolve(DIR, 'Mdxmini.wasm')), print() {}, printErr() {} });
  m._mdxmini_wasm_init(8000);
  const p = m._malloc(song.length), out = m._malloc(64);
  m.HEAPU8.set(song, p);
  expect(m._mdxmini_wasm_load(p, song.length)).toBe(0);

  // The player's track table: the header's offsets, made absolute.
  const base = song.indexOf(0, song.indexOf(0x1A) + 1) + 1;
  const offsets = Array.from({ length: TRACKS }, (_, i) => base + (song[base + 2 + i * 2] << 8 | song[base + 3 + i * 2]));
  const words = (): Int32Array => new Int32Array(m.HEAPU8.buffer);
  const at = words().findIndex((_, i, w) => w[i + MDX.tracks] === TRACKS && offsets.every((o, k) => w[i + k] === o));
  expect(at).toBeGreaterThan(0);

  const notes: PlayedNote[] = [], offs: Array<[number, number]> = [];
  const last = Array.from({ length: TRACKS }, () => ({ counter: 1, note: -1, tieUntil: -1 }));
  let count = words()[at + MDX.totalCount];
  for (let frame = 0; frame < 8000 * 600; frame += 4) {
    m._mdxmini_wasm_render(out, 4);
    const w = words();
    if (w[at + MDX.totalCount] === count) continue;
    expect(w[at + MDX.totalCount]).toBe(++count);
    const tick = count - 1;
    const state = last.map((_, t) => (k: number): number => w[at + MDX.track + t * MDX.trackWords + k]);
    if (state.every((s) => s(TRACK.counter) < 0 || s(TRACK.loops) > 0)) return { notes, offs, ticks: tick };
    state.forEach((s, t) => {
      const l = last[t], counter = s(TRACK.counter), gate = s(TRACK.gate), note = s(TRACK.note);
      // A new event was read; a rest leaves a gate one past its length, a tied note two past it.
      if (l.counter === 1 && counter > 0 && gate !== counter + 1) {
        notes.push({ tick, track: t, note, voice: s(TRACK.voice), volume: s(TRACK.volumeNormal), tied: l.tieUntil === tick && l.note === note });
        l.tieUntil = gate === counter + 2 ? tick + counter : -1;
      }
      if (note < 0 && l.note >= 0) offs.push([tick, t]);
      l.counter = counter;
      l.note = note;
    });
  }
  throw new Error('the song never looped');
}

describe('an MDX grid shows what the player plays', () => {
  it('1943kaia.mdx: every key-on at its tick with its voice and volume, no other note, note-offs only where it is silent', async () => {
    const bytes = new Uint8Array(readFileSync(songFile('1943kaia.mdx')));
    const song = parseMDXFile(bytes.slice().buffer);
    const { notes, offs, ticks } = await playerTrace(bytes);
    expect(ticks).toBe(6400);
    expect(notes.length).toBeGreaterThan(850);
    const ticksPerRow = song.initialSpeed * 2;
    const grid = Array.from({ length: TRACKS }, (_, t) => song.patterns.flatMap((p) => p.channels[t].rows));
    expect(grid[0].length).toBe(Math.ceil(ticks / ticksPerRow));
    const rowOf = (tick: number): number => Math.floor(tick / ticksPerRow);

    const shown = new Set<string>(), voiceOf = new Map<number, number>(), wrong: string[] = [];
    for (const n of notes) {
      if (n.tied) continue;
      const cell = grid[n.track][rowOf(n.tick)];
      shown.add(`${n.track}:${rowOf(n.tick)}`);
      if (!voiceOf.has(cell.instrument)) voiceOf.set(cell.instrument, n.voice);
      const volume = n.volume < 15 ? 0x10 + Math.round(n.volume * 0x40 / 15) : 0;
      if (cell.note !== n.note + 4 || cell.volume !== volume || voiceOf.get(cell.instrument) !== n.voice) {
        wrong.push(`tick ${n.tick} track ${n.track}: ${JSON.stringify(n)} shown ${JSON.stringify(cell)}`);
      }
    }
    const silent = new Set(offs.map(([tick, t]) => `${t}:${rowOf(tick)}`));
    grid.forEach((rows, t) => rows.forEach((cell, r) => {
      if (cell.note > 0 && !(cell.note === 97 ? silent : shown).has(`${t}:${r}`)) wrong.push(`row ${r} track ${t}: ${cell.note} not played`);
    }));
    // An off is hidden only on a row that already shows a note.
    for (const [tick, t] of offs) if (!grid[t][rowOf(tick)].note) wrong.push(`tick ${tick} track ${t}: off not shown`);
    expect(wrong).toEqual([]);
    expect(new Set(voiceOf.values()).size).toBe(voiceOf.size);
  }, 60000);
});
