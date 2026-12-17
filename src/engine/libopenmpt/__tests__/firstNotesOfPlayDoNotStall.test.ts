// @vitest-environment node
/**
 * The first notes of every Play stuttered (owner, 2026-10-23). The engine posted 'enableOsc'
 * 150 ms after play(), while the song was already audible, and the worklet's handler parsed the
 * whole module once per channel for the oscilloscopes on the audio thread: 21-27 ms for this
 * 4-channel XM against a 2.67 ms render quantum. The scopes are now built at song open
 * ('prebuildOsc'), one module per render quantum while nothing plays, and the paused 'load' takes
 * them before 'playReady'; an 'enableOsc' for a module whose scopes exist builds nothing.
 *
 * The hardest bug fixed in DEViLBOX so far (owner): both halves are guarded here.
 *
 * Real worklet + real libopenmpt wasm + a real song, driven the way the engine drives it.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

type Msg = { data: { cmd: string; val?: unknown } };
type Proc = {
  handleMessage_: (m: Msg) => void;
  process: (i: unknown[], o: Float32Array[][], p: Record<string, unknown>) => boolean;
  createOscModule_: (sync?: boolean) => void;
  createOscInstance_: (...a: unknown[]) => unknown;
  port: { postMessage: (m: { cmd: string }) => void };
  channels: number;
  oscModules: unknown[] | null;
};

const song = readFileSync(resolve(__dirname, '../../../../public/data/songs/xm/flo boarding - level 1.xm'));
const songBuffer = (): ArrayBuffer => song.buffer.slice(song.byteOffset, song.byteOffset + song.byteLength) as ArrayBuffer;

/** Counts the per-channel scope builds (one module parse per channel each). */
function countScopeBuilds(p: Proc): { builds: number } {
  const counter = { builds: 0 };
  const build = p.createOscModule_.bind(p);
  p.createOscModule_ = (sync) => { counter.builds++; build(sync); };
  return counter;
}

function render(p: Proc, quanta: number): void {
  for (let i = 0; i < quanta; i++) p.process([], [[new Float32Array(128), new Float32Array(128)]], {});
}

/** Counts the per-channel module parses (one each). */
function countParses(p: Proc): { n: number } {
  const counter = { n: 0 };
  const inst = p.createOscInstance_.bind(p);
  p.createOscInstance_ = (...a) => { counter.n++; return inst(...a); };
  return counter;
}

/** Song open: the engine posts the bytes, the worklet builds one scope per quantum while stopped. */
function openSong(p: Proc, idleQuanta = 8): void {
  p.handleMessage_({ data: { cmd: 'prebuildOsc', val: songBuffer() } });
  render(p, idleQuanta);
}

