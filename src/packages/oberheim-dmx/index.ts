/** The DMX as a package: everything the app has to know about it. */
import { NKSSection } from '@/midi/performance/types';
import type { PackageConfig, SynthPackage } from '@engine/registry/SynthDescriptor';
import { PARAMS, SECTIONS } from './machine';
import { OberheimDmxSynth } from './OberheimDmxSynth';
import { DMX_PRESETS } from './presets';
import { DMX_ROM } from './romFiles';

declare module '@typedefs/instrument/base' {
  interface PackageSynthTypes {
    /** DMX drum machine, ported from MAME (BSD-3-Clause, WASM); plays the user's own ROM files */
    OberheimDMX: true;
  }
}

export const oberheimDmxPackage: SynthPackage = {
  id: 'OberheimDMX',
  name: 'DMX (Drum Machine)',
  category: 'wasm',
  loadMode: 'eager',
  configKey: 'oberheimDmx',
  // One unit for the whole instrument: a card plays one sound at a time, and the firmware has one sequencer
  sharedInstance: true,
  rom: DMX_ROM,
  create: (config) => new OberheimDmxSynth(config.oberheimDmx, config.id),
  // Measured 2026-12-29 with synthetic ROMs, all faders up: a full-scale sound peaks at +1.8 dBFS on its louder side, the driver's own scale.
  // -6 leaves room for several cards at once. Not yet weighed against the other synths with real ROM files.
  volumeOffsetDb: -6,
  params: PARAMS,
  knobSections: { [SECTIONS.mixer]: NKSSection.MIXER, [SECTIONS.unit]: NKSSection.OUTPUT },
  nks: { type: 'Drums', characters: ['Digital', 'Sample-based'] },
  loadControls: () => import('./Controls').then((m) => ({ default: m.OberheimDmxControls })),
  loadPanel: () => import('./Panel').then((m) => ({ default: m.OberheimDmxPanel })),
  factoryPresets: DMX_PRESETS,
  // A mix leaves the switches, the jacks and the memory of the unit as they are
  mergeConfig: (current, update) => {
    const now = current as Partial<PackageConfig> | undefined, next = update as Partial<PackageConfig>;
    return { ...now, ...next, params: PARAMS.map((p, i) => next.params?.[i] ?? now?.params?.[i] ?? p.def) };
  },
  catalog: {
    categories: ['drums'],
    name: 'DMX (Drum Machine)',
    shortName: 'DMX',
    description: 'The DMX drum machine of 1980, ported from MAME (BSD-3-Clause): eight voice cards with companding DAC, envelope and filter, the mixer, and its own sequencer on the original firmware. Needs the ROM files of your own unit. Not affiliated with Oberheim.',
    bestFor: ['Electro', 'Hip-hop', 'Synth-pop', 'Dancehall'],
    icon: 'Drum',
    color: 'text-accent-highlight',
  },
  help: {
    overview: `The DMX drum machine, ported from its driver in MAME (m1macrophage, BSD-3-Clause). Eight voice cards play samples
through a companding converter, a volume envelope and a filter; each card has three variations, 24 sounds in all, and plays one of
them at a time. Nothing of the unit's ROMs is included: it is silent until you load your own files with Load ROM Files. With the
firmware files its display, keypad and sequencer run as well. Not affiliated with Oberheim.`,
    keyParameters: [
      { name: 'Volume faders', description: 'One for each voice card, one for the metronome and one for the whole unit. Each voice has a fixed place between left and right, as on the unit.' },
      { name: 'Tune', description: 'The trimmer of each voice card: it sets the clock of the sample, so pitch and length change together.' },
      { name: 'Drum buttons', description: 'Three for each card. Bass, snare, hi-hat, ride, tambourine and shaker change in strength, the toms in pitch. The top row is the soft one.' },
      { name: 'Note Velocity', description: 'Level turns a note down behind the voice card. Variation lets the velocity pick the soft, the middle or the loud button, which is what the unit itself can do.' },
      { name: 'Clock In', description: 'Off: the sequencer of the unit runs on its own tempo. On: it runs on the song, with 24, 48 or 96 clock pulses to a beat.' },
      { name: 'Memory Protect, Cassette Enable, Sync In Plug, Start and Next', description: 'The switches and jacks on the back, read by the firmware.' },
    ],
    tips: [
      'From C-4 up the 24 sounds stand in the order of the panel. Below that they stand where General MIDI has them: kick on 36, snare on 38, closed hi-hat on 42.',
      'Closed and open hi-hat are on one card, so the one cuts the other, as on the unit.',
      'The patterns you record in the unit are stored in the song.',
      'The sample files serve the DMX bank of the TR-707 as well.',
    ],
    trackerUsage: 'One unit for all channels: the channel strips do not reach it, the volume column does. Every control has a MIDI route under oberheimDmx.<key>.',
  },
};
