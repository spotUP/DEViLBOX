/**
 * The pad's two processors, run by calling process() on the shipped worklet file:
 * the beat looper (loop, reverse, tempo change, tape stop) and the limiter's ceiling.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const RATE = 48000;
const QUANTUM = 128;

interface FakePort {
  onmessage: ((e: { data: unknown }) => void) | null;
  listeners: ((e: { data: unknown }) => void)[];
  addEventListener(type: string, fn: (e: { data: unknown }) => void): void;
  start(): void;
  postMessage(data: unknown): void;
}
interface Processor {
  port: FakePort;
  process(inputs: Float32Array[][], outputs: Float32Array[][]): boolean;
}

const registered = new Map<string, new (options?: unknown) => Processor>();

function send(p: Processor, data: unknown): void {
  p.port.onmessage?.({ data });
  for (const fn of p.port.listeners) fn({ data });
}

/** Push `signal` through `p` (mono in, both channels fed); returns the left output. */
function run(p: Processor, signal: Float32Array, record?: Float32Array): Float32Array {
  const out = new Float32Array(signal.length);
  for (let at = 0; at + QUANTUM <= signal.length; at += QUANTUM) {
    const block = signal.subarray(at, at + QUANTUM);
    const outputs = [[new Float32Array(QUANTUM), new Float32Array(QUANTUM)]];
    const inputs = [[block, block]];
    if (record) { const r = record.subarray(at, at + QUANTUM); inputs.push([r, r]); }
    p.process(inputs, outputs);
    out.set(outputs[0][0], at);
  }
  return out;
}

/** A signal where every sample tells its own index, so a replayed slice can be located. */
const counter = (length: number, from = 0): Float32Array => Float32Array.from({ length }, (_, i) => (from + i) / 100000);
const indexOf = (v: number): number => Math.round(v * 100000);

beforeAll(() => {
  const g = globalThis as unknown as Record<string, unknown>;
  g.sampleRate = RATE;
  g.AudioWorkletProcessor = class {
    port: FakePort = {
      onmessage: null,
      listeners: [],
      addEventListener(_type, fn) { this.listeners.push(fn); },
      start() { /* a real port starts delivering here */ },
      postMessage() { /* nothing listens */ },
    };
  };
  g.registerProcessor = (name: string, cls: new (options?: unknown) => Processor) => { registered.set(name, cls); };
  // The idle gate first, as in the app: it is what makes a dropped processor stop.
  for (const file of ['idle-gate.js', 'xy-pad.worklet.js']) {
    new Function(readFileSync(join(process.cwd(), 'public/worklets', file), 'utf8'))();
  }
});

const looper = (): Processor => new (registered.get('xy-beat-looper')!)();
const limiter = (): Processor => new (registered.get('xy-pad-limiter')!)();
const space = (): Processor => new (registered.get('xy-pad-space')!)();

