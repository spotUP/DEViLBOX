/**
 * A SynthPreset (constants/synthPresets) holds only the synth's own config. This places it in an instrument: under the
 * key the engine reads, flat for the Tone core synths and the SID banks. One mapper for the preset dropdown and the drum pads.
 */
import type { SynthType } from '@typedefs/instrument/base';
import type { InstrumentConfig, PolySynthConfig } from '@typedefs/instrument';
import type { SynthPreset } from '@constants/synthPresets/types';
import { ensureCompleteInstrumentConfig } from '@/lib/migration';
import { polySynthPatch } from '@constants/polySynthPatch';
import { WAVESABRE_START_VOLUME_DB, type WaveSabreInstrumentConfig } from '@typedefs/wavesabreInstrument';

// Map SynthType → the InstrumentConfig property key for its sub-config
const SYNTH_CONFIG_KEY: Record<string, string> = {
  TB303: 'tb303', DubSiren: 'dubSiren', SpaceLaser: 'spaceLaser',
  SuperSaw: 'superSaw', PolySynth: 'polySynth', Organ: 'organ',
  DrumMachine: 'drumMachine', PWMSynth: 'pwmSynth', StringMachine: 'stringMachine',
  FormantSynth: 'formantSynth', WobbleBass: 'wobbleBass', HarmonicSynth: 'harmonicSynth',
  ChipSynth: 'chipSynth', Synare: 'synare', Wavetable: 'wavetable', GTUltraSynth: 'gtUltra',
  V2: 'v2', TunefishSynth: 'tunefish', OidosSynth: 'oidos', WaveSabreSynth: 'wavesabre', UpRoughSoftsynth: 'upRoughSoftsynth',
};

/**
 * Synths whose engine reads every field, or keeps the previous sound's value for a missing one (TB303): a preset names
 * only some, the default table gives the rest. Not for DrumMachine: its engine has its own values for a missing field
 * (an 808 snare is not the table's 909 snare).
 */
const COMPLETED_FROM_DEFAULTS = new Set<SynthType>(['ChipSynth', 'SpaceLaser', 'TB303', 'DubSiren']);

/** A SynthPreset's config as InstrumentConfig fields: under the key the engine reads, flat for the Tone core synths and the SID banks. */
export function synthPresetToInstrumentFields(synthType: SynthType, config: SynthPreset['config']): Partial<InstrumentConfig> {
  if (synthType === 'PolySynth') return polySynthPatch(config as Partial<PolySynthConfig>) as Partial<InstrumentConfig>;
  // The variant marker selects the synth and its editor panel
  if (synthType === 'WaveSabreSynth') {
    const patch = config as Partial<WaveSabreInstrumentConfig>;
    const variant = patch.slaughter ? 'slaughter' : 'falcon';
    return { wavesabre: { ...patch, synthType: variant }, xrns: { synthType: `wavesabre-${variant}` }, volume: WAVESABRE_START_VOLUME_DB };
  }
  const key = SYNTH_CONFIG_KEY[synthType];
  if (!key) return config as Partial<InstrumentConfig>;
  if (!COMPLETED_FROM_DEFAULTS.has(synthType)) return { [key]: config } as Partial<InstrumentConfig>;
  const whole = ensureCompleteInstrumentConfig({ synthType, [key]: config } as unknown as InstrumentConfig);
  return { [key]: whole[key as keyof InstrumentConfig] } as Partial<InstrumentConfig>;
}
