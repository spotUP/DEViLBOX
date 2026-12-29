/** The Faust Flute as a package: everything the app has to know about it. */
import type { PackageConfig, SynthPackage } from '@engine/registry/SynthDescriptor';
import { packagePresets } from '@engine/registry/packageValues';
import { FaustFlute } from './FaustFlute';
import { FLUTE_KNOB_SECTIONS, FLUTE_PARAMS, FLUTE_PRESETS } from './table';

declare module '@typedefs/instrument/base' {
  interface PackageSynthTypes {
    /** Physical model of a flute from the Faust library (MIT, WASM) */
    FaustFlute: true;
  }
}
declare module '@typedefs/instrument/defaults' {
  interface InstrumentConfig {
    faustFlute?: PackageConfig;
  }
}

export const faustFlutePackage: SynthPackage = {
  id: 'FaustFlute',
  name: 'Faust Flute (Physical Model)',
  category: 'wasm',
  loadMode: 'eager',
  configKey: 'faustFlute',
  create: (config) => new FaustFlute(config.faustFlute),
  // Measured 2026-12-29 (the module in node, 48 kHz, C5, velocity 100): -13.3 dBFS RMS. -3.3 puts it on Braids' -16.6.
  volumeOffsetDb: -3.3,
  params: FLUTE_PARAMS,
  knobSections: FLUTE_KNOB_SECTIONS,
  nks: { type: 'Flute', subType: 'Synth', characters: ['Physical Model'] },
  loadControls: () => import('./Controls').then((m) => ({ default: m.FaustFluteControls })),
  noPanelReason: 'A physical model written as a Faust example: no unit was ever built, so there is no front to draw.',
  factoryPresets: packagePresets(FLUTE_PARAMS, FLUTE_PRESETS),
  catalog: {
    categories: ['lead'],
    name: 'Faust Flute (Physical Model)',
    shortName: 'Faust Flute',
    description: 'A blown tube, computed: the flute model of the Faust library by Romain Michon (MIT).',
    bestFor: ['Flute', 'Wind instruments', 'Breath noise', 'Leads'],
    icon: 'Wind',
    color: 'text-accent-highlight',
  },
  help: {
    overview: `A physical model of a flute from the library of the Faust language, by Romain Michon: breath, a mouth hole and a
tube whose length sets the pitch. Source: https://github.com/grame-cncm/faust, examples/physicalModeling/fluteMIDI.dsp (MIT).`,
    keyParameters: [
      { name: 'Mouth Position', description: 'Where the mouth sits on the tube. From 0.45 to 0.85 it plays the note; outside that the tube jumps to another register.' },
      { name: 'Attack', description: 'How long the breath takes to rise, in milliseconds.' },
      { name: 'Vibrato Frequency / Vibrato Gain', description: 'Speed and depth of the vibrato of the breath.' },
      { name: 'In Tune', description: 'The model by itself plays high notes far too low and low notes too high. On corrects the length of the tube; Off is the model as written, and what songs with the old plugin have.' },
      { name: 'Pitch Bend', description: 'Two semitones down or up.' },
      { name: 'Output Gain', description: 'Loudness after the tube, without a change of the tone.' },
    ],
    tips: [
      'The velocity is the pressure of the breath: under about 80 of 127 the tube does not speak and only the breath is heard. Use Output Gain or the mixer for softer notes.',
      'The best range is C3 to C6.',
      'The Overblown preset uses a mouth position outside the playing range on purpose.',
    ],
    trackerUsage: 'Polyphonic, 16 voices. Pitch slides and vibrato of the pattern move the sounding notes. Every knob has a MIDI route under faustFlute.<key>.',
  },
};
