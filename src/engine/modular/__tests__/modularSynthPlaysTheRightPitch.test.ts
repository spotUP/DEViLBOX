/** Every oscillator of a modular patch played its note plus 440 Hz, so no interval was in tune. */
import { describe, it, expect, beforeAll } from 'vitest';
import { installRealWebAudio } from '@/test/audio/realWebAudio';
import { build, patch, pitch } from './modularRig';

beforeAll(() => { installRealWebAudio(); });

describe('a modular oscillator', () => {
  it.each([[36, 65.4], [48, 130.8], [60, 261.6], [69, 440], [72, 523.3]])('plays key %i at %f Hz', async (key, hz) => {
    const { synth, render } = await build(patch());
    synth.triggerAttack(key, 0);
    expect(Math.abs(pitch(await render()) - hz)).toBeLessThan(2.1);
  });

  it('sounds an octave higher with the octave knob one step up', async () => {
    const { synth, render } = await build(patch((p) => { p.modules.find((m) => m.id === 'vco1')!.parameters.octave = 1; }));
    synth.triggerAttack(60, 0);
    expect(Math.abs(pitch(await render()) - 523.3)).toBeLessThan(2.1);
  });
});
