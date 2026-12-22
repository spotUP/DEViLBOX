/**
 * The SuperSaw's voices, mix, stereo spread and filter envelope knobs, and the Organ's percussion, key click, vibrato
 * and rotary switch, changed nothing in the sound. Each one is rendered at two settings through the live edit path.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import type * as ToneNs from 'tone';
import { installRealWebAudio } from '@/test/audio/realWebAudio';
import { DEFAULT_ORGAN, DEFAULT_SUPERSAW } from '@/types/instrument';
import type { InstrumentConfig } from '@typedefs/instrument';
import { peakAbs, renderOffline, rms, type Rendered } from './toneKnobRender';

let Tone: typeof ToneNs;
let factory: typeof import('../../factories/ToneJSSynthFactory');

beforeAll(async () => {
  installRealWebAudio();
  Tone = await import('tone');
  factory = await import('../../factories/ToneJSSynthFactory');
}, 120000);

const config = (synthType: string, block: object): InstrumentConfig =>
  ({ id: 1, name: synthType, type: 'synth', synthType, effects: [], volume: -12, pan: 0, ...block }) as unknown as InstrumentConfig;

interface Playable { triggerAttackRelease(n: string, d: number, t: number): void; connect(d: unknown): void; applyConfig(c: unknown): void }

/** Render a note with `sound` set by a live edit on an instrument made from the defaults. */
const heard = (make: () => unknown, sound: object | null, seconds = 1): Promise<Rendered> => renderOffline(Tone, seconds, () => {
  const synth = make() as Playable;
  synth.connect(Tone.getDestination());
  if (sound) synth.applyConfig(sound);
  synth.triggerAttackRelease('C4', 0.7, 0.05);
});

/** RMS of the difference relative to the first render. */
function difference(a: Rendered, b: Rendered): number {
  let d = 0, e = 0;
  for (let i = 0; i < a.samples.length; i++) { d += (a.samples[i] - b.samples[i]) ** 2; e += a.samples[i] ** 2; }
  return Math.sqrt(d / e);
}

/** Level of the overtones: the step from sample to sample weighs a component by its frequency. */
const brightness = (r: Rendered, from: number, to: number): number =>
  rms({ ...r, samples: r.samples.map((v, i) => v - (r.samples[i - 1] ?? 0)) }, from, to);

const saw = (block: object) => ({ ...DEFAULT_SUPERSAW, ...block });
const steady = { ...DEFAULT_SUPERSAW.filter, cutoff: 600 };

describe('SuperSaw', () => {
  const poly = () => factory.createSuperSaw(config('SuperSaw', { superSaw: DEFAULT_SUPERSAW }));
  const mono = () => factory.createSuperSawMono(config('SuperSaw', { superSaw: DEFAULT_SUPERSAW }));

  it.each([['keyboard', poly], ['tracker channel', mono]] as const)('on a %s: the filter envelope opens and closes the filter', async (_n, make) => {
    const env = { attack: 1, decay: 150, sustain: 0, release: 100 };
    const flat = await heard(make, saw({ filter: { ...steady, envelopeAmount: 0 }, filterEnvelope: env }));
    const swept = await heard(make, saw({ filter: { ...steady, envelopeAmount: 75 }, filterEnvelope: env }));
    const long = await heard(make, saw({ filter: { ...steady, envelopeAmount: 75 }, filterEnvelope: { ...env, decay: 600 } }));
    const bright = [flat, swept, long].map((r) => [brightness(r, 0.06, 0.12)]);
    expect(bright[1][0]).toBeGreaterThan(bright[0][0] * 1.5);
    expect(bright[2][0]).toBeGreaterThan(bright[1][0] * 1.2);
  }, 60000);

  it('voices change the unison and keep the level', async () => {
    const levels = [];
    for (const voices of [3, 5, 7, 9]) levels.push(rms(await heard(poly, saw({ voices }), 2), 0.1, 0.7));
    expect(new Set(levels.map((l) => l.toFixed(6))).size).toBe(4);
    expect(Math.max(...levels) / Math.min(...levels)).toBeLessThan(1.8);
  }, 60000);

  it('sustain 0 is silence', async () => {
    const r = await heard(poly, saw({ envelope: { attack: 1, decay: 50, sustain: 0, release: 10 } }));
    expect(peakAbs(r, 0.4, 0.7)).toBeLessThan(0.001);
  }, 60000);
});

describe('Organ', () => {
  const make = () => factory.createOrgan(config('Organ', { organ: DEFAULT_ORGAN }));
  const quiet = { ...DEFAULT_ORGAN, keyClick: 0, vibrato: { type: 'V3', depth: 0 }, rotary: { enabled: false, speed: 'slow' } };
  const on = { enabled: true, volume: 80, decay: 'fast', harmonic: 'third' };

  it.each([
    ['percussion', { percussion: on }], ['key click', { keyClick: 100 }], ['vibrato depth', { vibrato: { type: 'V3', depth: 100 } }],
    ['rotary', { rotary: { enabled: true, speed: 'fast' } }],
  ])('%s is heard', async (_n, block) => {
    const dry = await heard(make, quiet);
    const wet = await heard(make, { ...quiet, ...block });
    // The first 20 ms of the note for the click, which is over by then; the whole note for the rest.
    const part = (r: Rendered) => (_n === 'key click' ? { ...r, samples: r.samples.slice(2205, 3087) } : r);
    expect(difference(part(dry), part(wet))).toBeGreaterThan(0.05);
  }, 60000);

  it('percussion volume scales the percussion', async () => {
    const dry = await heard(make, quiet);
    const soft = difference(dry, await heard(make, { ...quiet, percussion: { ...on, volume: 20 } }));
    expect(difference(dry, await heard(make, { ...quiet, percussion: on }))).toBeGreaterThan(soft * 2);
  }, 60000);
});

describe('FM and AM modulation envelope', () => {
  it('decay and sustain, and the AM release, are heard', async () => {
    const { createToneSynthNode } = await import('../toneSynthKnobs');
    const base = { modulationIndex: 10, harmonicity: 3, envelope: { attack: 5, decay: 100, sustain: 80, release: 500 } };
    const env = { attack: 5, decay: 100, sustain: 30, release: 300 };
    const render = (type: string, modulationEnvelope: object) =>
      heard(() => createToneSynthNode(type, config(type, { ...base, modulationEnvelope }), {}), null);
    const out: string[] = [];
    for (const type of ['FMSynth', 'ToneAM']) {
      const ref = await render(type, env);
      for (const [stage, value] of [['decay', 600], ['sustain', 90], ['release', 20]] as const) {
        const d = difference(ref, await render(type, { ...env, [stage]: value }));
        out.push(`${type}.${stage}=${d.toFixed(4)}`);
      }
    }
    for (const line of out) expect(Number(line.split('=')[1]), line).toBeGreaterThan(0.001);
  }, 120000);
});
