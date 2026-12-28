/**
 * A note on Pink Trombone says the text saved with the instrument, with the rule of the speech chips. Before, only the
 * Speak button said it, and the words had no hiss in S, a drone in the gaps between words, and timers for a clock.
 * Then the words could not be understood: S hissed lower than SH, P T K began like B D G, and a word was over
 * in a fifth of a second. The real synth class sends its messages to the real worklet, and the samples are measured.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PinkTromboneSynth, DEFAULT_PINK_TROMBONE, type PinkTromboneConfig } from '../PinkTromboneSynth';

const RATE = 48000;
const C3 = 48, G3 = 55;

interface Processor {
  handleMessage(msg: unknown): void;
  process(inputs: Float32Array[][], outputs: Float32Array[][]): boolean;
}

function rig(config: Partial<PinkTromboneConfig>) {
  let seed = 1;
  vi.spyOn(Math, 'random').mockImplementation(() => (seed = (seed * 48271) % 2147483647) / 2147483647);
  vi.spyOn(Date, 'now').mockReturnValue(1);
  const clock = { now: 0 };
  const file = (name: string) => readFileSync(join(process.cwd(), 'public', name), 'utf8');
  const js = file('shared/timedEventQueue.js').replace(/^export /gm, '')
    + file('pinktrombone/PinkTrombone.worklet.js').replace(/^import .*$/m, '').replace(/\bcurrentTime\b/g, 'clock.now');
  let Registered!: new () => Processor;
  class Base { port = { postMessage() {}, onmessage: null }; }
  new Function('AudioWorkletProcessor', 'registerProcessor', 'sampleRate', 'clock', js)(
    Base, (_name: string, c: new () => Processor) => { Registered = c; }, RATE, clock);
  const proc = new Registered();
  const sent: { type: string }[] = [];
  const synth: PinkTromboneSynth = Object.assign(Object.create(PinkTromboneSynth.prototype), {
    start: { isDone: true },
    _config: { ...DEFAULT_PINK_TROMBONE, ...config },
    _workletNode: { port: { postMessage: (m: { type: string }) => { sent.push(m); proc.handleMessage(m); } } },
  });
  const parts: Float32Array[] = [];
  /** Plays on to `until` seconds. */
  const play = (until: number) => {
    while (clock.now < until) {
      const out = new Float32Array(128);
      proc.process([], [[out]]);
      parts.push(out);
      clock.now += 128 / RATE;
    }
  };
  const cut = (from: number, to: number) => {
    const all = new Float32Array(parts.length * 128);
    parts.forEach((p, i) => all.set(p, i * 128));
    return all.subarray(Math.round(from * RATE), Math.round(to * RATE));
  };
  /** Level in dB. */
  const level = (from: number, to: number) => {
    const s = cut(from, to);
    return 10 * Math.log10(s.reduce((sum, v) => sum + v * v, 0) / s.length + 1e-12);
  };
  /** Zero crossings a second, halved: a voice gives hundreds, a hiss thousands. */
  const brightness = (from: number, to: number) => {
    const s = cut(from, to);
    return s.reduce((n, v, i) => n + (i > 0 && v * s[i - 1] < 0 ? 1 : 0), 0) / (to - from) / 2;
  };
  /** Pitch in Hz, from the best match of the wave with itself later. */
  const pitch = (from: number, to: number) => {
    const s = cut(from, to);
    const match = (lag: number) => {
      let ab = 0, aa = 0, bb = 0;
      for (let i = 0; i + 600 < s.length; i++) { ab += s[i] * s[i + lag]; aa += s[i] ** 2; bb += s[i + lag] ** 2; }
      return ab / Math.sqrt(aa * bb || 1);
    };
    const lags = Array.from({ length: 440 }, (_, i) => i + 160); // 80 to 300 Hz
    const scores = lags.map(match);
    const best = Math.max(...scores);
    return RATE / lags[scores.findIndex((v, i) => v > best * 0.95 && v >= (scores[i + 1] ?? 0))];
  };
  return { synth, sent, play, level, brightness, pitch };
}

const semitones = (hz: number, note: number) => Math.abs(69 + 12 * Math.log2(hz / 440) - note);

afterEach(() => vi.restoreAllMocks());

