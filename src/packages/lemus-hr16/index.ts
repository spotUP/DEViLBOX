/** The HR-16 and the HR-16:B as packages: everything the app has to know about them. Their settings are `config.lemus`, as for every lemus machine. */
import { NKSSection } from '@/midi/performance/types';
import type { SynthPackage } from '@engine/registry/SynthDescriptor';
import { LEMUS_KNOB_SECTIONS, lemusRom, lemusSounds, type LemusMachine } from '../lemus-shared/machine';
import { LemusDrumSynth } from '../lemus-shared/LemusDrumSynth';
import { HR16, HR16B } from './machine';

declare module '@typedefs/instrument/base' {
  interface PackageSynthTypes {
    /** HR-16 emulation by the lemus project (AGPL-3.0, WASM); it runs live */
    LemusHR16: true;
    /** The HR-16:B: the same board with other sounds */
    LemusHR16B: true;
  }
}

const unit = (id: 'LemusHR16' | 'LemusHR16B', machine: LemusMachine, name: string, sounds: string,
  views: Pick<SynthPackage, 'loadControls' | 'loadPanel'>): SynthPackage => ({
  id,
  name: `${name} (Sample ROM Drum Machine)`,
  category: 'wasm',
  loadMode: 'eager',
  configKey: 'lemus',
  create: (config) => new LemusDrumSynth(machine, config.lemus, { instrumentId: config.id, song: [100, 127] }),
  // By upstream's figures with the real ROMs (0.1.3): the default kit's loudest sound peaks at -6.1 dBFS on the HR-16 and at -5.9
  // on the HR-16:B. This puts it at +3, beside the other drum machines (volumeNormalization.ts).
  volumeOffsetDb: 9,
  params: machine.params,
  knobSections: { ...LEMUS_KNOB_SECTIONS, Sequencer: NKSSection.SEQUENCER, 'Panel Keys': NKSSection.SEQUENCER, Pads: NKSSection.SEQUENCER },
  nks: { type: 'Drums', characters: ['Digital', 'Percussive'] },
  ...views,
  ...lemusSounds(machine),
  rom: lemusRom(machine.roms!),
  catalog: {
    categories: ['drums'],
    name: `${name} (Sample ROM Drum Machine)`,
    shortName: name,
    description: `Emulation of the ${name} by the lemus project (AGPL-3.0): the unit's own program runs on its board, with the chip that plays its recordings and the circuits after the converter, live. Silent until you load the program and the sound ROMs of your own unit. Not affiliated with Alesis.`,
    bestFor: ['Kicks', 'Snares', 'Toms', 'Hi-hats', 'Percussion'],
    icon: 'Disc',
    color: 'text-accent-highlight',
  },
  help: {
    overview: `An emulation of the ${name} from the lemus project: its CPU runs the unit's own program, with the chip that plays 16
recordings at 47 kHz, the converter and the output filters after it. ${sounds} The drums, the display and the sequencer
are the program's, so it is silent until you load the program and both sound ROMs from your own unit.
Source: https://github.com/lemus-dev/lemus (AGPL-3.0). DEViLBOX is open under the same terms:
https://github.com/spotUP/DEViLBOX. Not affiliated with Alesis.`,
    keyParameters: [
      { name: 'Volume', description: 'The level of output 1.' },
      { name: 'Select', description: 'The data slider. The unit asks for it: a page, a drum, a value.' },
      { name: 'Voice, Tune, Mix', description: 'Keys of the unit: which recording each of the 16 pads plays, its tuning, its level and its place left to right.' },
      { name: 'Pads', description: 'The 16 pads play and select a drum. Each is a control of its own, so a pad controller can play them.' },
      { name: 'Sequencer', description: 'Patterns, songs, swing and fills on the unit\'s own keys. With Sync to Song on it follows the song.' },
    ],
    tips: [
      'Notes: C2 (36) kick, D2 snare, D#2 claps, F2 / G2 / A2 / C3 the four toms, F#2 closed hat, G#2 mid hat, A#2 open hat, C#3 crash, D#3 ride, C#2, F#3, G#3 and C4 percussion.',
      'Drums follow the velocity of a note, as MIDI notes do on the unit.',
      'The unit\'s memory with your patterns and drum sets is saved in the song.',
      'If the notes play nothing, the unit no longer takes MIDI notes: MIDI/Utility, Receive MIDI Drum Notes.',
      'The ROM files can be loaded one by one or together in a .zip. They are recognised by their content, whatever they are called.',
    ],
    trackerUsage: 'One drum per note, one or more channels. Accented notes play louder. Every control has a MIDI route under lemus.<key>.',
  },
});

export const hr16Package = unit('LemusHR16', HR16, 'HR-16', 'It is the first of the two units.', {
  loadControls: () => import('./Controls').then((m) => ({ default: m.Hr16Controls })),
  loadPanel: () => import('./Panel').then((m) => ({ default: m.Hr16Panel })),
});
export const hr16bPackage = unit('LemusHR16B', HR16B, 'HR-16:B', 'It is the HR-16\'s board with a program and recordings of its own.', {
  loadControls: () => import('./Controls').then((m) => ({ default: m.Hr16bControls })),
  loadPanel: () => import('./Panel').then((m) => ({ default: m.Hr16bPanel })),
});
