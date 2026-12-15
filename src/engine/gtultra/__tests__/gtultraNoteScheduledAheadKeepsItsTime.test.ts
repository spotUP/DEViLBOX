/**
 * A note scheduled ahead keeps its time on the GTUltra synth. The synth dropped the `time` argument of
 * triggerAttack/triggerRelease and the worklet keyed the SID channel on message arrival, so a main-thread stall
 * delivered pattern rows late and bunched. The synth must send the time (and the channel it chose, so a queued
 * noteOff reaches the channel of its noteOn) and the real worklet must hold the note until the host frame it is
 * due, rendering the block in segments so it keys at that frame.
 *
 * The worklet runs as the real public/gtultra/GTUltra.worklet.js in a stand-in AudioWorkletGlobalScope (its
 * import of the shared queue is inlined) with a recording stand-in for the WASM exports.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

vi.mock('tone', () => ({ getContext: () => ({ rawContext: { createGain: () => ({ gain: { value: 0 } }) } }) }));
vi.mock('@/stores/useGTUltraStore', () => ({ useGTUltraStore: { getState: () => ({ engine: testEngine.current }) } }));
vi.mock('../../../stores/useGTUltraStore', () => ({ useGTUltraStore: { getState: () => ({ engine: testEngine.current }) } }));
import { inlineWorkletImports } from '@/engine/__tests__/workletHarness';
import { GTUltraSynth } from '@/engine/gtultra/GTUltraSynth';
import { GTUltraEngine } from '@/engine/gtultra/GTUltraEngine';
import { SIDDubSynths } from '@/engine/dub/SIDDubSynths';

const testEngine = vi.hoisted(() => ({ current: null as unknown }));

const ROOT = resolve(__dirname, '../../../..');
const RATE = 48000;
const BLOCK = 128;

type Proc = {
  port: { onmessage: ((e: { data: unknown }) => unknown) | null };
  process: (inputs: unknown[], outputs: Float32Array[][]) => boolean;
  [k: string]: unknown;
};
type Keyed = { ev: string; ch: number; note?: number; at: number };

const g = globalThis as Record<string, unknown>;
let now = 0;
beforeEach(() => {
  now = 0;
  Object.defineProperty(g, 'currentTime', { get: () => now, configurable: true });
  g.sampleRate = RATE;
});
afterEach(() => {
  delete g.currentTime;
  delete g.sampleRate;
});

function wired() {
  const src = inlineWorkletImports(readFileSync(resolve(ROOT, 'public/gtultra/GTUltra.worklet.js'), 'utf8'), 'gtultra');
  let Processor!: new () => Proc;
  const scope: Record<string, unknown> = {
    AudioWorkletProcessor: class { port = { postMessage: () => {}, onmessage: null }; },
    registerProcessor: (_n: string, cls: new () => Proc) => { Processor = cls; },
  };
  new Function(...Object.keys(scope), src)(...Object.values(scope));
  const proc = new Processor();
  const keyed: Keyed[] = [];
  let rendered = 0;
  proc.ready = true;
  // A voice is already sounding, so every segment is rendered and `rendered` counts the block's frames (an idle worklet skips silent segments)
  proc.jamActive = true;
  proc._ptrL = 0;
  proc._ptrR = BLOCK * 4;
  proc.module = { HEAPU8: new Uint8Array(BLOCK * 8) };
  proc._jamNoteOn = (ch: number, note: number) => { keyed.push({ ev: 'on', ch, note, at: now + rendered / RATE }); };
  proc._jamNoteOff = (ch: number) => { keyed.push({ ev: 'off', ch, at: now + rendered / RATE }); };
  proc._render = (_l: number, _r: number, n: number) => { rendered += n; };
  proc._playTestNote = (ch: number, note: number) => { keyed.push({ ev: 'test-on', ch, note, at: now + rendered / RATE }); };
  proc._releaseNote = (ch: number) => { keyed.push({ ev: 'test-off', ch, at: now + rendered / RATE }); };
  proc._stop = () => {};
  // Position report the worklet posts after each block
  proc._getCurrentRow = () => 0;
  proc._getCurrentPos = () => 0;
  const origProcess = proc.process.bind(proc);
  const blockFrames: number[] = [];
  proc.process = (i, o) => { rendered = 0; const r = origProcess(i, o); blockFrames.push(rendered); return r; };

  // The engine and synth without their AudioWorkletNode: posted messages go to the real worklet message handler.
  const engine = Object.create(GTUltraEngine.prototype) as GTUltraEngine;
  Object.assign(engine, {
    workletNode: { port: { postMessage: (m: object) => proc.port.onmessage?.({ data: m }) } },
    context: { get currentTime() { return now; } },
  });
  testEngine.current = engine;
  const synth = new GTUltraSynth();
  return { proc, keyed, synth, engine, blockFrames };
}

function renderBlocks(proc: Proc, seconds: number) {
  const blocks = Math.ceil((seconds * RATE) / BLOCK);
  for (let b = 0; b < blocks; b++) {
    proc.process([], [[new Float32Array(BLOCK), new Float32Array(BLOCK)]]);
    now += BLOCK / RATE;
  }
}

describe('note scheduled ahead keeps its time on GTUltra', () => {
  it('rows delivered together as one burst key at their own frames', () => {
    const { proc, keyed, synth } = wired();
    renderBlocks(proc, 0.01);
    const t0 = now;
    synth.triggerAttack(62, t0 + 0.05, 0.8);
    synth.triggerRelease(62, t0 + 0.17);
    expect(keyed).toEqual([]);
    renderBlocks(proc, 0.3);
    expect(keyed.map((k) => k.ev)).toEqual(['test-on', 'test-off']);
    expect(Math.abs(keyed[0].at - (t0 + 0.05))).toBeLessThanOrEqual(1 / RATE);
    expect(Math.abs(keyed[1].at - (t0 + 0.17))).toBeLessThanOrEqual(1 / RATE);
  });

  it('a note with no time, a past time or an unusable time keys at once', () => {
    const { proc, keyed, synth } = wired();
    renderBlocks(proc, 0.01);
    synth.triggerAttack(60, undefined, 0.8);
    synth.triggerAttack(62, now - 0.02, 0.8);
    synth.triggerAttack(60, NaN, 0.8);
    expect(keyed).toHaveLength(3);
  });

  it('a queued noteOff reaches the channel its noteOn took, even after another note took the next one', () => {
    const { proc, keyed, synth } = wired();
    const other = new GTUltraSynth();
    renderBlocks(proc, 0.01);
    synth.triggerAttack(60, now + 0.05, 0.8);
    other.triggerAttack(62, now + 0.06, 0.8);
    synth.triggerRelease(60, now + 0.1);
    renderBlocks(proc, 0.3);
    const on = keyed.find((k) => k.ev === 'test-on' && k.note === 60 + 0x60)!;
    const off = keyed.find((k) => k.ev === 'test-off')!;
    expect(off.ch).toBe(on.ch);
    expect(keyed.filter((k) => k.ev === 'test-on').map((k) => k.ch)).not.toContain(undefined);
    expect(new Set(keyed.filter((k) => k.ev === 'test-on').map((k) => k.ch)).size).toBe(2);
  });

  it('releaseAll cancels the rows already sent for later', () => {
    const { proc, keyed, synth } = wired();
    renderBlocks(proc, 0.01);
    synth.triggerAttack(60, now + 0.1, 0.8);
    synth.releaseAll();
    renderBlocks(proc, 0.2);
    expect(keyed.map((k) => k.ev)).toEqual(['test-off']);
  });

  it('an idle worklet keys a note due mid-block at its frame and renders the frames after it', () => {
    const { proc, keyed, synth, blockFrames } = wired();
    proc.jamActive = false;
    renderBlocks(proc, 0.01);
    // Nothing sounds, so the silent blocks before the note are skipped
    expect(blockFrames.every((n) => n === 0)).toBe(true);
    const t0 = now;
    // 0.05 s is 2400 frames: 18 whole blocks plus 96 frames, so the note is due mid-block
    synth.triggerAttack(62, t0 + 0.05, 0.8);
    expect(keyed).toEqual([]);
    blockFrames.length = 0;
    renderBlocks(proc, 0.1);
    expect(keyed.map((k) => k.ev)).toEqual(['test-on']);
    const noteBlock = Math.floor((0.05 * RATE) / BLOCK);
    // The harness stamps a key with the frames rendered so far; an idle segment renders none, so the stamp is the block start.
    // The key's frame is proven by the frames rendered after it below.
    expect(keyed[0].at).toBeCloseTo(t0 + (noteBlock * BLOCK) / RATE, 6);
    expect(blockFrames.slice(0, noteBlock).every((n) => n === 0)).toBe(true);
    expect(blockFrames[noteBlock]).toBe(BLOCK - ((0.05 * RATE) % BLOCK));
    expect(blockFrames[noteBlock + 1]).toBe(BLOCK);
  });
});

/**
 * The SID dub one-shots (ping, snare, laser and others) released with setTimeout(durationMs), so a main-thread
 * stall stretched the hit. They now send the attack and the release with audio-clock times, and the worklet keys
 * both at their frames.
 */
