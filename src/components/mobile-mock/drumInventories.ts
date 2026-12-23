/**
 * Control lists of the drum machine faceplates redrawn for a phone and a tablet: TR-808 and TR-707.
 * Written from the real faceplates (src/components/instruments/hardware/TR808Hardware.tsx, TR707Hardware.tsx):
 * every knob, switch, fader and button of the real panel is one row, with the parameter it writes.
 * __tests__/drumFaceplates.test.tsx renders the real panel, works every control and compares both ways.
 * Mock data only.
 *
 * Other drum machine panels with a faceplate of their own, listed and not drawn here:
 * rebirth/DrumMachinePanel.tsx with controls/ReBirth808Controls.tsx and controls/ReBirth909Controls.tsx
 * (the ReBirth TR-808 and TR-909), editors/DrumKitEditor.tsx (the drum kit editor), controls/SynareControls.tsx
 * (Synare drum synth) and editors/jeskola/DrumEditors.tsx (Jeskola drums). There is no CR-78 panel.
 */

export type DrumKind = 'knob' | 'switch' | 'step' | 'fader' | 'button';

export interface DrumControl {
  /** The parameter the real control writes, or a name of its own for a control that writes none. */
  id: string;
  label: string;
  kind: DrumKind;
  /** A selector switch: [upper, lower] position, as printed on the panel. */
  positions?: readonly [string, string];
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

export const TR808_MASTER: DrumControl = { id: 'master_volume', label: 'Master Volume', kind: 'knob' };
export const TR808_STEPS: readonly DrumControl[] = Array.from({ length: 16 }, (_, i) => ({ id: `step-${i + 1}`, label: `Step ${i + 1}`, kind: 'step' as const }));

export const TR808_CONTROLS: readonly DrumControl[] = [
  ...TR808_COLUMNS.flatMap((c) => [
    tr808Level(c),
    ...c.knobs.filter((k): k is string => k !== null).map((k) => tr808Knob(c, k)),
    ...[tr808Selector(c)].filter((s): s is DrumControl => s !== null),
  ]),
  TR808_MASTER,
  ...TR808_STEPS,
];

export const TR808_NOTES: readonly string[] = [
  'An instrument set to one drum shows only the Accent column and the column of that drum on the real panel; the mock draws the whole machine',
  'The lamp in each step key shows the step, it is not a control of its own',
];

/* ----------------------------------------------------------------- TR-707 */

/** The grey of the real panel, top to bottom, as TR707Hardware.tsx has it. */
export const TR707_PANEL = ['#d4d4d4', '#c0c0c0', '#a8a8a8'] as const;

const fader = (id: string, label: string, code: string, print: string): DrumControl & { code: string } => ({ id, label, kind: 'fader', print, code });

/** DRUM_VOICES of TR707Hardware.tsx, in its order: `print` is the real label, `code` the short one above it. */
export const TR707_FADERS: ReadonlyArray<DrumControl & { code: string }> = [
  fader('accent', 'Accent', 'AC', 'Accent'), fader('bass', 'Bass Drum', 'BD', 'Bass Drum'), fader('snare', 'Snare Drum', 'SD', 'Snare Drum'),
  fader('low_tom', 'Low Tom', 'LT', 'Low Tom'), fader('mid_tom', 'Mid Tom', 'MT', 'Mid Tom'), fader('hi_tom', 'Hi Tom', 'HT', 'Hi Tom'),
  fader('rimshot', 'Rim Shot or Cowbell', 'RIM/COW', 'Rim/Cow'), fader('handclap', 'Hand Clap or Tambourine', 'HCP/TAMB', 'HCP/Tamb'),
  fader('hihat', 'Hi-Hat', 'HH', 'Hi-Hat'), fader('crash', 'Crash', 'CRASH', 'Crash'), fader('ride', 'Ride', 'RIDE', 'Ride'),
  fader('volume', 'Volume', 'VOLUME', 'Volume'),
];

/** The real Shuffle knob writes the parameter `decay`. */
export const TR707_SHUFFLE: DrumControl = { id: 'decay', label: 'Shuffle', kind: 'knob', print: 'Shuffle' };
export const TR707_PATTERNS: readonly DrumControl[] = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'].map((p) => ({ id: `pattern-${p}`, label: `Pattern ${p}`, kind: 'button' as const, print: p }));
export const TR707_MENU: readonly DrumControl[] = [
  { id: 'edit', label: 'Edit', kind: 'button', print: 'EDIT' }, { id: 'option', label: 'Option', kind: 'button', print: 'OPTION' },
];
/** The voices printed under the step row of the real panel. */
export const TR707_STEP_VOICES = ['Bass Drum', 'Snare Drum', 'Low Tom', 'Mid Tom', 'Hi Tom', 'Hi-Hat'] as const;

export const TR707_CONTROLS: readonly DrumControl[] = [...TR707_PATTERNS, ...TR707_MENU, ...TR707_FADERS, TR707_SHUFFLE];

export const TR707_NOTES: readonly string[] = [
  'The display and the sixteen numbered step cells of the real panel only show: nothing answers a press, so they are drawn as displays, not as controls',
  'The pattern keys A to H, Edit and Option have no function on the real panel yet; they are drawn because the panel has them',
];
