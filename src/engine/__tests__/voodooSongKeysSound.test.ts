/**
 * VSS-KEYS-SILENT (owner, 2026-12-23): every instrument of silkworm.vss was labelled "UADE" and silent on the keyboard.
 * The import replaced the replayer's own keyboard voice by UADEEditableSynth, which has no key. The voice must stay, play
 * the open song (not the template), play the instrument the grid numbers, and play the pitch the grid names.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { parseModuleToSong } from '@/lib/import/parseModuleToSong';
import { getInstrumentSynthInfo } from '@/constants/synthCategories/helpers';
import { registerFormatStore } from '@/stores/storeAccess';
import { xmNoteToMidi } from '@/lib/xmConversions';
import { VOODOO_PERIODS, voodooNoteForIndex } from '@/lib/import/formats/voodooSupremeGrid';
import { VoodooEngine } from '../voodoo/VoodooEngine';
import { InstrumentKeys } from '../wasm/afterVoiceSetup';
import { WholeSongKeyboardSynth, aimWholeSongKeyboard } from '../wholeSongKeyboard/WholeSongKeyboardSynth';
import type { TrackerSong } from '@/engine/TrackerReplayer';

vi.mock('@/utils/audio-context', async (orig) => ({
  ...(await orig<typeof import('@/utils/audio-context')>()),
  getDevilboxAudioContext: () => ({ createGain: () => ({ gain: { value: 1 }, connect: () => {}, disconnect: () => {} }) }),
}));

const ROOT = resolve(__dirname, '../../..');
const RATE = 44100;
const FRAMES = 8192;

interface VoodooModule {
  HEAPU8: Uint8Array;
  _malloc(n: number): number;
  _free(p: number): void;
  _vs_create(data: number, size: number, rate: number): number;
  _vs_destroy(h: number): void;
  _vs_key(h: number, inst: number, period: number): number;
  _vs_render(h: number, out: number, frames: number): number;
  _vs_get_instrument_count(h: number): number;
}

async function loadWasm(): Promise<VoodooModule> {
  const src = readFileSync(resolve(ROOT, 'public/voodoo/Voodoo.js'), 'utf8');
  const factory = new Function('self', `${src}\n;return createVoodoo;`)({ location: { href: 'file:///vs/' } });
  return factory({ wasmBinary: readFileSync(resolve(ROOT, 'public/voodoo/Voodoo.wasm')) });
}

function fileBytes(path: string): ArrayBuffer {
  const b = readFileSync(resolve(ROOT, path));
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
}

/** What the worklet does with the messages of VoodooEngine, on the real wasm. */
class Worklet {
  handle = 0;
  loaded: number[] = [];
  keys: { instrument: number; period: number }[] = [];
  private readonly m: VoodooModule;
  constructor(m: VoodooModule) { this.m = m; }
  postMessage(msg: { type: string; moduleData?: ArrayBuffer; instrument?: number; period?: number }): void {
    if (msg.type === 'loadModule') {
      const data = new Uint8Array(msg.moduleData!);
      const p = this.m._malloc(data.length);
      this.m.HEAPU8.set(data, p);
      if (this.handle) this.m._vs_destroy(this.handle);
      this.handle = this.m._vs_create(p, data.length, RATE);
      this.m._free(p);
      this.loaded.push(data.length);
    } else if (msg.type === 'noteOn') {
      this.keys.push({ instrument: msg.instrument!, period: msg.period! });
      this.m._vs_key(this.handle, msg.instrument!, msg.period!);
    } else if (msg.type === 'noteOff') {
      this.m._vs_key(this.handle, msg.instrument ?? -1, 0);
    }
  }
  render(): Float32Array {
    const p = this.m._malloc(FRAMES * 8);
    this.m._vs_render(this.handle, p, FRAMES);
    const st = new Float32Array(this.m.HEAPU8.buffer, p, FRAMES * 2);
    const mono = Float32Array.from({ length: FRAMES }, (_, i) => st[i * 2] + st[i * 2 + 1]);
    this.m._free(p);
    return mono;
  }
}

const rms = (x: Float32Array): number => Math.sqrt(x.reduce((s, v) => s + v * v, 0) / x.length);

