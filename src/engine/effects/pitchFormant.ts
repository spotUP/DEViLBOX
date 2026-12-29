/**
 * Pitch and Formant: the controls of the effect that took the place of the Csound pitch shifter plugin.
 *
 * Measured on a pulse tone with one resonance against the original's orchestra (numbers:
 * thoughts/shared/research/pitch-formant-parameter-audit-2026-12-29.md): up is up in both, pitch carries the formants along in both, and formant comes on top. The original's own
 * formant move was uneven (+12 gave 5 to 12 semitones); the stretcher moves it by what the knob says.
 */
import type { Pedal } from './pedals';

export const PITCH_FORMANT = {
  name: 'Pitch and Formant', group: 'Pitch', prefix: 'pitchFormant',
  description: 'Pitch shifter that can move the formants, the colour of a voice, by themselves or hold them still',
  credit: 'Signalsmith Stretch by Geraint Luff / Signalsmith Audio (MIT).',
  params: [
    { key: 'pitch', label: 'Pitch', min: -12, max: 12, def: 0, unit: 'st' },
    { key: 'formant', label: 'Formant', min: -12, max: 12, def: 0, unit: 'st' },
    // Not the stretcher's automatic search (0): it moved the formants of a 100 Hz tone by 0.1 to 0.5 of 12 semitones.
    { key: 'formantBase', label: 'Voice Pitch', min: 50, max: 500, def: 100, unit: 'Hz', log: true },
    { key: 'keepFormants', label: 'Keep Formants', min: 0, max: 1, def: 0, step: true, unit: '' },
  ],
  presets: [
    { name: 'Same Voice, Higher', params: { pitch: 4, formant: 0, formantBase: 150, keepFormants: 1 } },
    { name: 'Same Voice, Lower', params: { pitch: -5, formant: 0, formantBase: 120, keepFormants: 1 } },
    { name: 'Helium', params: { pitch: 7, formant: 3, formantBase: 150, keepFormants: 0 } },
    { name: 'Giant', params: { pitch: -7, formant: -3, formantBase: 100, keepFormants: 0 } },
    { name: 'Small Throat', params: { pitch: 0, formant: 5, formantBase: 120, keepFormants: 0 } },
    { name: 'Big Chest', params: { pitch: 0, formant: -4, formantBase: 120, keepFormants: 0 } },
    { name: 'Octave Down', params: { pitch: -12, formant: 0, formantBase: 100, keepFormants: 0 } },
    { name: 'Fifth Up', params: { pitch: 7, formant: 0, formantBase: 100, keepFormants: 0 } },
  ],
} as const satisfies Omit<Pedal, 'kind'>;

export const pitchFormantDefaults = (): Record<string, number> => Object.fromEntries(PITCH_FORMANT.params.map((p) => [p.key, p.def]));
