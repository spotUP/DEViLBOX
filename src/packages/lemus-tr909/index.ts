/** The TR-909 as a package: everything the app has to know about it. Its settings are `config.lemus`, as for every lemus machine. */
import { NKSSection } from '@/midi/performance/types';
import type { SynthPackage } from '@engine/registry/SynthDescriptor';
import { LEMUS_KNOB_SECTIONS, lemusRom, lemusSounds } from '../lemus-shared/machine';
import { LemusDrumSynth } from '../lemus-shared/LemusDrumSynth';
import { TR909, TR909_HITS } from './machine';

declare module '@typedefs/instrument/base' {
  interface PackageSynthTypes {
    /** TR-909 circuit emulation by the lemus project (AGPL-3.0, WASM); its hits are rendered ahead of time */
    LemusTR909: true;
  }
}

export const tr909Package: SynthPackage = {
  id: 'LemusTR909',
  name: 'TR-909 (Circuit Drum Machine)',
  category: 'wasm',
  loadMode: 'eager',
  configKey: 'lemus',
  create: (config) => new LemusDrumSynth(TR909, config.lemus, { instrumentId: config.id, plan: TR909_HITS }),
  // Measured 2026-12-30 (tr909.wasm in node, 48 kHz): Default's kick peaks at -14.9 dBFS as a song plays it. +12 puts it at -2.9,
  // beside the other drum machines (volumeNormalization.ts).
  volumeOffsetDb: 12,
  params: TR909.params,
  knobSections: { ...LEMUS_KNOB_SECTIONS, Sequencer: NKSSection.SEQUENCER, 'Panel Keys': NKSSection.SEQUENCER, 'Multi Out': NKSSection.OUTPUT },
  nks: { type: 'Drums', characters: ['Analog', 'Percussive'] },
  loadControls: () => import('./Controls').then((m) => ({ default: m.Tr909Controls })),
  loadPanel: () => import('./Panel').then((m) => ({ default: m.Tr909Panel })),
  ...lemusSounds(TR909),
  rom: lemusRom(TR909.roms!),
  catalog: {
    categories: ['drums'],
    name: 'TR-909 (Circuit Drum Machine)',
    shortName: 'TR-909 Circuit',
    description: 'Circuit emulation of the TR-909 by the lemus project (AGPL-3.0). Bass drum, snare, toms, rim shot and clap run from their schematics; its hits are rendered ahead of time, so it plays light. Hi-hats, crash, ride and the sequencer need the ROMs of your own unit. Not affiliated with Roland.',
    bestFor: ['Kicks', 'Snares', 'Claps', 'Toms', 'Hi-hats'],
    icon: 'Disc',
    color: 'text-accent-highlight',
  },
  help: {
    overview: `A circuit emulation of the TR-909 from the lemus project: every voice runs from its schematic.
That is too heavy for the audio thread, so DEViLBOX records every drum from the circuits as you turn a knob, in the
background and at several loudnesses, and plays the recordings. The old sound plays on until the new one is ready. The
hi-hats, crash and ride are samples in the unit: they are silent until you load their ROMs from your own unit.
Source: https://github.com/lemus-dev/lemus (AGPL-3.0). DEViLBOX is open under the same terms:
https://github.com/spotUP/DEViLBOX. Not affiliated with Roland.`,
    keyParameters: [
      { name: 'Bass Drum', description: 'Tune (how far the pitch sweeps), Level, Attack (the click) and Decay.' },
      { name: 'Snare Drum', description: 'Tune, Level, Tone (the colour of the noise) and Snappy (how much noise).' },
      { name: 'Toms', description: 'Tune, Level and Decay for each of the three.' },
      { name: 'Rim Shot, Hand Clap', description: 'One level each. The clap trimmer on the service view sets how its strikes overlap.' },
      { name: 'Hi-Hats', description: 'One level for both, a decay for each. They share one circuit: the closed hat cuts the open one.' },
      { name: 'Crash, Ride', description: 'Level and Tune, the speed of the sample.' },
      { name: 'Circuit, BD Pitch', description: 'The age of the unit, and the pitch the kick settles on, which differs from unit to unit.' },
      { name: 'Output cables', description: 'A cable in a jack takes the voice out of the mix, as on the unit. The jack leads nowhere here, so the voice is silent.' },
      { name: 'Sequencer', description: 'The unit\'s own programming with step keys, tracks and patterns. It runs the original CPU program, which you load from a dump of your own unit. With Sync to Song on it follows the song.' },
    ],
    tips: [
      'Notes: C2 (36) kick, D2 snare, G2 / B2 / D3 toms, C#2 rim shot, D#2 clap, F#2 closed hat, A#2 open hat, C#3 crash, D#3 ride.',
      'Unlike the TR-808, each drum follows the velocity of a key or pad over its whole range.',
      'One instrument can play on several channels: they all share the same recorded hits.',
      'The five ROM files can be loaded one by one or together in a .zip. They are recognised by their content, whatever they are called.',
    ],
    trackerUsage: 'One drum per note, one or more channels. Notes play at the level of a plain step, accented ones at that of an accented step. Every control has a MIDI route under lemus.<key>.',
  },
};
