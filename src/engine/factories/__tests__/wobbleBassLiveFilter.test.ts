/**
 * Owner 2026-12-21: turning Cutoff on a held Wobble Bass note worked only briefly. The wobble LFO and the filter
 * envelope drive `filter.frequency`, so an edit must move their ranges; writing the param itself is not heard.
 * Real Tone rendered offline (no device is opened).
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { installRealWebAudio } from '@/test/audio/realWebAudio';
import type { WobbleBassConfig } from '@/types/instrument';

let Tone: typeof import('tone');
let factory: typeof import('../CommunitySynthFactory');
let DEFAULTS: WobbleBassConfig;

beforeAll(async () => {
  installRealWebAudio();
  Tone = await import('tone');
  factory = await import('../CommunitySynthFactory');
  DEFAULTS = (await import('@/types/instrument/defaults')).DEFAULT_WOBBLE_BASS;
}, 300000);

interface Wobble {
  connect: (d: unknown) => void;
  triggerAttack: (n: string, t: number, v: number) => void;
  applyConfig: (c: WobbleBassConfig) => void;
}

const config = (cutoff: number, lfo: boolean): WobbleBassConfig => ({
  ...DEFAULTS,
  filter: { ...DEFAULTS.filter, cutoff },
  wobbleLFO: { ...DEFAULTS.wobbleLFO, enabled: lfo },
});

/** Share of the held note's energy that is high frequency (first difference over signal) after the edits were applied. */
async function brightness(start: WobbleBassConfig, ...edits: WobbleBassConfig[]) {
  const buf = await Tone.Offline(() => {
    const wb = factory.createWobbleBass({ id: 1, synthType: 'WobbleBass', wobbleBass: start } as never) as unknown as Wobble;
    wb.connect(Tone.getDestination());
    wb.triggerAttack('A2', 0.05, 1);
    edits.forEach((edit) => wb.applyConfig(edit));
  }, 1.5);
  const d = buf.getChannelData(0);
  let signal = 0, difference = 0;
  for (let i = Math.floor(buf.sampleRate * 0.5); i < d.length; i++) {
    signal += d[i] ** 2;
    difference += (d[i] - d[i - 1]) ** 2;
  }
  expect(signal).toBeGreaterThan(0.01);
  return difference / signal;
}

describe('Wobble Bass cutoff on a held note', () => {
  for (const lfo of [true, false]) {
    it(`follows every edit with the wobble ${lfo ? 'on' : 'off'}`, async () => {
      const dark = await brightness(config(120, lfo));
      const bright = await brightness(config(4000, lfo));
      expect(bright).toBeGreaterThan(dark * 2);
      const up = await brightness(config(120, lfo), config(800, lfo), config(4000, lfo));
      const down = await brightness(config(4000, lfo), config(800, lfo), config(120, lfo));
      expect(Math.abs(up / bright - 1)).toBeLessThan(0.15);
      expect(Math.abs(down / dark - 1)).toBeLessThan(0.15);
    }, 60000);
  }

  it('does not change the sound when an edit changes nothing', async () => {
    const untouched = await brightness(config(800, true));
    const same = await brightness(config(800, true), config(800, true));
    expect(Math.abs(same / untouched - 1)).toBeLessThan(0.05);
  }, 60000);

  it('keeps the filter driven when the wobble is switched off and on again', async () => {
    const steady = await brightness(config(800, true));
    const again = await brightness(config(800, true), config(800, false), config(800, true));
    expect(Math.abs(again / steady - 1)).toBeLessThan(0.15);
  }, 60000);

  it('keeps the tempo-synced wobble speed through an edit', () => {
    const synced = { ...DEFAULTS, wobbleLFO: { ...DEFAULTS.wobbleLFO, sync: '1/8' as const, rate: 1 } };
    const edited = { ...synced, filter: { ...synced.filter, cutoff: 3000 } };
    expect(factory.wobbleFilterModulation(synced, 120).lfoRate).toBe(4);
    expect(factory.wobbleFilterModulation(edited, 120).lfoRate).toBe(4);
  });
});
