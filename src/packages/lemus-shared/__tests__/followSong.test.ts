/**
 * The song's start, tempo and stop reach a drum machine's own sequencer: the transport store, LemusDrumSynth, the real worklet and
 * the unit's wasm in one line. The unit is an HR-16 with a program of our own (lemus-wasm/tools/test-programs.json) that strikes the
 * same sound at every MIDI clock, so what comes out repeats itself 24 times a quarter note.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { startWorklet, type WorkletProc } from '@/engine/__tests__/workletHarness';
import { BLOCK, RATE, peak, testProgram } from '@/engine/lemus/__tests__/lemusMachineRig';
import { useTransportStore } from '@stores/useTransportStore';
import { HR16 } from '../../lemus-hr16/machine';
import { LemusDrumSynth } from '../LemusDrumSynth';
import { lemusValues } from '../machine';

/** Noise that dies away in the sound ROMs' places, in the order and the sizes the machine asks for */
const image = (): Uint8Array => {
  const files = HR16.roms!.files, whole = new Uint8Array(files.reduce((n, f) => n + f.size, 0));
  let at = files[0].size, x = 1;
  whole.set(testProgram('hr16', files[0].size));
  for (const { size } of files.slice(1)) {
    for (let i = 0; i < size; i++) {
      x ^= x << 13; x ^= x >>> 17; x ^= x << 5;
      whole[at + i] = i % 4096 < 4090 ? Math.round((((x >>> 8) & 0xffff) / 0xffff * 2 - 1) * 120 * (1 - (i % 4096) / 4096)) & 0xff || 1 : 0x80;
    }
    at += size;
  }
  return whole;
};

vi.mock('@engine/mame/MAMEROMStore', async (real) => ({ ...await real<object>(), loadROM: async () => image() }));
vi.mock('@engine/audio/loadOnce', async (real) => ({ ...await real<object>(), addWorkletModuleOnce: async () => { /* the worklet runs here */ } }));
vi.mock('@engine/audio/workletKeepalive', async (real) => ({ ...await real<object>(), connectKeepalive: () => { /* no graph */ } }));
vi.mock('@/utils/audio-context', async (real) => ({
  ...await real<object>(),
  getDevilboxAudioContext: () => ({ sampleRate: 48000, currentTime: 0, createGain: () => ({}) }),
}));

let worklet: WorkletProc | null = null;
const file = (path: string) => readFileSync(resolve('public', path.replace(/^\//, '')));

/** The node's port is the real worklet's: what either posts, the other gets */
class Node {
  port = {
    onmessage: null as ((e: { data: unknown }) => void) | null,
    postMessage: (message: unknown) => { this.sent = this.sent.then(async () => { await (await this.rig).send(message); }); },
  };
  private sent: Promise<void> = Promise.resolve();
  private readonly rig = startWorklet('lemus', 'Lemus', undefined, 'hr16').then((rig) => {
    worklet = rig.proc;
    (rig.proc.port as { postMessage: (m: unknown) => void }).postMessage = (data) => this.port.onmessage?.({ data });
    return rig;
  });
  connect(): void { /* no graph */ }
  disconnect(): void { /* no graph */ }
}

const render = (seconds: number): Float32Array => {
  const blocks = Math.ceil((seconds * RATE) / BLOCK), out = new Float32Array(blocks * BLOCK);
  for (let b = 0; b < blocks; b++) {
    const pair = [new Float32Array(BLOCK), new Float32Array(BLOCK)];
    worklet!.process([[]], [pair]);
    out.set(pair[0], b * BLOCK);
  }
  return out;
};
/** How much of the sound comes again after `lag` seconds, 1 for all of it */
const again = (x: Float32Array, lag: number): number => {
  const near = Math.round(lag * RATE);
  let best = 0;
  for (let shift = near - 40; shift <= near + 40; shift++) {
    let both = 0, a = 0, b = 0;
    for (let i = 0; i + shift < x.length; i++) { both += x[i] * x[i + shift]; a += x[i] ** 2; b += x[i + shift] ** 2; }
    best = Math.max(best, both / Math.sqrt(a * b));
  }
  return best;
};
const settle = () => new Promise((done) => setTimeout(done, 30));
const clock = (bpm: number) => 60 / bpm / 24;

describe('a drum machine follows the song', () => {
  let synth: LemusDrumSynth;
  const open = async (sync: number) => {
    const params = lemusValues(HR16, undefined);
    params[HR16.params.findIndex((p) => p.key === 'sync')] = sync;
    synth = new LemusDrumSynth(HR16, { params }, { instrumentId: 1 });
    await synth.ensureInitialized();
    for (let i = 0; i < 100 && !(synth as unknown as { isInitialized: boolean }).isInitialized; i++) await settle();
    await settle();
    render(0.5); // the program starts
  };

  beforeEach(() => {
    vi.stubGlobal('AudioWorkletNode', Node);
    vi.stubGlobal('fetch', async (path: string) => {
      const data = file(path);
      return { ok: true, status: 200, arrayBuffer: async () => data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength), text: async () => data.toString('utf8') };
    });
    useTransportStore.setState({ isPlaying: false, bpm: 125 });
  });
  afterEach(() => { synth.dispose(); worklet = null; vi.unstubAllGlobals(); useTransportStore.setState({ isPlaying: false, bpm: 125 }); });

  it('starts with it, keeps its tempo, takes a new one, and stops with it', async () => {
    await open(1);
    expect(peak(render(0.5)), 'before the song').toBeLessThan(1e-3);

    useTransportStore.setState({ isPlaying: true });
    await settle();
    render(0.1);
    const at125 = render(0.5);
    expect(peak(at125)).toBeGreaterThan(0.01);
    expect(again(at125, clock(125)), 'a strike a clock at 125').toBeGreaterThan(0.8);
    expect(again(at125, clock(90)), 'and none at the clock of 90').toBeLessThan(0.5);

    useTransportStore.setState({ bpm: 90 });
    await settle();
    render(0.1);
    const at90 = render(0.5);
    expect(again(at90, clock(90)), 'a strike a clock at 90').toBeGreaterThan(0.8);
    expect(again(at90, clock(125))).toBeLessThan(0.5);

    useTransportStore.setState({ isPlaying: false });
    await settle();
    render(0.5);
    expect(peak(render(0.5)), 'after the song').toBeLessThan(1e-3);
  }, 60_000);

  it('joins a song that plays already', async () => {
    useTransportStore.setState({ isPlaying: true, bpm: 100 });
    await open(1);
    render(2.4); // to the next bar at the latest
    expect(again(render(0.5), clock(100))).toBeGreaterThan(0.8);
  }, 60_000);

  it('stands still with Sync to Song off', async () => {
    await open(0);
    useTransportStore.setState({ isPlaying: true });
    await settle();
    expect(peak(render(1))).toBeLessThan(1e-3);
  }, 60_000);
});
