/** The R-100 as a package: everything the app has to know about it. Its settings are `config.lemus`, as for every lemus machine. */
import { NKSSection } from '@/midi/performance/types';
import type { SynthPackage } from '@engine/registry/SynthDescriptor';
import { LEMUS_KNOB_SECTIONS, lemusRom, lemusSounds } from '../lemus-shared/machine';
import { LemusDrumSynth } from '../lemus-shared/LemusDrumSynth';
import { R100 } from './machine';

declare module '@typedefs/instrument/base' {
  interface PackageSynthTypes {
    /** R-100 emulation by the lemus project (AGPL-3.0, WASM); it runs live */
    LemusR100: true;
  }
}

export const r100Package: SynthPackage = {
  id: 'LemusR100',
  name: 'R-100 (Sample ROM Drum Machine)',
  category: 'wasm',
  loadMode: 'eager',
  configKey: 'lemus',
  create: (config) => new LemusDrumSynth(R100, config.lemus, { instrumentId: config.id, song: [100, 127] }),
  // By upstream's figures with the real ROMs (its level standard): the loudest bass drum at velocity 127 peaks at -6.0 dBFS.
  // This puts it at +3, beside the other drum machines (volumeNormalization.ts).
  volumeOffsetDb: 9,
  params: R100.params,
  knobSections: { ...LEMUS_KNOB_SECTIONS, Performance: NKSSection.SYNTHESIS, Sequencer: NKSSection.SEQUENCER, 'Panel Keys': NKSSection.SEQUENCER, Pads: NKSSection.SEQUENCER },
  nks: { type: 'Drums', characters: ['Digital', 'Percussive'] },
  loadControls: () => import('./Controls').then((m) => ({ default: m.R100Controls })),
  loadPanel: () => import('./Panel').then((m) => ({ default: m.R100Panel })),
  ...lemusSounds(R100),
  rom: lemusRom(R100.roms!),
  catalog: {
    categories: ['drums'],
    name: 'R-100 (Sample ROM Drum Machine)',
    shortName: 'R-100',
    description: 'Emulation of the R-100 by the lemus project (AGPL-3.0): the unit\'s own program runs on its board, with the sample chips and the output stage, live, and its three kits. Silent until you load the program and the sound ROM of your own unit. Not affiliated with Kawai.',
    bestFor: ['Kicks', 'Snares', 'Toms', 'Hi-hats', 'Percussion'],
    icon: 'Disc',
    color: 'text-accent-highlight',
  },
  help: {
    overview: `An emulation of the R-100 from the lemus project: its CPU runs the unit's own program, with the eight voices of its
sample chips and the output stage after them. The drums, the display and the sequencer are the program's, so it is silent until
you load the program and the sound ROM from your own unit. The electronic and the jazz/fusion kit are two more ROMs for the same
socket, and the factory patterns a SysEx file; all three are extras.
Source: https://github.com/lemus-dev/lemus (AGPL-3.0). DEViLBOX is open under the same terms:
https://github.com/spotUP/DEViLBOX. Not affiliated with Kawai.`,
    keyParameters: [
      { name: 'Stereo Volume', description: 'The level of the stereo outputs.' },
      { name: 'Metronome Volume', description: 'The click of the unit\'s own sequencer; a cable in the METRONOME jack takes it out of the mix.' },
      { name: 'Kit', description: 'Which sound ROM is in the socket: stock, electronic or jazz/fusion.' },
      { name: 'Pads 1 to 8', description: 'The pads play the sounds of the group that Instrument Select has chosen. Each is a control of its own, so a pad controller can play them.' },
      { name: 'Sequencer', description: 'Patterns, songs and chains on the unit\'s own keys. Sync to Song sends it the song\'s clock.' },
    ],
    tips: [
      'Notes B1 (35) to B3 (59) play the drums at the places other drum machines here have them: C2 bass drum, D2 snare, D#2 claps, F#2 closed hat, A#2 open hat, C#3 crash, D#3 ride, E3 china.',
      'Every other note goes to the unit as it is. From C4 (60) up are the congas, shaker, agogo, cowbell, timbale, tambourine and claves.',
      'Those places follow the note table the unit has when it leaves the factory. If you change the table on the unit, the drums move with it.',
      'The unit\'s memory with your patterns and songs is saved in the song.',
      'The ROM files can be loaded one by one or together in a .zip. They are recognised by their content, whatever they are called.',
    ],
    trackerUsage: 'One drum per note, one or more channels. Accented notes play louder. Every control has a MIDI route under lemus.<key>.',
  },
};
