/**
 * Effect worklets stop computing silence, and wake for sound or a message.
 *
 * With the dub bus off and no song playing, its effect processors ran every
 * quantum anyway: the RE-201 alone took 35-43 ms of each second of the audio
 * thread (2026-09-28). public/worklets/idle-gate.js wraps their registration.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

type Listener = (e: { data: unknown }) => void;
type Proc = { port: { onmessage: Listener | null; send(data: unknown): void }; process(i: Float32Array[][], o: Float32Array[][]): boolean; dsp: number; tail: number };
const registered = new Map<string, new () => Proc>();
const posted: unknown[] = [];

beforeAll(() => {
  const g = globalThis as unknown as Record<string, unknown>;
  g.registerProcessor = (name: string, cls: new () => Proc) => { registered.set(name, cls); };
  g.AudioWorkletProcessor = class { port = { postMessage: (m: unknown) => { posted.push(m); }, onmessage: null }; };
  new Function(readFileSync(resolve(__dirname, '../../../public/worklets/idle-gate.js'), 'utf8'))();
  // An echo-like effect: copies input to output, plus a decaying tail.
  class Echo {
    // A MessagePort delivers a message to onmessage and to every listener.
    port = {
      onmessage: null as Listener | null,
      listeners: [] as Listener[],
      addEventListener(_: 'message', l: Listener) { this.listeners.push(l); },
      send(data: unknown) { this.onmessage?.({ data }); this.listeners.forEach((l) => l({ data })); },
    };
    dsp = 0; tail = 0;
    constructor() { this.port.onmessage = () => { this.tail = 0.5; }; }
    process(i: Float32Array[][], o: Float32Array[][]) {
      this.dsp++;
      for (let k = 0; k < 128; k++) {
        const x = i[0]?.[0]?.[k] ?? 0;
        if (Math.abs(x) > this.tail) this.tail = Math.abs(x);
        o[0][0][k] = x + this.tail;
        this.tail *= 0.9;
      }
      return true;
    }
  }
  (g.registerProcessor as (n: string, c: unknown) => void)('re201-processor', Echo);
  (g.registerProcessor as (n: string, c: unknown) => void)('tfmx-processor', Echo);
  for (const name of ['mverb-processor', 'another-delay-processor', 'signalsmith-stretch', 'clouds-warps-processor', 'vocoder-processor', 'granular-freeze-processor']) {
    (g.registerProcessor as (n: string, c: unknown) => void)(name, Echo);
  }
});

const run = (p: Proc, n: number, level = 0) => {
  for (let q = 0; q < n; q++) {
    const inp = new Float32Array(128).fill(level);
    const out = new Float32Array(128);
    p.process([[inp]], [[out]]);
  }
};

describe('the effect idle gate', () => {
  it('skips an idle effect, and wakes it for sound and for a message', () => {
    const p = new (registered.get('re201-processor')!)();
    run(p, 20, 0.3);            // playing
    run(p, 500);                // tail decays, then ~1 s of silence
    const idleAt = p.dsp;
    run(p, 1000);               // silence: no DSP
    expect(p.dsp).toBe(idleAt);

    run(p, 1, 0.3);             // sound wakes it
    expect(p.dsp).toBe(idleAt + 1);

    run(p, 800);                // idle again
    const idle2 = p.dsp;
    p.port.onmessage!({ data: { type: 'param' } });
    run(p, 1);                  // a message wakes it: its tail can sound without input
    expect(p.dsp).toBe(idle2 + 1);
  });

  it.each(['clouds-warps-processor', 'vocoder-processor', 'granular-freeze-processor'])('rests a %s pad left alone, but not before its recording holds only silence', (name) => {
    const p = new (registered.get(name)!)();
    run(p, 20, 0.3);
    const before = p.dsp;
    run(p, 2800);               // 7.4 s: the longest Clouds recording still holds sound
    expect(p.dsp).toBe(before + 2800);
    run(p, 1200);
    const idleAt = p.dsp;
    run(p, 1000);
    expect(p.dsp).toBe(idleAt);
    run(p, 1, 0.3);
    expect(p.dsp).toBe(idleAt + 1);
  });

  it('keeps running while its own output still sounds', () => {
    const p = new (registered.get('re201-processor')!)();
    // A tail that never decays (self-oscillation) must never idle.
    const self = p as unknown as { tail: number };
    for (let q = 0; q < 1000; q++) { self.tail = 1; run(p, 1); }
    expect(p.dsp).toBe(1000);
  });

  it('stops a disposed processor for good, gated or not (leaked EQ8 bands, 2026-12-16)', () => {
    for (const name of ['re201-processor', 'tfmx-processor']) {
      const p = new (registered.get(name)!)();
      expect(p.process([[new Float32Array(128)]], [[new Float32Array(128)]]), name).toBe(true);
      p.port.send({ type: 'param' });
      expect(p.process([[new Float32Array(128)]], [[new Float32Array(128)]]), name).toBe(true);
      const dsp = p.dsp;
      p.port.send({ type: 'dispose' });
      // Repeated rebuilds: each disposed node must stop, or they pile up on the audio thread.
      for (let q = 0; q < 10; q++) expect(p.process([[new Float32Array(128).fill(0.3)]], [[new Float32Array(128)]]), name).toBe(false);
      expect(p.dsp, name).toBe(dsp);
    }
  });

  it('hears the dispose of a processor that has no message handler of its own', () => {
    // Only setting onmessage starts a port; the sidechain and scrubber processors never set it.
    let started = 0;
    class Mute { port = { onmessage: null, addEventListener() {}, start() { started++; } }; process() { return true; } }
    (globalThis as unknown as { registerProcessor(n: string, c: unknown): void }).registerProcessor('mute-processor', Mute);
    new (registered.get('mute-processor')!)();
    expect(started).toBe(1);
  });

  it('rests an instrument only with no key down and nothing scheduled, and only a listed one', () => {
    const g = globalThis as unknown as Record<string, unknown>;
    const had = g.currentTime;
    try {
      g.currentTime = 1;
      class Synth {
        port = { onmessage: (() => {}) as Listener, addEventListener() {}, start() {} };
        dsp = 0;
        process() { this.dsp++; return true; }
      }
      (g.registerProcessor as (n: string, c: unknown) => void)('vstbridge-processor', Synth);
      const make = (synthClassName: string) => new (registered.get('vstbridge-processor') as unknown as
        new (o: object) => Proc)({ processorOptions: { synthClassName } });
      const ran = (p: Proc, n: number) => { const from = p.dsp; run(p, n); return p.dsp - from; };
      const helm = make('HelmSynth');
      expect(ran(helm, 3000)).toBe(1500);
      const send = (data: unknown) => helm.port.onmessage!({ data });
      send({ type: 'noteOn', note: 60 });
      expect(ran(helm, 3000), 'a held key, still silent').toBe(3000);
      send({ type: 'noteOff', note: 60 });
      expect(ran(helm, 3000)).toBe(1500);
      send({ type: 'noteOn', note: 60, time: 5 });
      send({ type: 'noteOff', note: 60, time: 6 });
      expect(ran(helm, 3000), 'notes scheduled ahead').toBe(3000);
      g.currentTime = 7;
      expect(ran(helm, 3000)).toBe(0);
      expect(ran(make('VitalSynth'), 3000), 'a free-running LFO').toBe(3000);
    } finally { g.currentTime = had; }
  });

  it('leaves processors outside the list alone', () => {
    const p = new (registered.get('tfmx-processor')!)();
    run(p, 1000);
    expect(p.dsp).toBe(1000);
  });

  it('skips the master reverb, delay, Key Lock once idle (46 ms/s with nothing playing, 2026-10-12)', () => {
    for (const name of ['mverb-processor', 'another-delay-processor', 'signalsmith-stretch']) {
      const p = new (registered.get(name)!)();
      run(p, 20, 0.3);
      run(p, 500);
      const idleAt = p.dsp;
      run(p, 1000);
      expect(p.dsp, name).toBe(idleAt);
    }
  });
});

describe('signal presence', () => {
  type Presence = { process(i: Float32Array[][]): boolean };
  const feed = (p: Presence, n: number, level = 0) => {
    for (let q = 0; q < n; q++) p.process([[new Float32Array(128).fill(level)]]);
  };

  it('reports sound on the first audible quantum and silence only ~2 s after it stops', () => {
    const p = new (registered.get('signal-presence') as unknown as new () => Presence)();
    posted.length = 0;
    feed(p, 100);
    expect(posted).toEqual([]);              // silent from the start: nothing to say
    feed(p, 1, 0.01);
    expect(posted).toEqual([{ sounding: true }]);
    feed(p, 749);                            // an effect tail still has time to ring
    expect(posted).toEqual([{ sounding: true }]);
    feed(p, 1);
    expect(posted).toEqual([{ sounding: true }, { sounding: false }]);
    feed(p, 2000);                           // silence: no message, no work on the main thread
    expect(posted).toHaveLength(2);
  });

  it('a tail above -80 dBFS keeps it sounding', () => {
    const p = new (registered.get('signal-presence') as unknown as new () => Presence)();
    posted.length = 0;
    feed(p, 1, 0.5);
    feed(p, 2000, 0.0002);
    expect(posted).toEqual([{ sounding: true }]);
  });
});
