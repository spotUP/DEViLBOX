/** A switch pressed or a knob turned in a new kit is heard at once, through the real worklet and wasm, and a stored kit sounds as it did. */
import { describe, expect, it, vi } from 'vitest';
import { startWorklet } from '../../__tests__/workletHarness';
import { bytesToBase64 } from '@/lib/persistence/typedJson';
import { upRoughTingValues } from '../UpRoughTingSynth';
import { tingValue, withOnlyTingEffect, withTingBounce, withTingEffect, withTingPosition, withTingSound, withTingSynth, withTingValue } from '../upRoughTingKit';
import {
  TING_VOICE_EFFECTS, tingVoiceRows, tingVoiceRowValue, tingVoiceSlots, tingVoiceState, withTingVoiceEffect, withTingVoiceTarget, withTingVoiceValue,
} from '../upRoughTingVoice';
import { UP_ROUGH_TING_FIRST_NOTE, type UpRoughTingConfig, type UpRoughTingSound } from '../upRoughTingParams';

vi.mock('@/utils/audio-context', async (original) => ({
  ...(await original<typeof import('@/utils/audio-context')>()),
  getDevilboxAudioContext: () => ({ sampleRate: 48000, createGain: () => ({}) }),
}));

const TONE = 24000;
const EFFECTS = ['Delay', 'Reverb', 'Distortion', 'Chorus', 'Filter', 'Compressor', 'Phaser'];
const wave = Int16Array.from({ length: TONE }, (_, i) => {
  const t = i / TONE;
  return 12000 * Math.exp(-9 * (t % 0.25)) * (Math.sin(2 * Math.PI * 180 * t) + 0.5 * Math.sin(2 * Math.PI * 2900 * t));
});
const HIT: UpRoughTingSound = { number: 1, name: 'hit', rate: TONE, channels: 1, pcm: bytesToBase64(new Uint8Array(wave.buffer)) };
const KIT: UpRoughTingConfig = { pad: { 0: { sound: 1 } }, sounds: [HIT] };

async function render(config: UpRoughTingConfig, pads: readonly number[] = [0]): Promise<number[]> {
  const { proc, send } = await startWorklet('up-rough-ting', 'UpRoughTing');
  await send({ type: 'set', values: upRoughTingValues(config) });
  await send({ type: 'sounds', sounds: [{ ...HIT, pcm: wave }] });
  for (const pad of pads) await send({ type: 'noteOn', note: UP_ROUGH_TING_FIRST_NOTE + pad, velocity: 127 });
  const heard: number[] = [];
  for (let i = 0; i < 560; i++) {
    const out = [new Float32Array(128), new Float32Array(128)];
    proc.process([], [out]);
    heard.push(...out[0], ...out[1]);
  }
  return heard;
}
const rms = (x: number[]): number => Math.sqrt(x.reduce((a, v) => a + v * v, 0) / x.length);
/** The level of (a - b) against b, in dB: -40 and less is a control nobody hears. */
const apart = (a: number[], b: number[]): number => Math.max(-200, 20 * Math.log10(rms(a.map((v, i) => v - b[i])) / rms(b)));

