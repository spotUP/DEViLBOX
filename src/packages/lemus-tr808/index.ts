/** The TR-808 as a package: everything the app has to know about it. Its settings are `config.lemus`, as for every lemus machine. */
import { NKSSection } from '@/midi/performance/types';
import type { SynthPackage } from '@engine/registry/SynthDescriptor';
import { LEMUS_KNOB_SECTIONS, lemusRom, lemusSounds } from '../lemus-shared/machine';
import { LemusDrumSynth } from '../lemus-shared/LemusDrumSynth';
import { TR808, TR808_HITS } from './machine';

declare module '@typedefs/instrument/base' {
  interface PackageSynthTypes {
    /** TR-808 circuit emulation by the lemus project (AGPL-3.0, WASM); its hits are rendered ahead of time */
    LemusTR808: true;
  }
}

export const tr808Package: SynthPackage = {
  id: 'LemusTR808',
  name: 'TR-808 (Circuit Drum Machine)',
  category: 'wasm',
  loadMode: 'eager',
  configKey: 'lemus',
  create: (config) => new LemusDrumSynth(TR808, config.lemus, { instrumentId: config.id, plan: TR808_HITS }),
  // Measured 2026-12-29 (tr808.wasm in node, 48 kHz): Default's kick peaks at -25.5 dBFS plain, -16.7 accented. +23 puts the two
  // around the kick of the TR808 (+1.1 dBFS, volumeNormalization.ts), whose accent adds 2.6 dB where this one adds 8.7.
  volumeOffsetDb: 23,
  params: TR808.params,
  knobSections: { ...LEMUS_KNOB_SECTIONS, Sequencer: NKSSection.SEQUENCER, 'Panel Keys': NKSSection.SEQUENCER, 'Multi Out': NKSSection.OUTPUT },
  nks: { type: 'Drums', characters: ['Analog', 'Percussive'] },
  loadControls: () => import('./Controls').then((m) => ({ default: m.Tr808Controls })),
  loadPanel: () => import('./Panel').then((m) => ({ default: m.Tr808Panel })),
  ...lemusSounds(TR808),
  rom: lemusRom(TR808.roms!),
  catalog: {
    categories: ['drums'],
    name: 'TR-808 (Circuit Drum Machine)',
    shortName: 'TR-808 Circuit',
    description: 'Circuit emulation of the TR-808 by the lemus project (AGPL-3.0): all sixteen sounds, tone, decay, tuning and service trimmers. Its hits are rendered ahead of time from the circuits, so it plays light. Its own sequencer needs your CPU ROM. Not affiliated with Roland.',
    bestFor: ['Kicks', 'Snares', 'Hi-hats', 'Cowbell', 'Congas'],
    icon: 'Disc',
    color: 'text-accent-highlight',
  },
  help: {
    overview: `A circuit emulation of the TR-808 from the lemus project: the eleven voice boards run from their schematics.
That is too heavy for the audio thread, so DEViLBOX records every drum from the circuits as you turn a knob, in the
background, and plays the recordings. The old sound plays on until the new one is ready. The Faceplate view shows the
unit, its rear jacks and its service view; the Editor view has the same controls.
Source: https://github.com/lemus-dev/lemus (AGPL-3.0). DEViLBOX is open under the same terms:
https://github.com/spotUP/DEViLBOX. Not affiliated with Roland.`,
    keyParameters: [
      { name: 'Accent Level', description: 'How much louder an accented hit is. A note at velocity 100 or more is accented; the unit knows no other dynamics.' },
      { name: 'Bass Drum', description: 'Level, Tone and Decay. BD Decay Range on the service view sets how long the kick rings at full Decay.' },
      { name: 'Snare Drum', description: 'Level, Tone (the balance of its two resonators) and Snappy (the noise).' },
      { name: 'Toms / Congas', description: 'Level, Tuning and the switch from tom to conga for each of the three.' },
      { name: 'Rim Shot / Claves, Clap / Maracas', description: 'One level each, and the switch between the two sounds.' },
      { name: 'Cowbell, Cymbal, Hi-Hats', description: 'Levels, the tone and decay of the cymbal and the decay of the open hat. The closed hat cuts the open one.' },
      { name: 'Circuit and trimmers', description: 'The early or the late boards, and the trimmers a service engineer sets: clap offset, noise level, both cowbell pitches.' },
      { name: 'Output cables', description: 'A cable in a jack takes the voice out of the mix, as on the unit. The jack leads nowhere here, so the voice is silent.' },
      { name: 'Sequencer', description: 'The unit\'s own programming with step keys, Mode, Tempo and Start/Stop. It runs the original CPU program, which you load from a dump of your own unit. With DIN Sync on it follows the song.' },
    ],
    tips: [
      'Notes: C2 (36) kick, D2 snare, F2 / A2 / C3 toms, C#2 rim shot, D#2 clap, G#3 cowbell, C#3 cymbal, A#2 open hat, F#2 closed hat.',
      'Without the ROM, the step keys 2 to 12 on the panel play the voices printed at the Instrument switch.',
      'One instrument can play on several channels: they all share the same recorded hits.',
      'Offline export waits for the hits, so no drum is missing at the start.',
    ],
    trackerUsage: 'One drum per note, one or more channels. Accent: volume column or velocity at 100 of 127 and above. Every control has a MIDI route under lemus.<key>.',
  },
};
