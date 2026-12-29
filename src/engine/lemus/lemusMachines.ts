/**
 * The synths of the lemus project (AGPL-3.0, https://github.com/lemus-dev/lemus) that are not packages yet: MS-20, SH-101 and TB-303,
 * one table row per machine, the single source for the synth, the knob pages, the MIDI routes and the presets. The Pro-One is a
 * package (src/packages/lemus-proone); what all of them share comes from src/packages/lemus-shared.
 */

import type { SynthType } from '@typedefs/instrument/base';
import type { PackageParam, SynthPackage } from '@engine/registry/SynthDescriptor';
import { NKSSection } from '@/midi/performance/types';
import { LEMUS_KNOB_SECTIONS, lemusPresetValues, lemusSounds, lemusValues, type LemusConfig, type LemusPreset, type LemusMachine as SharedMachine } from '@/packages/lemus-shared/machine';
import { SH101 } from './sh101';
import { TB303_MACHINE } from './tb303';

export { lemusPresetValues, lemusValues };
export type { LemusConfig, LemusPreset };

export interface LemusParam extends PackageParam {
  /** Only the CPU of the machine reads it: without the ROM it does nothing */
  needsRom?: true;
  /** A panel button: on while it is held down */
  button?: true;
  /** The MIDI note a panel key plays while the ROM is not there; with it the CPU reads the key */
  note?: number;
  /** A plain sentence for the editor */
  hint?: string;
}

/** A program the user has to bring; the machine plays without it */
export interface LemusRom {
  /** Name of the dump in the project's driver. It is recognised by its SHA-1, whatever the file is called. */
  file: string;
  size: number;
  sha1: string;
  /** What works without it and what does not */
  missing: string;
}

export interface LemusMachine extends SharedMachine {
  params: readonly LemusParam[];
  label?: string;
  maker?: string;
  rom?: LemusRom;
  /** The machine's own front panel (juce-wasm/lemus-ui): the Emscripten factory of public/lemus-ui/<id>.js and the view's size in its own pixels */
  panel?: { factory: string; width: number; height: number };
  /** Takes the tracker's 303 steps (td3Step.ts): a slide joins the note before */
  steps?: true;
  /** Accents notes from this velocity up */
  accentVelocity?: number;
  /** Settings that turn others with them: parameter key -> per value */
  alongWith?: Readonly<Record<string, ReadonlyArray<Readonly<Record<string, number>>>>>;
  /** Names of the lamp bits */
  lamps?: readonly string[];
  /** Lamps the CPU does not drive, lit without the ROM too */
  ownLamps?: readonly string[];
}

/**
 * What a cable into an MS-20 input jack can come from, in the wasm's order: no cable (the jack's own normal), the output jacks
 * of upstream core/patch.h, and the instrument's audio input.
 */
const MS20_CABLES = [
  'No Cable', 'Modulation Generator Triangle', 'Modulation Generator Rectangle', 'Envelope 1 Reverse', 'Envelope 2 Reverse', 'Keyboard CV',
  'Keyboard Trigger', 'Pink Noise', 'White Noise', 'Sample and Hold', 'Modulation VCA', 'Control Wheel', 'Momentary Switch',
  'Signal Processor Amplifier', 'Signal Processor Band Pass', 'Signal Processor Frequency to Voltage', 'Signal Processor Envelope',
  'Signal Processor Trigger', 'Signal Out', 'Envelope 1', 'Audio Input',
] as const;

