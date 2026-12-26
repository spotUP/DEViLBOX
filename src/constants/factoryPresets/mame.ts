import type { InstrumentPreset } from '../../types/instrument';
import { CZ101_PRESET_NAMES, cz101PresetParameters } from '../../engine/cz101/cz101Presets';
import { CZ101_TONE_NAME_PARAM, CZ101_TONE_PARAM } from '../../engine/cz101/cz101Sysex';

/** One factory preset per bank entry: the names and knob values come from the bank, not from here. */
const CZ101_FACTORY_PRESETS: InstrumentPreset['config'][] = CZ101_PRESET_NAMES.map((name, index) => ({
  type: 'synth' as const,
  name: `CZ ${name}`,
  synthType: 'CZ101' as const,
  // Empty tone: an imported patch the instrument carries would play instead of this one
  parameters: { [CZ101_TONE_PARAM]: '', [CZ101_TONE_NAME_PARAM]: '', ...cz101PresetParameters(index), volume: 0.8 },
  effects: [],
  volume: -8,
  pan: 0,
}));

// ============================================================================
// MAME CLASSIC PRESETS - Hardware-accurate classic synths. The Ensoniq VFX and the Yamaha
// SWP30 have none: their waves are ROMs the app does not ship.
// ============================================================================

export const MAME_PRESETS: InstrumentPreset['config'][] = [
  {
    type: 'synth' as const,
    name: 'ESQ-1 Bass',
    synthType: 'MAMEDOC',
    // Saw, struck hard and cut short
    parameters: { waveform: 1, attack_time: 0.002, release_time: 0.12 },
    effects: [],
    volume: -8,
    pan: 0,
  },
  {
    type: 'synth' as const,
    name: 'ESQ-1 Gritty Keys',
    synthType: 'MAMEDOC',
    // 12% pulse: the thinnest, buzziest wave the chip has built in
    parameters: { waveform: 6, attack_time: 0.005, release_time: 0.35 },
    effects: [],
    volume: -10,
    pan: 0,
  },
  {
    type: 'synth' as const,
    name: 'MKS-20 E.Piano 1',
    synthType: 'MAMERSA',
    parameters: { preset: 6 },
    effects: [],
    volume: -10,
    pan: 0,
  },
  {
    type: 'synth' as const,
    name: 'RD-1000 Grand',
    synthType: 'MAMERSA',
    // Piano 1, without the chorus
    parameters: { preset: 0, chorusEnabled: 0 },
    effects: [],
    volume: -8,
    pan: 0,
  },
  ...CZ101_FACTORY_PRESETS,
];
