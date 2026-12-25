/**
 * The real player next to a Creative Music File grid: the shipped AdPlug WASM plays the bytes, and every register it
 * writes in player update k must be what the cells of grid row k say. The model below reads CELLS only (note, instrument,
 * effects); from the file it takes nothing but the instrument table the cells point into.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { TrackerCell } from '@/types';
import type { TrackerSong } from '@/engine/TrackerReplayer';
import { noteValueToMidi } from '@/lib/tracker/noteValue';
import { joEffectsOf, joSetEffects } from '../jesperOlsenCells';
import { CMF_FX } from '../cmfEffectGlyphs';
import type { CmfGrid } from '../cmfGrid';

export const ROOT = process.cwd();

interface AdPlug {
  HEAPU8: Uint8Array;
  _malloc(n: number): number;
  _free(p: number): void;
  _adplug_init(rate: number): number;
  _adplug_load(data: number, length: number, name: number): number;
  _adplug_add_companion(data: number, length: number, name: number): void;
  _adplug_rewind(subsong: number): void;
  _adplug_tick_writes(out: number, maxPairs: number): number;
  _adplug_set_ticks_per_row(ticks: number): void;
  _adplug_get_position(): number;
  _adplug_get_row(): number;
  _adplug_render(out: number, frames: number): number;
  _adplug_set_mute_mask(mask: number): void;
}

async function createAdplug(): Promise<AdPlug> {
  const js = readFileSync(path.join(ROOT, 'public/adplug/AdPlugPlayer.js'), 'utf8');
  const create = new Function(`${js}\nreturn createAdPlugPlayer;`)() as (o: object) => Promise<AdPlug>;
  const m = await create({ wasmBinary: readFileSync(path.join(ROOT, 'public/adplug/AdPlugPlayer.wasm')) });
  m._adplug_init(44100);
  return m;
}

let shared: Promise<AdPlug> | undefined;
const adplug = (): Promise<AdPlug> => shared ??= createAdplug();

/** The register writes of the first `updates` player updates; element 0 is update 1. */
export async function adplugUpdates(bytes: Uint8Array, updates: number, fileName = 'song.cmf', companion?: { name: string; data: Uint8Array }): Promise<Array<Array<[number, number]>>> {
  return (await adplugRun(bytes, updates, fileName, 1, companion)).map((u) => u.writes);
}

/** The same with the grid row the player reports once the update is done, which the pattern cursor follows. */
export async function adplugRun(bytes: Uint8Array, updates: number, fileName: string, ticksPerRow = 1, companion?: { name: string; data: Uint8Array }): Promise<Array<{ writes: Array<[number, number]>; row: number }>> {
  const m = await adplug();
  const copy = (b: Uint8Array): number => { const p = m._malloc(b.length); m.HEAPU8.set(b, p); return p; };
  const data = copy(bytes), name = copy(new TextEncoder().encode(`${fileName}\0`)), out = m._malloc(8192);
  if (companion) {
    const beside = [copy(companion.data), copy(new TextEncoder().encode(`${companion.name}\0`))];
    m._adplug_add_companion(beside[0], companion.data.length, beside[1]);
    beside.forEach((p) => m._free(p));
  }
  if (m._adplug_load(data, bytes.length, name) !== 0) throw new Error('AdPlug refuses the song');
  m._adplug_set_ticks_per_row(ticksPerRow);
  m._adplug_rewind(0);
  const result = Array.from({ length: updates }, () => {
    const n = m._adplug_tick_writes(out, 4096);
    const writes = Array.from({ length: n }, (_, i): [number, number] => [m.HEAPU8[out + i * 2], m.HEAPU8[out + i * 2 + 1]]);
    return { writes, row: m._adplug_get_position() * 64 + m._adplug_get_row() };
  });
  for (const p of [data, name, out]) m._free(p);
  return result;
}

/** Loudness (RMS) of each second of the song, with the mute mask `maskAt` gives at its start (bit set = the column sounds). */
export async function adplugLoudness(bytes: Uint8Array, seconds: number, fileName: string, maskAt: (second: number) => number): Promise<number[]> {
  // A player of its own: the chip's phases outlive a song, and the same render on a used one differs by up to 8 %.
  const m = await createAdplug(), all = 0x3ffff;
  const copy = (b: Uint8Array): number => { const p = m._malloc(b.length); m.HEAPU8.set(b, p); return p; };
  const data = copy(bytes), name = copy(new TextEncoder().encode(`${fileName}\0`)), frames = 100, out = m._malloc(frames * 4);
  if (m._adplug_load(data, bytes.length, name) !== 0) throw new Error('AdPlug refuses the song');
  let was = -1;
  const result = Array.from({ length: seconds }, (_, s) => {
    if (maskAt(s) !== was) m._adplug_set_mute_mask(was = maskAt(s));
    let sum = 0;
    for (let i = 0; i < 44100; i += frames) {
      m._adplug_render(out, frames);
      for (const v of new Int16Array(m.HEAPU8.buffer, out, frames * 2)) sum += v * v;
    }
    return Math.sqrt(sum / 88200);
  });
  m._adplug_set_mute_mask(all);
  for (const p of [data, name, out]) m._free(p);
  return result;
}

