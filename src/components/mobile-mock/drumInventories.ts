/**
 * Control lists of the drum machine faceplates redrawn for a phone and a tablet: TR-808 and TR-707.
 * Written from the real faceplates (src/components/instruments/hardware/TR808Hardware.tsx, TR707Hardware.tsx):
 * every knob, switch, fader, chooser and button of the real panel is one row, with the parameter it writes.
 * __tests__/drumFaceplates.test.tsx renders the real panel, works every control and compares both ways.
 * Mock data only.
 *
 * Other drum machine panels with a faceplate of their own, listed and not drawn here:
 * rebirth/DrumMachinePanel.tsx with controls/ReBirth808Controls.tsx and controls/ReBirth909Controls.tsx
 * (the ReBirth TR-808 and TR-909), editors/DrumKitEditor.tsx (the drum kit editor), controls/SynareControls.tsx
 * (Synare drum synth) and editors/jeskola/DrumEditors.tsx (Jeskola drums). There is no CR-78 panel.
 */

import { TR707_KEYS, TR707_SLIDERS } from '@components/instruments/hardware/TR707Hardware';
import { TR707_SOUND_BANKS } from '@engine/tr707/soundBanks';

export type DrumKind = 'knob' | 'switch' | 'step' | 'fader' | 'button' | 'chooser';

export interface DrumControl {
  /** The parameter the real control writes, or a name of its own for a control that writes none. */
  id: string;
  label: string;
  kind: DrumKind;
  /** A selector switch: [upper, lower] position, as printed on the panel. */
  positions?: readonly [string, string];
  /** A chooser: one line per choice, as printed on the panel; pressing a line chooses it. */
  choices?: readonly string[];
  /** What the real panel prints at the control, where the label here is written out. */
  print?: string;
}

/* ----------------------------------------------------------------- TR-808 */

/** The colours of the real panel (theme/variables.js of io-808, as TR808Hardware.tsx has them): the faceplate's own print. */
export const TR808_PRINT = {
  panel: '#232425', line: '#9b9fa0', label: '#f6edc6', stencil: '#ff5a00', knob: '#C8D4C8', track: '#111111', handle: '#313335',
  lampOn: '#FE0000', lampOff: '#570000',
  /** Steps 1 to 4, 5 to 8, 9 to 12, 13 to 16. */
  steps: ['#d03933', '#e98e2f', '#dfd442', '#e9e8e7'],
} as const;

export interface Tr808Column {
  type: string;
  name: string;
  /** The second sound of a shared column: the upper name on the panel, played with the selector up. */
  alternate?: string;
  /** Knobs under the level knob, top to bottom; `null` is the empty place the real column has. */
  knobs: ReadonlyArray<string | null>;
}

/** instrumentConfig of TR808Hardware.tsx, in its order. */
export const TR808_COLUMNS: readonly Tr808Column[] = [
  { type: 'accent', name: 'Accent', knobs: [] },
  { type: 'kick', name: 'Bass Drum', knobs: ['tone', 'decay'] },
  { type: 'snare', name: 'Snare Drum', knobs: ['tone', 'snappy'] },
  { type: 'low_tom', name: 'Low Tom', alternate: 'Low Conga', knobs: ['tuning'] },
  { type: 'mid_tom', name: 'Mid Tom', alternate: 'Mid Conga', knobs: ['tuning'] },
  { type: 'hi_tom', name: 'Hi Tom', alternate: 'Hi Conga', knobs: ['tuning'] },
  { type: 'rimshot', name: 'Rim Shot', alternate: 'Claves', knobs: [] },
  { type: 'clap', name: 'Hand Clap', alternate: 'Maracas', knobs: [] },
  { type: 'cowbell', name: 'Cow Bell', knobs: [] },
  { type: 'cymbal', name: 'Cymbal', knobs: ['tone', 'decay'] },
  { type: 'oh', name: 'Open Hi-Hat', knobs: [null, 'decay'] },
  { type: 'ch', name: 'Closed Hi-Hat', knobs: [] },
];

const title = (word: string): string => word[0].toUpperCase() + word.slice(1);

export const tr808Level = (c: Tr808Column): DrumControl => ({ id: `${c.type}_level`, label: `${c.name} Level`, kind: 'knob', print: 'LEVEL' });
export const tr808Knob = (c: Tr808Column, knob: string): DrumControl =>
  ({ id: `${c.type}_${knob}`, label: `${c.name} ${title(knob)}`, kind: 'knob', print: knob.toUpperCase() });
