/**
 * The TB-303 of the lemus project: its table and presets. Same order as lemus-wasm/src/machines/tb303_params.inc.
 * CC numbers: Roland's TB-03 chart, as upstream takes them. Audit: thoughts/shared/research/lemus-tb303-parameter-audit-2026-12-28.md
 */
import type { LemusMachine, LemusParam } from './lemusMachines';

const OFF_ON = ['Off', 'On'] as const;
const knob = (key: string, name: string, section: string, def: number, cc?: number): LemusParam =>
  ({ key, name, section, min: 0, max: 10, def, continuous: true, ...(cc !== undefined && { cc }) });
const choice = (key: string, name: string, section: string, def: number, choices: readonly string[]): LemusParam =>
  ({ key, name, section, min: 0, max: choices.length - 1, def, choices });
const button = (key: string, name: string): LemusParam =>
  ({ key: `key_${key}`, name, section: 'Panel Keys', min: 0, max: 1, def: 0, choices: OFF_ON, needsRom: true, button: true });
/** A note key: C2 to C3 without the ROM, as the unit plays them with Transpose off */
const noteKey = (key: string, name: string, note: number): LemusParam => ({ ...button(key, name), note });

const TB303_PARAMS: readonly LemusParam[] = [
  { ...knob('tuning', 'Tuning', 'Voice', 0, 104), min: -5, max: 5 },
  knob('cutoff', 'Cut Off Frequency', 'Voice', 5, 74),
  knob('resonance', 'Resonance', 'Voice', 5, 71),
  knob('env_mod', 'Envelope Modulation', 'Voice', 5, 12),
  knob('decay', 'Decay', 'Voice', 5, 75),
  knob('accent', 'Accent', 'Voice', 5, 16),
  { ...knob('volume', 'Volume', 'Voice', 7, 11), hint: 'All the way down switches the unit off.' },
  choice('waveform', 'Waveform', 'Voice', 0, ['Sawtooth', 'Square']),
  { ...choice('unit', 'Unit', 'Service', 0, ['Factory', 'Din Sync', 'Adolf', 'Kai Tracid', 'AV-RE303', 'Factory v1', 'Factory v2', 'Factory v3']), hint: 'Real units, each fitted by the lemus project to recordings of it, and Factory as its earlier releases had it. Choosing one turns the trimmers to where that unit has them.' },
  { key: 'full_cutoff', name: 'Full Cut Off', section: 'Service', min: 1200, max: 3000, def: 2300, continuous: true },
  knob('tm3', 'TM3 Filter Frequency', 'Service', 5),
  knob('tm4', 'TM4 Tune', 'Service', 2.2175068),
  knob('tm5', 'TM5 Octave Width', 'Service', 2.092805),
  knob('tm6', 'TM6 Control Voltage', 'Service', 5),
  { ...knob('tm1', 'TM1 Tempo', 'Service', 5), needsRom: true },
  { ...knob('tm2', 'TM2 Scan Clock', 'Service', 5), needsRom: true },
  { ...knob('tempo', 'Tempo', 'Sequencer', 4.2), needsRom: true },
  { ...choice('mode', 'Mode', 'Sequencer', 2, ['Track Write', 'Track Play', 'Pattern Play', 'Pattern Write']), needsRom: true },
  { ...choice('track', 'Track / Pattern Group', 'Sequencer', 0, ['1 (I)', '2 (I)', '3 (II)', '4 (II)', '5 (III)', '6 (III)', '7 (IV)']), needsRom: true },
  { ...choice('run', 'Run', 'Sequencer', 0, OFF_ON), needsRom: true },
  { ...choice('sync', 'Sync to Song', 'Sequencer', 0, OFF_ON), needsRom: true },
  noteKey('c', 'Key C', 36),
  noteKey('cs', 'Key C#', 37),
  noteKey('d', 'Key D', 38),
  noteKey('ds', 'Key D#', 39),
  noteKey('e', 'Key E', 40),
  noteKey('f', 'Key F', 41),
  noteKey('fs', 'Key F#', 42),
  noteKey('g', 'Key G', 43),
  noteKey('gs', 'Key G#', 44),
  noteKey('a', 'Key A', 45),
  noteKey('as', 'Key A#', 46),
  noteKey('b', 'Key B', 47),
  noteKey('c2', 'Key C High', 48),
  button('down', 'Transpose Down'),
  button('up', 'Transpose Up'),
  button('accent', 'Accent Key'),
  button('slide', 'Slide Key'),
  button('clear', 'Pattern Clear'),
  button('function', 'Function'),
  button('pitch_mode', 'Pitch Mode'),
  button('time_mode', 'Time Mode'),
  button('back', 'Back'),
  button('tap', 'Tap'),
];