describe('X/Y pad beat looper', () => {
  it('passes its input through untouched while off', () => {
    const signal = counter(RATE / 4);
    const whole = signal.subarray(0, Math.floor(signal.length / QUANTUM) * QUANTUM);
    expect(Array.from(run(looper(), whole))).toEqual(Array.from(whole));
  });

  it('replays the last beat fraction over and over, and follows a tempo change during the loop', () => {
    const p = looper();
    const second = QUANTUM * 375;
    run(p, counter(second));
    send(p, { type: 'set', on: true, mode: 'loop', seconds: 0.25, dir: 1, speed: 1 });
    const out = run(p, counter(second, second));
    const length = RATE / 4;
    // Mid-slice samples come from the quarter second before the touch, in order, with period `length`.
    for (const n of [2000, 5000, 11000]) {
      expect(indexOf(out[n])).toBe(second - length + n);
      expect(out[n + length]).toBe(out[n]);
      expect(out[n + 2 * length]).toBe(out[n]);
    }
    // The song speeds up to double tempo: the same touch now loops half the length.
    send(p, { type: 'set', seconds: 0.125 });
    const faster = run(p, counter(second, 2 * second));
    for (const n of [9000, 20000]) {
      expect(faster[n + length / 2]).toBe(faster[n]);
      expect(indexOf(faster[n])).toBeGreaterThanOrEqual(second - length / 2);
      expect(indexOf(faster[n])).toBeLessThan(second);
    }
    // Let go: the live input is back after the crossfade.
    send(p, { type: 'set', on: false });
    const live = run(p, counter(second, 3 * second));
    expect(indexOf(live[1000])).toBe(3 * second + 1000);
  });

  it('plays the slice backward for reverse', () => {
    const p = looper();
    const second = QUANTUM * 375;
    run(p, counter(second));
    send(p, { type: 'set', on: true, mode: 'loop', seconds: 0.25, dir: -1, speed: 1 });
    const out = run(p, counter(second, second));
    expect(indexOf(out[2000])).toBe(second - 1 - 2000);
    expect(indexOf(out[2001])).toBe(second - 1 - 2001);
  });

  it('records its second input when one is connected', () => {
    const p = looper();
    const second = QUANTUM * 375;
    run(p, new Float32Array(second), counter(second));
    send(p, { type: 'set', on: true, mode: 'loop', seconds: 0.25, dir: 1, speed: 1 });
    const out = run(p, new Float32Array(second), counter(second, second));
    expect(indexOf(out[5000])).toBe(second - RATE / 4 + 5000);
  });

  it('plays the music until a whole slice is recorded when touched too early', () => {
    const p = looper();
    const start = QUANTUM * 10;
    run(p, counter(start, 100));
    send(p, { type: 'set', on: true, mode: 'loop', seconds: 0.25, dir: 1, speed: 1 });
    const out = run(p, counter(RATE, 100 + start));
    expect(indexOf(out[5000])).toBe(100 + start + 5000);
    const length = RATE / 4;
    expect(out[30000 + length]).toBe(out[30000]);
    expect(indexOf(out[30000])).toBeGreaterThan(0);
  });

  it('repeats the last hit, not the gap after it', () => {
    const p = looper();
    const second = QUANTUM * 375;
    const signal = new Float32Array(second);
    signal.fill(0.5, second - 14000, second - 12500);
    run(p, signal);
    send(p, { type: 'set', on: true, mode: 'loop', seconds: 0.125, dir: 1, speed: 1 });
    expect(Math.max(...run(p, new Float32Array(second)).subarray(6000, 12000))).toBeCloseTo(0.5, 3);
  });

  it('slice picker: plays the n-th slice back from the touch', () => {
    const p = looper();
    const second = QUANTUM * 375;
    run(p, counter(second));
    send(p, { type: 'set', on: true, mode: 'loop', seconds: 0.125, dir: 1, speed: 1, slice: 3 });
    const length = RATE / 8;
    const out = run(p, counter(second, second));
    expect(indexOf(out[2000])).toBe(second - 3 * length + 2000);
    expect(out[2000 + length]).toBe(out[2000]);
    send(p, { type: 'set', slice: 1 });
    const last = run(p, counter(second, 2 * second));
    expect(indexOf(last[20000])).toBeGreaterThanOrEqual(second - length);
    expect(indexOf(last[20000])).toBeLessThan(second);
  });

  it('break loop: every pass slows down as far as the brake says and starts again', () => {
    const p = looper();
    const second = QUANTUM * 375;
    run(p, counter(second));
    send(p, { type: 'set', on: true, mode: 'loop', seconds: 0.25, dir: 1, speed: 1, brake: 0.5 });
    const length = RATE / 4;
    const out = run(p, counter(second, second));
    // Half way through a pass the head has lost a quarter of half the way: n - brake * n * n / (2 * length).
    const n = length / 2;
    expect(Math.abs(indexOf(out[n]) - (second - length + n - (0.5 * n * n) / (2 * length)))).toBeLessThanOrEqual(2);
    expect(out[n + length]).toBeCloseTo(out[n], 4);
  });

  it('rewind: runs backward faster and faster up to the top speed', () => {
    const p = looper();
    const second = QUANTUM * 375;
    run(p, counter(second));
    send(p, { type: 'set', on: true, mode: 'loop', seconds: 0.5, dir: -1, speed: 3, glide: 0.1 });
    const out = run(p, counter(second, second));
    const stepAt = (n: number): number => (out[n] - out[n + 10]) * 10000; // samples back per sample out
    expect(stepAt(1000)).toBeGreaterThan(1);
    expect(stepAt(1000)).toBeLessThan(1.5);
    expect(stepAt(RATE / 4 + 500)).toBeCloseTo(3, 1); // 0.2 s to gain two speeds
  });

  it('grain shifter: repeats a short grain and takes a new one every length', () => {
    const p = looper();
    const second = QUANTUM * 375;
    run(p, counter(second));
    send(p, { type: 'set', on: true, mode: 'grain', seconds: 0.25, grain: 0.05 });
    const every = RATE / 4;
    const grain = RATE / 20;
    const out = run(p, counter(second, second));
    expect(Math.abs(indexOf(out[1000]) - (second - grain + 1000))).toBeLessThanOrEqual(1);
    expect(out[1000 + grain]).toBe(out[1000]);
    expect(out[1000 + 3 * grain]).toBe(out[1000]);
    // The next grain is the newest sound then: it kept recording.
    expect(Math.abs(indexOf(out[every + 1000]) - (second + every - grain + 1000))).toBeLessThanOrEqual(1);
    send(p, { type: 'set', on: false });
    expect(indexOf(run(p, counter(second, 2 * second))[1000])).toBe(2 * second + 1000);
  });

  it('slows to silence for a tape stop and comes back', () => {
    const p = looper();
    const second = QUANTUM * 375;
    const tone = Float32Array.from({ length: second }, (_, i) => Math.sin((2 * Math.PI * 440 * i) / RATE));
    run(p, tone);
    send(p, { type: 'set', on: true, mode: 'tape', speed: 0, glide: 0.2 });
    const out = run(p, tone);
    expect(Math.max(...out.subarray(0, 2000).map(Math.abs))).toBeGreaterThan(0.5);
    expect(Math.max(...out.subarray(RATE / 2).map(Math.abs))).toBe(0);
    send(p, { type: 'set', on: false });
    const back = run(p, tone);
    expect(Array.from(back.subarray(1000, 1100))).toEqual(Array.from(tone.subarray(1000, 1100)));
  });

  it('stops running when it is dropped', () => {
    for (const p of [looper(), limiter(), space()]) {
      const block = [[new Float32Array(QUANTUM), new Float32Array(QUANTUM)]];
      expect(p.process(block, [[new Float32Array(QUANTUM), new Float32Array(QUANTUM)]])).toBe(true);
      send(p, { type: 'dispose' });
      expect(p.process(block, [[new Float32Array(QUANTUM), new Float32Array(QUANTUM)]])).toBe(false);
    }
  });
});

