/** The SP-12 as a package: everything the app has to know about it. Its settings are `config.lemus`, as for every lemus machine. */
import { NKSSection } from '@/midi/performance/types';
import type { SynthPackage } from '@engine/registry/SynthDescriptor';
import { LEMUS_KNOB_SECTIONS, lemusRom, lemusSounds } from '../lemus-shared/machine';
import { LemusDrumSynth } from '../lemus-shared/LemusDrumSynth';
import { SP12 } from './machine';

declare module '@typedefs/instrument/base' {
  interface PackageSynthTypes {
    /** SP-12 emulation by the lemus project (AGPL-3.0, WASM); it runs live */
    LemusSP12: true;
  }
}

export const sp12Package: SynthPackage = {
  id: 'LemusSP12',
  name: 'SP-12 (Sample ROM Drum Machine)',
  category: 'wasm',
  loadMode: 'eager',
  configKey: 'lemus',
  create: (config) => new LemusDrumSynth(SP12, config.lemus, { instrumentId: config.id, song: [110, 127] }),
  // Measured 2026-12-30 (sp12.wasm in node, 48 kHz): a full-scale recording in the bass drum's place, struck as a song's plain
  // note, peaks at -2.5 dBFS with it, as the other drum machines' kicks do (volumeNormalization.ts). An accented one is 6 dB
  // louder. The real ROMs were not here to measure.
  volumeOffsetDb: 18.6,
  params: SP12.params,
  knobSections: { ...LEMUS_KNOB_SECTIONS, Sequencer: NKSSection.SEQUENCER, Sliders: NKSSection.SEQUENCER, 'Panel Keys': NKSSection.SEQUENCER, 'Channel Outputs': NKSSection.OUTPUT },
  nks: { type: 'Drums', characters: ['Digital', 'Percussive'] },
  loadControls: () => import('./Controls').then((m) => ({ default: m.Sp12Controls })),
  loadPanel: () => import('./Panel').then((m) => ({ default: m.Sp12Panel })),
  ...lemusSounds(SP12),
  rom: lemusRom(SP12.roms!),
  catalog: {
    categories: ['drums'],
    name: 'SP-12 (Sample ROM Drum Machine)',
    shortName: 'SP-12 ROM',
    description: 'Emulation of the SP-12 by the lemus project (AGPL-3.0): its 12-bit playback at 26 kHz, level converters, filters and mixer run from their schematics, live. Every sound is a recording in the unit, so it is silent until you load the ROMs of your own unit. Not affiliated with E-mu Systems.',
    bestFor: ['Kicks', 'Snares', 'Claps', 'Hi-hats', 'Toms'],
    icon: 'Disc',
    color: 'text-accent-highlight',
  },
  help: {
    overview: `An emulation of the SP-12 from the lemus project: the chip that reads the 12-bit recordings 26042 times a second,
the level converters, the filters of the eight channels and the mixer run from their schematics. Every sound of the unit is a
recording in its ROMs: it is silent until you load the six sound ROMs and the level PROM from your own unit. With its
program too, the unit's own sequencer runs, with its display, sliders and all keys.
Source: https://github.com/lemus-dev/lemus (AGPL-3.0). DEViLBOX is open under the same terms:
https://github.com/spotUP/DEViLBOX. Not affiliated with E-mu Systems.`,
    keyParameters: [
      { name: 'Mix Volume', description: 'The output level of the unit.' },
      { name: 'Output cables', description: 'A cable in one of the eight channel jacks on the rear takes that channel out of the mix, as on the unit. The jack leads nowhere here, so it is silent.' },
      { name: 'Sliders', description: 'The eight sliders set tuning, decay or level of the sounds of the bank, by the unit\'s own Slider Function key. They need the program.' },
      { name: 'Sequencer', description: 'The unit\'s own programming with segments, songs and the display. It needs the program. With Sync to Song on it follows the song.' },
      { name: 'Foot switches', description: 'Run/Stop, Step/End Repeat and Tap/Auto Repeat, on the rear.' },
    ],
    tips: [
      'Notes: C2 (36) and B1 (35) the basses, D2 and E2 the snares, C#2 rim, D#2 and F#3 claps, F2 / G2 / A2 / B2 toms, F#2 / G#2 / A#2 the three hi-hats, C#3 crash, D#3 and F3 rides, G#3 cowbell, C3 / D3 / E3 / G3 electronic toms, A3 and A#3 electronic snares.',
      'Each sound follows the velocity of a key or pad, in the unit\'s own steps.',
      'Without the program the play buttons play the sounds of the first bank.',
      'The unit cannot sample here: an instrument in DEViLBOX has no audio input.',
      'The ten ROM files can be loaded one by one or together in a .zip. They are recognised by their content, whatever they are called.',
    ],
    trackerUsage: 'One drum per note, one or more channels. Accented notes play louder. Every control has a MIDI route under lemus.<key>.',
  },
};