/** CcmfPlayer::getFreq: the A0 and B0 bytes, without the key bit. */
function frequency(note: number, bend: number): [number, number] {
  let block = Math.floor(note / 12);
  if (block > 1) block--;
  const f = Math.floor(2 ** ((note + bend - 9) / 12 - (block - 20)) * 440 / 32 / 50000 + 0.5) & 0xffff;
  return [f & 0xff, (block << 2 | f >> 8 & 3) & 0xff];
}
const drumLevel = (velocity: number): number => (velocity > 0x7b ? 0 : Math.max(0, Math.trunc(0x25 - Math.sqrt(velocity * 16))));

/** Drum columns 6-10: voice, operator written, operator read, rhythm bit, level operator. */
const DRUM = [
  { voice: 6, ops: [[0x10, 0], [0x13, 1]], bit: 0x10, level: 0x13 },
  { voice: 7, ops: [[0x14, 0]], bit: 0x08, level: 0x11 },
  { voice: 8, ops: [[0x12, 0]], bit: 0x04, level: 0x12 },
  { voice: 8, ops: [[0x15, 0]], bit: 0x02, level: 0x12 },
  { voice: 7, ops: [[0x11, 0]], bit: 0x01, level: 0x11 },
];
const BASES = [0x20, 0x40, 0x60, 0x80, 0xe0];

export interface TickResult { notes: number; drums: number; checked: number; wrong: string[] }

export async function compareWithAdPlug(bytes: Uint8Array, grid: CmfGrid): Promise<TickResult> {
  const { patterns, numChannels, header } = grid;
  const rows = patterns.flatMap((p) => Array.from({ length: p.length }, (_, r) => p.channels.map((c) => c.rows[r])));
  const ticks = await adplugUpdates(bytes, rows.length - 1);
  const regs = new Uint8Array(256);
  const voices = Array.from({ length: numChannels }, () => ({ note: -1, bend: 0, tune: 0, on: false, drum: false }));
  const r: TickResult = { notes: 0, drums: 0, checked: 0, wrong: [] };
  const fx = (cell: TrackerCell, id: number): number | undefined => joEffectsOf(cell).find(([t]) => t === id)?.[1];
  const instrument = (cell: TrackerCell, op: number): number[] => BASES.map((_, i) => (cell.instrument ? bytes[header.instruments + (cell.instrument - 1) * 16 + i * 2 + op] : 0));
  if (rows[0].some((c) => c.note || joEffectsOf(c).length)) r.wrong.push('row 0 is not empty');

  // The last update meets the end of the song, and the player goes on into the start of the stream within the same update
  // when that has no delay: its writes are not the last row's alone.
  for (let k = 1; k < rows.length - 1; k++) {
    const writes = ticks[k - 1];
    const say = (text: string): void => { r.wrong.push(`update ${k}: ${text}`); };
    for (const [reg, v] of writes) regs[reg] = v;
    const wrote = (reg: number, test: (v: number) => boolean = () => true): boolean => writes.some(([w, v]) => w === reg && test(v));
    const pitched = new Set<number>();
    rows[k].forEach((cell, ch) => {
      const s = voices[ch], effects = joEffectsOf(cell);
      if (!cell.note && !effects.length) return;
      r.checked++;
      const midi = fx(cell, CMF_FX.noteByte) ?? noteValueToMidi(cell.note);
      const starts = midi !== null, velocity = fx(cell, CMF_FX.velocity);
      if (starts) Object.assign(s, { note: midi, bend: 0, tune: 0, on: true, drum: velocity !== undefined });
      else if (cell.note) s.on = false;
      if (fx(cell, CMF_FX.keyOff) !== undefined) s.on = false;
      const high = fx(cell, CMF_FX.bendHigh), low = fx(cell, CMF_FX.bendLow), up = fx(cell, CMF_FX.tuneUp), down = fx(cell, CMF_FX.tuneDown);
      if (high !== undefined) s.bend = ((high << 7 | (low ?? 0)) - 8192) / 8192;
      if (up !== undefined) s.tune = up / 256;
      if (down !== undefined) s.tune = -down / 256;
      const changes = starts || high !== undefined || up !== undefined || down !== undefined;
      const [a, b] = frequency(s.note, s.bend + s.tune);
      if (!s.drum) {
        if (starts) r.notes++;
        pitched.add(ch);
        if (changes || s.on) {
          if (regs[0xa0 + ch] !== a || (regs[0xb0 + ch] & 0x1f) !== (b & 0x1f)) say(`voice ${ch} pitch ${regs[0xa0 + ch]}/${regs[0xb0 + ch]}, cell ${a}/${b}`);
        }
        if ((regs[0xb0 + ch] & 0x20) !== (s.on ? 0x20 : 0)) say(`voice ${ch} key ${regs[0xb0 + ch] & 0x20}, cell ${s.on}`);
        if (!wrote(0xb0 + ch)) say(`voice ${ch} is not written`);
        if (starts) {
          const op = Math.floor(ch / 3) * 8 + ch % 3;
          for (const o of [0, 1]) instrument(cell, o).forEach((v, i) => { if (regs[BASES[i] + op + o * 3] !== v) say(`voice ${ch} operator ${o} register ${BASES[i].toString(16)} is ${regs[BASES[i] + op + o * 3]}, instrument ${cell.instrument} has ${v}`); });
        }
        return;
      }
      const d = DRUM[ch - 6];
      if (changes) pitched.add(d.voice);
      if ((regs[0xbd] & d.bit) !== (s.on ? d.bit : 0)) say(`drum ${ch} bit ${regs[0xbd] & d.bit}, cell ${s.on}`);
      if (!starts) { if (cell.note && !wrote(0xbd)) say(`drum ${ch} off is not written`); return; }
      r.drums++;
      if (!wrote(0xbd, (v) => (v & d.bit) !== 0)) say(`drum ${ch} is not hit`);
      if (!wrote(0xa0 + d.voice, (v) => v === a) || !wrote(0xb0 + d.voice, (v) => v === b)) say(`drum ${ch} pitch ${a}/${b} is not written`);
      if (!wrote(0x40 + d.level, (v) => (v & 0x3f) === drumLevel(velocity ?? 0))) say(`drum ${ch} level of velocity ${velocity} is not written`);
      for (const [op, from] of d.ops) instrument(cell, from).forEach((v, i) => { if (!wrote(BASES[i] + op, (w) => w === v)) say(`drum ${ch} operator ${op.toString(16)} register ${BASES[i].toString(16)} is not ${v}`); });
    });
    // And nothing the grid does not show: each voice the player keys or tunes has a cell in this row.
    // A drum voice is also tuned by a pitch bend while none of its drums sounds; the next hit writes its own pitch.
    for (let v = 0; v < 9; v++) if (wrote(0xb0 + v, (b) => v < 6 || numChannels === 9 || (b & 0x20) !== 0) && !pitched.has(v)) say(`the player writes voice ${v}, no cell shows it`);
    const drums = rows[k].reduce((bits, _, ch) => (ch >= 6 && voices[ch].drum && voices[ch].on ? bits | DRUM[ch - 6].bit : bits), 0);
    if ((regs[0xbd] & 0x1f) !== drums && numChannels > 9) say(`rhythm bits ${regs[0xbd] & 0x1f}, cells ${drums}`);
  }
  return r;
}

