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

/** The audio clock every processor reads as `currentFrame`: run() moves it on. */
let frame = 0;

/** Push `signal` through `p` (mono in, both channels fed); returns the left output. */
function run(p: Processor, signal: Float32Array, record?: Float32Array): Float32Array {
  const out = new Float32Array(signal.length);
  for (let at = 0; at + QUANTUM <= signal.length; at += QUANTUM) {
    const block = signal.subarray(at, at + QUANTUM);
    const outputs = [[new Float32Array(QUANTUM), new Float32Array(QUANTUM)]];
    const inputs = [[block, block]];
    if (record) { const r = record.subarray(at, at + QUANTUM); inputs.push([r, r]); }
    (globalThis as unknown as { currentFrame: number }).currentFrame = frame;
    p.process(inputs, outputs);
    frame += QUANTUM;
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
const sum = (): Processor => new (registered.get('xy-pad-sum')!)();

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
    for (const p of [looper(), limiter(), space(), sum()]) {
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

describe('X/Y pad sum', () => {
  const tone = (level: number, quanta = 40): Float32Array => Float32Array.from({ length: QUANTUM * quanta }, (_, i) => level * Math.sin(i / 20));
  /** Input 0 is the music, input 1 what the pad lays over it; both mono, as a node hands them over. */
  const mix = (p: Processor, music: Float32Array, pad?: Float32Array): [Float32Array, Float32Array] => {
    const left = new Float32Array(music.length), right = new Float32Array(music.length);
    for (let at = 0; at < music.length; at += QUANTUM) {
      const out = [new Float32Array(QUANTUM), new Float32Array(QUANTUM)];
      p.process([[music.subarray(at, at + QUANTUM)], pad ? [pad.subarray(at, at + QUANTUM)] : []], [out]);
      left.set(out[0], at); right.set(out[1], at);
    }
    return [left, right];
  };
  const top = (a: Float32Array): number => a.reduce((m, v) => Math.max(m, Math.abs(v)), 0);

  it('leaves the music alone sample for sample, also above full scale, on both sides', () => {
    const music = tone(1.4);
    for (const side of mix(sum(), music, new Float32Array(music.length))) expect(side).toEqual(music);
    for (const side of mix(sum(), music)) expect(side).toEqual(music);
  });

  it('keeps loud music plus a loud tail under full scale, and gives the music back untouched after it', () => {
    const p = sum();
    expect(top(mix(p, tone(0.95), tone(0.89))[0])).toBeLessThanOrEqual(0.9901);
    const music = tone(0.95, 1500); // 4 s
    const back = mix(p, music)[0];
    expect(back.subarray(-QUANTUM * 40)).toEqual(music.subarray(-QUANTUM * 40));
  });

  it('plays the music alone when the pad sends a broken sample', () => {
    const music = tone(0.5);
    const p = sum();
    expect(mix(p, music, new Float32Array(music.length).fill(NaN))[0]).toEqual(music);
    expect(mix(p, music)[0]).toEqual(music);
  });
});

describe('X/Y pad sample banks', () => {
  const BEAT = RATE / 2; // 120 beats per minute, the node's tempo until it is told another
  const banks = (key: number): { p: Processor; states: () => string[] } => {
    const p = new (registered.get('xy-pad-banks')!)({ processorOptions: { key } });
    let last: string[] = [];
    p.port.postMessage = (data) => { last = (data as { states: string[] }).states; };
    send(p, { type: 'bank', bank: 3, do: 'tell' }); // a node says its states when it is made; the fake port heard that too early
    return { p, states: () => last };
  };
  const player = (key: number, settings: Record<string, unknown>): Processor => {
    const p = new (registered.get('xy-bank-player')!)({ processorOptions: { key } });
    send(p, { type: 'set', ...settings });
    return p;
  };
  const silence = (quanta: number): Float32Array => new Float32Array(QUANTUM * quanta);
  /** Bank `bank` of pad `key` holds the first beat of the counter signal. */
  const recorded = (key: number, bank = 0, play = true): ReturnType<typeof banks> => {
    const made = banks(key);
    send(made.p, { type: 'bank', bank, do: 'record' });
    run(made.p, counter(QUANTUM * 200)); // 0.53 s: the nearest whole beat has passed
    send(made.p, { type: 'bank', bank, do: 'finish', play });
    return made;
  };

  it('is silent with empty banks, and so is a bank program', () => {
    const { p, states } = banks(1);
    send(p, { type: 'set', bpm: 120 });
    expect(Array.from(run(p, counter(QUANTUM * 20))).every((v) => v === 0)).toBe(true);
    expect(states()).toEqual(['empty', 'empty', 'empty', 'empty']);
    const program = player(1, { on: true, kind: 'roll', roll: 0.25 });
    expect(Array.from(run(program, silence(20))).every((v) => v === 0)).toBe(true);
  });

  it('records to the nearest whole beat and plays the bank round and round', () => {
    const { p, states } = recorded(2);
    expect(states()).toEqual(['playing', 'empty', 'empty', 'empty']);
    const out = run(p, silence(400));
    const late = QUANTUM * 200 - BEAT; // the second press came this long after the beat: the loop is that far in, so it stays on the beat
    for (const n of [4000, 9000, 20000]) {
      expect(indexOf(out[n])).toBe(n + late);
      expect(out[n + BEAT]).toBe(out[n]);
    }
    expect(Math.abs(out[0])).toBeLessThan(1e-3); // it comes in with a ramp
    // The seam is a fade down and up, never a step.
    expect(Math.abs(out[BEAT - late - 1])).toBeLessThan(1e-3);
    expect(Math.abs(out[BEAT - late])).toBeLessThan(1e-3);
  });

  it('goes on to the next whole beat when the second press comes early, 16 beats at most', () => {
    const { p, states } = banks(3);
    send(p, { type: 'bank', bank: 1, do: 'record' });
    run(p, counter(QUANTUM * 150)); // 0.4 s: nearer to one beat than to none
    send(p, { type: 'bank', bank: 1, do: 'finish' });
    expect(states()[1]).toBe('recording');
    run(p, counter(QUANTUM * 40, QUANTUM * 150));
    expect(states()[1]).toBe('playing');
    send(p, { type: 'bank', bank: 2, do: 'record' });
    run(p, silence(Math.ceil((16 * BEAT) / QUANTUM) + 1));
    expect(states()[2]).toBe('playing'); // never ended by hand: it ends itself at 16 beats
  });

  // The song at 125 beats per minute, four beats in a bar: its second beat lies 1000 samples ahead.
  const SONG_BEAT = (RATE * 60) / 125;
  const songAhead = (p: Processor): void => send(p, { type: 'set', bpm: 125, song: { time: (frame + 1000) / RATE, beat: 1, bpm: 125, beatsPerBar: 4 } });

  it('while the song plays, a recording starts on its next beat and a bank starts on its next bar', () => {
    const { p, states } = banks(20);
    songAhead(p);
    run(p, silence(50)); // 6400 samples on: the next beat is 17640 samples away
    send(p, { type: 'bank', bank: 0, do: 'record' });
    expect(states()[0]).toBe('waiting');
    run(p, counter(QUANTUM * 320)); // to the beat, one beat of recording and a little more
    expect(states()[0]).toBe('recording');
    send(p, { type: 'bank', bank: 0, do: 'finish' });
    expect(states()[0]).toBe('playing');
    const first = Math.round((1000 + SONG_BEAT - 6400) / QUANTUM) * QUANTUM; // the sample of the input the bank begins with: the beat
    expect(indexOf(run(p, silence(29))[3600]) - 3600).toBe(QUANTUM * 320 - SONG_BEAT); // it goes on in step with the song

    send(p, { type: 'bank', bank: 0, do: 'stop' });
    run(p, silence(11)); // its fade out
    // 52480 samples on: the next bar (beat 4) is 17640 samples away
    send(p, { type: 'bank', bank: 0, do: 'play' });
    expect(states()[0]).toBe('waiting');
    const out = run(p, silence(200));
    expect(states()[0]).toBe('playing');
    expect(Array.from(out.subarray(0, 17000)).every((v) => v === 0)).toBe(true);
    const began = 19000 - (indexOf(out[19000]) - first);
    expect(Math.abs(began - (1000 + 3 * SONG_BEAT - 52480))).toBeLessThanOrEqual(QUANTUM);
  });

  it('while the song plays, a beat is as long as the beats of the song, not as its BPM says; a deck keeps its own', () => {
    const { p, states } = banks(23);
    const real = RATE * 0.38; // rows of 12 and 7 ticks at 125 BPM
    send(p, { type: 'set', bpm: 125, song: { time: frame / RATE, beat: 0, bpm: 60 / 0.38, beatsPerBar: 4 } });
    send(p, { type: 'bank', bank: 0, do: 'record' });
    run(p, counter(QUANTUM * 300)); // two beats and 1920 samples
    send(p, { type: 'bank', bank: 0, do: 'finish' });
    expect(states()[0]).toBe('playing');
    const out = run(p, silence(600));
    expect(indexOf(out[4000])).toBe(4000 + QUANTUM * 300 - 2 * real);
    expect(out[5000 + 2 * real]).toBe(out[5000]);
    expect(out[5000 + real]).not.toBe(out[5000]);

    send(p, { type: 'bank', bank: 0, do: 'clear' });
    send(p, { type: 'bank', bank: 1, do: 'record', now: true });
    run(p, counter(QUANTUM * 200));
    send(p, { type: 'bank', bank: 1, do: 'finish' });
    const deck = run(p, silence(400));
    expect(deck[5000 + SONG_BEAT]).toBe(deck[5000]);
  });

  it('while the song is stopped, record and play start at the press', () => {
    const { p, states } = banks(21);
    songAhead(p);
    send(p, { type: 'set', song: null }); // the song stopped
    run(p, silence(50));
    send(p, { type: 'bank', bank: 0, do: 'record' });
    expect(states()[0]).toBe('recording');
    run(p, counter(QUANTUM * 200));
    send(p, { type: 'bank', bank: 0, do: 'finish', play: false });
    send(p, { type: 'bank', bank: 0, do: 'play' });
    expect(states()[0]).toBe('playing');
    expect(indexOf(run(p, silence(20))[1000])).toBe(1000);
    // The pad on a deck: the song's beat is not its beat, so it starts at the press as well.
    songAhead(p);
    run(p, silence(50));
    send(p, { type: 'bank', bank: 1, do: 'record', now: true });
    expect(states()[1]).toBe('recording');
  });

  it('a second press while a bank waits calls the start off', () => {
    const { p, states } = banks(22);
    songAhead(p);
    run(p, silence(50));
    send(p, { type: 'bank', bank: 0, do: 'record' });
    send(p, { type: 'bank', bank: 1, do: 'record' });
    expect(states().slice(0, 2)).toEqual(['waiting', 'waiting']);
    send(p, { type: 'bank', bank: 0, do: 'cancel' });
    send(p, { type: 'bank', bank: 1, do: 'record' }); // the press came before the bar heard of the wait
    run(p, counter(QUANTUM * 400)); // two beats on
    expect(states()).toEqual(['empty', 'empty', 'empty', 'empty']);

    send(p, { type: 'set', song: null });
    send(p, { type: 'bank', bank: 2, do: 'record' });
    run(p, counter(QUANTUM * 200));
    send(p, { type: 'bank', bank: 2, do: 'finish', play: false });
    songAhead(p);
    run(p, silence(50));
    send(p, { type: 'bank', bank: 2, do: 'play' });
    expect(states()[2]).toBe('waiting');
    send(p, { type: 'bank', bank: 2, do: 'cancel' });
    expect(states()[2]).toBe('stopped');
    expect(Array.from(run(p, silence(800))).every((v) => v === 0)).toBe(true); // more than a bar on: it never started
  });

  it('plays once when loop is off, at the level of the bank, and clear empties it', () => {
    const { p, states } = recorded(4, 0, false);
    expect(states()[0]).toBe('stopped');
    expect(Array.from(run(p, silence(20))).every((v) => v === 0)).toBe(true);
    send(p, { type: 'set', levels: [0.5, 1, 1, 1], loops: [false, true, true, true] });
    send(p, { type: 'bank', bank: 0, do: 'play' });
    const out = run(p, silence(400));
    expect(out[20000] / (20000 / 100000)).toBeCloseTo(0.5, 2);
    expect(states()[0]).toBe('stopped');
    expect(Array.from(out.subarray(BEAT + QUANTUM)).every((v) => v === 0)).toBe(true);
    send(p, { type: 'bank', bank: 0, do: 'clear' });
    expect(states()[0]).toBe('empty');
    send(p, { type: 'bank', bank: 0, do: 'play' });
    expect(Array.from(run(p, silence(20))).every((v) => v === 0)).toBe(true);
  });

  it('records the banks that play into another bank (resampling)', () => {
    const { p, states } = recorded(5);
    send(p, { type: 'bank', bank: 1, do: 'record' });
    run(p, silence(200)); // nothing comes in: all it hears is bank 1
    send(p, { type: 'bank', bank: 1, do: 'finish' });
    send(p, { type: 'bank', bank: 0, do: 'clear' });
    run(p, silence(40));
    expect(states()).toEqual(['empty', 'playing', 'empty', 'empty']);
    const out = run(p, silence(200));
    expect(Math.max(...out.subarray(4000, 20000))).toBeGreaterThan(0.01);
  });

  it('keeps its sound when the pad is closed and opened: a new node finds the banks, stopped', () => {
    recorded(6);
    const again = banks(6);
    expect(again.states()).toEqual(['stopped', 'empty', 'empty', 'empty']);
    send(again.p, { type: 'bank', bank: 0, do: 'play' });
    expect(indexOf(run(again.p, silence(100))[5000])).toBe(5000);
    expect(banks(60).states()).toEqual(['empty', 'empty', 'empty', 'empty']); // another pad has its own
  });

  it('a bank program plays the banks in place of their plain playback, backward for reverse', () => {
    const { p } = recorded(7);
    const program = player(7, { on: true, kind: 'reverse', dir: 0, speed: 1 });
    let plain = 0;
    let out: Float32Array = new Float32Array(0);
    for (let i = 0; i < 60; i++) {
      out = run(program, silence(1));
      plain = Math.max(...run(p, silence(1)).map(Math.abs));
    }
    expect(plain).toBeLessThan(1e-4);
    expect(indexOf(out[10]) - indexOf(out[110])).toBe(100);
    // Let go: the program is silent after its fade, and the plain playback is back.
    send(program, { type: 'set', on: false });
    for (let i = 0; i < 60; i++) { out = run(program, silence(1)); plain = Math.max(...run(p, silence(1)).map(Math.abs)); }
    expect(Math.max(...out.map(Math.abs))).toBeLessThan(1e-4);
    expect(plain).toBeGreaterThan(0.01);
  });

  it('cross fade: X picks the bank, and a place between two plays both', () => {
    const made = recorded(8, 0, false);
    send(made.p, { type: 'bank', bank: 1, do: 'record' });
    run(made.p, Float32Array.from({ length: QUANTUM * 200 }, () => 0.25));
    send(made.p, { type: 'bank', bank: 1, do: 'finish', play: false });
    const at = (bank: number): number => {
      const out = run(player(8, { on: true, kind: 'crossLowPass', cutoff: 16000, bank }), silence(100));
      return out[9000];
    };
    expect(at(2)).toBeCloseTo(0.25, 2);
    expect(at(1)).toBeCloseTo(0.09, 2);
    expect(at(1.5)).toBeCloseTo(Math.SQRT1_2 * (0.25 + 0.09), 2);
    expect(Math.abs(at(4))).toBeLessThan(1e-4); // an empty bank is silence
  });

  it.each(['end', 'roll', 'reverse', 'fast', 'delay', 'stretch', 'grain', 'crossRoll', 'crossStretch', 'crossLowPass', 'crossHighPass'])('%s sounds on a bank that holds sound and starts with no step', (kind) => {
    recorded(9, 0, false);
    const out = run(player(9, { on: true, kind, roll: 0.125, end: 8, speed: 2, position: 50, bank: 1, cutoff: 800, delay: 0.1, feedback: 0.5 }), silence(200));
    expect(Math.max(...out.subarray(2000).map(Math.abs))).toBeGreaterThan(0.005); // the high pass leaves little of a slow ramp
    expect(Math.abs(out[1])).toBeLessThan(5e-3);
    expect(out.every((v) => Number.isFinite(v))).toBe(true);
  });
});

describe('X/Y pad synth', () => {
  const synth = (): Processor => new (registered.get('xy-pad-synth')!)();
  const KINDS = ['saw', 'square', 'pump', 'lofi', 'metal', 'siren', 'sineLfo', 'squareLfo', 'resonator'];

  it.each(KINDS)('%s is silent until the touch, sounds with no input, and ends in silence after the release', (kind) => {
    const p = synth();
    const rest = new Float32Array(QUANTUM * 200);
    expect(Array.from(run(p, rest)).every((v) => v === 0)).toBe(true);
    send(p, { type: 'set', on: true, bpm: 120, kind, root: 110, note: 7, tone: 1000, turn: 0.25 });
    const out = run(p, rest);
    let sum = 0;
    for (const v of out) sum += v * v;
    expect(Math.sqrt(sum / out.length)).toBeGreaterThan(0.01);
    expect(Math.max(...out.map(Math.abs))).toBeLessThan(0.9);
    // The start is a ramp of 5 ms, never a step.
    expect(Math.abs(out[0])).toBeLessThan(0.005);
    let step = 0;
    for (let i = 1; i < 240; i++) step = Math.max(step, Math.abs(out[i] - out[i - 1]));
    expect(step).toBeLessThan(0.1);
    send(p, { type: 'set', on: false });
    const after = run(p, rest);
    expect(Math.abs(after[0] - out[out.length - 1])).toBeLessThan(0.2); // goes on from where it was, then 30 ms down
    expect(Array.from(after.subarray(RATE * 0.05)).every((v) => v === 0)).toBe(true);
  });

  it('plays the note under the finger: twelve semitones up is twice the frequency', () => {
    const crossings = (note: number): number => {
      const p = synth();
      send(p, { type: 'set', on: true, kind: 'siren', root: 220, note, turn: 1e6 });
      const out = run(p, new Float32Array(QUANTUM * 375));
      let n = 0;
      for (let i = 1; i < out.length; i++) if (out[i - 1] < 0 && out[i] >= 0) n++;
      return n;
    };
    expect(crossings(12) / crossings(0)).toBeCloseTo(2, 1);
  });
});

describe('the pumping compressor', () => {
  const BPM = 125, BEAT = (60 / BPM) * RATE;
  const steady = (seconds: number): Float32Array => new Float32Array(Math.ceil((seconds * RATE) / QUANTUM) * QUANTUM).fill(0.5);
  const pump = (key: number, more: object = {}): Processor => {
    const p = new (registered.get('xy-pad-pump')!)({ processorOptions: { key } });
    send(p, { type: 'set', bpm: BPM, beats: 1, depth: 24, ...more });
    return p;
  };
  const banksOf = (key: number): Processor => new (registered.get('xy-pad-banks')!)({ processorOptions: { key } });
  /** Where the sound starts to fall: the samples from `from` on at which it leaves its full level. */
  const falls = (out: Float32Array): number[] => {
    const at: number[] = [];
    for (let i = 1; i < out.length; i++) if (out[i] < 0.49 && out[i - 1] >= 0.49) at.push(i);
    return at;
  };
  const row = (time: number, bpm: number, beat = 0) => ({ time, beat, sure: true, bpm, beatsPerBar: 4 });

  it('presses the sound down by its depth on every beat from the touch, and lets it back in between', () => {
    const p = pump(70);
    expect(run(p, steady(0.2)).every((v) => v === 0.5), 'not touched: nothing').toBe(true);
    send(p, { type: 'set', on: true });
    const out = run(p, steady(2));
    expect(20 * Math.log10(Math.min(...out) / 0.5)).toBeCloseTo(-24, 0);
    const starts = falls(out);
    expect(starts).toHaveLength(5);
    starts.forEach((at, i) => expect(Math.abs(at - i * BEAT)).toBeLessThan(RATE * 0.002));
    expect(out[Math.round(BEAT * 0.98)]).toBeCloseTo(0.5, 2);
  });

  it('pumps twice as often at half the length', () => {
    const p = pump(71, { beats: 0.5, on: true });
    expect(falls(run(p, steady(1.9)))).toHaveLength(8);
  });

  it('keeps the beat of the song that plays, takes its new tempo from the row that brings it, and runs on when it stops', () => {
    const banks = banksOf(72), p = pump(72);
    const start = frame / RATE;
    send(banks, { type: 'set', song: row(start + 0.1, BPM) }); // touched between two beats
    send(p, { type: 'set', on: true });
    const first = falls(run(p, steady(0.9))); // beats at 0.1 and 0.58
    expect(first.filter((at) => at > RATE * 0.05).map((at) => at / RATE)).toEqual([expect.closeTo(0.1, 2), expect.closeTo(0.58, 2)]);
    const here = frame / RATE;
    send(banks, { type: 'set', song: row(start + 1.06, 100, 2) }); // told ahead: 0.6 s a beat from there
    const next = falls(run(p, steady(1.4))).map((at) => at / RATE + here - start);
    expect(next).toEqual([expect.closeTo(1.06, 2), expect.closeTo(1.66, 2), expect.closeTo(2.26, 2)]);
    send(banks, { type: 'set', song: null });
    send(p, { type: 'set', bpm: 100, on: true });
    expect(falls(run(p, steady(1.2)))).toHaveLength(2);
  });

  it('on a deck leaves the beat of the song alone', () => {
    const banks = banksOf(73), p = pump(73);
    send(banks, { type: 'set', deck: true });
    send(banks, { type: 'set', song: row(frame / RATE + 0.1, 100) });
    send(p, { type: 'set', on: true });
    expect(falls(run(p, steady(0.9))).map((at) => Math.round((at / RATE) * 100) / 100)).toEqual([0, 0.48]);
  });
});
