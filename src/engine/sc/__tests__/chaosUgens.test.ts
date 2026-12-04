// @vitest-environment node
// Headless proof that public/sc/SC.wasm carries the core ChaosUGens
// (thoughts/shared/plans/2026-11-26_sc-chaos-ugens.md, phase P3).
// No sclang on this machine, so the SynthDef binary is hand-encoded here (decision D4).
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { readFileSync } from 'fs';
import { createRequire } from 'module';
import { resolve } from 'path';
import { Worker, type WorkerOptions } from 'worker_threads';
import { oscLoadSynthDef, oscNewSynth } from '../oscEncoder';

const SC_DIR = resolve(__dirname, '../../../../public/sc');
const SC_PORT = 57110;
const BLOCK = 1024;

// ---------------------------------------------------------------------------
// SynthDef file format version 2 ("SCgf"), big-endian. Only what this test needs:
// no parameters, no variants.
// ---------------------------------------------------------------------------

type Rate = 0 | 1 | 2; // ir, kr, ar
type Input = { c: number } | { u: number; o: number }; // constant value, or ugen index + output index
interface UGenSpec { name: string; rate: Rate; inputs: Input[]; outputs: Rate[]; special?: number }

function encodeSynthDef(defName: string, ugens: UGenSpec[]): Uint8Array {
  const consts: number[] = [];
  for (const u of ugens) for (const i of u.inputs) if ('c' in i && !consts.includes(i.c)) consts.push(i.c);

  const out: number[] = [];
  const dv = new DataView(new ArrayBuffer(4));
  const i8 = (v: number) => out.push(v & 0xff);
  const i16 = (v: number) => { dv.setInt16(0, v); out.push(dv.getUint8(0), dv.getUint8(1)); };
  const i32 = (v: number) => { dv.setInt32(0, v); for (let k = 0; k < 4; k++) out.push(dv.getUint8(k)); };
  const f32 = (v: number) => { dv.setFloat32(0, v); for (let k = 0; k < 4; k++) out.push(dv.getUint8(k)); };
  const pstr = (s: string) => { i8(s.length); for (const ch of s) out.push(ch.charCodeAt(0)); };

  for (const ch of 'SCgf') out.push(ch.charCodeAt(0));
  i32(2); // version
  i16(1); // one def
  pstr(defName);
  i32(consts.length); consts.forEach(f32);
  i32(0); // params
  i32(0); // param names
  i32(ugens.length);
  for (const u of ugens) {
    pstr(u.name); i8(u.rate); i32(u.inputs.length); i32(u.outputs.length); i16(u.special ?? 0);
    for (const inp of u.inputs) {
      if ('c' in inp) { i32(-1); i32(consts.indexOf(inp.c)); } else { i32(inp.u); i32(inp.o); }
    }
    u.outputs.forEach(i8);
  }
  i16(0); // variants
  return new Uint8Array(out);
}

// Out.ar(0, [LorenzL.ar(...defaults), HenonN.ar(...defaults)]): left = Lorenz, right = Henon.
const CHAOS_DEF = 'chaosProof';
const chaosDef = () => encodeSynthDef(CHAOS_DEF, [
  { name: 'LorenzL', rate: 2, outputs: [2],
    inputs: [22050, 10, 28, 2.667, 0.05, 0.1, 0, 0].map(c => ({ c })) },
  { name: 'HenonN', rate: 2, outputs: [2], inputs: [22050, 1.4, 0.3, 0, 0].map(c => ({ c })) },
  { name: 'Out', rate: 2, outputs: [], inputs: [{ c: 0 }, { u: 0, o: 0 }, { u: 1, o: 0 }] },
]);

// ---------------------------------------------------------------------------
// Headless scsynth: SC.js in Node (pthreads via worker_threads), with a fake
// AudioContext whose ScriptProcessor we pump by hand, as the browser would.
// ---------------------------------------------------------------------------