describe('X/Y pad space', () => {
  const level = (a: Float32Array, from: number, to: number): number => {
    let sum = 0;
    for (let i = from; i < to; i++) sum += a[i] * a[i];
    return 10 * Math.log10(sum / (to - from) + 1e-20);
  };
  const tone = (hz: number, seconds: number): Float32Array => Float32Array.from({ length: RATE * seconds }, (_, i) => 0.25 * Math.sin((2 * Math.PI * hz * i) / RATE));
  /** A 10 ms burst of a 1 kHz tone, then silence. */
  const burst = (seconds: number): Float32Array => {
    const a = new Float32Array(RATE * seconds);
    a.set(tone(1000, 0.01));
    return a;
  };

  it('repeats on the time it is given, each repeat quieter, and holds no dry sound', () => {
    const p = space();
    send(p, { type: 'set', seconds: 0.25 });
    const out = run(p, burst(2)); // run() feeds the echo input only
    const at = (seconds: number): number => level(out, RATE * seconds, RATE * seconds + 480);
    expect(at(0)).toBeLessThan(-100);
    expect(at(0.25)).toBeGreaterThan(-40);
    expect(at(0.75)).toBeGreaterThan(-55);
    expect(at(0.75)).toBeLessThan(at(0.25) - 6);
  });

  it('rings on as a reverb and then falls silent and stops computing', () => {
    const p = space() as Processor & { idle: boolean };
    const signal = burst(8);
    const out = new Float32Array(signal.length);
    for (let at = 0; at + QUANTUM <= signal.length; at += QUANTUM) {
      const block = signal.subarray(at, at + QUANTUM);
      const outputs = [[new Float32Array(QUANTUM), new Float32Array(QUANTUM)]];
      p.process([[], [block, block]], outputs); // the reverb input only
      out.set(outputs[0][0], at);
    }
    expect(level(out, RATE * 0.1, RATE * 0.5)).toBeGreaterThan(-60);
    expect(level(out, RATE * 1, RATE * 1.5)).toBeLessThan(level(out, RATE * 0.1, RATE * 0.5) - 15);
    expect(level(out, RATE * 7, RATE * 8)).toBeLessThan(-190);
    expect(p.idle).toBe(true);
  });

  it('keeps the lows of the music out of the space', () => {
    const through = (hz: number): number => level(run(space(), tone(hz, 2)), RATE, RATE * 2);
    expect(through(60)).toBeLessThan(through(1000) - 15);
    expect(through(12000)).toBeLessThan(through(1000) - 4);
  });
});

describe('X/Y pad limiter', () => {
  it('leaves a signal under the ceiling exactly as it is', () => {
    const signal = Float32Array.from({ length: QUANTUM * 40 }, (_, i) => 0.8 * Math.sin(i / 20));
    expect(Array.from(run(limiter(), signal))).toEqual(Array.from(signal));
  });

  it('keeps four slots at full feedback under the ceiling', () => {
    // Four echoes in series, each feeding all of its output back: the level doubles per pass.
    const p = limiter();
    let worst = 0;
    let level = 0.5;
    for (let pass = 0; pass < 200; pass++) {
      const block = Float32Array.from({ length: QUANTUM }, (_, i) => level * Math.sin(i / 3 + pass));
      const out = run(p, block);
      for (const v of out) worst = Math.max(worst, Math.abs(v));
      level = Math.min(1e6, level * 1.2 ** 4);
    }
    expect(level).toBe(1e6);
    expect(worst).toBeLessThanOrEqual(0.8901);
    expect(worst).toBeGreaterThan(0.5);
  });

  it('lets no broken sample through', () => {
    const block = new Float32Array(QUANTUM).fill(NaN);
    expect(Array.from(run(limiter(), block)).every((v) => v === 0)).toBe(true);
  });
});
