/**
 * SID-POSITION-JUMP: a click on a position moved the rows but not the sound on WebSID, as emu_seek_position is an
 * empty function there. The real backends and the real player run here: what is heard after a seek must be what a
 * straight run plays at that time.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { runInThisContext } from 'node:vm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

vi.mock('@stores/useNotificationStore', () => ({ notify: { error: vi.fn(), success: vi.fn(), warning: vi.fn() } }));

import { C64SIDEngine } from '../../C64SIDEngine';
import { ScriptNodePlayerEngine } from '../engines/ScriptNodePlayerEngine';

const RATE = 48000;
const BUFFER = 1024;
const dir = resolve(__dirname, '../../../../public/deepsid');
const tune = new Uint8Array(readFileSync(resolve(__dirname, '../../../../public/data/songs/sid/hubbard-commando.sid')));

interface Producer { onaudioprocess: ((e: object) => void) | null }
let producer: Producer | null = null;
const node = () => ({ connect() {}, disconnect() {}, gain: { value: 1 }, frequency: { value: 0 }, fftSize: 0, frequencyBinCount: 1 });
class FakeContext {
  sampleRate = RATE; state = 'running'; currentTime = 0; destination = {};
  createScriptProcessor() { const p = { ...node(), bufferSize: BUFFER, onaudioprocess: null }; producer = p; return p; }
  createGain = node;
  createAnalyser = node;
  createBufferSource() { return { ...node(), start() {}, stop() {}, buffer: null }; }
  createBuffer() { return { getChannelData: () => new Float32Array(1) }; }
  resume = async () => {};
}

/** The app's engine around this one, as the replayer reaches it. */
function around(engine: ScriptNodePlayerEngine): C64SIDEngine {
  const sid = new C64SIDEngine(tune);
  Reflect.set(sid, 'engine', engine);
  return sid;
}

const load = (file: string) => runInThisContext(readFileSync(resolve(dir, file), 'utf8'), { filename: file });

/** The next seconds of the player's own output. */
function listen(seconds: number): Float32Array {
  const blocks = Math.round((seconds * RATE) / BUFFER);
  const heard = new Float32Array(blocks * BUFFER);
  for (let b = 0; b < blocks; b++) {
    const out = [new Float32Array(BUFFER), new Float32Array(BUFFER)];
    producer!.onaudioprocess!({ outputBuffer: { numberOfChannels: 2, length: BUFFER, getChannelData: (c: number) => out[c] } });
    heard.set(out[0], b * BUFFER);
  }
  return heard;
}

const peak = (x: Float32Array) => x.reduce((top, v) => Math.max(top, Math.abs(v)), 0);

function correlation(a: Float32Array, straight: Float32Array, at: number, n: number): number {
  let ab = 0, aa = 0, bb = 0;
  for (let i = 0; i < n; i++) { const x = a[i], y = straight[at + i]; ab += x * y; aa += x * x; bb += y * y; }
  return ab / Math.sqrt(aa * bb || 1);
}

/** How alike this sound and the straight run at that time are, best place within 50 ms. */
function likeStraight(heard: Float32Array, straight: Float32Array, seconds: number): number {
  let best = { at: 0, alike: -1 };
  for (let at = Math.max(0, seconds * RATE - 2400); at <= seconds * RATE + 2400; at++) {
    const alike = correlation(heard, straight, at, 24000);
    if (alike > best.alike) best = { at, alike };
  }
  return correlation(heard, straight, best.at, heard.length);
}

/** The loudness of each 5 ms, without its mean. */
function loudness(x: Float32Array): Float32Array {
  const step = RATE / 200;
  const levels = Float32Array.from({ length: Math.floor(x.length / step) }, (_, i) => Math.sqrt(x.subarray(i * step, (i + 1) * step).reduce((sum, v) => sum + v * v, 0) / step));
  const mean = levels.reduce((sum, v) => sum + v, 0) / levels.length;
  return levels.map((v) => v - mean);
}

/** The same by loudness: libsidplayfp starts its chip and clock at another phase each time, so two
 *  straight runs lie up to 25 ms apart and are 0.83 to 0.9 alike (measured on 5 runs). */
function likeStraightLoudness(heard: Float32Array, straight: Float32Array, seconds: number): number {
  let best = -1;
  for (let shift = -10; shift <= 10; shift++) {
    const at = Math.max(0, seconds * RATE + (shift * RATE) / 200);
    const [a, b] = [loudness(heard), loudness(straight.subarray(at, at + heard.length))];
    best = Math.max(best, correlation(a, b, 0, a.length));
  }
  return best;
}

