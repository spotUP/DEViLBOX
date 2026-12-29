/** TinySynth as a package: everything the app has to know about it. */
import type { PackageConfig, SynthPackage } from '@engine/registry/SynthDescriptor';
import { packagePresets } from '@engine/registry/packageValues';
import { TINY_SYNTH_KNOB_SECTIONS, TINY_SYNTH_PARAMS, TINY_SYNTH_PRESETS } from './table';
import { TinySynth } from './TinySynth';

declare module '@typedefs/instrument/base' {
  interface PackageSynthTypes {
    /** General MIDI set on plain Web Audio oscillators, webaudio-tinysynth by g200kg (Apache-2.0) */
    TinySynth: true;
  }
}
declare module '@typedefs/instrument/defaults' {
  interface InstrumentConfig {
    tinySynth?: PackageConfig;
  }
}

export const tinySynthPackage: SynthPackage = {
  id: 'TinySynth',
  name: 'TinySynth (General MIDI)',
  category: 'native',
  loadMode: 'eager',
  configKey: 'tinySynth',
  create: (config) => new TinySynth(config.tinySynth),
  volumeOffsetDb: 0,
  params: TINY_SYNTH_PARAMS,
  knobSections: TINY_SYNTH_KNOB_SECTIONS,
  nks: { type: 'Synth Misc', subType: 'Classic', characters: ['Digital', 'Lo-Fi'] },
  loadControls: () => import('./Controls').then((m) => ({ default: m.TinySynthControls })),
  noPanelReason: 'webaudio-tinysynth is a program for web pages: no unit was ever built, so there is no front to draw.',
  factoryPresets: packagePresets(TINY_SYNTH_PARAMS, TINY_SYNTH_PRESETS),
  catalog: {
    categories: ['vintage'],
    name: 'TinySynth (General MIDI)',
    shortName: 'TinySynth',
    description: 'All 128 General MIDI programs and a drum kit from a few oscillators each, no samples: webaudio-tinysynth by g200kg (Apache-2.0).',
    bestFor: ['General MIDI', 'Sketches', 'Chip sounds', 'Drums'],
    icon: 'Music2',
    color: 'text-accent-success',
  },
  help: {
    overview: `webaudio-tinysynth by g200kg: the 128 sounds of General MIDI and its drums, made from one to three oscillators
or noises to a note, without samples. An oscillator can modulate the pitch or the level of another one, which gives the FM
pianos, bells and brass. Source: https://github.com/g200kg/webaudio-tinysynth (Apache-2.0).`,
    keyParameters: [
      { name: 'Program', description: 'The 128 programs, numbered 1 to 128 as in General MIDI.' },
      { name: 'Drum Kit', description: 'Every key from B1 to A5 plays its own drum, as channel 10 does in General MIDI.' },
      { name: 'Quality', description: 'Two or More is the FM set. One Oscillator is a simpler second set with a chip sound.' },
      { name: 'Volume / Expression', description: 'Two loudness controls that multiply, as MIDI controllers 7 and 11.' },
      { name: 'Vibrato', description: 'Depth of the 5 Hz vibrato, up to 100 cents. MIDI controller 1.' },
      { name: 'Pitch Bend / Bend Range', description: 'Bends sounding notes by up to the range in semitones.' },
      { name: 'Coarse Tune / Fine Tune', description: 'Semitones and cents, for the notes that follow.' },
      { name: 'Reverb', description: 'A half second room. At 0 it is switched off and saves processor time.' },
      { name: 'Voices', description: 'The most notes at once. At the limit released notes end first, then the oldest.' },
    ],
    tips: [
      'A compressor at the end evens out loud chords: lower the Master Volume for more dynamics.',
      'Quality at One Oscillator with Reverb at 0 is the lightest setting.',
      'Program changes are heard from the next note on.',
    ],
    trackerUsage: 'Polyphonic: chords in one instrument on several channels. Pitch slides and vibrato of the pattern bend the sounding notes. Every knob has a MIDI route under tinySynth.<key>.',
  },
};
