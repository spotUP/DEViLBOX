/** The voice section through the real worklet and wasm: a microphone signal and a sample slot reach the output through the chain. */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, it, expect } from 'vitest';
import { startWorklet } from '../../__tests__/workletHarness';
import type { UpRoughTingConfig } from '../upRoughTingParams';
import type { TingPreset } from '../upRoughTingPacks';
import {
  TING_VOICE_EFFECTS, tingVoiceRows, tingVoiceState, withTingVoiceEffect, withTingVoicePosition, withTingVoicePreset, withTingVoiceRowMoved,
  withTingVoiceRowValue, withTingVoiceTarget, withTingVoiceValue, withoutTingVoiceRow,
} from '../upRoughTingVoice';

const RATE = 48000;
const number = (name: string): number => TING_VOICE_EFFECTS.findIndex((e) => e.name === name);
const rms = (x: number[]) => Math.sqrt(x.reduce((a, v) => a + v * v, 0) / x.length);
const crossings = (x: number[]) => x.filter((v, i) => i > 0 && x[i - 1] < 0 && v >= 0).length;

async function voice(config: UpRoughTingConfig) {
  const { proc, send, posted } = await startWorklet('up-rough-ting', 'UpRoughTing');
  expect(posted.map((m) => [m.type, m.message])).toEqual([['ready', undefined]]);
  const set = (c: UpRoughTingConfig) => send({ type: 'voice', ...tingVoiceState(c) });
  await set(config);
  let at = 0;
  /** Plays with a sine at the microphone, or without one. */
  const play = (seconds: number, hz = 0, level = 0.25) => {
    const left: number[] = [], right: number[] = [];
    for (let i = 0; i < (seconds * RATE) / 128; i++) {
      const out = [new Float32Array(128), new Float32Array(128)];
      const mic = Float32Array.from({ length: 128 }, () => level * Math.sin((2 * Math.PI * hz * at++) / RATE));
      proc.process(hz ? [[mic]] : [], [out]);
      left.push(...out[0]); right.push(...out[1]);
    }
    return { left, right };
  };
  return { play, set, send, posted };
}