/** Every note start as text by row, voice left out: an instrument or clear edit may move later notes to other voices. */
export function noteStarts(grid: Pick<CmfGrid, 'patterns'>, instrument: (number: number) => string = String): string[] {
  return grid.patterns.flatMap((p, pi) => Array.from({ length: p.length }, (_, r) => p.channels
    .map((c) => c.rows[r]).filter((c) => noteValueToMidi(c.note) !== null)
    .map((c) => `${pi}:${r} ${c.note} ${instrument(c.instrument)} ${JSON.stringify(joEffectsOf(c).filter(([, v]) => v !== undefined))}`).sort())).flat();
}

/** The cell with the first effect of these ids changed, or null when it has none. */
export function effectEdit(c: TrackerCell, ids: number[], change: (v: number) => number): TrackerCell | null {
  const effects = joEffectsOf(c), i = effects.findIndex(([t]) => ids.includes(t));
  if (i < 0) return null;
  const cell = { ...c };
  joSetEffects(cell, effects.map(([t, v], k) => [t, k === i ? change(v) : v]));
  return cell;
}

/** Makes the first edit of a kind the song has room for, with the cells that read the same bytes, as the store does. */
export function editOnce(song: TrackerSong, change: (c: TrackerCell) => TrackerCell | null): boolean {
  const layout = song.uadePatternLayout!;
  for (const [pattern, p] of song.patterns.entries()) for (const [channel, c] of p.channels.entries()) for (const [row, was] of c.rows.entries()) {
    const cell = change(was);
    if (!cell || layout.effectPatches!(pattern, row, channel, cell).refusal) continue;
    const shared = layout.sharedCells?.(pattern, row, channel, was, cell, song.patterns) ?? [];
    c.rows[row] = cell;
    for (const s of shared) Object.assign(song.patterns[s.pattern].channels[s.channel].rows[s.row], s.values);
    return true;
  }
  return false;
}
