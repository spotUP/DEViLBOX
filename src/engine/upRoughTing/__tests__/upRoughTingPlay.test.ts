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

  /** A sound that stands still, so what comes out is the gain. */
  const flat = (seconds: number) => new Int16Array(TONE * seconds).fill(24000);
  const KEY = { sound: 1, playMode: PLAY_MODE.key, release: 0 };
  const dB = (x: number, one: number) => 20 * Math.log10(x / one);
  const mean = (x: number[]) => x.reduce((a, v) => a + v, 0) / x.length;
  type Kit = Awaited<ReturnType<typeof kit>>;
  /** Left and right of a pad while it is held. */
  async function held(k: Kit, pad = 0, velocity = 127): Promise<[number, number]> {
    await k.on(pad, velocity); k.play(0.03);
    const { left, right } = k.play(0.03);
    await k.off(pad); k.play(0.05);
    return [mean(left), mean(right)];
  }

  // Points of Kevin Morrill, ep-series-sysex (MIT), docs/measured-curves.md, measured on an EP-133
  it.each([[10, -47], [21, -39], [40, -28], [60, -18], [82, -10], [100, -6], [130, -2], [160, -1], [200, -0.5]])('Amplitude %i sounds at %f dB', async (amplitude, want) => {
    const k = await kit({ pad: { 0: KEY, 1: { ...KEY, amplitude } } }, [flat(1)]);
    const [one] = await held(k), [left] = await held(k, 1);
    console.log(`amplitude ${amplitude}: ${want} dB, rendered ${(dB(left, one) - 6).toFixed(2)}`);
    expect(Math.abs(dB(left, one) - 6 - want)).toBeLessThan(0.5);
  }, 60000);

  it.each([[8, -21.2], [16, -15.4], [32, -9.8], [46, -6.9], [64, -4.5], [79, -3], [96, -1.7], [112, -0.8]])('velocity %i sounds at %f dB, and at full when the group ignores velocity', async (velocity, want) => {
    const k = await kit({ pad: { 0: KEY } }, [flat(1)]);
    const [one] = await held(k), [left] = await held(k, 0, velocity);
    console.log(`velocity ${velocity}: ${want} dB, rendered ${dB(left, one).toFixed(2)}`);
    expect(Math.abs(dB(left, one) - want)).toBeLessThan(0.5);
    await k.set('group', 0, 'velocity', 0);
    expect((await held(k, 0, velocity))[0]).toBeCloseTo(one, 3);
  }, 60000);

  it('pan has constant power: 8 is 1.2 dB up near and 4.8 dB down far, 16 is silent far', async () => {
    const k = await kit({ pad: { 0: KEY, 1: { ...KEY, pan: 8 }, 2: { ...KEY, pan: -8 }, 3: { ...KEY, pan: 16 }, 4: { ...KEY, pan: -16 } } }, [flat(1)]);
    const [one] = await held(k), sides = [await held(k, 1), await held(k, 2), await held(k, 3), await held(k, 4)];
    console.log('pan 8, -8, 16, -16:', sides.map((s) => s.map((x) => dB(x, one).toFixed(2)).join(' / ')).join(', '));
    for (const [far, near] of [sides[0], [...sides[1]].reverse()]) {
      expect(Math.abs(dB(near, one) - 1.2)).toBeLessThan(0.5);
      expect(Math.abs(dB(far, one) + 4.8)).toBeLessThan(0.5);
    }
    for (const [far, near] of [sides[2], [...sides[3]].reverse()]) {
      expect(far).toBe(0);
      expect(Math.abs(dB(near, one) - 3)).toBeLessThan(0.5);
    }
  }, 60000);

  it('the group level is squared: half the way is 12 dB down', async () => {
    const k = await kit({ pad: { 0: KEY, 12: KEY }, group: { 1: { level: 128 } } }, [flat(1)]);
    const [one] = await held(k), [left] = await held(k, 12);
    expect(dB(left, one)).toBeCloseTo(-12, 0);
  }, 60000);

  // The core moves a level once in 1.12 ms: 0 and 64 fall between two of its times, so 12 percent there
  it.each([[0, 2, 0.13], [64, 12, 0.13], [160, 61, 0.1]])('Attack %i rises from 10 to 90 percent in %i ms', async (attack, want, off) => {
    const k = await kit({ pad: { 0: { sound: 1, attack } } }, [flat(1)]);
    await k.on(0);
    const { left } = k.play(0.4), top = left.at(-1)!;
    const ms = (left.findIndex((v) => v >= 0.9 * top) - left.findIndex((v) => v >= 0.1 * top)) / RATE * 1000;
    console.log(`attack ${attack}: ${want} ms, rendered ${ms.toFixed(1)}`);
    expect(Math.abs(ms / want - 1)).toBeLessThan(off);
  }, 60000);

  const downTo1Percent = (left: number[], top: number) => left.reduce((last, v, i) => (v > 0.01 * top ? i + 1 : last), 0) / RATE;
  it.each([[0, 0.02], [16, 0.04], [32, 0.23], [48, 0.48], [64, 0.84], [96, 1.89], [128, 3.25]])('a one-shot with Release %i is gone %f s after the note on, key up or not', async (release, want) => {
    const k = await kit({ pad: { 0: { sound: 1, release } } }, [flat(5)]);
    await k.on(0);
    const first = k.play(0.01).left; await k.off(0);
    const { left } = k.play(want * 1.3), all = [...first, ...left], start = all.findIndex((v) => v > 0);
    const seconds = downTo1Percent(all, Math.max(...first)) - start / RATE;
    console.log(`release ${release}: ${want} s, rendered ${seconds.toFixed(3)}`);
    expect(Math.abs(seconds / want - 1)).toBeLessThan(0.1);
  }, 60000);

  it('Release 64 of a Key pad fades in 145 ms from the note off; 255 plays through in Key and Oneshot', async () => {
    const k = await kit({ pad: { 0: { ...KEY, release: 64 }, 1: { ...KEY, release: 255 }, 2: { sound: 1 } } }, [flat(5)]);
    await k.on(0);
    const top = k.play(1).left.at(-1)!; await k.off(0);
    const seconds = downTo1Percent(k.play(0.3).left, top);
    console.log(`key release 64: 0.145 s, rendered ${seconds.toFixed(3)}`);
    expect(Math.abs(seconds / 0.145 - 1)).toBeLessThan(0.1);
    for (const pad of [1, 2]) {
      await k.on(pad); await k.off(pad);
      expect(k.play(4).left.at(-1)! / top).toBeCloseTo(1, 2);
      k.play(1.1);
    }
  }, 60000);
});
