/**
 * The controls of TinySynth: every setting webaudio-tinysynth 1.1.3 has for one channel, with its defaults.
 * Inventory: thoughts/shared/research/tinysynth-parameter-audit-2026-12-29.md
 */
import { NKSSection } from '@/midi/performance/types';
import type { PackageParam } from '@engine/registry/SynthDescriptor';
import { packageValues, type PackagePreset } from '@engine/registry/packageValues';
import type { TinySynthSettings } from './engine';
import { DRUM_NAMES, FIRST_DRUM_KEY, PROGRAM_NAMES } from './names';

const OFF_ON = ['Off', 'On'] as const;
const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

export const TINY_SYNTH_PARAMS: readonly PackageParam[] = [
  { key: 'program', name: 'Program', section: 'Sound', min: 0, max: 127, def: 0, choices: PROGRAM_NAMES.map((name, i) => `${i + 1} ${name}`) },
  { key: 'drums', name: 'Drum Kit', section: 'Sound', min: 0, max: 1, def: 0, choices: OFF_ON },
  { key: 'quality', name: 'Quality', section: 'Sound', min: 0, max: 1, def: 1, choices: ['One Oscillator', 'Two or More'] },
  { key: 'volume', name: 'Volume', section: 'Channel', min: 0, max: 127, def: 100, continuous: true, cc: 7 },
  { key: 'expression', name: 'Expression', section: 'Channel', min: 0, max: 127, def: 127, continuous: true, cc: 11 },
  { key: 'pan', name: 'Pan', section: 'Channel', min: -64, max: 63, def: 0, continuous: true, cc: 10 },
  { key: 'modulation', name: 'Vibrato', section: 'Play', min: 0, max: 127, def: 0, continuous: true, cc: 1 },
  { key: 'bend', name: 'Pitch Bend', section: 'Play', min: -1, max: 1, def: 0, continuous: true },
  { key: 'bend_range', name: 'Bend Range', section: 'Play', min: 0, max: 24, def: 2 },
  { key: 'sustain', name: 'Sustain Pedal', section: 'Play', min: 0, max: 1, def: 0, choices: OFF_ON, cc: 64 },
  { key: 'coarse', name: 'Coarse Tune', section: 'Tuning', min: -64, max: 63, def: 0 },
  { key: 'fine', name: 'Fine Tune', section: 'Tuning', min: -100, max: 100, def: 0, continuous: true },
  { key: 'reverb', name: 'Reverb', section: 'Output', min: 0, max: 1, def: 0.3, continuous: true, cc: 91 },
  { key: 'voices', name: 'Voices', section: 'Output', min: 1, max: 64, def: 64 },
  { key: 'master', name: 'Master Volume', section: 'Output', min: 0, max: 1, def: 0.5, continuous: true },
];

export const TINY_SYNTH_KNOB_SECTIONS: Readonly<Record<string, NKSSection>> = {
  Channel: NKSSection.MIXER, Play: NKSSection.MODULATION, Output: NKSSection.OUTPUT,
};

export function tinySynthSettings(stored: readonly (number | null | undefined)[] = []): TinySynthSettings {
  const values = packageValues(TINY_SYNTH_PARAMS, stored);
  const of = (key: string) => values[TINY_SYNTH_PARAMS.findIndex((p) => p.key === key)];
  return {
    program: of('program'), drums: of('drums') > 0.5, quality: of('quality'),
    volume: of('volume'), expression: of('expression'), pan: of('pan'),
    modulation: of('modulation'), bend: of('bend'), bendRange: of('bend_range'), sustain: of('sustain') > 0.5,
    coarse: of('coarse'), cents: of('fine'), reverb: of('reverb'), voices: of('voices'), master: of('master'),
  };
}

/** All 128 programs, the drum kit, and some that use the other controls */
export const TINY_SYNTH_PRESETS: readonly PackagePreset[] = [
  ...PROGRAM_NAMES.map((name, program) => ({ name: `${String(program + 1).padStart(3, '0')} ${name}`, values: { program } })),
  { name: 'Drum Kit', values: { drums: 1 } },
  { name: 'Drum Kit, One Oscillator', values: { drums: 1, quality: 0, reverb: 0 } },
  { name: 'Chip Square Lead', values: { program: 80, quality: 0, reverb: 0 } },
  { name: 'Chip Saw Lead', values: { program: 81, quality: 0, reverb: 0 } },
  { name: 'Chip Bass', values: { program: 38, quality: 0, reverb: 0 } },
  { name: 'Vibrato Violin', values: { program: 40, modulation: 40 } },
  { name: 'Church Organ, Big Room', values: { program: 19, reverb: 0.8 } },
  { name: 'Dry Electric Piano', values: { program: 4, reverb: 0 } },
];

/** The drums and their keys, for the editor: "B1 Acoustic Bass Drum" */
export const DRUM_KEYS: readonly string[] = DRUM_NAMES.map((name, i) => {
  const key = FIRST_DRUM_KEY + i;
  return `${NOTES[key % 12]}${Math.floor(key / 12) - 1} ${name}`;
});
