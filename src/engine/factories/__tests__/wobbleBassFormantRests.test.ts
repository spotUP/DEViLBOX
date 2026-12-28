/**
 * The song Duty Cycle plays a Wobble Bass nearly all the time with Formant off. Its three formant filters ran behind a
 * closed mixer. They are built when Formant is switched on, and then they sound. Real Tone rendered offline.
 */
import { describe, it, expect, beforeAll, vi } from 'vitest';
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

const config = (enabled: boolean): WobbleBassConfig => ({ ...DEFAULTS, formant: { ...DEFAULTS.formant, enabled } });

/** Biquad filters made for a held note, and its samples once the edits have settled. */
async function render(start: WobbleBassConfig, ...edits: WobbleBassConfig[]) {
  let biquads = 0;
  const buffer = await Tone.Offline(({ rawContext }) => {
    const made = vi.spyOn(rawContext, 'createBiquadFilter');
    const wobble = factory.createWobbleBass({ id: 1, synthType: 'WobbleBass', wobbleBass: start } as never) as unknown as Wobble;
    wobble.connect(Tone.getDestination());
    wobble.triggerAttack('A2', 0.05, 1);
    edits.forEach((edit) => wobble.applyConfig(edit));
    biquads = made.mock.calls.length;
  }, 1);
  return { biquads, settled: buffer.getChannelData(0).slice(Math.floor(buffer.sampleRate * 0.5)) };
}

const rms = (x: Float32Array) => Math.sqrt(x.reduce((sum, v) => sum + v * v, 0) / x.length);

describe('Wobble Bass formant filters', () => {
  it('are not made while Formant is off', async () => {
    const off = await render(config(false));
    const on = await render(config(true));
    expect(on.biquads - off.biquads).toBe(3);
    expect(rms(off.settled)).toBeGreaterThan(0.01);
  }, 60000);

  it('sound the same switched on under a held note as from the start', async () => {
    const start = await render(config(true));
    const later = await render(config(false), config(true));
    const difference = start.settled.map((v, i) => v - later.settled[i]);
    expect(rms(difference)).toBeLessThan(rms(start.settled) * 0.01);
  }, 60000);
});