export const tr808Selector = (c: Tr808Column): DrumControl | null => (c.alternate
  ? { id: `${c.type}_selector`, label: `${c.name} or ${c.alternate}`, kind: 'switch', positions: [c.alternate, c.name] }
  : null);

/** The name plate of a drum: a press shows its steps. The accent column is no drum. */
export const tr808Select = (c: Tr808Column): DrumControl | null => (c.type === 'accent' ? null : { id: `${c.type}_steps`, label: `Steps of ${c.name}`, kind: 'button' });

export const TR808_PAGE_KEYS: readonly DrumControl[] = ['Back', 'Forward'].map((word) => ({ id: `page-${word.toLowerCase()}`, label: `Page ${word}`, kind: 'button', print: word }));
export const TR808_MASTER: DrumControl = { id: 'master_volume', label: 'Master Volume', kind: 'knob' };
export const TR808_STEPS: readonly DrumControl[] = Array.from({ length: 16 }, (_, i) => ({ id: `step-${i + 1}`, label: `Step ${i + 1}`, kind: 'step' as const }));

export const TR808_CONTROLS: readonly DrumControl[] = [
  ...TR808_COLUMNS.flatMap((c) => [
    tr808Level(c),
    ...c.knobs.filter((k): k is string => k !== null).map((k) => tr808Knob(c, k)),
    ...[tr808Selector(c), tr808Select(c)].filter((s): s is DrumControl => s !== null),
  ]),
  ...TR808_PAGE_KEYS,
  TR808_MASTER,
  ...TR808_STEPS,
];

export const TR808_NOTES: readonly string[] = [
  'An instrument set to one drum shows only the Accent column and the column of that drum on the real panel; the mock draws the whole machine',
  'A shared column has two name plates on the real panel and one here: both choose the same drum',
  'The lamp in each step key shows the step, it is not a control of its own',
];

/* ----------------------------------------------------------------- TR-707 */

/** The colours of the real panel, as TR707Hardware.tsx has them: case, printed rules, key print, keys, lamps, display and its ink. */
export const TR707_PRINT = { case: '#dddcd7', rule: '#4c4d4f', orange: '#e0674b', key: '#5d5f61', lamp: '#ff3b2f', lcd: '#a9b3a3', ink: '#1f2523' } as const;

/** The mixer. Names and prints come from the real panel's own list, so they cannot drift from it. */
export const TR707_FADERS: readonly DrumControl[] = TR707_SLIDERS.map(([id, print, label]) => ({ id, label, kind: 'fader', print: print.replace('\n', ' ') }));
export const TR707_DECAY: DrumControl = { id: 'decay', label: 'Decay', kind: 'knob', print: 'Decay' };
/** The sixteen keys: they play their voices, and are the steps of the pattern while Edit is on. */
export const TR707_VOICE_KEYS: readonly DrumControl[] = TR707_KEYS.map(([voice], i) => ({ id: `key-${i + 1}`, label: `Play ${voice}`, kind: 'button', print: String(i + 1) }));
export const TR707_START: DrumControl = { id: 'start-stop', label: 'Start / Stop', kind: 'button', print: 'Start / Stop' };
export const TR707_EDIT_KEYS: readonly DrumControl[] = ['Edit', 'Voice', 'Back', 'Forward'].map((name) => ({ id: name.toLowerCase(), label: name, kind: 'button', print: name }));

/** The lamp list under the cartridge bay: one line per bank of the voice memory, from the engine's own list. */
export const TR707_BANK: DrumControl = { id: 'sound_bank', label: 'Sound Bank', kind: 'chooser', print: 'Sound Bank', choices: TR707_SOUND_BANKS.map((bank) => bank.label) };

export const TR707_CONTROLS: readonly DrumControl[] = [...TR707_FADERS, TR707_DECAY, TR707_BANK, ...TR707_EDIT_KEYS, TR707_START, ...TR707_VOICE_KEYS];

export const TR707_NOTES: readonly string[] = [
  'The pattern keys A to H, the menu keys, the scale chart and the memory cartridge are print on the real panel: nothing answers a press, so the mock leaves them out',
  'The display only shows; it is not a control',
];