/** How well `x` repeats after `lag` samples, best within 2 percent (the table period is rounded, some waves have vibrato); 1 = exactly. */
function repeats(x: Float32Array, lag: number): number {
  let best = 0;
  for (let l = Math.floor(lag * 0.98); l <= Math.ceil(lag * 1.02); l++) {
    let ab = 0, aa = 0, bb = 0;
    for (let i = 0; i + l < x.length; i++) { ab += x[i] * x[i + l]; aa += x[i] * x[i]; bb += x[i + l] * x[i + l]; }
    best = Math.max(best, ab / Math.sqrt(aa * bb || 1));
  }
  return best;
}

const settle = (): Promise<void> => new Promise((r) => setTimeout(r, 0));

const SONGS = ['public/data/songs/voodoo-supreme/silkworm.vss', 'public/data/songs/voodoo/voo8.vss'];

describe('Voodoo Supreme song instruments on the keyboard', () => {
  let wasm: VoodooModule;
  let worklet: Worklet;
  beforeEach(async () => {
    wasm = await loadWasm();
    worklet = new Worklet(wasm);
    const engine = Object.assign(Object.create(VoodooEngine.prototype) as VoodooEngine, {
      workletNode: { port: worklet }, output: { connect: () => {}, disconnect: () => {} }, _keyModule: null, _keySource: null, keys: new InstrumentKeys('test'),
    });
    vi.spyOn(VoodooEngine, 'getInstance').mockReturnValue(engine);
  });
  afterEach(() => { vi.restoreAllMocks(); registerFormatStore(null); });

  const open = async (path: string): Promise<TrackerSong> => {
    const song = await parseModuleToSong(new File([fileBytes(path)], path.split('/').pop()!));
    registerFormatStore({ getState: () => song });
    return song;
  };

  it.each(SONGS)('%s: every instrument sounds, at the pitch of its notes in the song', async (path) => {
    const song = await open(path);
    expect(new Set(song.instruments.map((i) => i.synthType))).toEqual(new Set(['VoodooWasmSynth']));
    expect(song.instruments.map((i) => getInstrumentSynthInfo(i).shortName)).not.toContain('UADE');
    expect(song.instruments.map((i) => i.name).filter(Boolean)).toEqual([]);

    const first = new Map<number, number>();
    for (const p of song.patterns) for (const ch of p.channels) for (const c of ch.rows) {
      if (c.instrument && c.note > 0 && c.note < 97 && !first.has(c.instrument)) first.set(c.instrument, c.note);
    }
    expect(first.size).toBeGreaterThan(1);

    const synth = new WholeSongKeyboardSynth('VoodooWasmSynth');
    const rows: string[] = [];
    const levels: number[] = [];
    for (const [id, note] of [...first].sort((a, b) => a[0] - b[0])) {
      const inst = song.instruments.find((i) => i.id === id)!;
      aimWholeSongKeyboard(synth, inst);
      synth.triggerAttack(xmNoteToMidi(note)!);
      await settle();
      const out = worklet.render();
      const level = rms(out);
      levels.push(level);
      // Each instrument has its own voice: end this one before the next is measured.
      synth.triggerRelease();
      await settle();
      for (let i = 0; i < 20; i++) worklet.render();
      const { period } = worklet.keys.at(-1)!;
      const shift = inst.metadata?.keyNoteShift ?? 0;
      const index = VOODOO_PERIODS.reduce((best, p, i) => (Math.abs(p - period) < Math.abs(VOODOO_PERIODS[best] - period) ? i : best), 0);
      expect(voodooNoteForIndex(index, shift), `instrument ${id}`).toBe(note);
      // A wave voice loops 32 bytes, so its sound repeats at that length of the period. Measured after the attack.
      const rep = shift ? repeats(out.subarray(3000), (RATE * 32 * period) / 3546895) : 1;
      if (path.includes('silkworm')) expect(rep, `instrument ${id} pitch`).toBeGreaterThan(0.85);
      rows.push(`${id}: note ${note} shift ${inst.metadata?.keyNoteShift} period ${period} rms ${level.toFixed(4)} repeats ${rep.toFixed(3)}`);
    }
    console.log(`${path}\n${rows.join('\n')}`);
    expect(worklet.loaded).toEqual([fileBytes(path).byteLength]); // the open song, once; not the template
    expect(wasm._vs_get_instrument_count(worklet.handle)).toBe(first.size);
    expect(Math.min(...levels)).toBeGreaterThan(0.002);
  });
});
