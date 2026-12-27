/**
 * A standalone Steve Turner instrument (no song) plays from the shipped template module through the real
 * replayer WASM: the template is loaded and paused (loadPreviewModule), the instrument's config is written
 * into slot 0 (SteveTurnerSynth standalone path), so a key sounds and an edit is heard.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createRequire } from 'node:module';
import { ST_PARAM_IDS, ST_TEMPLATE_URL } from '../stParams';
import { DEFAULT_STEVE_TURNER } from '@/types/instrument/defaults';
import type { SteveTurnerConfig } from '@/types/instrument/exotic';

interface StModule {
  HEAPU8: Uint8Array; HEAPF32: Float32Array;
  _malloc(n: number): number; _free(p: number): void;
  _player_set_sample_rate(r: number): void;
  _player_load(p: number, n: number): number;
  _player_pause(): void;
  _player_set_instrument_param(inst: number, id: number, v: number): void;
  _player_note_on(inst: number, note: number, vel: number): void;
  _player_note_off(): void;
  _player_render(buf: number, frames: number): number;
}

const root = resolve(__dirname, '../../../..');

async function loadWasm(): Promise<StModule> {
  const dir = resolve(root, 'public/steveturner');
  const factory = new Function('require', '__dirname', `${readFileSync(resolve(dir, 'SteveTurner.js'), 'utf8')}; return createSteveTurner;`)(createRequire(import.meta.url), dir) as
    (arg: { instantiateWasm: (imports: WebAssembly.Imports, done: (i: WebAssembly.Instance) => void) => object }) => Promise<StModule>;
  // The build exports no HEAP views: take the memory from the instance
  let memory: WebAssembly.Memory | null = null;
  const m = await factory({
    instantiateWasm: (imports, done) => {
      void WebAssembly.instantiate(readFileSync(resolve(dir, 'SteveTurner.wasm')), imports).then(({ instance }) => {
        memory = instance.exports.memory as WebAssembly.Memory;
        done(instance);
      });
      return {};
    },
  });
  Object.defineProperty(m, 'HEAPU8', { get: () => new Uint8Array(memory!.buffer) });
  Object.defineProperty(m, 'HEAPF32', { get: () => new Float32Array(memory!.buffer) });
  return m;
}

function keyRms(m: StModule, cfg: SteveTurnerConfig, blocks = 16): number {
  for (const [k, id] of Object.entries(ST_PARAM_IDS) as Array<[keyof SteveTurnerConfig, number]>) m._player_set_instrument_param(0, id, cfg[k]);
  m._player_note_on(0, 36, 127); // MIDI 60 - 24, as SteveTurnerSynth maps a key
  const frames = 1024;
  const buf = m._malloc(frames * 8);
  let sum = 0, n = 0;
  for (let b = 0; b < blocks; b++) {
    const got = m._player_render(buf, frames);
    const out = m.HEAPF32.subarray(buf >> 2, (buf >> 2) + got * 2);
    for (const v of out) { sum += v * v; n++; }
  }
  m._free(buf);
  m._player_note_off();
  return n ? Math.sqrt(sum / n) : 0;
}

async function templateModule(): Promise<StModule> {
  const m = await loadWasm();
  m._player_set_sample_rate(44100);
  const image = new Uint8Array(readFileSync(resolve(root, 'public', ST_TEMPLATE_URL.slice(1))));
  const p = m._malloc(image.length);
  m.HEAPU8.set(image, p);
  m._player_load(p, image.length);
  m._free(p);
  m._player_pause();
  return m;
}

describe('Steve Turner standalone template preview', () => {
  it('plays a key from the template and an edit changes it', async () => {
    const m = await templateModule();
    const base = keyRms(m, DEFAULT_STEVE_TURNER);
    const edited = keyRms(m, { ...DEFAULT_STEVE_TURNER, sampleIdx: 1 });
    console.log(`[st] rms default=${base.toFixed(4)} edited=${edited.toFixed(4)}`);
    expect(base).toBeGreaterThan(0.005);
    expect(Math.abs(base - edited)).toBeGreaterThan(0.1 * base);
  });

  // With no initial delay the sample plays once at full level and is over before these segments run; with one it loops.
  it.each<[string, Partial<SteveTurnerConfig>]>([
    ['env1Duration', { env1Duration: 40 }], ['env1Delta', { env1Delta: 8 }], ['env2Delta', { env2Delta: -2 }],
    ['oscCount', { oscCount: 20 }], ['decayDelta', { decayDelta: -1 }],
  ])('%s is heard once the initial delay is 1', async (_name, edit) => {
    const looped = { ...DEFAULT_STEVE_TURNER, initDelay: 1 };
    const base = keyRms(await templateModule(), looped, 170);
    expect(Math.abs(keyRms(await templateModule(), { ...looped, ...edit }, 170) - base)).toBeGreaterThan(0.01 * base);
  });
});