describe('SID dub one-shot releases at attack plus duration on the audio clock', () => {
  it('a ping keys and releases at its frames, with no timer', () => {
    const { proc, keyed, engine } = wired();
    const dub = Object.create(SIDDubSynths.prototype) as SIDDubSynths;
    Object.assign(dub, { engine });
    renderBlocks(proc, 0.01);
    const t0 = now;
    const timer = vi.spyOn(globalThis, 'setTimeout');
    dub.firePing(0x80, 120);
    expect(timer).not.toHaveBeenCalled();
    timer.mockRestore();
    // The attack is due now, so it keys on arrival; the release waits in the worklet.
    expect(keyed.map((k) => k.ev)).toEqual(['test-on']);
    renderBlocks(proc, 0.3);
    expect(keyed.map((k) => k.ev)).toEqual(['test-on', 'test-off']);
    expect(Math.abs(keyed[1].at - (t0 + 0.12))).toBeLessThanOrEqual(1 / RATE);
  });

  it('a test note with no time keys at once, as the instrument list preview needs', () => {
    const { proc, keyed, engine } = wired();
    renderBlocks(proc, 0.01);
    engine.playTestNote(0, 0x80, 1);
    engine.releaseTestNote(0);
    expect(keyed.map((k) => k.ev)).toEqual(['test-on', 'test-off']);
  });
});

