/** The Drumulator as a package: everything the app has to know about it. Its settings are `config.lemus`, as for every lemus machine. */
import { NKSSection } from '@/midi/performance/types';
import type { SynthPackage } from '@engine/registry/SynthDescriptor';
import { LEMUS_KNOB_SECTIONS, lemusRom, lemusSounds } from '../lemus-shared/machine';
import { LemusDrumSynth } from '../lemus-shared/LemusDrumSynth';
import { DRUMULATOR } from './machine';

declare module '@typedefs/instrument/base' {
  interface PackageSynthTypes {
    /** Drumulator emulation by the lemus project (AGPL-3.0, WASM); it runs live */
    LemusDrumulator: true;
  }
}

export const drumulatorPackage: SynthPackage = {
  id: 'LemusDrumulator',
  name: 'Drumulator (Sample ROM Drum Machine)',
  category: 'wasm',
  loadMode: 'eager',
  configKey: 'lemus',
  create: (config) => new LemusDrumSynth(DRUMULATOR, config.lemus, { instrumentId: config.id, song: [110, 127] }),
  // By upstream's figures with the real ROMs (0.1.4): at the default knobs the loudest sound peaks at -6.0 dBFS and a beat at
  // -9.8. This puts the beat at +2, beside the other drum machines (volumeNormalization.ts). The unit's fifteen loudnesses are 2.3 dB apart:
  // a song's plain notes play the thirteenth, accented ones the last.
  volumeOffsetDb: 12,
  params: DRUMULATOR.params,
  knobSections: { ...LEMUS_KNOB_SECTIONS, Sequencer: NKSSection.SEQUENCER, 'Panel Keys': NKSSection.SEQUENCER },
  nks: { type: 'Drums', characters: ['Digital', 'Percussive'] },
  loadControls: () => import('./Controls').then((m) => ({ default: m.DrumulatorControls })),
  loadPanel: () => import('./Panel').then((m) => ({ default: m.DrumulatorPanel })),
  ...lemusSounds(DRUMULATOR),
  rom: lemusRom(DRUMULATOR.roms!),
  catalog: {
    categories: ['drums'],
    name: 'Drumulator (Sample ROM Drum Machine)',
    shortName: 'Drumulator',
    description: 'Emulation of the E-mu Drumulator by the lemus project (AGPL-3.0): its channel controller, converters, output filters and mixer run live. Every sound is a recording in the unit, so it is silent until you load the ROMs of your own unit. Not affiliated with E-mu.',
    bestFor: ['Kicks', 'Snares', 'Toms', 'Hi-hats', 'Claps'],
    icon: 'Disc',
    color: 'text-accent-highlight',
  },
  help: {
    overview: `An emulation of the E-mu Drumulator from the lemus project: the controller that reads the recordings, the level and
main converters, the output filters with the toms' sweep, and the mixer. Every sound of the unit is a recording in its ROMs:
it is silent until you load the four sound ROMs from your own unit; only the metronome is a circuit. With its operating
system too, the unit's own sequencer runs, with its displays and all keys.
Source: https://github.com/lemus-dev/lemus (AGPL-3.0). DEViLBOX is open under the same terms:
https://github.com/spotUP/DEViLBOX. Not affiliated with E-mu.`,
    keyParameters: [
      { name: 'Mix Volume', description: 'The output level of the unit.' },
      { name: 'Metronome Volume', description: 'The click: note C4, and the metronome of the unit\'s own sequencer.' },
      { name: 'RT4 and RT3', description: 'The trimmers of the two tom filters: how bright the low tom, and the mid and high toms, are.' },
      { name: 'OSC jumpers', description: 'Test points on the board. Bridged, a tom filter rings on its own, as when a technician trims it.' },
      { name: 'Slider', description: 'Sets tempo, level or accent for the unit\'s own sequencer, whichever key is on.' },
      { name: 'Sequencer', description: 'The unit\'s own segments and songs, on its own keys and displays. It needs the operating system. With Sync to Song on it follows the song in its External Clock mode.' },
    ],
    tips: [
      'Notes: B1 (35) and C2 (36) bass, D2 and E2 snare, C#2 rim, D#2 claps, F2 / A2 / C3 low, mid and high tom, F#2 closed hat, A#2 open hat, C#3 cymbal, G#3 cowbell, B3 clave, C4 metronome.',
      'Each drum follows the velocity of a key or pad, in fifteen steps of 2.3 dB. Under velocity 8 it is silent, as on the unit.',
      'Without the operating system the keys 1 to 7 play the drums printed under them.',
      'The five ROM files can be loaded one by one or together in a .zip. They are recognised by their content, whatever they are called.',
    ],
    trackerUsage: 'One drum per note, one or more channels. Accented notes play louder. Every control has a MIDI route under lemus.<key>.',
  },
};
