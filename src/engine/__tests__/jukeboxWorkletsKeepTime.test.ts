/**
 * Owner report 2026-12-19: Ixalance songs "don't play correct" and Euphony songs play with "unsynced audio and video".
 * Ixalance: every render call started a new player tick and dropped what did not fit in the 128-frame block, so
 * andes.ixs ran about seven times too fast. Both engines reported no position and rendered 44100 Hz audio whatever the
 * context's rate. Drives the shipped worklets and players as the AudioContext does, 128 frames at a time.
 */
import { describe, it, expect, vi } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { inlineWorkletImports } from './workletHarness';
import { ixalanceEditModule, ixalanceGrid } from '@/engine/ixalance/ixalanceEditWasm';
import { eupGrid } from '@/engine/eupmini/eupminiEditWasm';

const PUBLIC = join(process.cwd(), 'public');
const read = (path: string): Uint8Array<ArrayBuffer> => new Uint8Array(readFileSync(join(PUBLIC, path)));

interface Message { type: string; message?: string; songPos: number; row: number }
interface Processor {
  port: { onmessage: unknown; postMessage(m: Message): void };
  handleMessage(m: Record<string, unknown>): Promise<void>;
  process(inputs: never[], outputs: Float32Array[][], parameters: object): boolean;
}
interface Played { rows: { songPos: number; row: number; at: number }[]; firstSound: number; rowAtFirstSound: string }

/** Plays `seconds` of a song through the worklet; `at` and `firstSound` are in seconds of output. */
async function play(name: 'ixalance/Ixalance' | 'eupmini/Eupmini', song: Record<string, unknown>, rate: number, seconds: number): Promise<Played> {
  let Ctor: (new () => Processor) | undefined;
  class Base { port = { onmessage: null, postMessage() {} }; }
  new Function('AudioWorkletProcessor', 'registerProcessor', 'sampleRate', inlineWorkletImports(readFileSync(join(PUBLIC, `${name}.worklet.js`), 'utf8'), name.split('/')[0]))(
    Base, (_: string, c: new () => Processor) => { Ctor = c; }, rate);
  const proc = new Ctor!();
  const out: Played = { rows: [], firstSound: -1, rowAtFirstSound: '' };
  const errors: (string | undefined)[] = [];
  let frame = 0;
  proc.port.postMessage = (m) => {
    if (m.type === 'position') out.rows.push({ songPos: m.songPos, row: m.row, at: frame / rate });
    if (m.type === 'error') errors.push(m.message);
  };
  // An AudioWorklet is not Node: without this the player's loader sees Node and calls `require`.
  vi.stubGlobal('process', Object.create(process, { versions: { value: {} } }));
  await proc.handleMessage({ type: 'init', sampleRate: rate, wasmBinary: read(`${name}.wasm`).buffer, jsCode: readFileSync(join(PUBLIC, `${name}.js`), 'utf8') });
  vi.unstubAllGlobals();
  await proc.handleMessage({ type: 'loadModule', ...song });
  expect(errors).toEqual([]);
  const block = [new Float32Array(128), new Float32Array(128)];
  for (; frame < rate * seconds; frame += 128) {
    proc.process([], [block], {});
    if (out.firstSound < 0 && block.some((ch) => ch.some((v) => v !== 0))) {
      out.firstSound = frame / rate;
      const at = out.rows.at(-1);
      out.rowAtFirstSound = `${at?.songPos}:${at?.row}`;
    }
  }
  await proc.handleMessage({ type: 'dispose' });
  return out;
}

/** The rows the player itself reads, from its row log: pattern and row in play order. */
async function ixsRows(bytes: Uint8Array, count: number): Promise<string[]> {
  const m = await ixalanceEditModule();
  const ptr = m._malloc(bytes.length);
  m.HEAPU8.set(bytes, ptr);
  m._ixs_rowlog_enable(1);
  expect(m._ixalance_init(ptr, bytes.length)).toBe(0);
  // Loading steps the player once through its first rows, before the song starts at row 0.
  const loading = m._ixs_rowlog_count();
  const buf = m._malloc(4096 * 8);
  while (m._ixs_rowlog_count() < loading + count && m._ixalance_render(buf, 4096)) { /* until enough rows */ }
  const size = m._ixs_rowlog_record_size();
  const log = m.HEAPU8.slice(m._ixs_rowlog_ptr(), m._ixs_rowlog_ptr() + m._ixs_rowlog_count() * size);
  m._ixs_rowlog_enable(0);
  m._ixalance_stop();
  m._free(buf);
  m._free(ptr);
  return Array.from({ length: log.length / size }, (_, i) => `${log[i * size + 1]}:${log[i * size + 2]! | (log[i * size + 3]! << 8)}`).slice(loading, loading + count);
}

