/**
 * The FormantSynth factory presets lay far apart in level, because each vowel's three bands pass a different share of
 * the source. Each preset now carries its own volume. Real Tone, rendered offline, no device opened.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { installRealWebAudio, resolveWorkletsFromPublic } from '@/test/audio/realWebAudio';
import { FORMANT_SYNTH_PRESETS } from '@constants/synthPresets/formantSynth';
import { FACTORY_PRESETS } from '@constants/factoryPresets';
import type { InstrumentConfig } from '@/types/instrument';

const RATE = 44100;
const NOTES = ['C3', 'C4', 'C5'];
/** Middle of the three notes, each the RMS of its loudest 0.3 s. */
// 6 dB under the first level: four-note chords went up to 4.7 dB over full scale (softSynthPresetsDiffer).
// 2 dB lower since 2026-12-28: the synth's offset went from -1 to -3 with the shared speech level.
const LEVEL = -31.5;

let Tone: typeof import('tone');
let createFormantSynth: typeof import('../factories/CommunitySynthFactory')['createFormantSynth'];

beforeAll(async () => {
  installRealWebAudio();
  resolveWorkletsFromPublic();
  Tone = await import('tone');
  ({ createFormantSynth } = await import('../factories/CommunitySynthFactory'));
}, 300000);

interface Live {
  connect(to: unknown): void;
  triggerAttack(note: string, time: number, velocity: number): void;
  triggerRelease(note: string, time: number): void;
}

async function play(config: Partial<InstrumentConfig>, note: string): Promise<{ rms: number; peak: number }> {
  const buffer = await Tone.Offline(() => {
    const synth = createFormantSynth({ id: 1, ...config } as InstrumentConfig) as unknown as Live;
    synth.connect(Tone.getDestination());
    synth.triggerAttack(note, 0.05, 1);
    synth.triggerRelease(note, 1.5);
  }, 1.6, 1, RATE);
  const a = buffer.getChannelData(0);
  const size = Math.round(0.3 * RATE);
  const step = size / 10;
  let loudest = 0;
  for (let from = 0; from + size <= a.length; from += step) {
    let sum = 0;
    for (let i = from; i < from + size; i++) sum += a[i] * a[i];
    loudest = Math.max(loudest, sum / size);
  }
  const peak = a.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
  return { rms: 10 * Math.log10(loudest + 1e-12), peak: 20 * Math.log10(peak + 1e-9) };
}

// The preset dropdown's list: since 2026-12-25 it holds the synth's own preset list (synthPresets/formantSynth) as well.
const presets = FACTORY_PRESETS.filter((p) => p.synthType === 'FormantSynth') as Array<Partial<InstrumentConfig> & { name: string }>;

describe('FormantSynth factory presets', () => {
  it('covers both preset lists', () => {
    expect(presets).toHaveLength(22);
    for (const p of FORMANT_SYNTH_PRESETS) expect(presets.map((x) => x.name)).toContain(p.name);
  });

  it.each(presets.map((p) => [p.name, p] as const))('%s plays at the common level and never above 0 dB', async (_name, preset) => {
    const played = [];
    for (const note of NOTES) played.push(await play(preset, note));
    const middle = played.reduce((sum, p) => sum + p.rms, 0) / NOTES.length;
    for (const p of played) expect(p.peak).toBeLessThan(0);
    expect(Math.abs(middle - LEVEL), `${middle.toFixed(1)} dB`).toBeLessThan(1);
  }, 60000);
});
