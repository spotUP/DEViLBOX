/** The firmware-free DX7 as a package: everything the app has to know about it. */
import { NKSSection } from '@/midi/performance/types';
import type { PackageConfig, SynthPackage } from '@engine/registry/SynthDescriptor';
import { CONTROLLERS, FUNCTION_SECTION, OPERATORS, PARAMS, PERFORMANCE_SECTION } from './machine';
import { RetroDX7Synth } from './RetroDX7Synth';
import { DX7_PRESETS } from './presets';
import { SOURCE_URL } from './source';

declare module '@typedefs/instrument/base' {
  interface PackageSynthTypes {
    /** DX7 emulation from retromulator (GPL-3.0, WASM): a controller written without the firmware, and the two sound chips of VDX7 */
    RetroDX7: true;
  }
}

export const retroDx7Package: SynthPackage = {
  id: 'RetroDX7',
  name: 'DX7 without ROM (FM Synth)',
  category: 'wasm',
  loadMode: 'eager',
  configKey: 'retroDx7',
  create: (config) => new RetroDX7Synth(config.retroDx7),
  // Measured 2026-12-29 (RetroDX7.wasm in node, 48 kHz, C4 held, Init Voice): -28.7 dBFS RMS, peak -25.6. +12.1 puts it on Braids' -16.6.
  volumeOffsetDb: 12.1,
  params: PARAMS,
  knobSections: {
    ...Object.fromEntries(OPERATORS.map((o) => [`Operator ${o}`, NKSSection.SYNTHESIS] as const)),
    Voice: NKSSection.SYNTHESIS, 'Pitch EG': NKSSection.ENVELOPE, LFO: NKSSection.LFO, [FUNCTION_SECTION]: NKSSection.OUTPUT,
    ...Object.fromEntries(CONTROLLERS.map(([, name]) => [name, NKSSection.MODULATION] as const)), [PERFORMANCE_SECTION]: NKSSection.OUTPUT,
  },
  nks: { type: 'Synth Lead', subType: 'Classic Poly', characters: ['FM', 'Digital'] },
  loadControls: () => import('./Controls').then((m) => ({ default: m.RetroDX7Controls })),
  loadPanel: () => import('./Panel').then((m) => ({ default: m.RetroDX7Panel })),
  factoryPresets: DX7_PRESETS,
  // A voice leaves the functions, the wheels and the pedals open (null): they keep their values
  mergeConfig: (current, update) => {
    const now = (current as Partial<PackageConfig> | undefined)?.params, next = (update as Partial<PackageConfig>).params ?? now ?? [];
    const state = (update as Partial<PackageConfig>).state ?? (current as Partial<PackageConfig> | undefined)?.state;
    return { ...(update as Partial<PackageConfig>), params: PARAMS.map((p, i) => next[i] ?? now?.[i] ?? p.def), ...(state ? { state } : {}) };
  },
  catalog: {
    categories: ['juce-synths'],
    name: 'DX7 without ROM (FM Synth)',
    shortName: 'DX7 no ROM',
    description: 'Emulation of the DX7 from the retromulator project (GPL-3.0): sixteen voices of six-operator FM from models of the two sound chips, under a controller that was written without the firmware. No ROM file is needed. Not affiliated with Yamaha.',
    bestFor: ['Electric pianos', 'Bells', 'FM basses', 'Brass'],
    icon: 'Music',
    color: 'text-accent-highlight',
  },
  help: {
    overview: `An emulation of the DX7, the six-operator FM synthesizer of 1983, that needs no ROM file. The sound comes from models of
the two chips of the instrument (envelope generator and operators, from the VDX7 project). The processor that drives them does not
run the original firmware: its program was written anew from measurements of a real unit, so nothing of the firmware is in it.
Every parameter of a voice and of the function mode has a control, in the Editor view with its plots and on the drawn Faceplate.
DEViLBOX's first DX7 (which runs the firmware and asks for its ROM) and Dexed stay as they are.
Source: ${SOURCE_URL} (GPL-3.0). Not affiliated with Yamaha.`,
    keyParameters: [
      { name: 'Algorithm', description: 'One of 32 ways to connect the six operators. An operator at the bottom of a stack is heard (a carrier); those above it shape its tone (modulators).' },
      { name: 'Operator Output Level', description: 'For a carrier the loudness, for a modulator the brightness it adds.' },
      { name: 'Operator Frequency Coarse, Fine, Detune', description: 'In Ratio mode the operator follows the key: 1 is the played note, 2 an octave above. In Fixed mode it keeps one frequency for every key.' },
      { name: 'Operator EG Rates and Levels', description: 'Four rates and four levels. Level 4 is where the envelope rests and returns after the key is released; rate 4 is the release.' },
      { name: 'Break Point, Depths and Curves', description: 'Keyboard level scaling: makes an operator louder or quieter to the left and to the right of the break point.' },
      { name: 'Feedback', description: 'Lets one operator modulate itself, from a sine towards a sawtooth and then noise.' },
      { name: 'LFO', description: 'Pitch and amplitude modulation for all voices. Pitch Modulation Sensitivity sets how far the pitch follows; each operator has its own Amplitude Modulation Sensitivity.' },
      { name: 'Function', description: 'What a DX7 keeps outside a voice: Poly or Mono, pitch bend, portamento, and what the modulation wheel, foot controller, breath controller and aftertouch do.' },
      { name: 'Operator On', description: 'Mutes single operators while you edit, as the six operator buttons of the unit do. Loading a voice switches all six on.' },
    ],
    tips: [
      'The Library in the Editor view holds several thousand free voices; Load SysEx File takes your own DX7 voices and banks.',
      'Aftertouch, breath and foot controller do nothing until one of their three targets is switched on in the Function part.',
      'The unit is mono and has no effects. Use the instrument effects for chorus and reverb.',
      'Volume has eight steps, as the volume circuit of the unit.',
    ],
    trackerUsage: 'Polyphonic: each tracker channel has its own sixteen voices. Every control has a MIDI route under retroDx7.<key>.',
  },
};
