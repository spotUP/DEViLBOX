/**
 * ZynAddSubFX on the real worklet and WASM: Filter Stages changes the SUB sound inside its 1 to 5 range, and Chorus Preset changes
 * the effect that Chorus Type chose (it went to another effect slot).
 */
import { describe, expect, it } from 'vitest';
import { makeZynRig } from '@/components/instruments/curves/__tests__/zynRig';
import { ZynAddSubFXParam as P } from '@/engine/zynaddsubfx/ZynAddSubFXSynth';

/** One held note, after the knobs were turned in this order. */
async function note(...turns: Array<[number, number]>): Promise<Float32Array> {
  const rig = await makeZynRig();
  for (const [index, value] of turns) await rig.send({ type: 'setParam', index, value });
  await rig.send({ type: 'noteOn', note: 60, velocity: 100 });
  const { audio } = await rig.render(1);
  return audio.slice(audio.length / 4);
}
const db = (x: Float32Array) => 10 * Math.log10(x.reduce((s, v) => s + v * v, 0) / x.length + 1e-24);
const difference = (a: Float32Array, b: Float32Array) => db(a.map((v, i) => v - b[i])) - db(a);

describe('ZynAddSubFX filter stages and effect slot 1', () => {
  it('Filter Stages narrows the SUB sound from 1 to 5', async () => {
    const sub = (stages: number) => note([P.ADD_ENABLE, 0], [P.SUB_ENABLE, 1], [P.SUB_NUM_HARMONICS, stages]);
    const [one, three, five] = [db(await sub(1)), db(await sub(3)), db(await sub(5))];
    expect(one - three).toBeGreaterThan(1.5);
    expect(three - five).toBeGreaterThan(0.7);
  }, 60000);

  it('Chorus Preset changes the chosen effect, does nothing with Type off, and Type off is dry', async () => {
    const type = (step: number): [number, number] => [P.CHORUS_WET, step / 7];
    const preset = (step: number): [number, number] => [P.CHORUS_RATE, step / 7];
    const dry = await note();
    expect(difference(dry, await note())).toBeLessThan(-100); // two runs are the same samples
    expect(difference(dry, await note(preset(3)))).toBeLessThan(-100);
    expect(difference(dry, await note(type(3), preset(3), type(0)))).toBeLessThan(-100);
    const chorus = await note(type(3));
    expect(difference(dry, chorus)).toBeGreaterThan(-20);
    const other = await note(type(3), preset(3));
    expect(difference(chorus, other)).toBeGreaterThan(-20);
    // A new type keeps the preset of the knob. (Same number of effect changes on both sides: each one draws random numbers.)
    expect(difference(await note(type(1), type(3), preset(3)), await note(type(1), preset(3), type(3)))).toBeLessThan(-100);
  }, 60000);
});
