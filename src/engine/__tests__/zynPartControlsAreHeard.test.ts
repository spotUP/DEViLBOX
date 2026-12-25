// @vitest-environment node
/**
 * ZynAddSubFX part controls that changed nothing: the ADD and SUB volumes were stored as 0..1 decibels, and PADsynth never
 * had a wavetable (its build aborted the WASM, and switching PAD on with the knob did not ask for one).
 * Every control is turned the way the panel turns it: one live `set` on a running synth, then a note.
 */
import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { installRealWebAudio, resolveWorkletsFromPublic, servePublicToFetch } from '@/test/audio/realWebAudio';
import { setDevilboxAudioContext } from '@/utils/audio-context';

beforeAll(() => { installRealWebAudio(); resolveWorkletsFromPublic(); servePublicToFetch(); });

const RATE = 44100;
const PAD = { addEnable: 0, padEnable: 1 };

interface Sound { left: Float32Array; right: Float32Array }

/** The held note, 0.35 to 0.6 s. `turns` are live knob turns made at 0.05 s; the note starts at 0.25 s. */
async function render(config: Record<string, number>, turns: Record<string, number> = {}, xml?: string): Promise<Sound> {
  const context = new OfflineAudioContext(2, RATE * 0.6, RATE);
  setDevilboxAudioContext(context as unknown as AudioContext);
  const { ZynAddSubFXSynthEngine } = await import('../zynaddsubfx/ZynAddSubFXSynth');
  const synth = new ZynAddSubFXSynthEngine(config);
  synth.output.connect(context.destination);
  await synth.ensureInitialized();
  const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const at = (time: number, act: () => unknown) => void context.suspend(time).then(async () => { await act(); await pause(20); await context.resume(); });
  at(0.02, () => expect.poll(() => Reflect.get(synth, 'isInitialized'), { timeout: 10000 }).toBe(true));
  if (xml) at(0.03, () => synth.loadXmlText(xml));
  at(0.05, () => { for (const [key, value] of Object.entries(turns)) synth.set(key, value); });
  at(0.25, () => synth.triggerAttack('C4', undefined, 0.8));
  const buffer = await context.startRendering();
  synth.dispose();
  const held = (channel: number) => buffer.getChannelData(channel).slice(0.35 * RATE, 0.6 * RATE);
  return { left: held(0), right: held(1) };
}

const db = (x: Float32Array) => 10 * Math.log10(x.reduce((s, v) => s + v * v, 0) / x.length + 1e-14);

/** Strength of one frequency, in dB, as the strongest of nine probes within 1 %. */
function tone(x: Float32Array, hz: number): number {
  let best = 0;
  for (let i = -4; i <= 4; i++) {
    const w = (2 * Math.PI * hz * (1 + i / 400)) / RATE;
    let re = 0, im = 0;
    x.forEach((v, n) => { const h = 0.5 - 0.5 * Math.cos((2 * Math.PI * n) / x.length); re += v * h * Math.cos(w * n); im += v * h * Math.sin(w * n); });
    best = Math.max(best, (re * re + im * im) / (x.length * x.length));
  }
  return 10 * Math.log10(best + 1e-14);
}

/** Share of the difference between two sounds, 0 (same samples) and up. */
function difference(a: Float32Array, b: Float32Array): number {
  let d = 0, s = 0;
  a.forEach((v, i) => { d += (v - b[i]) ** 2; s += v * v; });
  return Math.sqrt(d / (s + 1e-14));
}

describe('ZynAddSubFX part volumes', () => {
  it('ADD Volume moves the level by its whole range', async () => {
    const [low, normal, high] = [await render({}, { addVolume: 0.5 }), await render({}), await render({}, { addVolume: 1 })];
    expect(db(normal.left) - db(low.left)).toBeGreaterThan(20);
    expect(db(high.left) - db(normal.left)).toBeGreaterThan(10);
  }, 60000);

  it('SUB Volume moves the level by its whole range', async () => {
    const sub = { addEnable: 0, subEnable: 1 };
    const [low, normal, high] = [await render(sub, { subVolume: 0.5 }), await render(sub), await render(sub, { subVolume: 1 })];
    expect(db(normal.left) - db(low.left)).toBeGreaterThan(20);
    expect(db(high.left) - db(normal.left)).toBeGreaterThan(10);
  }, 60000);
});

