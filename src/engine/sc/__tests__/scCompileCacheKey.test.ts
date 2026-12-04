import { describe, it, expect } from 'vitest';
import { scCompileCacheKey } from '../scCompileCacheKey';

describe('scCompileCacheKey', () => {
  it('gives two sources with the same SynthDef name different keys', async () => {
    const a = 'SynthDef(\\bass, { Out.ar(0, Saw.ar(55) ! 2) }).add;';
    const b = 'SynthDef(\\bass, { Out.ar(0, Pulse.ar(55) ! 2) }).add;';
    expect(await scCompileCacheKey(a)).not.toBe(await scCompileCacheKey(b));
  });

  it('gives the same source the same key', async () => {
    const s = 'SynthDef(\\kick, { Out.ar(0, SinOsc.ar(50) ! 2) }).add;';
    expect(await scCompileCacheKey(s)).toBe(await scCompileCacheKey(s));
  });
});
