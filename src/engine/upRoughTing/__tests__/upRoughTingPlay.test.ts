/** The kit through its real worklet and wasm: what a pad's controls do to the sound that comes out. */
import { describe, it, expect } from 'vitest';
import { startWorklet } from '../../__tests__/workletHarness';
import { upRoughTingValues } from '../UpRoughTingSynth';
import { UP_ROUGH_TING_FIRST_NOTE, UP_ROUGH_TING_PARAMS, type UpRoughTingBlock, type UpRoughTingConfig } from '../upRoughTingParams';

const RATE = 48000, TONE = 24000; // samples a second of the sound: near the core's own rate
const tone = (seconds: number, hz = 500): Int16Array =>
  Int16Array.from({ length: Math.round(TONE * seconds) }, (_, i) => Math.round(20000 * Math.sin((2 * Math.PI * hz * i) / TONE)));

async function kit(config: UpRoughTingConfig, sounds: Int16Array[] = [tone(1)]) {
  const { proc, send, posted } = await startWorklet('up-rough-ting', 'UpRoughTing');
  expect(posted.map((m) => [m.type, m.message])).toEqual([['ready', undefined]]);
  await send({ type: 'set', values: upRoughTingValues(config) });
  await send({ type: 'sounds', sounds: sounds.map((pcm, i) => ({ number: i + 1, rate: TONE, channels: 1, pcm })) });
  const play = (seconds: number) => {
    const left: number[] = [], right: number[] = [];
    for (let i = 0; i < (seconds * RATE) / 128; i++) {
      const out = [new Float32Array(128), new Float32Array(128)];
      proc.process([], [out]);
      left.push(...out[0]); right.push(...out[1]);
    }
    return { left, right };
  };
  return {
    posted, play,
    on: (pad: number, velocity = 127) => send({ type: 'noteOn', note: UP_ROUGH_TING_FIRST_NOTE + pad, velocity }),
    off: (pad: number) => send({ type: 'noteOff', note: UP_ROUGH_TING_FIRST_NOTE + pad }),
    song: (pad: number) => send({ type: 'noteOn', note: UP_ROUGH_TING_FIRST_NOTE + pad, velocity: 127, song: true }),
    set: (block: UpRoughTingBlock, index: number, key: string, value: number) =>
      send({ type: 'set', values: [[['pad', 'group', 'master'].indexOf(block), index, UP_ROUGH_TING_PARAMS[block].findIndex((p) => p.key === key), value]] }),
  };
}
const rms = (x: number[]) => Math.sqrt(x.reduce((a, v) => a + v * v, 0) / x.length);
const crossings = (x: number[]) => x.filter((v, i) => i > 0 && x[i - 1] < 0 && v >= 0).length;

const PLAY_MODE = { oneshot: 0, key: 1, legato: 2, loop: 3 };

describe('Up Rough Ting, played', () => {
  it('is silent without a sound, and plays the sound of the pad at its pitch', async () => {
    const k = await kit({ pad: { 0: { sound: 1 } } });
    await k.on(5);
    expect(rms(k.play(0.1).left)).toBe(0);
    await k.on(0);
    const { left, right } = k.play(0.5);
    expect(rms(left)).toBeGreaterThan(0.05);
    expect(rms(right)).toBeCloseTo(rms(left), 1);
    expect(crossings(left) / 0.5).toBeGreaterThan(490);
    expect(crossings(left) / 0.5).toBeLessThan(510);
  }, 60000);

  it('a one-shot plays on after the key is up; in Key mode the release ends it', async () => {
    const k = await kit({ pad: { 0: { sound: 1, playMode: PLAY_MODE.oneshot }, 1: { sound: 1, playMode: PLAY_MODE.key, release: 0 } } });
    await k.on(0); k.play(0.1); await k.off(0);
    expect(rms(k.play(0.3).left)).toBeGreaterThan(0.05);
    k.play(1);
    await k.on(1); expect(rms(k.play(0.1).left)).toBeGreaterThan(0.05); await k.off(1); k.play(0.2);
    expect(rms(k.play(0.1).left)).toBeLessThan(0.002);
  }, 60000);

  it('the level of the group and the pan of the pad reach a sounding voice', async () => {
    const k = await kit({ pad: { 0: { sound: 1 } } }, [tone(3)]);
    await k.on(0);
    const full = rms(k.play(0.2).left);
    await k.set('group', 0, 'level', 50); k.play(0.05);
    expect(rms(k.play(0.2).left) / full).toBeLessThan(0.7);
    await k.set('pad', 0, 'pan', UP_ROUGH_TING_PARAMS.pad.find((p) => p.key === 'pan')!.max); k.play(0.05);
    const { left, right } = k.play(0.2);
    expect(rms(right)).toBeGreaterThan(4 * rms(left));
  }, 60000);

  it('a pad of a mute group stops the others of it', async () => {
    const k = await kit({ pad: { 0: { sound: 1, muteGroup: 1 }, 1: { sound: 2, muteGroup: 1 } } }, [tone(2), tone(0.05)]);
    await k.on(0); k.play(0.2); await k.on(1); k.play(0.3);
    expect(rms(k.play(0.2).left)).toBeLessThan(0.002);
  }, 60000);

  it('a loop pad sounds on every pass of a pattern, from its beginning, and stops with the note off; the hand switches it', async () => {
    // 0.2 s of tone, then 0.8 s of nothing: only the beginning of the loop is loud
    const sound = new Int16Array(TONE);
    sound.set(tone(0.2));
    const k = await kit({ pad: { 0: { sound: 1, playMode: PLAY_MODE.loop } } }, [sound]);
    const lights = () => (k.posted.filter((m) => m.type === 'sounding').at(-1) as { groups?: number[] } | undefined)?.groups;
    for (let pass = 0; pass < 4; pass++) { // the same row, every half second
      await k.song(0);
      expect(rms(k.play(0.1).left), `pass ${pass}`).toBeGreaterThan(0.05);
      k.play(0.4);
    }
    expect(lights()).toEqual([1, 0, 0, 0]);
    await k.song(0); k.play(0.05); await k.off(0); k.play(0.05);
    expect(rms(k.play(1).left)).toBeLessThan(0.002); // a whole pass of the loop: it is gone, not switched off
    expect(lights()).toEqual([0, 0, 0, 0]);

    await k.on(0); await k.off(0);
    expect(rms(k.play(0.1).left)).toBeGreaterThan(0.05); // the hand's loop runs on after the key is up
    k.play(0.9);
    expect(rms(k.play(0.1).left)).toBeGreaterThan(0.05);
    expect(lights()).toEqual([1, 0, 0, 0]);
    await k.on(0); k.play(0.9); // the second press: off, through the loud beginning too
    expect(rms(k.play(0.2).left)).toBeLessThan(0.002);
    expect(lights()).toEqual([0, 0, 0, 0]);
  }, 60000);
});