/** Same order as lemus-wasm/src/machines/ms20_params.inc */
const MS20_PARAMS: readonly LemusParam[] = [
  { key: 'vco1_wave', name: 'VCO 1 Wave Form', section: 'VCO 1', min: 0, max: 3, def: 1, choices: ['Triangle', 'Sawtooth', 'Pulse', 'White Noise'] },
  { key: 'vco1_pw', name: 'VCO 1 Pulse Width', section: 'VCO 1', min: 0, max: 10, def: 5, continuous: true },
  { key: 'vco1_scale', name: 'VCO 1 Scale', section: 'VCO 1', min: 0, max: 3, def: 2, choices: ["32'", "16'", "8'", "4'"] },
  { key: 'vco2_wave', name: 'VCO 2 Wave Form', section: 'VCO 2', min: 0, max: 3, def: 0, choices: ['Sawtooth', 'Square', 'Narrow Pulse', 'Ring'] },
  { key: 'vco2_pitch', name: 'VCO 2 Pitch', section: 'VCO 2', min: -10, max: 10, def: 0, continuous: true },
  { key: 'vco2_scale', name: 'VCO 2 Scale', section: 'VCO 2', min: 0, max: 3, def: 1, choices: ["16'", "8'", "4'", "2'"] },
  { key: 'portamento', name: 'Portamento Time', section: 'Pitch', min: 0, max: 10, def: 0, continuous: true },
  { key: 'master_tune', name: 'Master Tune', section: 'Pitch', min: -10, max: 10, def: 0, continuous: true },
  { key: 'fm_mg', name: 'Frequency Modulation by Modulation Generator', section: 'Frequency Modulation', min: 0, max: 10, def: 0, continuous: true },
  { key: 'fm_eg1', name: 'Frequency Modulation by Envelope 1', section: 'Frequency Modulation', min: 0, max: 10, def: 0, continuous: true },
  { key: 'vco1_level', name: 'VCO 1 Level', section: 'Mixer', min: 0, max: 10, def: 10, continuous: true },
  { key: 'vco2_level', name: 'VCO 2 Level', section: 'Mixer', min: 0, max: 10, def: 0, continuous: true },
  { key: 'hpf_cutoff', name: 'High Pass Cutoff Frequency', section: 'High Pass Filter', min: 0, max: 10, def: 0, continuous: true },
  { key: 'hpf_peak', name: 'High Pass Peak', section: 'High Pass Filter', min: 0, max: 10, def: 0, continuous: true },
  { key: 'hpf_mg', name: 'High Pass Modulation by Modulation Generator', section: 'High Pass Filter', min: 0, max: 10, def: 0, continuous: true },
  { key: 'hpf_eg2', name: 'High Pass Modulation by Envelope 2', section: 'High Pass Filter', min: 0, max: 10, def: 0, continuous: true },
  { key: 'lpf_cutoff', name: 'Low Pass Cutoff Frequency', section: 'Low Pass Filter', min: 0, max: 10, def: 10, continuous: true, cc: 74 },
  { key: 'lpf_peak', name: 'Low Pass Peak', section: 'Low Pass Filter', min: 0, max: 10, def: 0, continuous: true, cc: 71 },
  { key: 'lpf_mg', name: 'Low Pass Modulation by Modulation Generator', section: 'Low Pass Filter', min: 0, max: 10, def: 0, continuous: true },
  { key: 'lpf_eg2', name: 'Low Pass Modulation by Envelope 2', section: 'Low Pass Filter', min: 0, max: 10, def: 0, continuous: true },
  { key: 'mg_wave', name: 'Modulation Generator Wave Form', section: 'Modulation Generator', min: 0, max: 10, def: 5, continuous: true },
  { key: 'mg_freq', name: 'Modulation Generator Frequency', section: 'Modulation Generator', min: 0, max: 10, def: 5, continuous: true },
  { key: 'eg1_delay', name: 'Envelope 1 Delay Time', section: 'Envelope 1', min: 0, max: 10, def: 0, continuous: true },
  { key: 'eg1_attack', name: 'Envelope 1 Attack Time', section: 'Envelope 1', min: 0, max: 10, def: 0, continuous: true },
  { key: 'eg1_release', name: 'Envelope 1 Release Time', section: 'Envelope 1', min: 0, max: 10, def: 0, continuous: true },
  { key: 'eg2_hold', name: 'Envelope 2 Hold Time', section: 'Envelope 2', min: 0, max: 10, def: 0, continuous: true },
  { key: 'eg2_attack', name: 'Envelope 2 Attack Time', section: 'Envelope 2', min: 0, max: 10, def: 0, continuous: true, cc: 73 },
  { key: 'eg2_decay', name: 'Envelope 2 Decay Time', section: 'Envelope 2', min: 0, max: 10, def: 5, continuous: true },
  { key: 'eg2_sustain', name: 'Envelope 2 Sustain Level', section: 'Envelope 2', min: 0, max: 10, def: 10, continuous: true },
  { key: 'eg2_release', name: 'Envelope 2 Release Time', section: 'Envelope 2', min: 0, max: 10, def: 2, continuous: true, cc: 72 },
  { key: 'volume', name: 'Volume', section: 'Output', min: 0, max: 10, def: 7, continuous: true },
  { key: 'esp_level', name: 'Signal Processor Signal Level', section: 'Signal Processor', min: 0, max: 10, def: 0, continuous: true },
  { key: 'esp_lowcut', name: 'Signal Processor Low Cut Frequency', section: 'Signal Processor', min: 0, max: 10, def: 0, continuous: true },
  { key: 'esp_highcut', name: 'Signal Processor High Cut Frequency', section: 'Signal Processor', min: 0, max: 10, def: 10, continuous: true },
  { key: 'esp_cvadj', name: 'Signal Processor CV Adjust', section: 'Signal Processor', min: 0, max: 10, def: 5, continuous: true },
  { key: 'esp_threshold', name: 'Signal Processor Threshold Level', section: 'Signal Processor', min: 0, max: 10, def: 5, continuous: true },
  { key: 'wheel', name: 'Control Wheel', section: 'Performance', min: -1, max: 1, def: 0, continuous: true, cc: 1 },
  { key: 'momentary', name: 'Momentary Switch', section: 'Performance', min: 0, max: 1, def: 0, choices: ['Off', 'On'] },
  { key: 'filter_rev', name: 'Filter Revision', section: 'Output', min: 0, max: 1, def: 0, choices: ['Revision 1', 'Revision 2'] },
  { key: 'in_total_ext', name: 'Total External Modulation In', section: 'Patch Panel', min: 0, max: 20, def: 0, choices: MS20_CABLES },
  { key: 'in_vco_freq', name: 'VCO 1+2 External Frequency In', section: 'Patch Panel', min: 0, max: 20, def: 0, choices: MS20_CABLES },
  { key: 'in_vco_cv', name: 'VCO 1+2 CV In', section: 'Patch Panel', min: 0, max: 20, def: 0, choices: MS20_CABLES },
  { key: 'in_vco2_cv', name: 'VCO 2 CV In', section: 'Patch Panel', min: 0, max: 20, def: 0, choices: MS20_CABLES },
  { key: 'in_ext_signal', name: 'External Signal In', section: 'Patch Panel', min: 0, max: 20, def: 0, choices: MS20_CABLES },
  { key: 'in_hpf_cutoff', name: 'High Pass External Cutoff In', section: 'Patch Panel', min: 0, max: 20, def: 0, choices: MS20_CABLES },
  { key: 'in_lpf_cutoff', name: 'Low Pass External Cutoff In', section: 'Patch Panel', min: 0, max: 20, def: 0, choices: MS20_CABLES },
  { key: 'in_initial_gain', name: 'Initial Gain In', section: 'Patch Panel', min: 0, max: 20, def: 0, choices: MS20_CABLES },
  { key: 'in_trig', name: 'Envelope 1+2 Trigger In', section: 'Patch Panel', min: 0, max: 20, def: 0, choices: MS20_CABLES },
  { key: 'in_eg1_trig', name: 'Envelope 1 Trigger In', section: 'Patch Panel', min: 0, max: 20, def: 0, choices: MS20_CABLES },
  { key: 'in_sh', name: 'Sample and Hold In', section: 'Patch Panel', min: 0, max: 20, def: 0, choices: MS20_CABLES },
  { key: 'in_sh_clock', name: 'Sample and Hold Clock In', section: 'Patch Panel', min: 0, max: 20, def: 0, choices: MS20_CABLES },
  { key: 'in_mvca', name: 'Modulation VCA In', section: 'Patch Panel', min: 0, max: 20, def: 0, choices: MS20_CABLES },
  { key: 'in_mvca_control', name: 'Modulation VCA Control In', section: 'Patch Panel', min: 0, max: 20, def: 0, choices: MS20_CABLES },
  { key: 'in_esp', name: 'Signal Processor Signal In', section: 'Patch Panel', min: 0, max: 20, def: 0, choices: MS20_CABLES },
];