describe('Up Rough Ting voice section, wired', () => {
  it('has the effects of the core, with the same ranges and start values', () => {
    const source = readFileSync(resolve(__dirname, '../../../../up-rough-ting/core/ur_voice.c'), 'utf8');
    const table = source.slice(source.indexOf('ur_voice_effects[UR_VOICE_EFFECTS] = {'), source.indexOf('enum { DI_AMOUNT'));
    const value = (text: string): number => Function('U', `return ${text}`)(10000) as number;
    const core = [...table.matchAll(/^ {2}\{"(\w*)", \{(.*)$/gm)].map((m) => m[1]);
    const params = [...table.matchAll(/\{"([\w-]+)", ([^,{}]+), ([^,{}]+), ([^,{}]+)\}/g)].map((m) => [m[1], value(m[2]), value(m[3]), value(m[4])]);
    expect(core).toEqual(TING_VOICE_EFFECTS.map((e) => e.name));
    expect(params).toEqual(TING_VOICE_EFFECTS.flatMap((e) => e.params.map((p) => [p.key, p.low, p.high, p.start])));
    expect(params.length).toBe(36);
  });

  it('is silent without a chain, and passes the microphone through a chain', async () => {
    const v = await voice({});
    expect(rms(v.play(0.1, 500).left)).toBe(0);
    const open = withTingVoiceEffect({}, 0, number('LOWPASS'));
    await v.set(open);
    const { left } = v.play(0.5, 500);
    expect(rms(left)).toBeGreaterThan(0.1);
    expect(crossings(left) / 0.5).toBeGreaterThan(490);
    expect(crossings(left) / 0.5).toBeLessThan(510);
    // the cutoff at the bottom takes the tone away; Voice Level 0 and Input Gain 0 take everything away
    await v.set(withTingVoiceRowValue(open, 0, 0, 0));
    v.play(0.2, 500);
    expect(rms(v.play(0.3, 500).left)).toBeLessThan(0.02);
    await v.set(withTingVoiceValue(open, 'level', 0));
    expect(rms(v.play(0.1, 500).left)).toBe(0);
    await v.set(withTingVoiceValue(open, 'inputGain', 0));
    v.play(0.1, 500);
    expect(rms(v.play(0.1, 500).left)).toBe(0);
  }, 60000);

  it('moves a value with the handle, and keeps an echo while a knob turns', async () => {
    let config = withTingVoiceEffect({}, 0, number('LOWPASS'));
    config = withTingVoiceRowValue(config, 0, 0, 0);
    config = withTingVoiceTarget(config, 'handle', { row: 0, param: 0, depth: 10000 });
    const v = await voice(config);
    v.play(0.2, 500);
    expect(rms(v.play(0.2, 500).left)).toBeLessThan(0.02);
    await v.set(withTingVoiceValue(config, 'handle', 10000));
    v.play(0.2, 500);
    expect(rms(v.play(0.2, 500).left)).toBeGreaterThan(0.1);

    let echo = withTingVoiceEffect({}, 0, number('DELAY'));
    echo = withTingVoiceRowValue(echo, 0, 4, 0); // no dry sound
    echo = withTingVoiceRowValue(echo, 0, 5, 6000); // the core's delay sounds only what Echo feeds back: at its start value 0 there is no repeat
    await v.set(echo);
    v.play(0.1, 500);
    await v.set(withTingVoiceRowValue(echo, 0, 3, 9000)); // the wet level turns: the same chain, so the line is not emptied
    expect(rms(v.play(0.5).left)).toBeGreaterThan(0.01);
  }, 60000);

  it('plays the sample of a slot in the Sample row, by its play mode', async () => {
    const config = withTingVoiceEffect({}, 0, number('SAMPLE'));
    const v = await voice(config);
    const pcm = Int16Array.from({ length: RATE }, (_, i) => Math.round(20000 * Math.sin((2 * Math.PI * 500 * i) / RATE)));
    await v.send({ type: 'voiceSlots', slots: [{ slot: 1, rate: RATE, channels: 1, mode: 1, loop: 0, duck: 0, pcm }] });
    expect(rms(v.play(0.1).left)).toBe(0);
    await v.send({ type: 'voicePlay', slot: 1, on: true });
    const { left } = v.play(0.3);
    expect(rms(left)).toBeGreaterThan(0.05);
    expect(crossings(left) / 0.3).toBeGreaterThan(480);
    expect(crossings(left) / 0.3).toBeLessThan(520);
    expect(v.posted.some((m) => m.type === 'voicePlaying' && (m as { slot?: number }).slot === 2)).toBe(true);
    await v.send({ type: 'voicePlay', slot: 1, on: false }); // Hold: it ends with the button
    v.play(0.2);
    expect(rms(v.play(0.1).left)).toBeLessThan(0.001);
    // new settings without the frames keep the sound
    await v.send({ type: 'voiceSlots', slots: [{ slot: 1, rate: RATE, channels: 1, mode: 0, loop: 0, duck: 0 }] });
    await v.send({ type: 'voicePlay', slot: 1, on: true });
    expect(rms(v.play(0.2).left)).toBeGreaterThan(0.05);
  }, 60000);

  it('keeps the targets on their rows when the chain changes, and turns a value from MIDI', () => {
    const preset: TingPreset = {
      position: 2, name: 'Test', comment: '', trigger: 2, shape: 'square', speed: 0.2,
      rows: [{ effect: 'HIGHPASS', values: { cutoff: 0.1 } }, { effect: 'DELAY', bus: 1, values: { time: 0.5, echo: 0.6 } }, { effect: 'SAMPLE', values: {} }],
      handle: { row: 0, param: 'cutoff', depth: 1 }, shake: { param: 'speed', depth: 2, target: 'lfo' }, lfo: { row: 1, param: 'time', depth: 0.05 },
    };
    let config = withTingVoicePreset({}, preset);
    expect(config.voice).toMatchObject({
      name: 'Test', trigger: 2, values: { preset: 3, lfoShape: 1, lfoSpeed: 2000, lfoPhase: 0 },
      rows: [{ effect: 1, values: { 0: 1000 } }, { effect: 8, bus: 1, values: { 0: 5000, 5: 6000 } }, { effect: 10 }],
      handle: { row: 0, param: 0, depth: 10000 }, shake: { param: 1, depth: 20000, lfo: true }, lfo: { row: 1, param: 0, depth: 500 },
    });
    config = withTingVoiceRowMoved(config, 1, 0);
    expect(config.voice).toMatchObject({ handle: { row: 1 }, lfo: { row: 0 }, trigger: 2 });
    config = withTingVoicePosition(config, '0.echo', 1);
    expect(tingVoiceRows(config)[0].values?.[5]).toBe(10000);
    config = withoutTingVoiceRow(config, 0);
    expect(config.voice?.lfo).toBeUndefined();
    expect(config.voice).toMatchObject({ handle: { row: 0 }, trigger: 1, shake: { lfo: true } });
    expect(withTingVoicePosition(config, 'level', 0.5).voice?.values?.level).toBe(128);
    expect(withTingVoicePosition(withTingVoiceValue(config, 'slot', 3), 'duck', 1).voice?.values?.duck3).toBe(10000);
  });
});
