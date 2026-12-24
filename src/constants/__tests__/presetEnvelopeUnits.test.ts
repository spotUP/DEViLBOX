/**
 * Regression 2026-12-24: presets wrote envelope sustain as 0.7 (and some their times in seconds) for synths that read
 * percent and milliseconds, so a held note faded to near silence after the decay.
 */
import { describe, expect, it } from 'vitest';
import { FACTORY_PRESETS } from '../factoryPresets';
import { ALL_PRESETS } from '../synthPresets/allPresets';

/** The synths whose engine divides sustain by 100 and the envelope times by 1000. */
const PERCENT_SYNTHS = [
  'Wavetable', 'PolySynth', 'PWMSynth', 'FormantSynth', 'HarmonicSynth', 'SuperSaw', 'ChipSynth', 'WobbleBass',
  'Synth', 'MonoSynth', 'DuoSynth', 'FMSynth', 'ToneAM', 'NoiseSynth',
];

type Envelope = { attack?: number; decay?: number; sustain?: number; release?: number };

/** Every object under a key that ends in "envelope", at any depth. */
function envelopesOf(value: unknown, path: string): Array<[string, Envelope]> {
  if (!value || typeof value !== 'object') return [];
  return Object.entries(value).flatMap(([key, child]): Array<[string, Envelope]> => {
    const at = `${path} ${key}`;
    if (/envelope$/i.test(key) && child && typeof child === 'object') return [[at, child as Envelope]];
    return envelopesOf(child, at);
  });
}

const envelopes = PERCENT_SYNTHS.flatMap((type) => [
  ...FACTORY_PRESETS.filter((p) => p.synthType === type).flatMap((p) => envelopesOf(p, `${type} / ${p.name}`)),
  ...(ALL_PRESETS[type] ?? []).flatMap((p) => envelopesOf(p.config, `${type} / ${p.name}`)),
]);

describe('presets of the synths that read percent and milliseconds', () => {
  it('no sustain is written as a fraction', () => {
    expect(envelopes.length).toBeGreaterThan(150);
    expect(envelopes.filter(([, e]) => (e.sustain ?? 0) > 0 && (e.sustain ?? 0) <= 1).map(([at, e]) => `${at}: ${e.sustain}`)).toEqual([]);
  });

  it('no envelope has its times in seconds', () => {
    // All times at 0 is a switched-off envelope.
    const inSeconds = envelopes.filter(([, e]) => {
      const longest = Math.max(e.attack ?? 0, e.decay ?? 0, e.release ?? 0);
      return e.decay !== undefined && longest > 0 && longest <= 5;
    });
    expect(inSeconds.map(([at]) => at)).toEqual([]);
  });
});
