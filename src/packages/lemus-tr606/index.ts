/** The TR-606 as a package: everything the app has to know about it. Its settings are `config.lemus`, as for every lemus machine. */
import { NKSSection } from '@/midi/performance/types';
import type { SynthPackage } from '@engine/registry/SynthDescriptor';
import { LEMUS_KNOB_SECTIONS, lemusRom, lemusSounds } from '../lemus-shared/machine';
import { LemusDrumSynth } from '../lemus-shared/LemusDrumSynth';
import { TR606, TR606_HITS } from './machine';

declare module '@typedefs/instrument/base' {
  interface PackageSynthTypes {
    /** TR-606 circuit emulation by the lemus project (AGPL-3.0, WASM); its hits are rendered ahead of time */
    LemusTR606: true;
  }
}

export const tr606Package: SynthPackage = {
  id: 'LemusTR606',
  name: 'TR-606 (Circuit Drum Machine)',
  category: 'wasm',
  loadMode: 'eager',
  configKey: 'lemus',
  create: (config) => new LemusDrumSynth(TR606, config.lemus, { instrumentId: config.id, plan: TR606_HITS }),
  // Measured 2026-12-30 (tr606.wasm in node, 48 kHz): puts Default's kick, as a song plays it, at -2.4 dBFS peak, beside the
  // other drum machines (volumeNormalization.ts).
  volumeOffsetDb: 7.5,
  params: TR606.params,
  knobSections: { ...LEMUS_KNOB_SECTIONS, Sequencer: NKSSection.SEQUENCER, 'Panel Keys': NKSSection.SEQUENCER },
  nks: { type: 'Drums', characters: ['Analog', 'Percussive'] },
  loadControls: () => import('./Controls').then((m) => ({ default: m.Tr606Controls })),
  loadPanel: () => import('./Panel').then((m) => ({ default: m.Tr606Panel })),
  ...lemusSounds(TR606),
  rom: lemusRom(TR606.roms!),
  catalog: {
    categories: ['drums'],
    name: 'TR-606 (Circuit Drum Machine)',
    shortName: 'TR-606 Circuit',
    description: 'Circuit emulation of the TR-606 by the lemus project (AGPL-3.0): all seven voices, their level knobs, accent and the trimmers. Its hits are rendered ahead of time from the circuits, so it plays light. Its own sequencer needs your CPU ROM. Not affiliated with Roland.',
    bestFor: ['Kicks', 'Snares', 'Hi-hats', 'Toms', 'Cymbals'],
    icon: 'Disc',
    color: 'text-accent-highlight',
  },
  help: {
    overview: `A circuit emulation of the TR-606 from the lemus project: the seven voices run from their schematics. That is too
heavy for the audio thread, so DEViLBOX records every drum from the circuits as you turn a knob, in the background, and
plays the recordings. The old sound plays on until the new one is ready. The Faceplate view shows the unit and its
service view; the Editor view has the same controls.
Source: https://github.com/lemus-dev/lemus (AGPL-3.0). DEViLBOX is open under the same terms:
https://github.com/spotUP/DEViLBOX. Not affiliated with Roland.`,
    keyParameters: [
      { name: 'Accent Level', description: 'How much louder an accented hit is. A note at velocity 100 or more is accented; the unit knows no other dynamics.' },
      { name: 'Levels', description: 'Bass drum, snare drum, both toms, cymbal, and one knob for the open and the closed hi-hat. The unit has no tone or decay controls.' },
      { name: 'Power / Volume', description: 'The output level. At 0 the unit is switched off, as on the front.' },
      { name: 'Tempo', description: 'The clock of the unit. Its pulses also reach the open hi-hat, which is cut shorter at a fast tempo.' },
      { name: 'Trimmers', description: 'TM3 sets the noise of the snare and the toms, TM2 the tempo clock. TM1 and T1 are the clocks of the CPU.' },
      { name: 'Sequencer', description: 'The unit\'s own programming with step keys, Mode, Scale and Run/Stop. It runs the original CPU program, which you load from a dump of your own unit. With Sync on it follows the song.' },
    ],
    tips: [
      'Notes: C2 (36) kick, D2 snare, F2 low tom, C3 high tom, C#3 cymbal, A#2 open hat, F#2 closed hat.',
      'Without the ROM, the step keys 2 to 8 on the panel play the voices printed at the Track / Instrument switch.',
      'One instrument can play on several channels: they all share the same recorded hits.',
      'Offline export waits for the hits, so no drum is missing at the start.',
    ],
    trackerUsage: 'One drum per note, one or more channels. Accent: volume column or velocity at 100 of 127 and above. Every control has a MIDI route under lemus.<key>.',
  },
};