describe('the first notes of a Play', () => {
  let Ctor!: new (o: unknown) => Proc;

  beforeAll(async () => {
    const g = globalThis as Record<string, unknown>;
    g.AudioWorkletProcessor = class { port = { postMessage: () => {}, onmessage: null }; };
    g.registerProcessor = (_n: string, c: unknown) => { Ctor = c as typeof Ctor; };
    g.sampleRate = 48000;
    g.currentTime = 0;
    const workletPath: string = '../../../../public/chiptune3/chiptune3.worklet.js';
    await import(/* @vite-ignore */ workletPath);
    for (let i = 0; i < 100 && !g.__libopenmptWarmup; i++) await new Promise((r) => setTimeout(r, 100));
  }, 60000);

  it('the per-channel scopes exist when the paused load answers playReady', () => {
    const p = new Ctor({});
    const scopesAtReply: Array<number | null> = [];
    p.port.postMessage = (m) => {
      if (m.cmd === 'playReady') scopesAtReply.push(p.oscModules ? p.oscModules.length : null);
    };
    openSong(p);
    p.handleMessage_({ data: { cmd: 'load', val: songBuffer() } });

    expect(p.channels).toBe(4);
    expect(scopesAtReply, 'the scopes must be built before playReady, while nothing renders').toEqual([4]);
  }, 60000);

  it('a scope request while the song plays builds nothing, so the output never stalls', () => {
    const p = new Ctor({});
    const scopes = countScopeBuilds(p);
    openSong(p);
    p.handleMessage_({ data: { cmd: 'load', val: songBuffer() } });
    expect(scopes.builds, 'the paused load takes the scopes once').toBe(1);

    p.handleMessage_({ data: { cmd: 'unpause' } });
    render(p, 60);
    const built = p.oscModules;
    p.handleMessage_({ data: { cmd: 'enableOsc' } });
    render(p, 60);

    expect(scopes.builds, 'an enableOsc while playing parsed the module again on the audio thread').toBe(1);
    expect(p.oscModules, 'the scopes were replaced while playing').toBe(built);
  }, 60000);

  it('the scopes come back after a disableOsc', () => {
    const p = new Ctor({});
    openSong(p);
    p.handleMessage_({ data: { cmd: 'load', val: songBuffer() } });
    p.handleMessage_({ data: { cmd: 'disableOsc' } });
    expect(p.oscModules).toBeNull();
    p.handleMessage_({ data: { cmd: 'enableOsc' } });
    expect(p.oscModules?.length).toBe(4);
  }, 60000);

  // XM-PLAY-DELAY (owner 2026-12-16): the scope parse is one module per channel (1.24 s for a 28-channel XM),
  // and every Play Song of the unchanged song paid it again before the first sample. A stop keeps the set for the
  // next load of the same bytes.
  it('a second Play of the same song reuses the scopes instead of parsing the module again', () => {
    const p = new Ctor({});
    const parses = countParses(p);
    openSong(p);
    p.handleMessage_({ data: { cmd: 'load', val: songBuffer() } });
    expect(parses.n).toBe(4);
    p.handleMessage_({ data: { cmd: 'unpause' } });
    render(p, 60);
    p.handleMessage_({ data: { cmd: 'stop' } });
    p.handleMessage_({ data: { cmd: 'load', val: songBuffer() } });
    expect(parses.n, 'the second load parsed the scopes again').toBe(4);
    expect(p.oscModules?.length).toBe(4);
  }, 60000);

  // XM-SCOPE-PREBUILD (owner 2026-12-16): the first Play Song after open still waited for the scope parse
  // (1.27 s for a 28-channel XM). The scopes build at song open, one module per quantum while stopped, so
  // the first load parses nothing, and no parse ever runs while the song is audible.
  it('the first Play after open parses no scope module on its path, and none while it plays', () => {
    const p = new Ctor({});
    const parses = countParses(p);
    openSong(p);
    expect(parses.n, 'the idle quanta after open build every scope').toBe(4);
    p.handleMessage_({ data: { cmd: 'load', val: songBuffer() } });
    expect(parses.n, 'the first load parsed the module for the scopes').toBe(4);
    expect(p.oscModules?.length).toBe(4);
  }, 60000);

  it('a Play during the build parses the missing scopes in the silent load, so every channel has one, and none while it plays', () => {
    // Owner 2026-12-18: channel 4 of a 4-channel MOD had no scope for the whole play.
    const p = new Ctor({}) as Proc & { modulePtr: number; oscModules: Array<{ modulePtr: number }> | null };
    const parses = countParses(p);
    const frames: Int16Array[][] = [];
    p.port.postMessage = (m) => { if (m.cmd === 'oscData') frames.push((m as unknown as { channels: Int16Array[] }).channels); };
    openSong(p, 2);
    expect(parses.n).toBe(2);
    p.handleMessage_({ data: { cmd: 'load', val: songBuffer() } });
    expect(parses.n, 'the load parsed only the missing scopes').toBe(4);
    expect(p.oscModules?.length).toBe(4);
    p.handleMessage_({ data: { cmd: 'setOrderRow', val: { o: 0, r: 32 } } });
    p.handleMessage_({ data: { cmd: 'unpause' } });
    (globalThis as Record<string, unknown>).currentTime = 1; // past the 30 fps send gate
    render(p, 60);
    expect(parses.n, 'a scope parse ran while the song played').toBe(4);
    expect(frames.length, 'no scope frame was sent').toBeGreaterThan(0);
    for (const ch of frames[frames.length - 1]) expect(ch.length, 'a channel had no scope data').toBe(256);
    const lib = (globalThis as unknown as { __libopenmpt: { _openmpt_module_get_current_row: (m: number) => number } }).__libopenmpt;
    const main = lib._openmpt_module_get_current_row(p.modulePtr);
    expect(main, 'the start seek was lost').toBeGreaterThanOrEqual(32);
    for (const m of p.oscModules!) expect(lib._openmpt_module_get_current_row(m.modulePtr)).toBe(main);
  }, 60000);
});
