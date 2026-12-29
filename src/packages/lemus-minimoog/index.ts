/** The Minimoog Model D as a package: everything the app has to know about it. Its settings are `config.lemus`, as for every lemus machine. */
import { NKSSection } from '@/midi/performance/types';
import type { SynthPackage } from '@engine/registry/SynthDescriptor';
import { LEMUS_KNOB_SECTIONS, lemusSounds } from '../lemus-shared/machine';
import { LemusSynth } from '../lemus-shared/LemusSynth';
import { MINIMOOG } from './machine';

declare module '@typedefs/instrument/base' {
  interface PackageSynthTypes {
    /** Minimoog Model D circuit emulation by the lemus project (AGPL-3.0, WASM) */
    LemusMinimoog: true;
  }
}

export const minimoogPackage: SynthPackage = {
  id: 'LemusMinimoog',
  name: 'Minimoog Model D (Analog Mono Synth)',
  category: 'wasm',
  loadMode: 'eager',
  configKey: 'lemus',
  create: (config) => new LemusSynth(MINIMOOG, config.lemus),
  // Measured 2026-12-29 (minimoog.wasm in node, 48 kHz, C3 held 2 s): Default -17.3 dBFS RMS, peak -12.5. +0.7 puts it on Braids' -16.6.
  volumeOffsetDb: 0.7,
  params: MINIMOOG.params,
  knobSections: { ...LEMUS_KNOB_SECTIONS, 'Filter Contour': NKSSection.ENVELOPE, 'Loudness Contour': NKSSection.ENVELOPE, Controllers: NKSSection.MODULATION },
  nks: { type: 'Bass', subType: 'Synth', characters: ['Analog', 'Monophonic'] },
  loadControls: () => import('./Controls').then((m) => ({ default: m.MinimoogControls })),
  loadPanel: () => import('./Panel').then((m) => ({ default: m.MinimoogPanel })),
  ...lemusSounds(MINIMOOG),
  catalog: {
    categories: ['juce-synths'],
    name: 'Minimoog Model D (Analog Mono Synth)',
    shortName: 'Minimoog',
    description: 'Circuit emulation of the Minimoog Model D by the lemus project (AGPL-3.0): three oscillators, ladder filter, two contours, feedback cable from PHONES. Heavy: needs a fast computer. Not affiliated with Moog Music.',
    bestFor: ['Bass', 'Leads', 'Filter sweeps', 'Feedback'],
    icon: 'Music',
    color: 'text-accent-highlight',
  },
  help: {
    overview: `A circuit emulation of the Minimoog Model D from the lemus project: three oscillators, a mixer with noise and
an external input, the four-pole ladder filter, a filter contour, a loudness contour, and the left-hand controller with
its two wheels. The analog boards run from their schematics, so it is heavy: it needs a fast computer, and one or two
of them at a time. It rests when no key sounds. The Faceplate view shows the unit with its 44 keys; the Editor view
shows the same controls with plots of the oscillators and the contours.
Source: https://github.com/lemus-dev/lemus (AGPL-3.0). DEViLBOX is open under the same terms:
https://github.com/spotUP/DEViLBOX. Not affiliated with Moog Music.`,
    keyParameters: [
      { name: 'Oscillator 1 / 2 / 3', description: 'Range from LO to 2 feet and six wave forms each. Frequency tunes Oscillators 2 and 3 by up to 7 semitones against Oscillator 1.' },
      { name: 'Oscillator 3 Control', description: 'On: the keyboard plays Oscillator 3. Off: it runs free, for use as a modulation source.' },
      { name: 'Mixer', description: 'A level and a switch for each oscillator, the noise and the external input. High levels drive the filter.' },
      { name: 'Filter', description: 'Cutoff Frequency, Emphasis (the resonance; it starts to sing near 7.7) and Amount of Contour. Keyboard Control 1 and 2 make the cutoff follow the note by a third, two thirds or all of it.' },
      { name: 'Filter Contour / Loudness Contour', description: 'Attack Time, Decay Time and Sustain Level. The Decay switch on the left-hand controller makes a released note fade at the Decay Time; off, it stops at once.' },
      { name: 'Modulation', description: 'Modulation Mix blends Oscillator 3 and the noise, the Modulation Wheel sets how much. Oscillator Modulation and Filter Modulation send it to the pitch and to the cutoff.' },
      { name: 'Phones to External Input Cable', description: 'The owners\' feedback patch: turn on External Input, raise External Input Volume and Phones Volume. The Overload lamp shows a hot signal.' },
      { name: 'Power', description: 'Off silences the unit; switched on again, its pitch comes in from cold.' },
    ],
    tips: [
      'The lowest key held is the one that sounds, and notes that overlap do not strike the contours again.',
      'The unit has no velocity: use Volume, the contours or the tracker volume column for dynamics.',
      'The wheels stay where they are left, as on the unit. A double-click on a wheel in the Faceplate view sets it back.',
      'Emphasis at 10 and the feedback cable cost the most computing time.',
      'The external input takes only the feedback cable here: an instrument gets no other sound in DEViLBOX.',
    ],
    trackerUsage: 'Monophonic: one note per row on one channel. Glide On and Glide slide between notes. Every knob has a MIDI route under lemus.<key>.',
  },
};
