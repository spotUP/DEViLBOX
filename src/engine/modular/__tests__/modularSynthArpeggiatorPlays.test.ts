/** Symptom: the arpeggiator started late, held its gate too long, ignored octaves and tempo, and lost its voice. */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { audioLoadsSettled, installRealWebAudio, resolveWorkletsFromPublic } from '@/test/audio/realWebAudio';
import { useTransportStore } from '@/stores/useTransportStore';
import { build, cable, level, only, peak, pitch, RATE, type Rig } from './modularRig';

const TICK = 0.025; // the page clock moves on this often while the sound renders
const realTimeout = globalThis.setTimeout;
const wait = (ms: number) => new Promise((done) => { realTimeout(done, ms); });

beforeAll(installRealWebAudio);
beforeEach(() => {
  resolveWorkletsFromPublic();
  useTransportStore.setState({ bpm: 120 });
});
afterEach(() => { vi.useRealTimers(); });

const EIGHTH = 0.6; // Rate knob: 0.25 s a step at 120 BPM
const [UP, DOWN, UP_DOWN, ORDER_PLAYED, CHORD] = [0, 1, 2, 5, 6];

/** Sine through a VCA that the arpeggiator gate opens. */
const arpPatch = (arp: Record<string, number>, polyphony = 1, extra: Parameters<typeof only> = [[], []]) => only([
  ['vco', 'VCO', { waveform: 0 }], ['vca', 'VCA'], ['out', 'Output'],
  ['arp', 'Arpeggiator', { rate: EIGHTH, pattern: UP, octaves: 0, gateLength: 0.5, ...arp }], ...extra[0],
], [
  cable('arp.cv', 'vco.pitch'), cable('arp.gate', 'vca.cv'),
  cable('vco.output', 'vca.input'), cable('vca.output', 'out.input'), ...extra[1],
], polyphony);

type Action = (rig: Rig) => void;

/** Render while the page clock runs along with the sound; `actions` happen at their time. */
async function play(config: ReturnType<typeof arpPatch>, seconds: number, actions: [number, Action][], listenTo?: string) {
  const rig = await build(config, seconds, listenTo);
  await audioLoadsSettled();
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'performance'] });
  const run = (tick: number) => actions.filter(([time]) => Math.round(time / TICK) === tick).forEach(([, act]) => act(rig));
  run(0);
  for (let tick = 1; tick * TICK < seconds; tick++) {
    void rig.ctx.suspend(tick * TICK).then(async () => {
      await wait(2); // messages of the audio side arrive
      vi.advanceTimersByTime(TICK * 1000);
      run(tick);
      return rig.ctx.resume();
    });
  }
  await wait(50); // the library plans the stops on another thread, and refuses them once it renders
  return rig.render();
}

const press = (...keys: number[]): Action => ({ synth, ctx }) => keys.forEach((k) => synth.triggerAttack(k, ctx.currentTime));
const release = (...keys: number[]): Action => ({ synth, ctx }) => keys.forEach((k) => synth.triggerRelease(k, ctx.currentTime));

/** Key number heard in each step of `length` seconds. */
const keys = (sound: Float32Array, steps: number, length = 0.25): number[] => Array.from({ length: steps }, (_, i) =>
  Math.round(69 + 12 * Math.log2(pitch(sound, i * length + 0.02, i * length + 0.11) / 440)));

const starts = (sound: Float32Array): number[] => {
  const found: number[] = [];
  let quietSince = -1;
  sound.forEach((v, i) => {
    if (Math.abs(v) < 0.02) return;
    if (i - quietSince > 0.02 * RATE || quietSince < 0) found.push(i / RATE);
    quietSince = i;
  });
  return found;
};

