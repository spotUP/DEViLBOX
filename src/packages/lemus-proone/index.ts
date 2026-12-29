/** The Pro-One as a package: everything the app has to know about it. Its settings are `config.lemus`, as in every song so far. */
import type { SynthPackage } from '@engine/registry/SynthDescriptor';
import { LEMUS_KNOB_SECTIONS, lemusSounds } from '../lemus-shared/machine';
import { LemusSynth } from '../lemus-shared/LemusSynth';
import { PRO_ONE } from './machine';

declare module '@typedefs/instrument/base' {
  interface PackageSynthTypes {
    /** Pro-One circuit emulation by the lemus project (AGPL-3.0, WASM) */
    LemusProOne: true;
  }
}

export const proOnePackage: SynthPackage = {
  id: 'LemusProOne',
  name: 'Pro-One (Analog Mono Synth)',
  category: 'wasm',
  loadMode: 'eager',
  configKey: 'lemus',
  create: (config) => new LemusSynth(PRO_ONE, config.lemus),
  // Measured 2026-12-28 (proone.wasm in node, 48 kHz, C3 held 2 s): Default -18.3 dBFS RMS, peak -10.9. +1.7 puts it on Braids' -16.6.
  volumeOffsetDb: 1.7,
  params: PRO_ONE.params,
  knobSections: LEMUS_KNOB_SECTIONS,
  nks: { type: 'Bass', subType: 'Synth', characters: ['Analog', 'Monophonic'] },
  loadControls: () => import('./Controls').then((m) => ({ default: m.ProOneControls })),
  loadPanel: () => import('./Panel').then((m) => ({ default: m.ProOnePanel })),
  ...lemusSounds(PRO_ONE),
  catalog: {
    categories: ['juce-synths'],
    name: 'Pro-One (Analog Mono Synth)',
    shortName: 'Pro-One',
    description: 'Circuit emulation of the Pro-One by the lemus project (AGPL-3.0): two oscillators, resonant filter, modulation matrix, arpeggiator, two-sequence memory. Not affiliated with Sequential.',
    bestFor: ['Bass', 'Leads', 'Sync sweeps', 'Sequences'],
    icon: 'Music',
    color: 'text-accent-highlight',
  },
  help: {
    overview: `A circuit emulation of the Pro-One monophonic synthesizer from the lemus project: two oscillators, a noise
source, a four-pole low-pass filter, two envelopes, an LFO, a modulation matrix with Wheel and Direct routes, a
two-sequence step recorder and an arpeggiator. The Faceplate view draws the whole panel with its wheels and 37 keys;
the Editor view shows the same controls with a plot for each section.
Source: https://github.com/lemus-dev/lemus (AGPL-3.0). DEViLBOX is open under the same terms:
https://github.com/spotUP/DEViLBOX. Not affiliated with Sequential.`,
    keyParameters: [
      { name: 'Oscillator A / Oscillator B', description: 'Frequency, Octave and one switch per wave shape. Shapes add up; with every shape off the oscillator is silent. Sync locks Oscillator A to Oscillator B.' },
      { name: 'Mixer', description: 'Levels of Oscillator A, Oscillator B and Noise into the filter. High levels drive the filter.' },
      { name: 'Filter', description: 'Cutoff and Resonance of the low-pass filter. Envelope Amount sets how far the Filter Envelope opens it, Keyboard Amount how far the cutoff follows the note.' },
      { name: 'Filter Envelope / Amplifier Envelope', description: 'Attack, Decay, Sustain and Release for the filter sweep and for the loudness.' },
      { name: 'Modulation', description: 'Three sources (Filter Envelope, Oscillator B, LFO), each with an amount and a route: Direct is always on, Wheel passes through the Modulation wheel. Five destination switches pick the Wheel bus, the Direct bus or neither.' },
      { name: 'Glide', description: 'Slide time between notes. Auto glides only when notes overlap.' },
      { name: 'Mode', description: 'Retrigger restarts the envelopes on every key, Repeat fires them at the LFO rate, Drone holds the amplifier open.' },
      { name: 'Sequencer and Arpeggiator', description: 'Record on, pick Sequence 1 or 2 and play up to 40 notes; Record off plays the sequence at the LFO rate, transposed by the held key. The recorded sequence is saved with the instrument.' },
      { name: 'Power', description: 'Off silences the unit and restarts its circuits when switched on again.' },
    ],
    tips: [
      'The LFO Frequency knob is the clock of the sequencer, the arpeggiator and Repeat.',
      'Switch Oscillator B to Low Frequency with Keyboard off to use it as a second LFO.',
      'Sync on, then Filter Envelope routed Direct to Oscillator A Frequency, gives the classic sync sweep.',
      'The unit has no velocity: use Volume, the envelopes or the tracker volume column for dynamics.',
      'The rear jacks are drawn but not connected.',
    ],
    trackerUsage: 'Monophonic: one note per row on one channel. Overlapping notes glide when Glide Auto is on. Every knob has a MIDI route under lemus.<key>.',
  },
};
