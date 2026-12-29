/**
 * panelLayout.ts - where the front panel puts each control: lines of cells per block, and the short print of each. The
 * drawing (Panel.tsx) walks this list, and the test holds it against the table, so no control can be left out.
 */
import { BUS_COUNT, PARAMS, at } from './machine';

/** knob: a whole range. window: a stepped selector with its value in a display window. lamps: a button that steps through named lamps. switch: a rocker. */
export type CellKind = 'knob' | 'window' | 'lamps' | 'switch';
export interface Cell { key: string; index: number; print: string; kind: CellKind }
export interface Block { title: string; lines: Cell[][] }

const LAMP_NAME = 10; // letters; a longer name goes into a window, on two lines
const LETTER = 6.2; // the widest average letter of the print
const widest = (texts: readonly string[]): number => LETTER * Math.max(...texts.map((t) => t.length));
/** Lamps start their names 38 from the left. A knob or rocker is as wide as its print, so that two prints never touch. */
export const cellWidth = (c: Cell): number =>
  c.kind === 'lamps' ? 40 + widest(PARAMS[c.index].choices ?? []) : Math.max({ knob: 54, window: 96, switch: 52 }[c.kind], widest(c.print.split('\n')) + 2);
export const BUS_WIDTH = 232;
export const LINE_HEIGHT = 82;
export const TITLE_HEIGHT = 20;

/** `key` or `key:print`; a `|` in the print breaks the line */
const cell = (text: string): Cell => {
  const [key, print = ''] = text.split(':');
  const index = at(key);
  const { choices } = PARAMS[index];
  const kind = !choices ? 'knob' : choices.length === 2 ? 'switch' : choices.length <= 4 && choices.every((name) => name.length <= LAMP_NAME) ? 'lamps' : 'window';
  return { key, index, print: print.replace('|', '\n'), kind };
};
const block = (title: string, ...lines: string[]): Block => ({ title, lines: lines.map((l) => l.split(/\s{2,}/).map(cell)) });

const oscillator = (n: 1 | 2): Block => block(`Oscillator ${n}`,
  `osc${n}_freq:Frequency  ${n === 2 ? 'osc2_detune:Detune  ' : ''}osc${n}_shape:Shape  osc${n}_width:Width  osc${n}_freq_lfo1:Frequency|by LFO 1  osc${n}_width_lfo2:Width|by LFO 2`,
  `osc${n}_wave:Wave  osc${n}_levers:Levers  ${n === 1 ? 'osc1_porta:Glide' : 'osc2_keys:Keyboard'}  osc${n}_click:Click`);
const envelope = (n: 1 | 2 | 3): Block => block(`Envelope ${n}`,
  `env${n}_delay:Delay  env${n}_attack:Attack  env${n}_decay:Decay  env${n}_sustain:Sustain  env${n}_release:Release  env${n}_amount:Amplitude  env${n}_velocity:by|Velocity`,
  `env${n}_trigger:Trigger  env${n}_mode:Mode  env${n}_lfo:LFO 1 Trigger`);
const lfo = (n: 1 | 2): Block => block(`LFO ${n}`,
  `lfo${n}_speed:Speed  lfo${n}_speed_mod:Speed by|${n === 1 ? 'Pressure' : 'Keyboard'}  lfo${n}_amount:Amplitude  lfo${n}_ramp:by|Ramp ${n}  lfo${n}_retrigger:Retrigger|Point  lfo${n}_lag:Lag`,
  `lfo${n}_wave:Wave  lfo${n}_sample:Sample Source  lfo${n}_sync:Tempo Sync  lfo${n}_trigger:Trigger`);

export const ROWS: readonly (readonly Block[])[] = [
  [
    oscillator(1), oscillator(2),
    block('Mixer', 'mix:Mix', 'sync:Sync'),
    block('Filter', 'cutoff:Frequency  resonance:Resonance  filter_env1:by|Envelope 1  filter_pressure:by|Pressure  fm:Modulation  fm_env3:Mod. by|Envelope 3  fm_pressure:Mod. by|Pressure', 'filter_levers:Levers  filter_keys:Keyboard'),
  ],
  [envelope(1), envelope(2), envelope(3)],
  [
    lfo(1), lfo(2),
    block('Ramps', 'ramp1_rate:Rate 1  ramp1_trigger:Trigger 1', 'ramp2_rate:Rate 2  ramp2_trigger:Trigger 2'),
    block('Keyboard', 'key_mode:Mode  porta_rate:Glide|Rate  legato:Legato', 'porta_mode:Glide Mode  porta_velocity:Glide by|Velocity'),
  ],
  [
    block('Amplifier', 'vca1:Level 1  vca1_velocity:1 by|Velocity', 'vca2_env2:2 by|Envelope 2'),
    block('Tracking Generator', 'track_1:Point 1  track_2:Point 2  track_3:Point 3  track_4:Point 4  track_5:Point 5', 'track_input:Input'),
    block('Vibrato', 'vib_speed:Speed  vib_speed_mod:Speed|Mod.  vib_amount:Amplitude  vib_amount_mod:Amplitude|Mod.', 'vib_wave:Wave  vib_speed_source:Speed Source  vib_amount_source:Amp. Source'),
    block('Unit', 'tune:Tune  transpose:Transpose  bend_range:Bend|Range  spread_amount:Spread  spread_unit:Spread|Unit', 'unison:Unison  timing:Timing  spread:Spread  spread_filter:Filter Table'),
    block('Performance', 'bend:Lever 1|(Bend)  lever2:Lever 2  lever3:Lever 3  volume:Volume', 'pedal1:Pedal 1  pedal2:Pedal 2  pressure:Pressure'),
  ],
];

/** The ten routes stand under these, two lines of five */
export const BUS_CELLS: readonly (readonly [source: Cell, amount: Cell, dest: Cell])[] = Array.from({ length: BUS_COUNT }, (_, i) =>
  [cell(`mod${i + 1}_source:Source`), cell(`mod${i + 1}_amount:Amount`), cell(`mod${i + 1}_dest:Destination`)] as const);

export const lineWidth = (line: readonly Cell[]): number => line.reduce((w, c) => w + cellWidth(c), 0);
export const blockWidth = (b: Block): number => Math.max(...b.lines.map(lineWidth));
