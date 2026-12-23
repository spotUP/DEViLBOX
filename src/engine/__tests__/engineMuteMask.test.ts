// @vitest-environment node
/**
 * Channel mute of the engines that got a mask on 2026-12-22, on one real song each and the shipped
 * WASM: a mask with every channel is the untouched song, a mask with none is silence, and for a
 * channel c the song without c plus c alone is the whole song. That last sum is what shows that
 * muting c removes c and leaves the others as they were.
 *
 * QSF is not here: the repository has no QSF song. The only AXS song sounds on one channel, so it
 * proves that a mute silences, not that it leaves other channels alone.
 */
import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync } from 'fs';
import { resolve } from 'path';
import { buildPmdGrid } from '@/lib/import/formats/PMDGrid';
import { pmdDriverMask } from '@/engine/pmdmini/pmdDriverMask';

const ROOT = resolve(__dirname, '../../..');
const RATE = 44100;
const ALL = 0xffffffff;

type Fn = (...args: number[]) => number;
type Wasm = Record<string, Fn>;
interface Loaded { fn: Wasm; memory: () => ArrayBuffer }

/** Runs a worklet bundle as in a worker and keeps hold of its memory, which some bundles do not export. */
async function loadBundle(path: string, factoryName: string): Promise<Loaded> {
  let memory: WebAssembly.Memory | undefined;
  const wasm = {
    ...Object.fromEntries(Object.getOwnPropertyNames(WebAssembly).map((k) => [k, Reflect.get(WebAssembly, k)])),
    instantiate: async (binary: BufferSource, imports: WebAssembly.Imports) => {
      const made = await WebAssembly.instantiate(binary, imports);
      memory = Object.values(made.instance.exports).find((e): e is WebAssembly.Memory => e instanceof WebAssembly.Memory);
      return made;
    },
  };
  const self = { location: { href: 'file:///engine/' } };
  // The builds with assertions ask globalThis for the two array types.
  const scope = { Int32Array, Float64Array, WorkerGlobalScope: function WorkerGlobalScope() {}, TextDecoder, self };
  const names = ['self', 'globalThis', 'WorkerGlobalScope', 'WebAssembly', 'process', 'window', 'document', 'importScripts'];
  const factory = new Function(...names, `${readFileSync(resolve(ROOT, `public/${path}.js`), 'utf8')}\n;return ${factoryName};`)(
    self, scope, scope.WorkerGlobalScope, wasm, undefined, undefined, undefined, () => {});
  const fn = (await factory({ wasmBinary: readFileSync(resolve(ROOT, `public/${path}.wasm`)) })) as Wasm;
  return { fn, memory: () => memory!.buffer };
}

interface Engine {
  bundle: string; factory: string; prefix: string; song: string; channels: number;
  /** Largest RMS of whole - (without c + c alone), relative to c alone. */
  residual: number;
  seconds?: number;
  /** Channels left out of the sum check: an instrument that computes its sound from the others' mix. */
  readsMix?: number;
  open: (l: Loaded, ptr: number, size: number) => number;
  setMask?: (l: Loaded, mask: number) => void;
  sample?: 's16';
  before?: (l: Loaded) => void;
}

const put = (l: Loaded, bytes: Uint8Array): number => {
  const ptr = l.fn._malloc(bytes.length);
  new Uint8Array(l.memory()).set(bytes, ptr);
  return ptr;
};
const read = (song: string): Uint8Array => new Uint8Array(readFileSync(song.startsWith('/') ? song : resolve(ROOT, song)));
const openAtRate = (prefix: string) => (l: Loaded, ptr: number, size: number) => l.fn[`_${prefix}_open`](ptr, size, RATE);

const PMD_SONG = 'public/data/songs/pmd/ah01.m';
const pmdNames = (): string[] => {
  const bytes = read(PMD_SONG);
  return (buildPmdGrid(bytes)?.patterns[0]?.channels ?? []).map((c) => c.name ?? '');
};