interface FakeProc { bufferSize: number; onaudioprocess?: (ev: unknown) => void; connect(): void; disconnect(): void }
interface SCNodeModule {
  callMain(args: string[]): void;
  oscDriver?: Record<number, { receive(addr: number, data: Uint8Array): void } | undefined>;
  audioDriver?: { proc: FakeProc };
  PThread?: { terminateAllThreads(): void };
}

async function bootScsynth(log: string[]): Promise<{ M: SCNodeModule; render(blocks: number): Float32Array[] }> {
  let proc: FakeProc | undefined;
  class FakeAudioContext {
    sampleRate = 48000;
    baseLatency = 0;
    destination = {};
    createScriptProcessor(bufferSize: number): FakeProc {
      proc = { bufferSize: bufferSize || BLOCK, connect() {}, disconnect() {} };
      return proc;
    }
    close() {}
  }
  const fakeWindow = { AudioContext: FakeAudioContext, navigator: {} };

  const M: Partial<SCNodeModule> & Record<string, unknown> = {
    noInitialRun: true,
    print: (t: string) => log.push(t),
    printErr: (t: string) => log.push(t),
    locateFile: (p: string) => resolve(SC_DIR, p.endsWith('.worker.js') ? 'SC.worker.js' : p.endsWith('.wasm') ? 'SC.wasm' : p),
    mainScriptUrlOrBlob: resolve(SC_DIR, 'SC.js'),
    quit: (_status: number, toThrow: unknown) => { throw toThrow; }, // never process.exit inside vitest
  };
  const ready = new Promise<void>(res => { M.onRuntimeInitialized = () => res(); });
  const src = readFileSync(resolve(SC_DIR, 'SC.js'), 'utf8');
  // package.json "type": "module" makes Node load SC.worker.js as ESM, where its
  // require() does not exist; hand Emscripten a Worker that runs the file as a script.
  const baseReq = createRequire(resolve(SC_DIR, 'SC.js'));
  class ScriptWorker extends Worker {
    constructor(file: string, opts?: WorkerOptions) { super(readFileSync(file, 'utf8'), { ...opts, eval: true }); }
    // A C++ throw on a scsynth thread (e.g. GraphDef load of a UGen the build lacks)
    // reaches Emscripten's handler, which rethrows and kills the vitest fork: log it instead.
    override emit(event: string | symbol, ...args: unknown[]): boolean {
      if (event !== 'error') return super.emit(event, ...args);
      log.push(`scsynth thread threw: ${String(args[0])}`);
      return true;
    }
  }
  const req = (id: string): unknown => id === 'worker_threads' ? { ...baseReq('worker_threads'), Worker: ScriptWorker } : baseReq(id);
  new Function('Module', 'window', 'require', '__filename', '__dirname', src)(
    M, fakeWindow, req, resolve(SC_DIR, 'SC.js'), SC_DIR,
  );
  await ready;
  const mod = M as SCNodeModule;
  try { mod.callMain(['-u', String(SC_PORT), '-D', '0', '-i', '0', '-o', '2']); } catch (e) { log.push(`callMain threw: ${String(e)}`); }
  for (let t = 0; t < 50 && !mod.audioDriver?.proc?.onaudioprocess; t++) await new Promise(r => setTimeout(r, 100));
  if (!mod.audioDriver?.proc?.onaudioprocess) throw new Error(`scsynth made no ScriptProcessor. Log:\n${log.join('\n')}`);
  const p = proc ?? mod.audioDriver.proc;

  const render = (blocks: number): Float32Array[] => {
    const chans = [new Float32Array(p.bufferSize * blocks), new Float32Array(p.bufferSize * blocks)];
    for (let b = 0; b < blocks; b++) {
      const outs = [new Float32Array(p.bufferSize), new Float32Array(p.bufferSize)];
      p.onaudioprocess!({ inputBuffer: null, outputBuffer: { numberOfChannels: 2, getChannelData: (c: number) => outs[c] } });
      outs.forEach((o, c) => chans[c].set(o, b * p.bufferSize));
    }
    return chans;
  };
  return { M: mod, render };
}

