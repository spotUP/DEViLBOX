/** The RY30 as a package: everything the app has to know about it. Its settings are `config.lemus`, as for every lemus machine. */
import { NKSSection } from '@/midi/performance/types';
import type { SynthPackage } from '@engine/registry/SynthDescriptor';
import { LEMUS_KNOB_SECTIONS, lemusRom, lemusSounds } from '../lemus-shared/machine';
import { LemusDrumSynth } from '../lemus-shared/LemusDrumSynth';
import { RY30 } from './machine';

declare module '@typedefs/instrument/base' {
  interface PackageSynthTypes {
    /** RY30 emulation by the lemus project (AGPL-3.0, WASM); it runs live */
    LemusRY30: true;
  }
}

export const ry30Package: SynthPackage = {
  id: 'LemusRY30',
  name: 'RY30 (Sample ROM Drum Machine)',
  category: 'wasm',
  loadMode: 'eager',
  configKey: 'lemus',
  create: (config) => new LemusDrumSynth(RY30, config.lemus, { instrumentId: config.id, song: [100, 127] }),
  // By upstream's figures with the real ROMs (its level standard): the default kit's bass drum at full velocity peaks at -6.0
  // dBFS, the loudest tom at -0.7. This puts the bass drum at +2, beside the other drum machines (volumeNormalization.ts).
  volumeOffsetDb: 8,
  params: RY30.params,
  knobSections: { ...LEMUS_KNOB_SECTIONS, Performance: NKSSection.MODULATION, Sequencer: NKSSection.SEQUENCER, 'Panel Keys': NKSSection.SEQUENCER, Pads: NKSSection.SEQUENCER },
  nks: { type: 'Drums', characters: ['Digital', 'Percussive'] },
  loadControls: () => import('./Controls').then((m) => ({ default: m.Ry30Controls })),
  loadPanel: () => import('./Panel').then((m) => ({ default: m.Ry30Panel })),
  ...lemusSounds(RY30),
  rom: lemusRom(RY30.roms!),
  catalog: {
    categories: ['drums'],
    name: 'RY30 (Sample ROM Drum Machine)',
    shortName: 'RY30',
    description: 'Emulation of the RY30 by the lemus project (AGPL-3.0): the unit\'s own program runs on its board, with the sample chip and its filters and the output stage, live. Silent until you load the program and the wave ROMs of your own unit. Not affiliated with Yamaha.',
    bestFor: ['Kicks', 'Snares', 'Toms', 'Hi-hats', 'Percussion'],
    icon: 'Disc',
    color: 'text-accent-highlight',
  },
  help: {
    overview: `An emulation of the RY30 from the lemus project: its CPU runs the unit's own program, with the chip that plays 16
voices with an envelope and filters each, and the output stage after it. The drums, the display and the sequencer are the
program's, so it is silent until you load the program and both wave ROMs from your own unit.
Source: https://github.com/lemus-dev/lemus (AGPL-3.0). DEViLBOX is open under the same terms:
https://github.com/spotUP/DEViLBOX. Not affiliated with Yamaha.`,
    keyParameters: [
      { name: 'Volume', description: 'The level of the output.' },
      { name: 'Data', description: 'The data slider: the value the display asks for.' },
      { name: 'Control Wheel and Parameter Selector', description: 'The wheel changes the pitch, decay, pan, filter or balance of a drum while it plays, whichever the selector is at.' },
      { name: 'Pads A to L', description: 'The 12 pads play the drums of the pad bank. Each is a control of its own, so a pad controller can play them.' },
      { name: 'Sequencer', description: 'Patterns and songs on the unit\'s own keys. Sync to Song sends it the song\'s clock.' },
    ],
    tips: [
      'Notes B1 (35) to B3 (59) strike the pads: C2 bass drum, D2 snare, F2 / A2 / C3 / D3 toms, F#2 closed hat, A#2 open hat, C#3 crash, D#3 ride, C#2 and D#2 percussion.',
      'Every other note goes to the unit as it is: there, note N plays voice 100 + N, so 0 to 14 are kicks, 15 to 33 snares and rims, 60 to 64 cymbals, 65 to 84 percussion.',
      'Pads struck at the same moment share one strength, as the unit measures one for all of them.',
      'The unit\'s memory with your voices and patterns is saved in the song.',
      'The ROM files can be loaded one by one or together in a .zip. They are recognised by their content, whatever they are called.',
    ],
    trackerUsage: 'One drum per note, one or more channels. Accented notes play louder. Every control has a MIDI route under lemus.<key>.',
  },
};