const ENGINES: Record<string, Engine> = {
  KdmReplayer: {
    bundle: 'kdm/Kdm', factory: 'createKdm', prefix: 'kdm', song: 'public/data/songs/ken-silverman-kdm/kdmsong.kdm', channels: 16, residual: 0.01,
    before: (l) => { const bank = read('public/data/songs/ken-silverman-kdm/waves.kwv'); l.fn._kdm_set_bank(put(l, bank), bank.length); },
    open: (l, ptr, size) => l.fn._kdm_open(ptr, size),
  },
  PieceReplayer: { bundle: 'piece/Piece', factory: 'createPiece', prefix: 'piece', song: 'public/data/songs/pmd/piece-ff-prelude.pmd', channels: 4, residual: 0.01, open: openAtRate('piece') },
  AxsReplayer: { bundle: 'axs/Axs', factory: 'createAxs', prefix: 'axs', song: 'public/templates/axs.axs', channels: 8, residual: 0.01, open: openAtRate('axs') },
  T0astReplayer: { bundle: 't0ast/T0ast', factory: 'createT0ast', prefix: 't0ast', song: 'public/data/songs/t0ast/BeRo - popcorn.t0ast', channels: 8, residual: 0.01, open: openAtRate('t0ast') },
  BeRoTrackerReplayer: { bundle: 'berotracker/BeRoTracker', factory: 'createBeRoTracker', prefix: 'brt', song: 'public/data/songs/berotracker/wonderful-dream-landscapes.brt', channels: 16, residual: 0.01, open: openAtRate('brt') },
  BuzReplayer: { bundle: 'buz/Buz', factory: 'createBuz', prefix: 'buz', song: 'public/templates/buzzic.buz2', channels: 16, residual: 0.01, readsMix: 1 << 3, // instrument 4 runs opcode 17
     open: (l, ptr, size) => l.fn._buz_open(ptr, size) },
  MaxTrax: { bundle: 'maxtrax/Maxtrax', factory: 'createMaxtrax', prefix: 'maxtrax', song: 'public/data/songs/maxtrax/contraptionzack-march.mxtx', channels: 8, residual: 0.01, open: (l, ptr, size) => (l.fn._maxtrax_load(ptr, size, 0) === 0 ? 1 : 0) },
  Pmdmini: {
    bundle: 'pmdmini/Pmdmini', factory: 'createPmdmini', prefix: 'pmdmini_wasm', song: PMD_SONG, channels: 6, residual: 0.01, sample: 's16',
    before: (l) => { l.fn._pmdmini_wasm_init(RATE); },
    // The driver plays 15 us of sound for each chip register it writes. A muted part writes less, so the others start
    // a few samples earlier: not audible, but the samples no longer add up. Without that wait they do.
    open: (l, ptr, size) => {
      const ok = l.fn._pmdmini_wasm_load(ptr, size) === 0 ? 1 : 0;
      for (const chip of ['fm', 'ssg', 'rhythm', 'adpcm']) l.fn[`_set${chip}wait`](0);
      return ok;
    },
    setMask: (l, mask) => { const m = pmdDriverMask(pmdNames(), mask); l.fn._pmdmini_wasm_set_mute_mask(m.parts, m.drums, m.chipDrums); },
  },
};

const rms = (pcm: Float32Array): number => Math.sqrt(pcm.reduce((sum, v) => sum + v * v, 0) / Math.max(1, pcm.length));

async function renderSong(e: Engine, mask: number | null): Promise<Float32Array> {
  const l = await loadBundle(e.bundle, e.factory);
  e.before?.(l);
  // Before the song opens, as the worklet does it: the mask has to outlive a load.
  if (mask !== null) (e.setMask ?? ((m: Loaded, bits: number) => { m.fn[`_${e.prefix}_set_mute_mask`](bits); }))(l, mask);
  const song = read(e.song);
  expect(e.open(l, put(l, song), song.length), 'the song opens').toBe(1);
  const CHUNK = 512;
  const out = l.fn._malloc(CHUNK * 8);
  const pcm = new Float32Array(RATE * (e.seconds ?? 8) * 2);
  for (let at = 0; at + CHUNK * 2 <= pcm.length; at += CHUNK * 2) {
    l.fn[`_${e.prefix}_render`](out, CHUNK);
    if (e.sample === 's16') pcm.set(Float32Array.from(new Int16Array(l.memory(), out, CHUNK * 2), (v) => v / 32768), at);
    else pcm.set(new Float32Array(l.memory(), out, CHUNK * 2), at);
  }
  return pcm;
}

describe('engine channel mute', () => {
  for (const [name, e] of Object.entries(ENGINES)) {
    it.skipIf(e.song.startsWith('/') && !existsSync(e.song))(`${name} silences one channel and leaves the others`, async () => {
      const whole = await renderSong(e, null);
      expect(rms(whole)).toBeGreaterThan(0.001);
      const open = await renderSong(e, ALL);
      expect(rms(open.map((v, i) => v - whole[i])), 'a full mask changes nothing').toBe(0);
      expect(rms(await renderSong(e, 0)), 'an empty mask is silence').toBe(0);

      const summed = (ALL & ~(e.readsMix ?? 0)) >>> 0;
      const sum = e.readsMix ? await renderSong(e, summed) : whole;
      let heard = 0;
      for (let c = 0; c < e.channels && heard < 2; c++) {
        if (!(summed & (1 << c))) continue;
        const alone = await renderSong(e, (1 << c) >>> 0);
        if (rms(alone) < 0.0005) continue;
        const without = await renderSong(e, (summed & ~(1 << c)) >>> 0);
        const rest = rms(sum.map((v, i) => v - without[i] - alone[i])) / rms(alone);
        console.log(`[mute] ${name} ch${c + 1}: whole=${rms(whole).toFixed(4)} alone=${rms(alone).toFixed(4)} without=${rms(without).toFixed(4)} residual=${rest.toExponential(2)}`);
        const hasOthers = rms(sum.map((v, i) => v - alone[i])) > 0.0005;
        if (hasOthers) expect(rms(without), 'the others still sound').toBeGreaterThan(0.0005);
        expect(rest, 'without c + c alone = whole').toBeLessThan(e.residual);
        heard++;
      }
      expect(heard).toBeGreaterThan(0);
    }, 120_000);
  }
});
