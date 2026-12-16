/**
 * Ported from varyform/re-rebirth (no licence granted yet) - do not push until licensed.
 *
 * TT-303 hammer through the registry descriptor (the tracker's entry point): legato like a slide
 * (no new attack) but the pitch lands at once instead of gliding.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { installRealWebAudio } from '@/test/audio/realWebAudio';
import { setDevilboxAudioContext } from '@/utils/audio-context';
import { zeroCrossHz, rms, type Rendered } from '../../tone/__tests__/toneKnobRender';
import type { ReBirth303Synth } from '../ReBirth303Synth';

const SR = 44100;

async function render(opts: { slide: boolean; hammer: boolean }): Promise<Rendered> {
  const ctx = new OfflineAudioContext(1, Math.floor(SR * 0.8), SR);
  setDevilboxAudioContext(ctx as unknown as AudioContext);
  const { SynthRegistry } = await import('../../registry/SynthRegistry');
  await import('../../registry/builtin/rebirth303');
  const desc = SynthRegistry.get('ReRebirth303')!;
  const synth = desc.create({ rebirth303: { cutoff: 0.3, resonance: 0.1, envmod: 0, decay: 1, accent: 0 } } as never) as ReBirth303Synth;
  synth.output.connect(ctx.destination);
  // C2, then E2 an octave-third up at t = 0.5 with the first note still held
  desc.onTriggerAttack!(synth, 'C2', 0.05, 1, { accent: false, slide: false } as never);
  desc.onTriggerAttack!(synth, 'C3', 0.5, 1, { accent: false, ...opts } as never);
  const buf = await ctx.startRendering();
  return { samples: buf.getChannelData(0), sampleRate: SR };
}

describe('ReRebirth303 hammer', () => {
  beforeAll(() => { installRealWebAudio(); });

  it('lands on the new pitch at once with no new attack; a slide still glides', async () => {
    const slide = await render({ slide: true, hammer: false });
    const hammer = await render({ slide: false, hammer: true });
    const head = (r: Rendered) => zeroCrossHz(r, 0.5, 0.525);
    // C3 = 130.8 Hz; the slide (17 ms time constant) is still on its way from 65.4 Hz
    expect(Math.abs(1200 * Math.log2(head(hammer) / 130.81))).toBeLessThan(150);
    expect(head(slide)).toBeLessThan(head(hammer) * 0.85);
    // legato: the VCA stays up across the step (a retrigger would restart it from zero)
    const level = (r: Rendered) => rms(r, 0.5, 0.51) / rms(r, 0.47, 0.5);
    expect(level(hammer)).toBeGreaterThan(0.7);
  });
});