describe('ZynAddSubFX voice volumes', () => {
  // The held-note level of the default instrument, before and after the voice volumes became decibels.
  const DEFAULT_DB = -7.26;

  it('voice 1 spans silent to its default level, which stays what it was', async () => {
    const levels = [];
    for (const v of [0, 0.5, 0.8, 59 / 60, 1]) levels.push(db((await render({ addVoice1Volume: v })).left));
    const [off, half, high, oldZero, full] = levels;
    console.log('voice 1 at 0, 0.5, 0.8, 59/60, 1:', levels.map((x) => x.toFixed(1)).join(', '));
    expect(off).toBeLessThan(-100);
    expect(full - half).toBeCloseTo(30, 0);
    expect(full - high).toBeCloseTo(12, 0);
    expect(full - oldZero).toBeCloseTo(1, 1); // where schema 32 puts a stored 0, which played 1 dB under a stored 1
    expect(Math.abs(full - DEFAULT_DB)).toBeLessThan(0.2);
  }, 60000);

  it.each([2, 3, 4])('voice %i is silent at 0 and heard when its knob is turned up on a running synth', async (n) => {
    const key = `addVoice${n}Volume`, solo = { addVoice1Volume: 0 };
    const [off, up, down] = [await render(solo), await render(solo, { [key]: 1 }), await render({ ...solo, [key]: 1 }, { [key]: 0 })];
    expect(db(off.left)).toBeLessThan(-100);
    expect(Math.abs(db(up.left) - DEFAULT_DB)).toBeLessThan(0.2);
    expect(db(down.left)).toBeLessThan(-100);
  }, 60000);
});

describe('ZynAddSubFX PADsynth', () => {
  it('sounds when it is on in the instrument', async () => {
    expect(db((await render(PAD)).left)).toBeGreaterThan(-60);
  }, 60000);

  it('sounds when it is switched on with the knob', async () => {
    expect(db((await render({ addEnable: 0 }, { padEnable: 1 })).left)).toBeGreaterThan(-60);
  }, 60000);

  it('PAD Volume changes the level', async () => {
    const [low, high] = [await render(PAD, { padVolume: 0.3 }), await render(PAD, { padVolume: 0.9 })];
    expect(db(high.left) - db(low.left)).toBeGreaterThan(10);
  }, 60000);

  it('PAD Panning moves the sound between the sides', async () => {
    const [left, right] = [await render(PAD, { padPanning: -1 }), await render(PAD, { padPanning: 1 })];
    expect(db(left.left) - db(left.right)).toBeGreaterThan(10);
    expect(db(right.right) - db(right.left)).toBeGreaterThan(10);
  }, 60000);

  it('PAD Octave and PAD Detune move the pitch', async () => {
    const normal = await render(PAD), up = await render(PAD, { padOctave: 1 }), sharp = await render(PAD, { padDetune: 1 });
    expect(tone(normal.left, 261.63) - tone(up.left, 261.63)).toBeGreaterThan(20);
    expect(db(up.left)).toBeGreaterThan(-60);
    expect(difference(normal.left, sharp.left)).toBeGreaterThan(0.1);
  }, 60000);

  it.each([['padBandwidth', 0, 1], ['padQuality', 0, 3]])('%s rebuilds the wavetable', async (key, a, b) => {
    const [first, second] = [await render(PAD, { [key]: a }), await render(PAD, { [key]: b })];
    expect(db(first.left)).toBeGreaterThan(-60);
    expect(difference(first.left, second.left)).toBeGreaterThan(0.1);
  }, 60000);

  // The scale only widens the overtones, and the default PAD oscillator is a sine: it needs an instrument that has some.
  it('PAD Bandwidth Scale changes an instrument with overtones', async () => {
    const xml = readFileSync('public/zynaddsubfx/presets/pad-ronzio.xml', 'utf8');
    const [equal, double] = [await render({}, { padBandwidthScale: 1 / 7 }, xml), await render({}, { padBandwidthScale: 6 / 7 }, xml)];
    expect(db(equal.left)).toBeGreaterThan(-60);
    expect(difference(equal.left, double.left)).toBeGreaterThan(0.1);
  }, 60000);
});