/**
 * lemus ships one factory preset, Default. Bass, Scream, Everything and Self Oscillation are the patches its own benchmark plays
 * (machines/ms20/tools/bench/main.cpp), under the benchmark's names. The last four are DEViLBOX's own and use the patch panel.
 */
const MS20_PRESETS: readonly LemusPreset[] = [
  { name: 'Default', values: {} },
  { name: 'Bass', values: { volume: 8, vco1_scale: 1, lpf_cutoff: 4, lpf_peak: 7, lpf_eg2: 7, eg2_decay: 4, eg2_sustain: 4 } },
  { name: 'Scream', values: { vco2_level: 8, vco2_wave: 1, hpf_cutoff: 4, hpf_peak: 8, lpf_cutoff: 6, lpf_peak: 9, lpf_mg: 4, mg_freq: 3 } },
  { name: 'Everything', values: {
    vco1_wave: 2, vco1_pw: 4, vco2_wave: 3, vco2_level: 7, vco2_pitch: 3, portamento: 4, fm_mg: 3, fm_eg1: 2, eg1_attack: 4, hpf_cutoff: 3, hpf_peak: 6,
    hpf_mg: 5, lpf_cutoff: 5, lpf_peak: 8, lpf_eg2: 7, mg_freq: 7, eg2_decay: 6, eg2_sustain: 6,
  } },
  { name: 'Self Oscillation', values: { vco1_level: 0, lpf_cutoff: 5, lpf_peak: 10 } },
  { name: 'Sample and Hold Filter', values: { vco1_wave: 2, lpf_cutoff: 4, lpf_peak: 6, lpf_mg: 6, mg_freq: 7, in_sh: 7, in_sh_clock: 2, in_total_ext: 9 } },
  { name: 'Noise Drum', values: { volume: 10, vco1_wave: 3, lpf_cutoff: 4, lpf_peak: 7, lpf_eg2: 8, eg2_decay: 4, eg2_sustain: 0, eg2_release: 4 } },
  { name: 'Ring Bell', values: { vco1_scale: 3, vco1_level: 0, vco2_wave: 3, vco2_level: 10, vco2_pitch: 6, eg2_decay: 6, eg2_sustain: 0, eg2_release: 6 } },
  { name: 'Wheel Growl', values: {
    vco1_scale: 1, vco2_level: 7, vco2_pitch: 0.2, vco2_scale: 0, lpf_cutoff: 3, lpf_peak: 6, lpf_eg2: 5, wheel: 0.4, in_lpf_cutoff: 11,
  } },
];