describe('a note on Pink Trombone with a saved text', () => {
  it('speaks the text once at the pitch knob and ends by itself, also when the key goes up at once', () => {
    const { synth, play, level, pitch } = rig({ text: 'say', singMode: false, speechPitch: 18 / 42 });
    synth.triggerAttack(C3 + 24, 0, 1);
    play(0.05);
    synth.triggerRelease(0.05);
    play(1);
    // S to 110 ms, then the vowel; the sentence melody stays within 3 semitones of the knob
    expect(level(0.15, 0.25)).toBeGreaterThan(-35);
    expect(semitones(pitch(0.15, 0.25), 48)).toBeLessThan(3.5);
    expect(level(0.7, 1)).toBeLessThan(-80);
  });

  it('starts the words at the time of the note', () => {
    const { synth, play, level, brightness } = rig({ text: 'say', singMode: false });
    synth.triggerAttack(C3, 0.5, 1);
    play(1);
    expect(level(0, 0.5)).toBeLessThan(-100);
    expect(brightness(0.54, 0.58)).toBeGreaterThan(2000); // S
    expect(level(0.65, 0.75)).toBeGreaterThan(-35);
  });

  it('gives S its hiss and leaves the gap between two words silent', () => {
    const { synth, play, level, brightness } = rig({ text: 'say say', singMode: false });
    synth.triggerAttack(C3, 0, 1);
    play(1);
    // S 110 ms, EY to 326 ms, gap 50 ms, S from 376 ms
    expect(brightness(0.04, 0.08)).toBeGreaterThan(2000);
    expect(level(0.04, 0.08)).toBeGreaterThan(-45);
    expect(brightness(0.15, 0.25)).toBeLessThan(1000);
    expect(level(0.345, 0.37)).toBeLessThan(level(0.15, 0.25) - 25);
    expect(brightness(0.4, 0.46)).toBeGreaterThan(2000);
  });

  it('hisses S higher than SH', () => {
    const hiss = (text: string) => {
      const { synth, play, brightness } = rig({ text, singMode: false });
      synth.triggerAttack(C3, 0, 1);
      play(0.2);
      return brightness(0.04, 0.1);
    };
    const s = hiss('see'), sh = hiss('she');
    vi.restoreAllMocks();
    expect(s).toBeGreaterThan(4000);
    expect(s).toBeGreaterThan(sh + 1000);
  });

  it('lets T go with a burst and a breath before the voice, and D with the voice at once', () => {
    const afterTheStop = (text: string) => {
      const { synth, play, brightness } = rig({ text, singMode: false });
      synth.triggerAttack(C3, 0, 1);
      play(0.3);
      return brightness(0.065, 0.11); // T closes for 60 ms, D for 55 ms
    };
    const t = afterTheStop('tie'), d = afterTheStop('die');
    vi.restoreAllMocks();
    expect(t).toBeGreaterThan(2000);
    expect(d).toBeLessThan(1000);
  });

  it('gives a short word time to be heard: the vowel of "sit" still sounds after 200 ms', () => {
    const { synth, play, level } = rig({ text: 'sit', singMode: false });
    synth.triggerAttack(C3, 0, 1);
    play(0.6);
    expect(level(0.19, 0.23)).toBeGreaterThan(-35);
    expect(level(0.26, 0.29)).toBeLessThan(level(0.19, 0.23) - 25); // T closes
  });

  it('sings: the next key carries the words on at its pitch, and the last vowel lasts while the key is down', () => {
    const { synth, play, level, brightness, pitch } = rig({ text: 'say', singMode: true });
    synth.triggerAttack(C3, 0, 1);
    play(0.2);
    expect(semitones(pitch(0.14, 0.2), C3)).toBeLessThan(1.5);
    synth.releaseNote(C3, 0.2);
    synth.triggerAttack(G3, 0.21, 1);
    play(1.5);
    expect(brightness(0.04, 0.08)).toBeGreaterThan(2000); // S
    expect(brightness(0.25, 0.31)).toBeLessThan(1000); // no second S: the words did not start again
    expect(level(1.4, 1.5)).toBeGreaterThan(-35);
    expect(semitones(pitch(1.4, 1.5), G3)).toBeLessThan(1.5);
    synth.releaseNote(C3, 1.5); // the key before the newest ends nothing
    play(1.7);
    expect(level(1.65, 1.7)).toBeGreaterThan(-35);
    synth.releaseNote(G3, 1.7);
    play(2.3);
    expect(level(2.1, 2.3)).toBeLessThan(-80);
  });

  it('is silent soon after Stop', () => {
    const { synth, play, level } = rig({ text: 'say say say say', singMode: false });
    synth.triggerAttack(C3, 0, 1);
    synth.triggerAttack(C3, 0.4, 1); // sent ahead: Stop drops it too
    play(0.15);
    synth.releaseAll();
    play(0.8);
    expect(level(0.25, 0.8)).toBeLessThan(-80);
  });

  it.each(['', '  ', '...'])('sings the vowel as before when the text is %j', (text) => {
    const { synth, sent, play, level } = rig({ text });
    synth.triggerAttack(C3, 0, 1);
    play(0.5);
    expect(sent.map((m) => m.type)).toEqual(['noteOn', 'param']);
    expect(level(0.3, 0.5)).toBeGreaterThan(-35);
  });
});