describe('Ixalance plays every tick in full and reports the row it plays', () => {
  it.each([
    ['andes.ixs', 80],
    ['cave.ixs', 16],
    ['ixalance-theme.ixs', 72],
  ])('%s: %i rows in 10 seconds at 44100 and 48000 Hz, each the row the player reads', async (file, rows) => {
    const bytes = read(`data/songs/ixs/${file}`);
    const grid = await ixalanceGrid(bytes);
    const want = await ixsRows(bytes, rows);
    for (const rate of [44100, 48000]) {
      const p = await play('ixalance/Ixalance', { moduleData: bytes.buffer }, rate, 10);
      expect(Math.abs(p.rows.length - rows), `${p.rows.length} rows at ${rate}`).toBeLessThanOrEqual(1);
      const got = p.rows.map((r) => `${grid.order[r.songPos]}:${r.row}`).slice(0, rows);
      expect(got).toEqual(want.slice(0, got.length));
    }
  }, 120000);

  it('the audio does not depend on the size of the render call', async () => {
    const bytes = read('data/songs/ixs/andes.ixs');
    const render = async (frames: number): Promise<Float32Array> => {
      const m = await ixalanceEditModule();
      const ptr = m._malloc(bytes.length);
      m.HEAPU8.set(bytes, ptr);
      expect(m._ixalance_init(ptr, bytes.length)).toBe(0);
      const buf = m._malloc(frames * 8);
      const out = new Float32Array(128 * 512 * 2);
      for (let at = 0; at < out.length; at += frames * 2) {
        expect(m._ixalance_render(buf, frames)).toBe(frames);
        out.set(m.HEAPF32.subarray(buf >> 2, (buf >> 2) + frames * 2), at);
      }
      m._ixalance_stop();
      m._free(buf);
      m._free(ptr);
      return out;
    };
    const small = await render(128);
    expect(small.some((v) => v !== 0)).toBe(true);
    expect(Buffer.compare(Buffer.from(small.buffer), Buffer.from((await render(8192)).buffer))).toBe(0);
  }, 60000);
});

describe('Euphony reports the bar and row it plays', () => {
  const load = (path: string, ...banks: string[]) => {
    const dir = path.slice(0, path.lastIndexOf('/') + 1);
    const bank = (ext: string) => { const b = banks.find((n) => n.endsWith(ext)); return b ? read(dir + b).buffer : null; };
    return { moduleData: read(path).buffer, fmBank: bank('.fmb'), pcmBank: bank('.pmb') };
  };
  const dir = join(PUBLIC, 'data/songs/euphony/Mondschein');
  const banks = readdirSync(dir).filter((n) => /\.(fmb|pmb)$/i.test(n));

  it.each([44100, 48000])('Mondschein at %i Hz: the first sound is on the row of the first note, and every row follows the one before', async (rate) => {
    const song = load('data/songs/euphony/Mondschein/Mondschein.eup', ...banks);
    const grid = (await eupGrid(new Uint8Array(song.moduleData)))!;
    const p = await play('eupmini/Eupmini', song, rate, 30);
    let first = '';
    grid.bars.forEach((bar, b) => bar.forEach((row, r) => { if (!first && row.some((cell) => cell.offset >= 0)) first = `${b}:${r}`; }));
    // The song opens with one empty bar; the wait before the first sound is in the song, the same at every rate.
    expect(p.firstSound).toBeGreaterThan(3.3);
    expect(p.firstSound).toBeLessThan(3.5);
    expect(p.rowAtFirstSound).toBe(first);
    expect(p.rows.length).toBeGreaterThan(50);
    p.rows.slice(1).forEach((now, i) => expect(now.songPos * 16 + now.row).toBe(p.rows[i]!.songPos * 16 + p.rows[i]!.row + 1));
  }, 120000);
});