/**
 * Keyboard jam was hit and miss: a release started a 500 ms "let the envelope ring" countdown and a key pressed
 * inside it did not clear it, so the worklet stopped rendering mid-note (a key pressed just before the countdown ran
 * out sounded for a few ms or not at all). A release while another key is held did the same. The worklet keeps
 * rendering while any jam channel is keyed and counts the release tail only after the last key is up.
 */
describe('a held jam key keeps sounding', () => {
  it('a key pressed shortly after an earlier key was released renders for as long as it is held', () => {
    const { proc, synth, blockFrames } = wired();
    proc.jamActive = false;
    synth.triggerAttack(60, undefined, 0.8);
    renderBlocks(proc, 0.1);
    synth.triggerRelease(60);
    renderBlocks(proc, 0.4);
    synth.triggerAttack(62, undefined, 0.8);
    blockFrames.length = 0;
    renderBlocks(proc, 1);
    expect(blockFrames.every((n) => n === BLOCK)).toBe(true);
  });

  it('releasing one of two held keys keeps the other one rendering', () => {
    const { proc, synth, blockFrames } = wired();
    const other = new GTUltraSynth();
    proc.jamActive = false;
    synth.triggerAttack(60, undefined, 0.8);
    other.triggerAttack(64, undefined, 0.8);
    renderBlocks(proc, 0.05);
    synth.triggerRelease(60);
    blockFrames.length = 0;
    renderBlocks(proc, 1);
    expect(blockFrames.every((n) => n === BLOCK)).toBe(true);
    other.triggerRelease(64);
    renderBlocks(proc, 0.6);
    blockFrames.length = 0;
    renderBlocks(proc, 0.05);
    // The release tail ends once no key is held
    expect(blockFrames.every((n) => n === 0)).toBe(true);
  });
});
