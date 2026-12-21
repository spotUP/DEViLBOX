/**
 * A Delay, Reverb or Noise module got louder with every voice of the patch (four voices: four times too loud),
 * and a Delay turned to dry was silent.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { installRealWebAudio, audioLoadsSettled } from '@/test/audio/realWebAudio';
import type { ModularPatchConfig } from '@/types/modular';
import { build, cable, level, only, patch, peak } from './modularRig';

beforeAll(() => { installRealWebAudio(); });

type Modules = Parameters<typeof only>[0];

/** The init patch with these modules put in a chain between its VCA and its Output. */
const effects = (chain: Modules, polyphony: number): ModularPatchConfig => patch((p) => {
  p.polyphony = polyphony;
  p.modules.push(...chain.map(([id, descriptorId, parameters = {}]) => ({ id, descriptorId, parameters })));
  p.connections = p.connections.filter((c) => c.target.moduleId !== 'output1');
  const ids = ['vca1', ...chain.map(([id]) => id), 'output1'];
  ids.slice(1).forEach((id, i) => p.connections.push(cable(`${ids[i]}.output`, `${id}.input`)));
});

async function levelOf(config: ModularPatchConfig, keys = [60], hz = 261.63): Promise<number> {
  const { synth, render } = await build(config, 2);
  await audioLoadsSettled();
  keys.forEach((key) => synth.triggerAttack(key, 0));
  return level(await render(), hz);
}

describe('a shared effect in a modular patch', () => {
  it.each<[string, Modules]>([
    ['Delay', [['fx', 'Delay', { time: 0.25, feedback: 0, mix: 0.5 }]]],
    ['Reverb', [['fx', 'Reverb', { mix: 0 }]]],
    ['Delay into Reverb', [['fx', 'Delay', { mix: 1 }], ['fx2', 'Reverb', { mix: 0 }]]],
    ['Delay into Waveshaper', [['fx', 'Delay', { mix: 0 }], ['ws', 'Waveshaper', { drive: 0.8 }]]],
    ['Delay into VCF', [['fx', 'Delay', { mix: 0 }], ['vcf2', 'VCF', { cutoff: 1000 }]]],
  ])('%s is as loud with four voices as with one', async (_name, chain) => {
    const one = await levelOf(effects(chain, 1));
    expect(one).toBeGreaterThan(0.05);
    expect(await levelOf(effects(chain, 4)) / one).toBeCloseTo(1, 2);
  });

  it('still plays every note of a chord', async () => {
    const chain: Modules = [['fx', 'Delay', { mix: 0 }]];
    for (const [key, hz] of [[60, 261.63], [64, 329.63], [67, 392]]) {
      const alone = await levelOf(effects(chain, 4), [key], hz);
      expect(await levelOf(effects(chain, 4), [60, 64, 67], hz) / alone).toBeCloseTo(1, 1);
    }
  });

  it('Delay with mix 0 plays the dry sound', async () => {
    const dry = await levelOf(effects([], 1));
    expect(await levelOf(effects([['fx', 'Delay', { mix: 0 }]], 1)) / dry).toBeCloseTo(1, 2);
  });
});

describe('Noise in a modular patch', () => {
  it('is as loud with four voices as with one when no envelope opens it', async () => {
    const drone = (polyphony: number) => only([['n', 'Noise'], ['o', 'Output', { level: 0.5 }]], [cable('n.output', 'o.input')], polyphony);
    const [one, four] = [await (await build(drone(1))).render(), await (await build(drone(4))).render()];
    expect(peak(four) / peak(one)).toBeCloseTo(1, 1);
  });

  it('is opened in full by the envelope of whichever voice plays the note', async () => {
    const hit = (polyphony: number) => only(
      [['n', 'Noise'], ['v', 'VCA'], ['e', 'ADSR', { attack: 0.001, decay: 0.05, sustain: 1, release: 0.01 }], ['o', 'Output', { level: 0.5 }]],
      [cable('n.output', 'v.input'), cable('e.output', 'v.cv'), cable('v.output', 'o.input')], polyphony);
    const levels = [];
    for (const keys of [[60], [60, 62], [60, 62, 64]]) {
      const { synth, render } = await build(hit(3));
      keys.forEach((key) => { synth.triggerAttack(key, 0); });
      keys.slice(0, -1).forEach((key) => { synth.triggerRelease(key, 0); });
      levels.push(peak(await render(), 0.5));
    }
    expect(levels[0]).toBeGreaterThan(0.05);
    expect(levels[1] / levels[0]).toBeCloseTo(1, 1);
    expect(levels[2] / levels[0]).toBeCloseTo(1, 1);
  });
});
