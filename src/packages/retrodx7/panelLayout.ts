/**
 * panelLayout.ts - where the front panel puts each control: lines of cells per block, and the short print of each. The
 * drawing (Panel.tsx) walks this list, and the test holds it against the table, so no control can be left out.
 */
import { CONTROLLERS, FUNCTION_SECTION, PARAMS, PERFORMANCE_SECTION, at } from './machine';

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
export const LINE_HEIGHT = 82;
export const TITLE_HEIGHT = 20;

/** Numbers that are printed as something else (a note name, cents) or that are worth reading at a glance */
const IN_WINDOW = /(_break|^algorithm|^transpose|^tune)$/;

/** `key` or `key:print`; a `|` in the print breaks the line */
const cell = (text: string): Cell => {
  const [key, print = ''] = text.split(':');
  const index = at(key);
  const { choices } = PARAMS[index];
  const kind = !choices ? (IN_WINDOW.test(key) ? 'window' : 'knob')
    : choices.length === 2 ? 'switch' : choices.length <= 4 && choices.every((name) => name.length <= LAMP_NAME) ? 'lamps' : 'window';
  return { key, index, print: print.replace('|', '\n'), kind };
};
const block = (title: string, ...lines: string[]): Block => ({ title, lines: lines.map((l) => l.split(/\s{2,}/).map(cell)) });

const operator = (o: number): Block => {
  const k = (rest: string) => rest.replace(/(^|\s{2})/g, `$1op${o}_`);
  return block(`Operator ${o}`,
    k('on:On  rate1:Rate 1  rate2:Rate 2  rate3:Rate 3  rate4:Rate 4'),
    k('level1:Level 1  level2:Level 2  level3:Level 3  level4:Level 4  output:Output|Level  rate_scaling:Rate|Scaling'),
    k('mode:Fixed  coarse:Coarse  fine:Fine  detune:Detune  velocity:Velocity|Sens.  ams:Amp. Mod.|Sens.'),
    k('break:Break Point  left_depth:Left|Depth  right_depth:Right|Depth  left_curve:Left Curve  right_curve:Right Curve'));
};
const controller = ([key, name]: readonly [string, string]): Block =>
  block(name, `${key}_range:Range`, `${key}_pitch:Pitch  ${key}_amp:Amplitude  ${key}_bias:EG Bias`);

export const ROWS: readonly (readonly Block[])[] = [
  [operator(1), operator(2), operator(3)],
  [operator(4), operator(5), operator(6)],
  [
    block('Voice', 'algorithm:Algorithm  feedback:Feedback  transpose:Key Transpose', 'osc_sync:Oscillator|Key Sync'),
    block('Pitch EG', 'peg_rate1:Rate 1  peg_rate2:Rate 2  peg_rate3:Rate 3  peg_rate4:Rate 4', 'peg_level1:Level 1  peg_level2:Level 2  peg_level3:Level 3  peg_level4:Level 4'),
    block('LFO', 'lfo_speed:Speed  lfo_delay:Delay  lfo_pmd:Pitch|Depth  lfo_amd:Amplitude|Depth  pms:Pitch|Sens.', 'lfo_wave:Wave  lfo_sync:Key Sync'),
    block(FUNCTION_SECTION, 'bend_range:Bend|Range  bend_step:Bend|Step  porta_time:Portamento|Time  tune:Master Tune', 'mono:Mono  porta_mode:Portamento|Follow  glissando:Glissando'),
  ],
  [
    ...CONTROLLERS.map(controller),
    block(PERFORMANCE_SECTION, 'bend:Pitch|Bend  wheel:Modulation|Wheel  breath:Breath  foot:Foot  aftertouch:Aftertouch  volume:Volume  expression:Expression', 'sustain:Sustain  porta_pedal:Portamento|Pedal'),
  ],
];
/** A row is as high as its block with the most lines */
export const rowHeight = (blocks: readonly Block[]): number => TITLE_HEIGHT + Math.max(...blocks.map((b) => b.lines.length)) * LINE_HEIGHT + 8;

export const lineWidth = (line: readonly Cell[]): number => line.reduce((w, c) => w + cellWidth(c), 0);
export const blockWidth = (b: Block): number => Math.max(...b.lines.map(lineWidth));
