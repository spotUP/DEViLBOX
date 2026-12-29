/**
 * The controls of the Faust Flute: the knobs of flute_ui_MIDI (physmodels.lib) with its ranges and defaults, and In Tune, ours.
 * Inventory: thoughts/shared/research/faust-flute-parameter-audit-2026-12-29.md
 */
import { NKSSection } from '@/midi/performance/types';
import type { PackageParam } from '@engine/registry/SynthDescriptor';
import { packageValues, type PackagePreset } from '@engine/registry/packageValues';

/** `dsp`: the name the worklet knows it by */
export const FLUTE_PARAMS: ReadonlyArray<PackageParam & { dsp: string }> = [
  { key: 'mouth_position', dsp: 'mouthPosition', name: 'Mouth Position', section: 'Blowing', min: 0, max: 1, def: 0.5, continuous: true, cc: 1 },
  { key: 'attack', dsp: 'envAttack', name: 'Attack', section: 'Blowing', min: 0, max: 30, def: 1, continuous: true, cc: 73 },
  { key: 'vibrato_frequency', dsp: 'vibratoFreq', name: 'Vibrato Frequency', section: 'Vibrato', min: 1, max: 10, def: 5, continuous: true, cc: 76 },
  { key: 'vibrato_gain', dsp: 'vibratoGain', name: 'Vibrato Gain', section: 'Vibrato', min: 0, max: 1, def: 0.5, continuous: true, cc: 77 },
  { key: 'bend', dsp: 'bend', name: 'Pitch Bend', section: 'Pitch', min: -2, max: 2, def: 0, continuous: true },
  { key: 'in_tune', dsp: 'inTune', name: 'In Tune', section: 'Pitch', min: 0, max: 1, def: 1, choices: ['Off', 'On'] },
  { key: 'sustain', dsp: 'sustain', name: 'Sustain Pedal', section: 'Pitch', min: 0, max: 1, def: 0, choices: ['Off', 'On'], cc: 64 },
  { key: 'output_gain', dsp: 'outGain', name: 'Output Gain', section: 'Output', min: 0, max: 1, def: 0.5, continuous: true, cc: 7 },
];

export const FLUTE_KNOB_SECTIONS: Readonly<Record<string, NKSSection>> = {
  Vibrato: NKSSection.LFO, Pitch: NKSSection.MODULATION, Output: NKSSection.OUTPUT,
};

/** What the worklet is sent: its names, the stored values */
export const fluteValues = (stored?: readonly (number | null | undefined)[]): Record<string, number> => {
  const values = packageValues(FLUTE_PARAMS, stored);
  return Object.fromEntries(FLUTE_PARAMS.map((p, i) => [p.dsp, values[i]]));
};

export const FLUTE_PRESETS: readonly PackagePreset[] = [
  { name: 'Flute', values: {} },
  { name: 'Plain Flute, No Vibrato', values: { vibrato_gain: 0, mouth_position: 0.6 } },
  { name: 'Slow Wide Vibrato', values: { vibrato_frequency: 3, vibrato_gain: 1, mouth_position: 0.6 } },
  { name: 'Nervous Vibrato', values: { vibrato_frequency: 8.5, vibrato_gain: 0.8, mouth_position: 0.55 } },
  { name: 'Slow Breath', values: { attack: 30, vibrato_gain: 0.3, mouth_position: 0.7 } },
  { name: 'Far Mouth Position', values: { mouth_position: 0.8 } },
  { name: 'Overblown', values: { mouth_position: 0.33, in_tune: 0 } },
  { name: 'Out of Tune, as the Model', values: { in_tune: 0 } },
];