const peak = (a: Float32Array) => a.reduce((m, v) => Math.max(m, Number.isFinite(v) ? Math.abs(v) : m), 0);

describe('SynthDef v2 encoder', () => {
  it('writes the SCgf header, constants and an Out ugen in the documented layout', () => {
    const bin = encodeSynthDef('a', [
      { name: 'Out', rate: 2, outputs: [], inputs: [{ c: 0 }, { c: 0.5 }] },
    ]);
    expect(Array.from(bin)).toEqual([
      0x53, 0x43, 0x67, 0x66, // 'SCgf'
      0, 0, 0, 2, //             version 2
      0, 1, //                   1 def
      1, 0x61, //                name "a"
      0, 0, 0, 2, //             2 constants
      0, 0, 0, 0, //             0.0
      0x3f, 0, 0, 0, //          0.5
      0, 0, 0, 0, //             0 params
      0, 0, 0, 0, //             0 param names
      0, 0, 0, 1, //             1 ugen
      3, 0x4f, 0x75, 0x74, //    "Out"
      2, //                      audio rate
      0, 0, 0, 2, //             2 inputs
      0, 0, 0, 0, //             0 outputs
      0, 0, //                   special index
      0xff, 0xff, 0xff, 0xff, 0, 0, 0, 0, // constant #0
      0xff, 0xff, 0xff, 0xff, 0, 0, 0, 1, // constant #1
      0, 0, //                   0 variants
    ]);
  });
});

// Control def with stock UGens only: proves the harness itself plays sound,
// so a silent chaos def means the UGens are missing, not that the harness broke.
const SINE_DEF = 'sineProof';
const sineDef = () => encodeSynthDef(SINE_DEF, [
  { name: 'SinOsc', rate: 2, outputs: [2], inputs: [{ c: 440 }, { c: 0 }] },
  { name: 'Out', rate: 2, outputs: [], inputs: [{ c: 0 }, { u: 0, o: 0 }, { u: 0, o: 0 }] },
]);

describe('ChaosUGens in public/sc/SC.wasm', () => {
  const log: string[] = [];
  const replies: string[] = [];
  let sc: Awaited<ReturnType<typeof bootScsynth>>;
  const diag = () => `\nscsynth log:\n${log.join('\n')}\nreplies:\n${replies.join('\n')}`;

  // /d_recv finishes on a scsynth thread: keep the audio callback running and give it real time.
  async function play(def: Uint8Array, name: string, nodeId: number): Promise<Float32Array[]> {
    const osc = sc.M.oscDriver![SC_PORT]!;
    osc.receive(0, oscLoadSynthDef(def));
    for (let t = 0; t < 10; t++) { sc.render(2); await new Promise(r => setTimeout(r, 50)); }
    osc.receive(0, oscNewSynth(name, nodeId, {}));
    sc.render(4);
    return sc.render(16);
  }

  beforeAll(async () => {
    sc = await bootScsynth(log);
    // Replies (/done, /fail) come back to client port 0.
    sc.M.oscDriver![0] = { receive: (_a, data) => replies.push(new TextDecoder().decode(data).replace(/\0+/g, ' ').trim()) };
  });
  afterAll(() => sc?.M.PThread?.terminateAllThreads());

  it('harness control: a SinOsc def plays on both channels', async () => {
    const [left, right] = await play(sineDef(), SINE_DEF, 1000);
    expect(peak(left), `SinOsc silent${diag()}`).toBeGreaterThan(0.5);
    expect(peak(right), `SinOsc silent${diag()}`).toBeGreaterThan(0.5);
  });

  it('plays LorenzL and HenonN headless: both output channels non-zero', async () => {
    const [left, right] = await play(chaosDef(), CHAOS_DEF, 1001);
    expect(log.join('\n') + replies.join('\n'), diag()).not.toMatch(/not installed|FAILURE|not found|thread threw/);
    expect(peak(left), `LorenzL silent${diag()}`).toBeGreaterThan(0);
    expect(peak(right), `HenonN silent${diag()}`).toBeGreaterThan(0);
  });
});