beforeAll(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.stubGlobal('alert', (text: string) => { throw new Error(text); });
  vi.stubGlobal('AudioContext', FakeContext);
  vi.stubGlobal('WASM_SEARCH_PATH', '/deepsid/');
  vi.stubGlobal('fetch', async (url: string) => new Response(readFileSync(resolve(dir, String(url).split('/').pop()!)), { headers: { 'content-type': 'application/wasm' } }));
  load('scriptprocessor_player.min.js');
});
afterAll(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe.each([['websid', 'backend_websid.js', likeStraight, 0.99], ['websidplay', 'backend_websidplay.js', likeStraightLoudness, 0.75]] as const)('%s', (type, backend, alike, enough) => {
  beforeAll(() => { load(backend); });
  it('sounds after a seek as a straight run does at that time: ahead, back, and from a start', async () => {
    const start = async () => {
      const engine = new ScriptNodePlayerEngine(tune, type, { bufferSize: BUFFER });
      await engine.init(null);
      await engine.play(new FakeContext() as unknown as AudioContext);
      return engine;
    };
    let engine = await start();
    let sid = around(engine);
    const straight = listen(50);
    expect(peak(straight)).toBeGreaterThan(0.01);
    engine.stop();
    await engine.play(new FakeContext() as unknown as AudioContext);
    listen(6);
    expect(alike(listen(6), straight, 6)).toBeGreaterThan(enough); // two straight runs: what the measure can reach
    for (const target of [40, 12]) {
      expect(sid.seek(target)).toBe(true);
      expect.soft(peak(listen(0.1).subarray(2 * BUFFER))).toBe(0); // silent, and the callback does not run the tune
      await sid.whenSeeked();
      const heard = listen(6);
      expect.soft(alike(heard, straight, target)).toBeGreaterThan(enough);
    }
    engine.stop();
    engine = await start();
    sid = around(engine);
    expect(sid.seek(25)).toBe(true);
    await sid.whenSeeked();
    expect.soft(alike(listen(6), straight, 25)).toBeGreaterThan(enough);
    // A newer seek takes over from a running one.
    sid.seek(45);
    sid.seek(8);
    await sid.whenSeeked();
    expect.soft(alike(listen(6), straight, 8)).toBeGreaterThan(enough);
    engine.dispose();
  }, 120000);

  it('still sounds after many clicks in a row, also when the clicks keep it silent for longer than 5 s', async () => {
    const song = new Uint8Array(readFileSync(resolve(__dirname, '../../../../public/data/songs/sid/eco-fog-goattracker2.sid')));
    const engine = new ScriptNodePlayerEngine(song, type, { bufferSize: BUFFER });
    await engine.init(null);
    await engine.play(new FakeContext() as unknown as AudioContext);
    listen(3);
    const audible = () => { listen(0.1); expect.soft(peak(listen(2))).toBeGreaterThan(0.01); };
    for (const target of [31, 61, 153, 61, 61, 31]) { // positions 4, 8 and 20
      const t0 = performance.now();
      expect(engine.seek(target)).toBe(true);
      await engine.whenSeeked();
      console.info(`${type} seek ${target}: ${Math.round(performance.now() - t0)} ms`);
      audible();
    }
    for (const target of [61, 31, 100, 61, 8, 61, 31]) {
      expect(engine.seek(target)).toBe(true);
      await new Promise((r) => setTimeout(r, 20));
      listen(1); // the output runs on while the tune runs silently
    }
    await engine.whenSeeked();
    audible();
    // Ahead only, without the fresh start a click back gives: their player pauses itself after 5 s of silence.
    engine.seek(8);
    await engine.whenSeeked();
    audible();
    for (const target of [61, 100, 130, 150, 170, 190, 200]) {
      expect(engine.seek(target)).toBe(true);
      await new Promise((r) => setTimeout(r, 20));
      listen(1);
    }
    await engine.whenSeeked();
    audible();
    engine.pause(); // the user's own pause stays, in both directions
    for (const target of [210, 31]) {
      engine.seek(target);
      await engine.whenSeeked();
      expect.soft(peak(listen(1))).toBe(0);
    }
    engine.resume();
    audible();
    engine.seek(400); // past the end of the song: the tune goes round
    await engine.whenSeeked();
    audible();
    engine.dispose();
  }, 120000);
});
