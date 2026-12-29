/** The Matrix-1000 as a package: everything the app has to know about it. */
import { NKSSection } from '@/midi/performance/types';
import type { PackageConfig, SynthPackage } from '@engine/registry/SynthDescriptor';
import { MATRIX_SECTION, PARAMS } from './machine';
import { Matrix1000Synth } from './Matrix1000Synth';
import { MATRIX_PRESETS } from './presets';
import { SOURCE_URL } from './source';

declare module '@typedefs/instrument/base' {
  interface PackageSynthTypes {
    /** Matrix-1000 emulation from retromulator (GPL-3.0, WASM), without the unit's firmware */
    Matrix1000: true;
  }
}

export const matrix1000Package: SynthPackage = {
  id: 'Matrix1000',
  name: 'Matrix-1000 (Analog Poly Synth)',
  category: 'wasm',
  loadMode: 'eager',
  configKey: 'matrix1000',
  create: (config) => new Matrix1000Synth(config.matrix1000),
  // Measured 2026-12-29 (Matrix1000.wasm in node, 48 kHz, C3 held 2 s): Default -20.0 dBFS RMS, peak -13.1. +3.4 puts it on Braids' -16.6.
  volumeOffsetDb: 3.4,
  params: PARAMS,
  knobSections: {
    Mixer: NKSSection.MIXER, Filter: NKSSection.FILTER, 'Envelope 1': NKSSection.ENVELOPE, 'Envelope 2': NKSSection.ENVELOPE, 'Envelope 3': NKSSection.ENVELOPE,
    'LFO 1': NKSSection.LFO, 'LFO 2': NKSSection.LFO, Vibrato: NKSSection.LFO, [MATRIX_SECTION]: NKSSection.MODULATION, Unit: NKSSection.OUTPUT,
  },
  nks: { type: 'Synth Misc', subType: 'Classic', characters: ['Analog', 'Polyphonic'] },
  loadControls: () => import('./Controls').then((m) => ({ default: m.Matrix1000Controls })),
  loadPanel: () => import('./Panel').then((m) => ({ default: m.Matrix1000Panel })),
  factoryPresets: MATRIX_PRESETS,
  // A sound leaves the levers, the volume and the unit's own settings open (null): they keep their values
  mergeConfig: (current, update) => {
    const now = (current as Partial<PackageConfig> | undefined)?.params, next = (update as Partial<PackageConfig>).params ?? now ?? [];
    return { ...(update as Partial<PackageConfig>), params: PARAMS.map((p, i) => next[i] ?? now?.[i] ?? p.def) };
  },
  catalog: {
    categories: ['juce-synths'],
    name: 'Matrix-1000 (Analog Poly Synth)',
    shortName: 'Matrix-1000',
    description: 'Emulation of the Matrix-1000 from the retromulator project (GPL-3.0): six voices, two oscillators each, resonant four-pole filter, three envelopes and a ten-route modulation matrix. Not affiliated with Oberheim.',
    bestFor: ['Brass', 'Strings', 'Pads', 'Sync leads'],
    icon: 'Music',
    color: 'text-accent-highlight',
  },
  help: {
    overview: `An emulation of the Matrix-1000, a six-voice rack synthesizer with analog voices under digital control. Each
voice has two oscillators, noise, a resonant four-pole low-pass filter with frequency modulation, two amplifiers, three envelopes,
two LFOs, two ramps and a tracking generator, joined by ten free modulation routes. The original has no knobs: here every parameter
of a patch has one, in the Editor view with its plots and on the drawn Faceplate. The emulation needs no firmware.
Source: ${SOURCE_URL} (GPL-3.0). Not affiliated with Oberheim.`,
    keyParameters: [
      { name: 'Oscillator 1 / Oscillator 2', description: 'Wave Select picks the pulse, the wave or both; Wave Shape bends the wave from sawtooth (0) to triangle (63). Oscillator 2 adds Detune and noise. Frequency 0 is the played note, 12 an octave above.' },
      { name: 'Mixer', description: 'Oscillator Mix at 63 is Oscillator 1 alone, at 0 Oscillator 2 alone. Oscillator Sync locks the two together.' },
      { name: 'Filter', description: 'Filter Frequency counts in semitones. Set Filter Keyboard to Keyboard so that high notes stay as bright as low ones. Envelope 1 sweeps the filter; Frequency Modulation lets Oscillator 1 shake it at audio rate.' },
      { name: 'Envelope 1, 2, 3', description: 'Envelope 2 opens the amplifier, Envelope 1 the filter, Envelope 3 the frequency modulation; all three are sources of the matrix. Amplitude sets how strong they are, and velocity can add to it.' },
      { name: 'LFO 1 and LFO 2', description: 'LFO 1 reaches the oscillator frequency directly, LFO 2 the pulse width. Tempo Sync replaces Speed with the nearest rate the unit has to a note length of the song.' },
      { name: 'Matrix Modulation', description: 'Ten routes, each with a source, an amount and a destination. The amounts are not linear: the upper third does most of the work.' },
      { name: 'Vibrato', description: 'A third LFO for all voices, faded in with Lever 2. Set Levers of an oscillator to Vibrato or Both to hear it.' },
      { name: 'Controller Timing', description: 'Original updates the voices about 80 times a second, one after another, like the unit. Smooth updates all of them together and more often.' },
      { name: 'Analog Spread', description: 'Lets the six voices differ like the parts of a real unit. Analog Spread Unit picks another unit.' },
    ],
    tips: [
      'Load SysEx File in the Editor view takes your own Matrix-6, 6R and 1000 patches and banks.',
      'Keyboard Mode Unison plays all six voices on one note; add Oscillator 2 Detune for width.',
      'The unit is mono. Use the instrument effects for chorus and stereo.',
      'The factory sounds are in the ROM of the unit and are not included.',
    ],
    trackerUsage: 'Polyphonic: each tracker channel has its own six voices, so a released chord rings on under the next. Every control has a MIDI route under matrix1000.<key>.',
  },
};
