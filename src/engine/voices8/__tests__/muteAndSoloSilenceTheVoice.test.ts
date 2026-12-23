/**
 * Owner 2026-12-20: "i cant solo or mute channels in 8 voices format".
 *
 * Voices8Engine had no setMuteMask, so the mixer registry never sent it a mask. This runs the whole route: the mixer
 * store's mute and solo, the registry, the engine, and the real worklet with the real WASM. The worklet's main output is
 * compared with the sum of the voices that voices8_render_voices gives for the channels that must sound.
 */
import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import { readFileSync } from 'fs';
import { resolve } from 'path';
import { useMixerStore, muteRegistryReady } from '@/stores/useMixerStore';
import { Voices8Engine } from '../Voices8Engine';

const ROOT = resolve(__dirname, '../../../..');
const read = (p: string) => { const b = readFileSync(resolve(ROOT, p)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer; };
const N = 128;
const BLOCKS = 6000; // 16 s: positions 1 and 2, every channel sounds
const LEFT = [0, 1, 6, 7]; // AUD0 + AUD3

interface Proc { handleMessage(d: unknown): Promise<void>; process(i: unknown, o: Float32Array[][]): boolean; voiceBufs: Float32Array[] }

async function makeProc(): Promise<Proc> {
  let P!: new () => Proc;
  const g = globalThis as Record<string, unknown>;
  g.AudioWorkletProcessor = class { port = { postMessage: (m: { type?: string; message?: string }) => { if (m.type === 'error') throw new Error(m.message); } }; };
  g.sampleRate = 48000;
  g.registerProcessor = (_n: string, c: new () => Proc) => { P = c; };
  for (const f of ['worklets/channel-outputs.js', 'voices8/Voices8.worklet.js']) (0, eval)(readFileSync(resolve(ROOT, 'public', f), 'utf8'));
  const p = new P();
  const versions = Object.getOwnPropertyDescriptor(process, 'versions')!;
  Object.defineProperty(process, 'versions', { value: {}, configurable: true }); // Emscripten must not take its Node path
  try {
    await p.handleMessage({ type: 'init', wasmBinary: read('public/voices8/Voices8.wasm'), jsCode: readFileSync(resolve(ROOT, 'public/voices8/Voices8.js'), 'utf8') });
  } finally { Object.defineProperty(process, 'versions', versions); }
  await p.handleMessage({ type: 'loadModule', moduleData: read('public/data/songs/8 Voices/Demo-SongI') });
  return p;
}

/** The song's real engine object on the real worklet: only the AudioWorkletNode between them is replaced. */
function connect(p: Proc): Voices8Engine {
  const engine = Object.create(Voices8Engine.prototype) as Voices8Engine;
  Object.assign(engine, { workletNode: { port: { postMessage: (d: unknown) => { void p.handleMessage(d); } } }, _disposed: false, _slotMasks: new Map(), _muteMask: null });
  (Voices8Engine as unknown as { instance: Voices8Engine }).instance = engine;
  return engine;
}

/** Largest difference between the main output and the sum of the `audible` voices, and each voice's own energy. */
function render(p: Proc, audible: number[]) {
  let worst = 0, heard = 0, dub = 0;
  const energy = new Array(8).fill(0);
  for (let b = 0; b < BLOCKS; b++) {
    const out = Array.from({ length: 37 }, () => [new Float32Array(N), new Float32Array(N)]);
    p.process([], out);
    for (let i = 0; i < N; i++) {
      let l = 0, r = 0;
      for (let c = 0; c < 8; c++) {
        const v = p.voiceBufs[c][i];
        energy[c] += v * v;
        if (audible.includes(c)) { if (LEFT.includes(c)) l += v; else r += v; }
      }
      worst = Math.max(worst, Math.abs(out[0][0][i] - l), Math.abs(out[0][1][i] - r));
      heard += out[0][0][i] ** 2 + out[0][1][i] ** 2;
      dub += out[5 + 1][0][i] ** 2;
    }
  }
  return { worst, heard, energy, dub };
}

const others = (c: number) => [0, 1, 2, 3, 4, 5, 6, 7].filter((x) => x !== c);

describe('8 Voices: channel mute and solo', () => {
  beforeAll(async () => { await muteRegistryReady; }, 60_000);
  beforeEach(() => { useMixerStore.getState().resetChannelStrips(); });

  it('every channel of the song sounds in the measured part, and unmuted is the whole mix', async () => {
    const p = await makeProc();
    connect(p).play();
    const r = render(p, [0, 1, 2, 3, 4, 5, 6, 7]);
    for (let c = 0; c < 8; c++) expect(r.energy[c], `channel ${c + 1}`).toBeGreaterThan(0.01);
    expect(r.worst).toBeLessThan(1e-5);
  });

  it.each([0, 1, 2, 3, 4, 5, 6, 7])('mute of channel index %i takes out that voice and no other; solo leaves only it', async (c) => {
    const p = await makeProc();
    connect(p).play();
    useMixerStore.getState().setChannelMute(c, true);
    expect(render(p, others(c)).worst).toBeLessThan(1e-5);
    useMixerStore.getState().setChannelMute(c, false);
    useMixerStore.getState().setChannelSolo(c, true);
    await p.handleMessage({ type: 'stop' });
    await p.handleMessage({ type: 'play' });
    const solo = render(p, [c]);
    expect(solo.worst).toBeLessThan(1e-5);
    expect(solo.heard).toBeGreaterThan(0.01);
  });

  it('a mute set before play holds through play, stop and play, and silences the dub send too', async () => {
    const p = await makeProc();
    const engine = connect(p);
    useMixerStore.getState().setChannelMute(1, true);
    await p.handleMessage({ type: 'dubChannelEnable', channel: 1 });
    for (let i = 0; i < 2; i++) {
      engine.play();
      const r = render(p, others(1));
      expect(r.energy[1]).toBeGreaterThan(0.01);
      expect(r.worst).toBeLessThan(1e-5);
      expect(r.dub).toBe(0);
      engine.stop();
    }
  });
});