export const LEMUS_MACHINES = {
  LemusSH101: SH101,
  LemusTB303: TB303_MACHINE,
  LemusMs20: { id: 'ms20', params: MS20_PARAMS, presets: MS20_PRESETS },
} as const satisfies Partial<Record<SynthType, LemusMachine>>;

export type LemusSynthType = keyof typeof LEMUS_MACHINES;

export const lemusMachineOf = (synthType: string | undefined): LemusMachine | undefined =>
  (LEMUS_MACHINES as Partial<Record<string, LemusMachine>>)[synthType ?? ''];

/** Where the settings of every lemus machine stand in the instrument, and the prefix of their knob ids */
export const LEMUS_CONFIG_KEY = 'lemus';
export const LEMUS_TYPES = Object.keys(LEMUS_MACHINES) as LemusSynthType[];

const KNOB_SECTIONS: Readonly<Record<string, NKSSection>> = {
  ...LEMUS_KNOB_SECTIONS,
  Modulator: NKSSection.LFO, 'Source Mixer': NKSSection.MIXER, 'Amplifier and Envelope': NKSSection.ENVELOPE, Bender: NKSSection.MODULATION,
  Sequencer: NKSSection.SEQUENCER, 'Panel Keys': NKSSection.SEQUENCER,
  'High Pass Filter': NKSSection.FILTER, 'Low Pass Filter': NKSSection.FILTER, 'Envelope 1': NKSSection.ENVELOPE, 'Envelope 2': NKSSection.ENVELOPE,
  'Modulation Generator': NKSSection.LFO, 'Frequency Modulation': NKSSection.MODULATION, 'Patch Panel': NKSSection.MODULATION,
};

/** What the store, the router, the knob pages and the editors ask a package for (SynthRegistry.packageOf), for a machine that is none yet */
export type LemusTable = Pick<SynthPackage, 'configKey' | 'params' | 'knobSections' | 'factoryPresets' | 'mergeConfig'>;
const TABLES: Partial<Record<string, LemusTable>> = Object.fromEntries(LEMUS_TYPES.map((type) =>
  [type, { configKey: LEMUS_CONFIG_KEY, params: LEMUS_MACHINES[type].params, knobSections: KNOB_SECTIONS, ...lemusSounds(LEMUS_MACHINES[type]) }]));
export const lemusTableOf = (synthType: string | undefined): LemusTable | undefined => TABLES[synthType ?? ''];

/** `params` with one control set, and the controls that turn with it */
export const lemusWithValue = (machine: LemusMachine, params: readonly number[], index: number, value: number): number[] => {
  const next = [...params];
  next[index] = value;
  const along = machine.alongWith?.[machine.params[index].key]?.[value];
  if (along) machine.params.forEach((p, i) => { if (p.key in along) next[i] = along[p.key]; });
  return next;
};

/** The machines that are shown with their own panel through this table (LemusRomPanel.tsx) */
export const LEMUS_PANEL_TYPES = (Object.keys(LEMUS_MACHINES) as LemusSynthType[]).filter((type) => (LEMUS_MACHINES[type] as LemusMachine).panel !== undefined);