/** Where each unit has its trimmers (upstream core/units.h unitDef, through its trims) */
const UNIT_TRIMS = [
  { tm3: 5, tm4: 2.2175068, tm5: 2.092805, full_cutoff: 2300 },
  { tm3: 8.35, tm4: 2.2175068, tm5: 2.092805, full_cutoff: 1939 },
  { tm3: 7.8511, tm4: 2.21822, tm5: 2.16278, full_cutoff: 2069 },
  { tm3: 6.2473, tm4: 2.2175068, tm5: 2.092805, full_cutoff: 2300 },
  { tm3: 6.896, tm4: 2.23102, tm5: 2.092805, full_cutoff: 2635 },
  { tm3: 6.7819147, tm4: 2.2175068, tm5: 2.092805, full_cutoff: 2300 },
  { tm3: 5, tm4: 2.2175068, tm5: 2.092805, full_cutoff: 2300 },
  { tm3: 5, tm4: 2.2175068, tm5: 2.092805, full_cutoff: 2300 },
] as const;

export const TB303_MACHINE: LemusMachine = {
  id: 'tb303',
  label: 'TB-303',
  maker: 'Roland',
  panel: { factory: 'createLemusTb303UI', width: 1200, height: 608 },
  params: TB303_PARAMS,
  steps: true,
  accentVelocity: 100,
  alongWith: { unit: UNIT_TRIMS },
  lamps: ['Gate', 'C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B', 'C High', 'Down', 'Up', 'Accent', 'Slide', 'Pitch Mode', 'Time Mode', 'Function', 'Run'],
  ownLamps: ['Gate'],
  rom: {
    file: 'd650c-133.ic8', size: 2048, sha1: '7a4236b2bc9a5cd4c80c63ca1a193e03becfcb4c',
    missing: 'The TB-303 plays in full without a ROM: every note, accent, slide and knob, from the pattern editor and the keyboard. The note keys of its panel play it. Its own sequencer, its tempo and what the panel keys do in it are a program in its CPU, which is not included. Load your own dump of it to use them.',
  },
  presets: [
    // Our own, all as loud as Default on one bass line: lemusRomMachines.test.ts
    { name: 'Default', values: {} },
    { name: 'Classic Acid', values: { cutoff: 3.5, resonance: 8.5, env_mod: 6.5, decay: 4, accent: 7 } },
    { name: 'Deep Sub', values: { cutoff: 1.5, resonance: 1, env_mod: 2, decay: 7, accent: 2, volume: 6.7 } },
    { name: 'Rubber Bass', values: { cutoff: 2.5, resonance: 6, env_mod: 8, decay: 1.5, accent: 4, volume: 7.4 } },
    { name: 'Squelch', values: { cutoff: 2, resonance: 10, env_mod: 9, decay: 3, accent: 8, volume: 6.7 } },
    { name: 'Screamer', values: { cutoff: 7.5, resonance: 10, env_mod: 8, decay: 6, accent: 10, volume: 6.7 } },
    { name: 'Open Saw', values: { cutoff: 10, resonance: 0, decay: 8, accent: 3, volume: 4 } },
    { name: 'Hollow Square', values: { waveform: 1, cutoff: 4, resonance: 3, env_mod: 3, decay: 6, accent: 3 } },
    { name: 'Square Acid', values: { waveform: 1, cutoff: 3.5, resonance: 9, env_mod: 7, accent: 8, volume: 7.1 } },
    { name: 'Short Tick', values: { cutoff: 6, resonance: 7, env_mod: 10, decay: 0, volume: 7.3 } },
    { name: 'Whistle', values: { waveform: 1, cutoff: 6, resonance: 10, env_mod: 2, decay: 9, accent: 6, volume: 7.4 } },
    { name: 'Low Growl', values: { cutoff: 1, resonance: 9.5, env_mod: 4, decay: 10, accent: 9, volume: 6.4 } },
    { name: 'Worn Unit', values: { unit: 3, cutoff: 4, resonance: 8.5, env_mod: 7, accent: 8, tm3: 6.2473, volume: 6.7 } },
  ],
};
