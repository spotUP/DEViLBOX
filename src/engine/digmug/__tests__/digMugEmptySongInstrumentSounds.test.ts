// @vitest-environment node
/**
 * A Digital Mugician instrument played with no song loaded sounds as in its song: the one-instrument module the
 * exporter writes from the imported config renders what the song's own copy renders. Volume and pitch envelope,
 * wave effects, arpeggio row, delay, finetune, sample and Mugician version were lost, so it was silent or steady.
 */
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { exportDigitalMugician } from '@/lib/export/DigitalMugicianExporter';
import { previewSong } from '@/engine/wholeSongKeyboard/configKeyboardCopy';
import { parseModuleToSong } from '@/lib/import/parseModuleToSong';
import { DEFAULT_DIGMUG } from '@/types/instrument/defaults';
import type { DigMugConfig, InstrumentConfig } from '@/types/instrument';

interface Replayer {
  HEAPU8: Uint8Array; HEAPF32: Float32Array;
  _malloc(n: number): number; _free(p: number): void;
  _dm_create(p: number, n: number, rate: number): number;
  _dm_destroy(m: number): void;
  _dm_preview_note(m: number, instrument: number, note: number): number;
  _dm_render(m: number, buf: number, frames: number): number;
}

const root = resolve(__dirname, '../../../..');
const glue = resolve(root, 'public/digmug');
const replayer = (new Function('require', '__dirname', `${readFileSync(resolve(glue, 'DigMug.js'), 'utf8').replace(/self\.location\.href/g, "'.'")}; return createDigMug;`)(createRequire(import.meta.url), glue) as
  (arg: { wasmBinary: Uint8Array }) => Promise<Replayer>)({ wasmBinary: readFileSync(resolve(glue, 'DigMug.wasm')) });

const RATE = 48000, BLOCK = 4800, BLOCKS = 40;

/** Level per 0.1 s of 4 s of the instrument's key. */
async function levels(bytes: Uint8Array, instrument: number, note = 30): Promise<number[]> {
  const m = await replayer;
  const p = m._malloc(bytes.length);
  m.HEAPU8.set(bytes, p);
  const mod = m._dm_create(p, bytes.length, RATE);
  m._free(p);
  expect(mod).not.toBe(0);
  expect(m._dm_preview_note(mod, instrument, note)).toBeTruthy();
  const buf = m._malloc(BLOCK * 8);
  const out: number[] = [];
  for (let b = 0; b < BLOCKS; b++) {
    m._dm_render(mod, buf, BLOCK);
    let sum = 0;
    for (const v of m.HEAPF32.subarray(buf >> 2, (buf >> 2) + BLOCK * 2)) sum += v * v;
    out.push(Math.sqrt(sum / (BLOCK * 2)));
  }
  m._free(buf);
  m._dm_destroy(mod);
  return out;
}

async function emptySongModule(inst: InstrumentConfig, edit: Partial<DigMugConfig> = {}): Promise<Uint8Array> {
  const out = await exportDigitalMugician(previewSong({ ...inst, digMug: { ...DEFAULT_DIGMUG, ...inst.digMug, ...edit } }));
  return new Uint8Array(await out.data.arrayBuffer());
}

async function load(path: string): Promise<{ bytes: Uint8Array; instruments: InstrumentConfig[] }> {
  const bytes = new Uint8Array(readFileSync(resolve(root, 'public/data/songs', path)));
  const song = await parseModuleToSong(new File([bytes], path.split('/')[1]));
  return { bytes, instruments: song.instruments.filter((i) => i.synthType === 'DigMugSynth') };
}

const peak = (l: number[]) => Math.max(...l);

describe('a Digital Mugician instrument with no song loaded', { timeout: 120000 }, () => {
  it.each(['digital-mugician/believe.dmu', 'digital-mugician/flight.dmu', 'digital-mugician-2/cockwise.mug', 'digital-mugician-2/snickle.mug'])('%s: every instrument has the level over time it has in the song', async (path) => {
    const { bytes, instruments } = await load(path);
    expect(instruments.length).toBeGreaterThan(3);
    const wrong: string[] = [];
    let silentInSong = 0;
    for (const inst of instruments) {
      const song = await levels(bytes, inst.digMug!.sampleIndex!);
      const own = await levels(await emptySongModule(inst), 1);
      if (peak(song) < 0.001) silentInSong++;
      const off = Math.max(...song.map((v, b) => Math.abs(v - own[b])));
      if (off > Math.max(0.0005, peak(song) * 0.02)) wrong.push(`${inst.digMug!.sampleIndex}: song ${peak(song).toFixed(4)}, own ${peak(own).toFixed(4)}, off by ${off.toFixed(4)}`);
    }
    console.log(`[MEASURED] ${path}: ${instruments.length - wrong.length} of ${instruments.length} the same, ${silentInSong} silent in the song; ${wrong.join(' | ')}`);
    expect(wrong).toEqual([]);
  });

  it('an edited volume and arpeggio are heard', async () => {
    const { instruments } = await load('digital-mugician/believe.dmu');
    const inst = instruments.find((i) => i.digMug!.sampleIndex === 11)!; // its wave effect does not fade the wave out;
    expect(peak(await levels(await emptySongModule(inst, { volume: 0 }), 1))).toBeLessThan(0.001);
    const loud = await levels(await emptySongModule(inst, { volume: 48 }), 1);
    expect(loud[BLOCKS - 1]).toBeGreaterThan(0.01);
    const bytes = await emptySongModule(inst, { arpTable: [0, 4, 7, 0, 4, 7, 0, 4] });
    // The arpeggio table is the module's last 256 bytes; the first free row is 1 or the instrument's own.
    const table = Array.from(bytes.subarray(-256));
    const rows = Array.from({ length: 8 }, (_, r) => table.slice(r * 32, r * 32 + 32).join());
    expect(rows).toContain(Array.from({ length: 4 }, () => [0, 4, 7, 0, 4, 7, 0, 4]).flat().join());
  });

  it('a sample looped from its start keeps its loop', async () => {
    const pcmData = Uint8Array.from({ length: 64 }, (_, i) => (i < 32 ? 100 : 156));
    const inst = { id: 1, name: 'LOOP', type: 'synth', synthType: 'DigMugSynth' } as InstrumentConfig;
    const own = await levels(await emptySongModule(inst, { pcmData, loopStart: 0, loopLength: 64 }), 1);
    expect(own[BLOCKS - 1]).toBeGreaterThan(0.01);
  });
});