describe('arpeggiator', () => {
  it('sounds at once when a key is pressed, with the gate open for its part of the step', async () => {
    const sound = await play(arpPatch({}), 1, [[0, press(69)]]);
    expect(peak(sound, 0.01, 0.11)).toBeGreaterThan(0.6);
    expect(peak(sound, 0.15, 0.24)).toBeLessThan(0.01);
    expect(peak(sound, 0.28, 0.36)).toBeGreaterThan(0.6);
    expect(peak(sound, 0.4, 0.49)).toBeLessThan(0.01);
  });

  it.each([
    ['Up', UP, [69, 73, 81, 85, 69, 73]],
    ['Down', DOWN, [85, 81, 73, 69, 85, 81]],
    ['Up-Down', UP_DOWN, [69, 73, 81, 85, 81, 73]],
    ['Order Played', ORDER_PLAYED, [73, 69, 85, 81, 73, 69]],
  ])('%s runs over two octaves', async (_name, pattern, expected) => {
    // Knob 0.34 is two octaves. Both keys go down before the first step ends.
    const sound = await play(arpPatch({ pattern, octaves: 0.34 }), 2, [[0, press(73, 69)]]);
    const heard = keys(sound, 6);
    // The first step begins with the first key alone, so compare from the second step on.
    expect(heard.slice(1)).toEqual(expected.slice(1));
  });

  it('Chord sounds all held keys together', async () => {
    const sound = await play(arpPatch({ pattern: CHORD }, 4), 1, [[0, press(69, 73, 76)]]);
    const hz = (key: number) => 440 * 2 ** ((key - 69) / 12);
    [69, 73, 76].forEach((key) => expect(level(sound, hz(key), 0.01, 0.12)).toBeGreaterThan(0.1));
    expect(peak(sound, 0.15, 0.24)).toBeLessThan(0.01);
    [69, 73, 76].forEach((key) => expect(level(sound, hz(key), 0.29, 0.37)).toBeGreaterThan(0.1));
  });

  it('follows a tempo change while it runs', async () => {
    const sound = await play(arpPatch({ gateLength: 0.3 }), 2, [
      [0, press(69)], [1, () => useTransportStore.setState({ bpm: 240 })],
    ]);
    const times = starts(sound);
    const gaps = (from: number, to: number) => times.slice(1).map((t, i) => [t, t - times[i]]).filter(([t]) => t > from && t < to).map(([, gap]) => gap);
    gaps(0, 1).forEach((gap) => expect(gap).toBeCloseTo(0.25, 1));
    expect(gaps(1.4, 2).length).toBeGreaterThan(2);
    gaps(1.4, 2).forEach((gap) => { expect(gap).toBeGreaterThan(0.09); expect(gap).toBeLessThan(0.16); });
  });

  it.each([1, 4])('keeps playing when one of the held keys is released (polyphony %i)', async (polyphony) => {
    const sound = await play(arpPatch({}, polyphony, [
      [['env', 'ADSR', { attack: 0.001, decay: 0.001, sustain: 1, release: 0.01 }], ['vca2', 'VCA'], ['out2', 'Output']],
      [cable('env.output', 'vca2.cv'), cable('vca.output', 'vca2.input'), cable('vca2.output', 'out2.input')],
    ]), 2, [[0, press(69, 73)], [0.6, release(73)], [1.4, release(69)]], 'vca2.output');
    expect(peak(sound, 0.02, 0.1)).toBeGreaterThan(0.6);
    expect(peak(sound, 1.02, 1.1)).toBeGreaterThan(0.6);
    expect(keys(sound, 5)[4]).toBe(69);
    expect(peak(sound, 1.5, 2)).toBeLessThan(0.01);
  });

  it('a cable into Clock In makes the steps instead of the tempo', async () => {
    const sound = await play(arpPatch({ rate: 0 }, 1, [
      [['lfo', 'LFO', { rate: 5, waveform: 2 }]], [cable('lfo.output', 'arp.clock')],
    ]), 2, [[0, press(69)]]);
    const times = starts(sound).filter((t) => t > 0.45);
    // 5 ticks a second; the tempo with this Rate knob gives one step in 2 s.
    expect(times.length).toBeGreaterThanOrEqual(7);
    expect(times.length).toBeLessThanOrEqual(8);
  });
});
