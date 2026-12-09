/**
 * "The narrator synth speaks a bit distorted": the render itself is clean 8-bit (peaks near -2 dBFS),
 * but a +16 dB level offset copied from SAM put the instrument's output 2-3 dB over full scale.
 */
import { describe, expect, it } from 'vitest';
import '@/engine/registry/sdk/misc'; // eagerly registers the Narrator descriptor, which carries the level offset
import { renderNarrator } from '../narratorRender';
import { DEFAULT_NARRATOR } from '@/types/instrument/tonejs';
import { SynthRegistry } from '@/engine/registry/SynthRegistry';
import { DEFAULT_INSTRUMENT_VOLUME_DB, getNormalizedVolume } from '@/engine/factories/volumeNormalization';

describe('Narrator output level', () => {
  it('reads the offset from the registered descriptor', () => {
    expect(SynthRegistry.get('Narrator')?.volumeOffsetDb).toBeTypeOf('number');
  });

  const gain = Math.pow(10, getNormalizedVolume('Narrator', DEFAULT_INSTRUMENT_VOLUME_DB) / 20);

  for (const sex of [0, 1] as const) for (const mode of [0, 1] as const) {
    it(`a default instrument stays 6 dB under full scale (sex ${sex}, mode ${mode})`, () => {
      const out = renderNarrator({ ...DEFAULT_NARRATOR, sex, mode })!;
      let peak = 0, sum = 0;
      for (const v of out.pcm) { peak = Math.max(peak, Math.abs(v * gain)); sum += v; }
      expect(peak).toBeLessThan(0.5);
      expect(peak).toBeGreaterThan(0.15); // still audible next to other instruments
      expect(Math.abs(sum / out.pcm.length)).toBeLessThan(0.02); // no DC offset from the int8 scaling
    });
  }
});
