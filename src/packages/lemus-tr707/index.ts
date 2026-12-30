/** The TR-707 as a package: everything the app has to know about it. Its settings are `config.lemus`, as for every lemus machine. */
import { NKSSection } from '@/midi/performance/types';
import type { SynthPackage } from '@engine/registry/SynthDescriptor';
import { LEMUS_KNOB_SECTIONS, lemusRom, lemusSounds } from '../lemus-shared/machine';
import { LemusDrumSynth } from '../lemus-shared/LemusDrumSynth';
import { TR707 } from './machine';

declare module '@typedefs/instrument/base' {
  interface PackageSynthTypes {
    /** TR-707 circuit emulation by the lemus project (AGPL-3.0, WASM); it runs live */
    LemusTR707: true;
  }
}

export const tr707Package: SynthPackage = {
  id: 'LemusTR707',
  name: 'TR-707 (Sample ROM Drum Machine)',
  category: 'wasm',
  loadMode: 'eager',
  configKey: 'lemus',
  create: (config) => new LemusDrumSynth(TR707, config.lemus, { instrumentId: config.id, song: [80, 120] }),
  // By upstream's figure with the real ROMs (its level standard): bass drum 2 at velocity 100 and the default levels peaks at -6
  // dBFS. This puts it at +2.5, and a song's plain notes about 5 dB under that, beside the other drum machines (volumeNormalization.ts).
  volumeOffsetDb: 8.5,
  params: TR707.params,
  knobSections: { ...LEMUS_KNOB_SECTIONS, Sequencer: NKSSection.SEQUENCER, 'Panel Keys': NKSSection.SEQUENCER, 'Multi Out': NKSSection.OUTPUT },
  nks: { type: 'Drums', characters: ['Digital', 'Percussive'] },
  loadControls: () => import('./Controls').then((m) => ({ default: m.Tr707Controls })),
  loadPanel: () => import('./Panel').then((m) => ({ default: m.Tr707Panel })),
  ...lemusSounds(TR707),
  rom: lemusRom(TR707.roms!),
  catalog: {
    categories: ['drums'],
    name: 'TR-707 (Sample ROM Drum Machine)',
    shortName: 'TR-707 ROM',
    description: 'Emulation of the TR-707 by the lemus project (AGPL-3.0): its sound chips, envelopes, faders and mixer run from their schematics, live. Every sound is a recording in the unit, so it is silent until you load the ROMs of your own unit. Not affiliated with Roland.',
    bestFor: ['Kicks', 'Snares', 'Claps', 'Hi-hats', 'Cowbell'],
    icon: 'Disc',
    color: 'text-accent-highlight',
  },
  help: {
    overview: `An emulation of the TR-707 from the lemus project: the address counter that reads the recordings, the converters,
the envelopes, the faders and the mixer run from their schematics. Every sound of the unit is a recording in its ROMs: it
is silent until you load the four sound ROMs from your own unit. With its CPU program too, the unit's own sequencer runs,
with its display and all keys.
Source: https://github.com/lemus-dev/lemus (AGPL-3.0). DEViLBOX is open under the same terms:
https://github.com/spotUP/DEViLBOX. Not affiliated with Roland.`,
    keyParameters: [
      { name: 'Levels', description: 'A fader for each of the ten channels. Rim shot and cowbell share one, so do hand clap and tambourine, and the two hi-hats.' },
      { name: 'Volume', description: 'The output level of the unit.' },
      { name: 'X2 Resonator', description: 'The clock of the sounds, half a percent either way: their pitch and length.' },
      { name: 'Output cables', description: 'A cable in a jack on the rear takes the channel out of the mix, as on the unit. The jack leads nowhere here, so it is silent.' },
      { name: 'Sequencer', description: 'The unit\'s own programming with step keys, patterns, tracks and the display. It needs the CPU program. With Sync to Song on it follows the song.' },
      { name: 'Cartridge', description: 'The memory cartridge in its slot, for the unit\'s own Save and Load.' },
    ],
    tips: [
      'Notes: B1 (35) and C2 (36) the two kicks, D2 and E2 the two snares, G2 / B2 / D3 toms, C#2 rim shot, G#3 cowbell, D#2 clap, F#3 tambourine, F#2 closed hat, A#2 open hat, C#3 crash, D#3 ride.',
      'Each drum follows the velocity of a key or pad.',
      'Without the CPU program the step keys play the drums printed over them.',
      'The five ROM files can be loaded one by one or together in a .zip. They are recognised by their content, whatever they are called.',
    ],
    trackerUsage: 'One drum per note, one or more channels. Accented notes play louder. Every control has a MIDI route under lemus.<key>.',
  },
};
