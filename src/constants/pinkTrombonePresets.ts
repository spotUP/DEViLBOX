import type { InstrumentPreset } from '@typedefs/instrument';
import type { PinkTromboneConfig } from '@engine/pinktrombone/PinkTromboneSynth';
import { PINK_TROMBONE_PRESETS, DEFAULT_PINK_TROMBONE } from '@engine/pinktrombone/PinkTromboneSynth';

/** A vowel leaves what the user typed to be spoken, how fast and high, and whether it is sung, as it is. */
const { text: _text, speed: _speed, speechPitch: _speechPitch, singMode: _singMode, ...VOICE } = DEFAULT_PINK_TROMBONE;

function makePreset(name: string, overrides: Partial<PinkTromboneConfig>): InstrumentPreset['config'] {
  return {
    type: 'synth',
    name,
    synthType: 'PinkTrombone',
    pinkTrombone: { ...VOICE, ...overrides, preset: name },
    effects: [],
    volume: -8,
    pan: 0,
  };
}

export const PINK_TROMBONE_FACTORY_PRESETS: InstrumentPreset['config'][] = Object.entries(PINK_TROMBONE_PRESETS).map(
  ([name, overrides]) => makePreset(name, overrides)
);
