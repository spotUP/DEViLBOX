/**
 * The TinySynth engine against webaudio-tinysynth 1.1.3 itself (third-party/webaudio-tinysynth): every program and drum of
 * both qualities, rendered by the same Web Audio implementation with the same random numbers. And what it does otherwise.
 */
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { installRealWebAudio } from '@/test/audio/realWebAudio';
import { makeNoises, timbreOf, TinySynthEngine, type TinySynthSettings } from '../engine';
import { DRUM_NAMES, FIRST_DRUM_KEY, PROGRAM_NAMES } from '../names';
import { tinySynthSettings } from '../table';

const RATE = 44100;
const source = readFileSync(resolve(__dirname, '../../../../third-party/webaudio-tinysynth/webaudio-tinysynth.js'), 'utf8');

interface Upstream {
  program: Array<{ name: string }>; drummap: Array<{ name: string }>;
  allSoundOff(ch: number): void;
  setQuality(q: number): void;
  send(message: number[], time?: number): void;
}

beforeAll(() => { installRealWebAudio(); });

/** The same stream of numbers for both */
function seeded(): () => number {
  let s = 1;
  return () => { s = (s * 48271) % 2147483647; return s / 2147483647; };
}

function upstream(context: BaseAudioContext): Upstream {
  // It makes its own context with `new AudioContext()`, and wakes a suspended one, which an offline context refuses
  Object.defineProperty(context, 'resume', { value: () => Promise.resolve() });
  const AudioContext = function () { return context; };
  const window: Record<string, unknown> = { AudioContext };
  const math = Object.create(Math, { random: { value: seeded() } }) as Math;
  for (const name of Object.getOwnPropertyNames(Math)) if (name !== 'random') Object.defineProperty(math, name, { value: Math[name as 'PI'] });
  vi.spyOn(console, 'log').mockImplementation(() => {});
  new Function('Math', 'setInterval', 'exports', 'module', 'define', 'window', 'AudioContext', source.replace(/\}\)\(this\);\s*$/, '})(window);')).call(null, math, () => 0, undefined, undefined, undefined, window, AudioContext);
  const synth = new (window.WebAudioTinySynth as new () => Upstream)();
  // It plays a very quiet note to wake the context up
  synth.allSoundOff(0);
  return synth;
}

const SECONDS = 0.6, ON = 0.05, OFF = 0.35;
const offline = (seconds = SECONDS): OfflineAudioContext => new OfflineAudioContext(2, Math.round(RATE * seconds), RATE);
const render = async (context: OfflineAudioContext): Promise<Float32Array> => {
  const buffer = await context.startRendering();
  const both = new Float32Array(buffer.length * 2);
  both.set(buffer.getChannelData(0));
  both.set(buffer.getChannelData(1), buffer.length);
  return both;
};
const settings = (changes: Partial<TinySynthSettings> = {}): TinySynthSettings => ({ ...tinySynthSettings(), ...changes });
const ours = (context: OfflineAudioContext, changes: Partial<TinySynthSettings> = {}): TinySynthEngine =>
  new TinySynthEngine(context, context.destination, settings(changes), makeNoises(context, seeded()));
const rms = (x: Float32Array, from = 0, to = x.length): number => Math.sqrt(x.subarray(from, to).reduce((sum, v) => sum + v * v, 0) / (to - from));
const at = (seconds: number): number => Math.round(seconds * RATE);
/** Level of the difference under the level of the original, dB */
const apart = (a: Float32Array, b: Float32Array): number => {
  const difference = a.map((v, i) => v - b[i]);
  return 20 * Math.log10((rms(difference) || 1e-12) / rms(b));
};

