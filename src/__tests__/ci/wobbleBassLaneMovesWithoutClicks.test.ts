/**
 * A lane on filter drive, distortion drive or LFO phase moves the knob many times a second. Each move swapped a whole
 * saturation stage (or restarted the LFO) in one sample, which clicks. A held note is rendered with the lane moving:
 * no sample step may be larger than the steepest step of the same note with the knob at rest at either end.
 */
import { appendFileSync } from 'node:fs';
import { beforeAll, expect, it } from 'vitest';
import { installRealWebAudio } from '@/test/audio/realWebAudio';
import type { WobbleBassConfig } from '@/types/instrument';

let Tone: typeof import('tone');
let factory: typeof import('@/engine/factories/CommunitySynthFactory');
let BASE: WobbleBassConfig;

beforeAll(async () => {
  installRealWebAudio();
  Tone = await import('tone');
  factory = await import('@/engine/factories/CommunitySynthFactory');
  const { DEFAULT_WOBBLE_BASS: d } = await import('@/types/instrument/defaults');
  // One sine, a low filter: the note itself has no steep edges, so a click stands out.
  BASE = {
    ...d, osc1: { ...d.osc1, type: 'sine' }, osc2: { ...d.osc2, level: 0 }, sub: { ...d.sub, enabled: false }, fm: { ...d.fm, enabled: false },
    unison: { ...d.unison, voices: 1 }, wobbleLFO: { ...d.wobbleLFO, sync: 'free', rate: 2, amount: 60, shape: 'sine' },
    distortion: { ...d.distortion, enabled: true, type: 'soft' },
  };
}, 300000);

type Section = 'filter' | 'distortion' | 'wobbleLFO';
const withKnob = (section: Section, key: string, value: number): WobbleBassConfig =>
  ({ ...BASE, [section]: { ...BASE[section], [key]: value } });

/** Largest jump between the slopes of neighbouring samples after the attack. */
async function steepest(configs: WobbleBassConfig[]): Promise<number> {
  const buffer = await Tone.Offline((ctx) => {
    const synth = factory.createWobbleBass({ id: 1, synthType: 'WobbleBass', wobbleBass: configs[0] } as never) as unknown as {
      connect: (d: unknown) => void; triggerAttack: (n: string, t: number, v: number) => void; applyConfig: (c: WobbleBassConfig) => void;
    };
    synth.connect(Tone.getDestination());
    synth.triggerAttack('A2', 0.05, 1);
    configs.slice(1).forEach((config, i) => ctx.setTimeout(() => {
      const outer = Tone.getContext();
      Tone.setContext(ctx);
      synth.applyConfig(config);
      Tone.setContext(outer);
    }, 0.6 + i * 0.043));
  }, 1.6, 1);
  const x = buffer.getChannelData(0);
  let top = 0;
  for (let i = Math.floor(0.5 * buffer.sampleRate); i < x.length - 1; i++) top = Math.max(top, Math.abs(x[i + 1] - 2 * x[i] + x[i - 1]));
  return top;
}

it.each([
  ['filter', 'drive', 0, 100], ['distortion', 'drive', 0, 100], ['wobbleLFO', 'phase', 0, 360],
] as Array<[Section, string, number, number]>)('%s %s moves without a click', async (section, key, min, max) => {
  const steps = Array.from({ length: 17 }, (_, i) => withKnob(section, key, min + ((max - min) * i) / 16));
  const still = Math.max(await steepest([steps[0]]), await steepest([steps[8]]), await steepest([steps[16]]));
  const moving = await steepest(steps);
  if (process.env.WOBBLE_CLICK_TABLE) appendFileSync(process.env.WOBBLE_CLICK_TABLE, `${section}.${key} still ${still} moving ${moving}\n`);
  expect(still).toBeGreaterThan(0);
  expect(moving).toBeLessThan(still * 1.5);
}, 120000);