describe('Up Rough Ting: heard at once', () => {
  it('each main effect at its start values, with the Send up, is far from the dry sound', async () => {
    const dry = await render(KIT), rows: string[] = [], levels: number[] = [];
    expect(rms(dry)).toBeGreaterThan(0.005);
    for (let kind = 1; kind <= 7; kind++) {
      const at = async (effectSend: number) => apart(await render({ ...KIT, group: { 0: { effectSend } }, master: { 0: { effects: 1 << (kind - 1) } } }), dry);
      const half = await at(128);
      rows.push(`${EFFECTS[kind - 1]}\t64: ${(await at(64)).toFixed(1)}\t128: ${half.toFixed(1)}\t255: ${(await at(255)).toFixed(1)}`);
      levels.push(half);
    }
    console.log(rows.join('\n'));
    expect(Math.min(...levels)).toBeGreaterThan(-20);
  }, 60000);

  const FILTER = 5, sends = (c: UpRoughTingConfig) => [0, 1, 2, 3].map((bank) => tingValue(c, 'group', bank, 'effectSend'));
  const effectNumber = (name: string): number => TING_VOICE_EFFECTS.findIndex((e) => e.name === name);

  it('Filter on in a new kit with a sound on a pad is heard, from either view and from a MIDI value', async () => {
    const dry = await render(KIT);
    for (const on of [withTingEffect(KIT, FILTER, true), withOnlyTingEffect(KIT, FILTER), withTingValue(KIT, 'master', 0, 'effects', 1 << (FILTER - 1))]) {
      expect(sends(on)).toEqual([128, 0, 0, 0]);
      expect(apart(await render(on), dry)).toBeGreaterThan(-20);
    }
    // off again: the Send stays and the kit is the dry one, sample for sample
    expect(await render(withTingEffect(withTingEffect(KIT, FILTER, true), FILTER, false))).toEqual(dry);
  }, 60000);

  it('a Send that was moved stays, and only banks that hold a sound get one', () => {
    const four = [0, 13, 30].reduce((c, pad) => withTingSound(c, pad, 1), KIT);
    expect(sends(withTingEffect(four, FILTER, true))).toEqual([128, 128, 128, 0]);
    expect(sends(withTingEffect(withTingValue(four, 'group', 1, 'effectSend', 40), FILTER, true))).toEqual([0, 40, 0, 0]);
    expect(sends(withTingEffect(withTingValue(four, 'group', 0, 'effectSend', 0), FILTER, true))).toEqual([0, 128, 128, 0]);
    const off = [0, 1, 2, 3].reduce((c, bank) => withTingValue(c, 'group', bank, 'effectSend', 0), withTingEffect(four, FILTER, true));
    expect(sends(off)).toEqual([0, 0, 0, 0]);
    expect(sends(withTingEffect(off, 1, true))).toEqual([0, 0, 0, 0]);
  });

  it('an effect that was switched on in an empty kit is heard with the first sound', () => {
    const on = withTingEffect({ sounds: [HIT] }, FILTER, true);
    expect(sends(on)).toEqual([0, 0, 0, 0]);
    expect(sends(withTingSound(on, 12, 1))).toEqual([0, 128, 0, 0]);
    expect(sends(withTingSynth(on, 24, 3))).toEqual([0, 0, 128, 0]);
  });

  it('a stored kit with an effect on and no Send stays as silent as it was, and no other knob wakes it', async () => {
    const saved: UpRoughTingConfig = { ...KIT, master: { 0: { effects: 1 << (FILTER - 1) } } }, copy = JSON.stringify(saved);
    expect(await render(saved)).toEqual(await render(KIT));
    expect(sends(withTingValue(saved, 'master', 0, 'filterCutoff', 20))).toEqual([0, 0, 0, 0]);
    expect(sends(withTingSound(saved, 13, 1))).toEqual([0, 0, 0, 0]);
    expect(JSON.stringify(saved)).toBe(copy);
  }, 60000);

  it.each<[string, 'pad' | 'master', string, number]>([
    ['Compressor Speed', 'master', 'masterSpeed', 0.9], ['Sample Tempo', 'pad', 'sampleTempo', 0.1], ['Bars', 'pad', 'bars', 0.4], ['Beat Slices', 'pad', 'slices', 0.25],
    ['Sidechain Source', 'master', 'duckSource', 1 / 48], ['Sidechain Targets', 'master', 'duckTargets', 1], ['Sidechain Length', 'master', 'duckLength', 1], ['Sidechain Shape', 'master', 'duckShape', 1],
  ])('%s is heard when it is the only control that was turned', async (_name, block, key, position) => {
    const kit = withTingSound(KIT, 13, 1), pads = [0, 13];
    const plain = await render(kit, pads), turned = withTingPosition(kit, block, 0, key, position);
    const alone = await render({ ...kit, [block]: { ...kit[block], 0: { ...kit[block]?.[0], [key]: tingValue(turned, block, 0, key) } } }, pads);
    const heard = apart(await render(turned, pads), plain);
    console.log(`${key}\talone: ${apart(alone, plain).toFixed(1)}\twith its step: ${heard.toFixed(1)}`);
    expect(alone).toEqual(plain);
    expect(heard).toBeGreaterThan(-40);
  }, 60000);

  it('a new Loop pad follows Pitch of the pad and Pitch and Tune of the group in time, and starts with 8 slices', async () => {
    const loop = withTingValue(KIT, 'pad', 0, 'playMode', 3);
    expect(loop.pad?.[0]).toEqual({ sound: 1, playMode: 3, slices: 8 });
    expect(withTingPosition(KIT, 'pad', 0, 'playMode', 1)).toEqual(loop);
    expect(tingValue(loop, 'pad', 0, 'timeMode')).toBe(1);
    const plain = await render(loop);
    for (const [block, key, value] of [['pad', 'pitch', 500], ['group', 'pitch', -500], ['group', 'tune', 80]] as const)
      expect(apart(await render(withTingValue(loop, block, 0, key, value)), plain), `${block} ${key}`).toBeGreaterThan(-20);
  }, 60000);

  it('a stored Loop pad without slices stays as it was, whatever is turned or pressed on it, and chosen slices stay', async () => {
    const saved: UpRoughTingConfig = { ...KIT, pad: { 0: { sound: 1, playMode: 3 } } };
    const again = withTingValue(withTingValue(saved, 'pad', 0, 'playMode', 3), 'pad', 0, 'pan', 0);
    expect(again.pad?.[0]).toEqual({ sound: 1, playMode: 3, pan: 0 });
    expect(await render(again)).toEqual(await render(saved));
    for (const slices of [0, 16]) expect(withTingValue(withTingValue(KIT, 'pad', 0, 'slices', slices), 'pad', 0, 'playMode', 3).pad?.[0].slices).toBe(slices);
    for (const mode of [0, 1, 2]) expect(withTingValue(KIT, 'pad', 0, 'playMode', mode).pad?.[0]).toEqual({ sound: 1, playMode: mode });
  }, 60000);

  it('what a control needs is left alone when it was chosen, and an off value wakes nothing', () => {
    expect(withTingValue(withTingValue(KIT, 'master', 0, 'masterDrive', 0), 'master', 0, 'masterSpeed', 200).master?.[0]).toEqual({ masterDrive: 0, masterSpeed: 200 });
    expect(withTingValue(withTingValue(KIT, 'pad', 0, 'timeMode', 0), 'pad', 0, 'bars', 4).pad?.[0].timeMode).toBe(0);
    expect(withTingValue(KIT, 'master', 0, 'duckSource', 0).master?.[0]).toEqual({ duckSource: 0 });
    expect(withTingValue(KIT, 'master', 0, 'duckTargets', 0).master?.[0]).toEqual({ duckTargets: 0 });
  });

  it('a pad of a kit where every bank sends is still bounced, without the effect its bank adds', () => {
    const all = [13, 25, 37].reduce((c, pad) => withTingSound(c, pad, 1), KIT), wet = withTingEffect(all, FILTER, true);
    expect(sends(wet)).toEqual([128, 128, 128, 128]);
    expect(withTingBounce(all, 0)).toEqual({ config: all, pad: 1 });
    expect(withTingBounce(wet, 0)).toEqual({ config: wet, pad: 1, dry: true });
    const print = { rate: TONE, channels: 1 as const, frames: wave, amplitude: 100, pan: 0, name: 'Bounce', dry: true };
    expect(withTingBounce(wet, 0, null, print).config.pad?.[1]).toEqual({ sound: 2, amplitude: 100 });
  });

  /** The voice section with a tone in the microphone. */
  async function speak(config: UpRoughTingConfig, play?: number): Promise<number[]> {
    const { proc, send } = await startWorklet('up-rough-ting', 'UpRoughTing');
    await send({ type: 'voice', ...tingVoiceState(config) });
    await send({ type: 'voiceSlots', slots: tingVoiceSlots(config).map(({ sound, ...slot }) => ({ ...slot, rate: TONE, channels: 1, pcm: sound ? wave : new Int16Array(0) })) });
    if (play !== undefined) await send({ type: 'voicePlay', slot: play, on: true });
    const heard: number[] = [];
    for (let i = 0; i < 400; i++) {
      const out = [new Float32Array(128), new Float32Array(128)];
      proc.process([[0, 1].map(() => Float32Array.from({ length: 128 }, (_, k) => (play === undefined ? wave[(i * 128 + k) % TONE] / 32768 : 0)))], [out]);
      heard.push(...out[0], ...out[1]);
    }
    return heard;
  }

  it.each(['HIGHPASS', 'LOWPASS', 'HARMONY', 'EQUALIZER'])('voice effect %s changes the voice when it is added; a stored row without values does not', async (name) => {
    const added = withTingVoiceEffect({}, 0, effectNumber(name)), stored: UpRoughTingConfig = { voice: { rows: [{ effect: effectNumber(name) }] } };
    const through = await speak({ voice: { rows: [{ effect: effectNumber('BALANCE') }] } });
    const db = [apart(await speak(stored), through), apart(await speak(added), through)];
    console.log(`voice ${name}\tstart values: ${db[0].toFixed(1)}\tadded: ${db[1].toFixed(1)}`);
    expect(db[1]).toBeGreaterThan(-20);
    expect(TING_VOICE_EFFECTS[effectNumber(name)].params.map((_, i) => tingVoiceRowValue(stored, 0, i))).toEqual(TING_VOICE_EFFECTS[effectNumber(name)].params.map((p) => p.start));
  }, 60000);

  it('a new aim of handle, shake or LFO has a depth; Depth turned to 0 stays 0', () => {
    const open = withTingVoiceEffect(withTingVoiceEffect({}, 0, effectNumber('LOWPASS')), 1, effectNumber('BALANCE'));
    const aimed = withTingVoiceTarget(open, 'lfo', { row: 0, param: 0, depth: 0 });
    expect(aimed.voice?.lfo?.depth).toBe(5000);
    expect(withTingVoiceTarget({ voice: { rows: [{ effect: effectNumber('LOWPASS') }] } }, 'handle', { row: 0, param: 0, depth: 0 }).voice?.handle?.depth).toBe(-5000);
    expect(withTingVoiceTarget(aimed, 'lfo', { row: 0, param: 0, depth: 0 }).voice?.lfo?.depth).toBe(0);
  });

  it('a sound in a voice slot is heard when its slot plays', async () => {
    const set = withTingVoiceValue({ sounds: [HIT] }, 'sound1', 1);
    expect(tingVoiceRows(set).map((r) => r.effect)).toEqual([effectNumber('SAMPLE')]);
    expect(tingVoiceRows(withTingVoiceValue(set, 'sound2', 1))).toHaveLength(1);
    expect(rms(await speak(set, 0))).toBeGreaterThan(0.005);
    expect(rms(await speak({ sounds: [HIT], voice: { values: { sound1: 1 } } }, 0))).toBe(0);
  }, 60000);
});