describe('against the original', () => {
  it('has its names', () => {
    const { program, drummap } = upstream(offline());
    expect(program.map((p) => p.name)).toEqual([...PROGRAM_NAMES]);
    expect(drummap.map((p) => p.name)).toEqual([...DRUM_NAMES]);
  });

  it.each([1, 0])('every program sounds the same, quality %i', async (quality) => {
    let worst = -Infinity;
    const levels: number[] = [];
    for (let program = 0; program < 128; program++) {
      // Held past its attack: a release inside it is where ours differs on purpose (below)
      const off = ON + Math.max(0.3, ...timbreOf(quality, program).map((o) => (o.a ?? 0) + 0.05));
      const seconds = off + 0.25;
      const reference = offline(seconds);
      const original = upstream(reference);
      original.setQuality(quality);
      original.send([0xc0, program]);
      original.send([0x90, 64, 100], ON);
      original.send([0x80, 64, 0], off);
      const context = offline(seconds);
      const engine = ours(context, { program, quality });
      engine.noteOn(64, 100, ON);
      engine.noteOff(64, off);
      const [a, b] = [await render(context), await render(reference)];
      expect(rms(b), PROGRAM_NAMES[program]).toBeGreaterThan(1e-5);
      const db = apart(a, b);
      expect(db, PROGRAM_NAMES[program]).toBeLessThan(-80);
      worst = Math.max(worst, db);
      levels.push(20 * Math.log10(rms(a, at(ON), at(off))));
    }
    const sorted = [...levels].sort((x, y) => x - y);
    console.info(`[MEASURED] quality ${quality}: 128 programs, largest difference ${worst.toFixed(1)} dB; level of the held E4 at velocity 100: piano ${levels[0].toFixed(1)}, middle of all programs ${sorted[64].toFixed(1)}, ${sorted[0].toFixed(1)} to ${sorted[127].toFixed(1)} dBFS RMS`);
  }, 240_000);

  it.each([1, 0])('every drum sounds the same, quality %i', async (quality) => {
    for (let key = FIRST_DRUM_KEY; key < FIRST_DRUM_KEY + 47; key++) {
      const reference = offline();
      const original = upstream(reference);
      original.setQuality(quality);
      original.send([0x99, key, 100], ON);
      const context = offline();
      ours(context, { drums: true, quality }).noteOn(key, 100, ON);
      const [a, b] = [await render(context), await render(reference)];
      expect(rms(b), DRUM_NAMES[key - FIRST_DRUM_KEY]).toBeGreaterThan(1e-6);
      expect(apart(a, b), DRUM_NAMES[key - FIRST_DRUM_KEY]).toBeLessThan(-80);
    }
  }, 240_000);

  it('every control does what its MIDI message does', async () => {
    const cases: Array<[string, Partial<TinySynthSettings>, number[][]]> = [
      ['volume', { volume: 60 }, [[0xb0, 7, 60]]],
      ['expression', { expression: 50 }, [[0xb0, 11, 50]]],
      ['pan', { pan: -40 }, [[0xb0, 10, 24]]],
      ['vibrato', { modulation: 90 }, [[0xb0, 1, 90]]],
      ['bend', { bend: -0.5 }, [[0xe0, 0, 32]]],
      ['bend range', { bend: -0.5, bendRange: 12 }, [[0xb0, 101, 0], [0xb0, 100, 0], [0xb0, 6, 12], [0xe0, 0, 32]]],
      ['coarse tune', { coarse: -5 }, [[0xb0, 101, 0], [0xb0, 100, 2], [0xb0, 6, 59]]],
      ['fine tune', { cents: 50 }, [[0xb0, 101, 0], [0xb0, 100, 1], [0xb0, 6, 96]]],
      ['pedal', { sustain: true }, [[0xb0, 64, 127]]],
    ];
    for (const [name, changes, messages] of cases) {
      const reference = offline();
      const original = upstream(reference);
      const program = 80;
      original.send([0xc0, program]);
      for (const message of messages) original.send(message);
      original.send([0x90, 57, 90], ON);
      original.send([0x80, 57, 0], OFF);
      const context = offline();
      const engine = ours(context, { program, ...changes });
      engine.noteOn(57, 90, ON);
      engine.noteOff(57, OFF);
      expect(apart(await render(context), await render(reference)), name).toBeLessThan(-60);
    }
  }, 60_000);
});

describe('what it does otherwise', () => {
  it('a note let go inside its attack fades from the level it had reached, though the release was sent ahead', async () => {
    // Regression: the original takes the ramp of the attack away, which leaves silence
    const context = offline();
    const engine = ours(context, { program: 40, reverb: 0 });
    engine.noteOn(69, 100, 0);
    engine.noteOff(69, 0.08);
    const x = await render(context);
    expect(rms(x, at(0.04), at(0.07))).toBeGreaterThan(0.01);
    expect(rms(x, at(0.08), at(0.1))).toBeGreaterThan(0.01);
    expect(rms(x, at(0.5), at(0.6))).toBeLessThan(1e-4);
  });

  it('All Notes Off ends the sounding notes and takes back the ones sent ahead', async () => {
    const context = offline();
    const engine = ours(context, { program: 80, reverb: 0, sustain: true });
    engine.noteOn(60, 100, 0);
    engine.noteOn(67, 100, 0.4);
    engine.allNotesOff(0.1);
    const x = await render(context);
    expect(rms(x, at(0.05), at(0.1))).toBeGreaterThan(0.01);
    expect(rms(x, at(0.42), at(0.6))).toBeLessThan(1e-3);
  });

  it('keeps to its number of voices: released notes go first, then the oldest', async () => {
    const level = async (voices: number) => {
      const context = offline();
      const engine = ours(context, { program: 80, reverb: 0, voices, master: 0.05 });
      for (const [i, key] of [48, 54, 61].entries()) engine.noteOn(key, 100, i * 0.05);
      const x = await render(context);
      return rms(x, at(0.4), at(0.6));
    };
    const [one, two, three] = [await level(1), await level(2), await level(64)];
    // Different keys add up as powers: 1.41 and 1.73 times one, but for the overtones they share
    expect(two / one).toBeGreaterThan(1.25);
    expect(two / one).toBeLessThan(1.6);
    expect(three / two).toBeGreaterThan(1.1);
  });

  it('a slide of the song moves the sounding note, and the next note starts without it', async () => {
    const pitch = (x: Float32Array, from: number, to: number) => {
      let crossings = 0;
      for (let i = at(from) + 1; i < at(to); i++) if (x[i - 1] < 0 && x[i] >= 0) crossings++;
      return crossings / (to - from);
    };
    const context = offline(1);
    // One plain triangle
    const engine = ours(context, { program: 0, quality: 0, reverb: 0 });
    engine.noteOn(69, 100, 0);
    engine.setSlide(1200);
    const slid = await render(context);
    expect(pitch(slid, 0.2, 0.7)).toBeCloseTo(880, -1);
    const again = offline(1);
    const second = ours(again, { program: 0, quality: 0, reverb: 0 });
    second.setSlide(1200);
    second.noteOn(69, 100, 0.1);
    expect(pitch(await render(again), 0.2, 0.7)).toBeCloseTo(440, -1);
  });

  it('is silent after dispose', async () => {
    const context = offline();
    const engine = ours(context, { program: 80 });
    engine.noteOn(60, 100, 0.01);
    engine.dispose();
    expect(rms(await render(context))).toBe(0);
  });
});
