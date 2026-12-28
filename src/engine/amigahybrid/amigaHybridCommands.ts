/**
 * amigaHybridCommands.ts - the pattern commands of an Amiga Hybrid song: one table for the grid code ("A0F"), the typed
 * keys, the command list, the words of the hover help and the MCP cell text.
 *
 * A cell holds one command and two parameter bytes, p1 and p2 (format plan, section 10; docs/formats/amiga-hybrid-effects.md).
 * Commands 0x10 and 0x11 name a parameter in p1: 0x00-0x2F a byte of the track's working patch, 0x80-0x9F a byte of the
 * song's effect block. Their names, ranges and value laws are those of amigaHybridParams.ts; nothing is listed twice.
 * A command or parameter number that is in neither table shows as unknown with its raw numbers.
 */
import { TD3_FLAG_ACCENT, TD3_FLAG_SLIDE, TD3_FLAG_KEYS, cellHasTd3Flag, type Td3FlagKey } from '@/engine/td3Step';
import {
  HYBRID_PARAMS, HYBRID_SONG_PARAMS, hybridSongValueText, hybridValueText,
  type HybridGroup, type HybridKind, type HybridParam, type HybridSongGroup, type HybridSongParam,
} from './amigaHybridParams';

/** What the commands of a track act on: the kind of the instrument last named in it (unknown before one is), and the song's period. */
export interface HybridTrackPatch { kind?: HybridKind; period: number }

/** Where a value sits in the two parameter bytes. */
type FieldBytes = 'p1' | 'p2' | 'p1p2' | 'p2High' | 'p2Low';

/** One value of a command. */
export interface HybridCommandField {
  label: string;
  bytes: FieldBytes;
  min: number;
  max: number;
  /** The value in its unit. */
  text: (value: number) => string;
  /** The text is the number itself (large ranges are typed, never searched). */
  plain?: true;
}

/** One entry of the command list. */
export interface HybridCommandChoice {
  group: string;
  name: string;
  command: number;
  /** Commands 0x10 and 0x11: the parameter number in p1. */
  parameter?: number;
  fields: HybridCommandField[];
}

export const HYBRID_SET_PARAMETER = 0x10;
export const HYBRID_SLIDE_PARAMETER = 0x11;
export const HYBRID_ACID_NOTE = 0x12;
const HYBRID_PATTERN_LOOP = 0x1a;

const signedText = (v: number): string => (v > 0 ? `+${v}` : String(v));
const number = (label: string, bytes: FieldBytes, min = 0, max = bytes === 'p1p2' ? 65535 : bytes === 'p1' || bytes === 'p2' ? 255 : 15): HybridCommandField =>
  ({ label, bytes, min, max, text: String, plain: true });
const options = (label: string, bytes: FieldBytes, names: readonly string[]): HybridCommandField =>
  ({ label, bytes, min: 0, max: names.length - 1, text: (v) => names[v] ?? String(v) });

const ACID_WORDS = ['Plain', 'Accent', 'Slide', 'Accent and Slide'] as const;
const PAN = HYBRID_PARAMS[1].find((p) => p.key === 'pan') as HybridParam;
const PROTRACKER_VOLUME = [number('Up', 'p2High'), number('Down', 'p2Low')];

/**
 * Every command: its number in the file, its code in the grid, its name and its values. The code is the ProTracker effect
 * where the command does what that effect does (0 1 2 3 4 5 6 8 9 A B D E6 F); the other commands have a letter of their own.
 * The grid text, the typed keys, the hover help and the MCP cell text all read this table (and HYBRID_KNOB_CODES below).
 * C is no code here: a cell has its volume in a field of its own, and a typed C sets that one (hybridTypedColumn).
 */
const COMMANDS: ReadonlyArray<[command: number, code: string, name: string, fields: HybridCommandField[]]> = [
  [0x01, 'U', 'Slide Up', [number('Step per Tick', 'p1p2')]],
  [0x02, 'L', 'Slide Down', [number('Step per Tick', 'p1p2')]],
  [0x03, 'G', 'Slide to Note', [number('Step per Tick', 'p1p2')]],
  [0x04, 'H', 'Vibrato', [number('Rate', 'p1'), number('Depth', 'p2')]],
  [0x05, '0', 'Arpeggio', [number('Second Note', 'p1'), number('Third Note', 'p2')]],
  [0x06, 'V', 'Volume Slide', [number('Up', 'p1'), number('Down', 'p2')]],
  [0x07, '8', 'Pan', [{ label: 'Position', bytes: 'p2', min: 0, max: 255, text: (v) => hybridValueText(PAN, v, 124) }]],
  [0x08, 'K', 'Note Cut', [number('Tick', 'p2')]],
  [0x09, 'W', 'Note Delay', [number('Tick', 'p2')]],
  [0x0a, '9', 'Sample Offset', [number('Blocks of 256 Bytes', 'p1p2')]],
  [0x0b, 'B', 'Jump to Order', [number('Order', 'p1p2')]],
  [0x0c, 'D', 'Pattern Break', [number('Row', 'p2')]],
  [0x0d, 'F', 'Ticks per Row', [number('Ticks', 'p2', 1)]],
  [0x0e, 'T', 'Samples per Tick', [number('Samples', 'p1p2', 1)]],
  [0x12, 'Q', 'Acid Note', [options('Kind', 'p2', ACID_WORDS)]],
  [0x13, '1', 'ProTracker Slide Up', [number('Periods', 'p2')]],
  [0x14, '2', 'ProTracker Slide Down', [number('Periods', 'p2')]],
  [0x15, '3', 'ProTracker Slide to Note', [number('Periods', 'p2')]],
  [0x16, '4', 'ProTracker Vibrato', [number('Speed', 'p2High'), number('Depth', 'p2Low')]],
  [0x17, 'A', 'ProTracker Volume Slide', PROTRACKER_VOLUME],
  [0x18, '5', 'ProTracker Glide and Volume', PROTRACKER_VOLUME],
  [0x19, '6', 'ProTracker Vibrato and Volume', PROTRACKER_VOLUME],
  [0x1a, 'E', 'Pattern Loop', [{ label: 'Rounds', bytes: 'p2', min: 0, max: 15, text: (v) => (v ? `${v} times` : 'Start') }]],
  [0x1b, 'O', 'Step Sample Start', [{ label: 'Blocks of 256 Bytes', bytes: 'p1p2', min: -32768, max: 32767, text: signedText, plain: true }]],
];

/* ---- the knobs: parameter numbers of commands 0x10 and 0x11 ---- */

interface Knob { parameter: number; name: string; min: number; max: number; text: (value: number) => string }

const GROUP_WORDS: Record<HybridGroup, string> = {
  voice: 'Voice', sample: 'Sample', oscillator1: 'Oscillator 1', oscillator2: 'Oscillator 2', acid: 'Acid', pitch: 'Pitch',
  amplitude: 'Amplitude', filter: 'Filter', filterEnvelope: 'Filter Envelope', drive: 'Drive', lfo: 'Low Frequency Oscillator',
  sends: 'Send', unison: 'Unison', phaseModulation: 'Phase Modulation', wavetable: 'Wavetable', vowel: 'Vowel',
};
const SONG_GROUP_WORDS: Record<HybridSongGroup, string> = {
  delay1: 'Delay 1', delay2: 'Delay 2', reverb: 'Reverb', chorus: 'Chorus', ducking: 'Duck', notDucked: 'Not Ducked',
  compressor: 'Compressor', output: '', song: '',
};

/** A label that says nothing alone ("Amount", "Rate", "Delay 1") takes the name of its group. */
function patchKnobName(def: HybridParam, all: readonly HybridParam[]): string {
  const word = GROUP_WORDS[def.group];
  const alone = all.filter((p) => p.bit === undefined && p.label === def.label).length === 1
    && def.group !== 'lfo' && def.group !== 'sends' && !def.label.startsWith('Envelope');
  return alone || def.label.startsWith(word) ? def.label : `${word} ${def.label}`;
}

/** The switches that share one byte: every one is written at once, so the value names those that are on. */
function switchKnob(parameter: number, bits: ReadonlyArray<{ bit: number; label: string }>, name: string, none: string): Knob {
  const mask = bits.reduce((m, b) => m | (1 << b.bit), 0);
  return {
    parameter, name, min: 0, max: mask,
    text: (v) => bits.filter((b) => v & (1 << b.bit)).map((b) => b.label).join(' + ') || none,
  };
}

function patchKnobs(kind: HybridKind, period: number): Knob[] {
  const all = HYBRID_PARAMS[kind];
  const knobs: Knob[] = [];
  for (const def of all) {
    if (def.bit !== undefined) {
      if (knobs.some((k) => k.parameter === def.offset)) continue;
      const bits = all.filter((p) => p.offset === def.offset && p.bit !== undefined).map((p) => ({ bit: p.bit as number, label: p.label }));
      knobs.push(bits.length === 1 ? { parameter: def.offset, name: def.label, min: 0, max: 1, text: (v) => (v & 1 ? 'On' : 'Off') }
        : switchKnob(def.offset, bits, 'Switches', 'All Off'));
    } else {
      knobs.push({ parameter: def.offset, name: patchKnobName(def, all), min: def.min, max: def.max,
        text: (v) => (def.options ? def.options[v] ?? String(v) : hybridValueText(def, v, period)) });
    }
  }
  return knobs;
}

/** Before a track has an instrument: the knobs that every kind has under the same number and name. */
function sharedKnobs(period: number): Knob[] {
  const [sample, ...others] = ([0, 1, 2] as const).map((kind) => patchKnobs(kind, period));
  return sample.filter((k) => others.every((list) => list.some((o) => o.parameter === k.parameter && o.name === k.name)));
}

const SONG_PARAMETER_BASE = 0x80;
function songKnobs(period: number): Knob[] {
  const block = HYBRID_SONG_PARAMS.filter((p) => p.block === 0 && !p.toggle);
  const knobs: Knob[] = [];
  for (const def of block) {
    const parameter = SONG_PARAMETER_BASE + def.offset;
    if (def.bit !== undefined) {
      if (knobs.some((k) => k.parameter === parameter)) continue;
      const bits = block.filter((p) => p.offset === def.offset && p.bit !== undefined).map((p: HybridSongParam) => ({ bit: p.bit as number, label: p.label }));
      knobs.push(switchKnob(parameter, bits, `${SONG_GROUP_WORDS[def.group]} ${bits[0].label} to ${bits[bits.length - 1].label.replace('Track ', '')}`, 'None'));
      continue;
    }
    const word = SONG_GROUP_WORDS[def.group];
    const name = !word || def.label.startsWith(word.split(' ')[0]) ? def.label : `${word} ${def.label}`;
    knobs.push({ parameter, name, min: def.min, max: def.max, text: (v) => hybridSongValueText(def, v, period) });
  }
  return knobs;
}

const choicesCache = new Map<string, HybridCommandChoice[]>();

/** The command list of a track: the commands, then the knobs of its instrument, the song's effects, and the slides of both. */
export function hybridCommandChoices(patch: HybridTrackPatch): HybridCommandChoice[] {
  const key = `${patch.kind ?? 'none'}:${patch.period}`;
  const cached = choicesCache.get(key);
  if (cached) return cached;
  const instrument = patch.kind === undefined ? sharedKnobs(patch.period) : patchKnobs(patch.kind, patch.period);
  const song = songKnobs(patch.period);
  const set = (group: string) => (k: Knob): HybridCommandChoice =>
    ({ group, name: k.name, command: HYBRID_SET_PARAMETER, parameter: k.parameter, fields: [{ label: 'Value', bytes: 'p2', min: k.min, max: k.max, text: k.text }] });
  const slide = (k: Knob): HybridCommandChoice =>
    ({ group: 'Slide a Knob', name: `Slide ${k.name}`, command: HYBRID_SLIDE_PARAMETER, parameter: k.parameter,
      fields: [{ label: 'Step per Tick', bytes: 'p2', min: -128, max: 127, text: signedText, plain: true }] });
  const choices = [
    ...COMMANDS.map(([command, , name, fields]): HybridCommandChoice => ({ group: 'Commands', name, command, fields })),
    ...instrument.map(set('Instrument Knobs')),
    ...song.map(set('Song Effects')),
    ...[...instrument, ...song].map(slide),
  ];
  choicesCache.set(key, choices);
  return choices;
}

/* ---- a value in the parameter bytes ---- */

const WIDTH: Record<FieldBytes, number> = { p1: 8, p2: 8, p1p2: 16, p2High: 4, p2Low: 4 };

export function hybridFieldValue(field: HybridCommandField, p1: number, p2: number): number {
  const raw = field.bytes === 'p1' ? p1 : field.bytes === 'p2' ? p2 : field.bytes === 'p1p2' ? (p1 << 8) | p2 : field.bytes === 'p2High' ? p2 >> 4 : p2 & 15;
  const value = field.min < 0 && raw >= 1 << (WIDTH[field.bytes] - 1) ? raw - (1 << WIDTH[field.bytes]) : raw;
  // The player holds a value inside the range of its parameter.
  return Math.min(field.max, Math.max(field.min, value));
}

export function withHybridFieldValue(field: HybridCommandField, value: number, p1: number, p2: number): [p1: number, p2: number] {
  const raw = Math.min(field.max, Math.max(field.min, Math.round(value))) & ((1 << WIDTH[field.bytes]) - 1);
  switch (field.bytes) {
    case 'p1': return [raw, p2];
    case 'p2': return [p1, raw];
    case 'p1p2': return [raw >> 8, raw & 255];
    case 'p2High': return [p1, (raw << 4) | (p2 & 15)];
    default: return [p1, (p2 & 0xf0) | raw];
  }
}

/** "L 30%" -> prefix "l", number 30, unit "%". */
function parts(text: string): { prefix: string; value: number; unit: string } {
  const m = /^([a-z ]*?)\s*([+-]?\d*\.?\d+)\s*(.*)$/.exec(text.trim().toLowerCase());
  return m ? { prefix: m[1].trim(), value: parseFloat(m[2]), unit: m[3].trim() } : { prefix: '', value: NaN, unit: '' };
}

/**
 * The value a person means by `typed`, in the unit the field shows: its words ("Band Pass", "centre"), or the nearest value
 * to the number ("62%", "1.2 kHz", "300"). Null when it says nothing the field has.
 */
export function hybridTypedValue(field: HybridCommandField, typed: string): number | null {
  const t = typed.trim().toLowerCase();
  if (!t) return null;
  if (field.plain) {
    const n = Number(t);
    return Number.isFinite(n) ? Math.min(field.max, Math.max(field.min, Math.round(n))) : null;
  }
  const texts: string[] = [];
  for (let v = field.min; v <= field.max; v++) texts.push(field.text(v).toLowerCase());
  const exact = texts.indexOf(t);
  if (exact >= 0) return field.min + exact;
  const want = parts(t);
  if (Number.isNaN(want.value)) {
    const begins = texts.findIndex((text) => text.startsWith(t));
    return begins >= 0 ? field.min + begins : null;
  }
  let best = -1, distance = Infinity;
  texts.forEach((text, i) => {
    const have = parts(text);
    if (Number.isNaN(have.value) || (want.prefix && have.prefix !== want.prefix) || (want.unit && !have.unit.startsWith(want.unit))) return;
    const d = Math.abs(have.value - want.value);
    if (d < distance) { distance = d; best = i; }
  });
  return best >= 0 ? field.min + best : null;
}

/* ---- the text of a cell ---- */

export interface HybridCommandWords {
  name: string;
  value: string;
  /** The list entry of the command; none for a command or parameter number the format does not have. */
  choice?: HybridCommandChoice;
}

const HEX = (n: number): string => n.toString(16).toUpperCase().padStart(2, '0');

/** The command of a cell in words; null for an empty one. */
export function hybridCommandWords(command: number, p1: number, p2: number, patch: HybridTrackPatch): HybridCommandWords | null {
  if (!command && !p1) return null; // p2 alone is what a cleared command left behind: no cell of the player (AmigaHybridParser encodeCell)
  const knob = command === HYBRID_SET_PARAMETER || command === HYBRID_SLIDE_PARAMETER;
  const choice = hybridCommandChoices(patch).find((c) => c.command === command && (!knob || c.parameter === p1));
  if (choice) return { name: choice.name, value: choice.fields.map((f) => f.text(hybridFieldValue(f, p1, p2))).join(' '), choice };
  if (knob) return { name: `${command === HYBRID_SLIDE_PARAMETER ? 'Slide ' : ''}Unknown Knob ${p1}`, value: command === HYBRID_SLIDE_PARAMETER ? signedText(p2 > 127 ? p2 - 256 : p2) : String(p2) };
  return { name: `Unknown Command ${HEX(command)}`, value: `${HEX(p1)} ${HEX(p2)}` };
}

/** Name and value in `chars` characters: a text that is too long loses the end of its name, never its value. */
export function hybridCellText(words: HybridCommandWords | null, chars: number): string {
  if (!words) return '';
  const full = words.value ? `${words.name} ${words.value}` : words.name;
  if (full.length <= chars) return full;
  const room = chars - words.value.length - 3;
  return room < 1 ? full.slice(0, chars - 2) + '..' : `${words.name.slice(0, room).trimEnd()}.. ${words.value}`;
}

/* ---- the code of a cell: one character for the command, then its parameter bytes in hex, as ProTracker writes an effect ---- */

/** One row of the code table. `wide`: both parameter bytes are shown (4 hex digits), else the second one only (2 digits). */
export interface HybridCodeRow { command: number; code: string; name: string; wide: boolean }

const HYBRID_KNOB_CODES: readonly HybridCodeRow[] = [
  { command: HYBRID_SET_PARAMETER, code: 'S', name: 'Set a Knob', wide: true },
  { command: HYBRID_SLIDE_PARAMETER, code: 'Z', name: 'Slide a Knob', wide: true },
];

/** The code table, in the order of the command numbers. */
export const HYBRID_CODE_ROWS: readonly HybridCodeRow[] = [
  ...COMMANDS.map(([command, code, name, fields]): HybridCodeRow => ({ command, code, name, wide: fields.some((f) => f.bytes === 'p1' || f.bytes === 'p1p2') })),
  ...HYBRID_KNOB_CODES,
].sort((a, b) => a.command - b.command);

const ROW_OF_COMMAND = new Map(HYBRID_CODE_ROWS.map((r) => [r.command, r]));
const ROW_OF_CODE = new Map(HYBRID_CODE_ROWS.map((r) => [r.code, r]));

/** Both bytes are written: the command uses both, the format does not know it, or a byte the player wants empty is not. */
function codeIsWide(command: number, p1: number, p2: number): boolean {
  return (ROW_OF_COMMAND.get(command)?.wide ?? true) || p1 !== 0 || (command === HYBRID_PATTERN_LOOP && p2 > 15);
}

/** The cell as the grid writes it: "A0F", "E63", "S0F40"; "?" for a command number the format does not have; '' for an empty cell. */
export function hybridCodeText(command: number, p1: number, p2: number): string {
  if (!command && !p1) return ''; // as hybridCommandWords: p2 alone is no cell
  const code = ROW_OF_COMMAND.get(command)?.code ?? '?';
  if (codeIsWide(command, p1, p2)) return code + HEX(p1) + HEX(p2);
  return command === HYBRID_PATTERN_LOOP ? `E6${p2.toString(16).toUpperCase()}` : code + HEX(p2);
}

/** `value` with hex digit `d` typed at `digit` 0 (high) or 1 (low). */
const withDigit = (value: number, digit: number, d: number): number => (digit === 0 ? (d << 4) | (value & 0x0f) : (value & 0xf0) | d);

/**
 * The cell after `key` is typed in it: on the command (`effTyp`) a code of the table, on the first two digits (`effParam`)
 * or the last two (`effParam2`) a hex digit at `digit` 0 or 1. Null when the key says nothing there: no code of the table,
 * a digit without a command, a digit behind a two-digit command.
 */
export function hybridTypedCode(
  cell: { effTyp?: number; eff?: number; eff2?: number }, column: 'effTyp' | 'effParam' | 'effParam2', digit: number, key: string,
): { effTyp: number; eff: number; eff2: number } | null {
  const command = cell.effTyp ?? 0, p1 = cell.eff ?? 0;
  const p2 = command || p1 ? cell.eff2 ?? 0 : 0;
  const k = key.toUpperCase();
  if (column === 'effTyp') {
    const row = ROW_OF_CODE.get(k);
    return row ? { effTyp: row.command, eff: row.wide ? p1 : 0, eff2: row.command === HYBRID_PATTERN_LOOP ? p2 & 15 : p2 } : null;
  }
  if (!command || !/^[0-9A-F]$/.test(k)) return null;
  const d = parseInt(k, 16);
  const nibble = (v: number): number => withDigit(v, digit, d);
  if (codeIsWide(command, p1, p2)) return column === 'effParam' ? { effTyp: command, eff: nibble(p1), eff2: p2 } : { effTyp: command, eff: p1, eff2: nibble(p2) };
  if (column === 'effParam2') return null;
  // E6x: the 6 is part of the code, the digit behind it is the value.
  if (command === HYBRID_PATTERN_LOOP) return { effTyp: command, eff: 0, eff2: digit === 0 ? p2 : d };
  return { effTyp: command, eff: 0, eff2: nibble(p2) };
}

/* ---- acid note (command 0x12) as the accent and slide marks of the flag columns ---- */

/**
 * The grid fields of the extra commands of a cell: command, first and second parameter. The first command has effTyp, eff and
 * eff2, so each extra takes the next two effect columns of the grid cell; their second effTyp stays unused.
 */
export const HYBRID_EXTRA_FIELDS = [['effTyp3', 'eff3', 'eff4'], ['effTyp5', 'eff5', 'eff6'], ['effTyp7', 'eff7', 'eff8']] as const;
const UNUSED_FIELDS = ['effTyp2', 'effTyp4', 'effTyp6', 'effTyp8'] as const;
const FIRST_FIELDS = ['effTyp', 'eff', 'eff2'] as const;

/** Effect columns a track can show: the command of every cell and the three extra ones. */
export const HYBRID_MAX_COLUMNS = 1 + HYBRID_EXTRA_FIELDS.length;

/** The grid fields of effect column `column` of a cell (0 = the first command); undefined past the last one. */
export const hybridColumnFields = (column: number): readonly [keyof FlagCell, keyof FlagCell, keyof FlagCell] | undefined =>
  (column ? HYBRID_EXTRA_FIELDS[column - 1] : FIRST_FIELDS);

/**
 * Commands that play_cell reads from the first command of a cell only (hy_core.s: Slide to the Note, Note Delay and the
 * ProTracker commands 0x15 and 0x18). hy_validate refuses them in an extra column, so the grid does not take them there.
 */
export const HYBRID_FIRST_COLUMN_ONLY: ReadonlySet<number> = new Set([0x03, 0x09, 0x15, 0x18]);

/** Command, first and second parameter of effect column `column`; zeros for an empty or missing column. */
export function hybridColumnBytes(cell: FlagCell | undefined, column: number): [number, number, number] {
  const fields = hybridColumnFields(column);
  if (!cell || !fields) return [0, 0, 0];
  const command = cell[fields[0]] ?? 0, p1 = cell[fields[1]] ?? 0;
  return [command, p1, command || p1 ? cell[fields[2]] ?? 0 : 0];
}

/** The grid text of effect column `column` of a cell, as hybridCodeText. */
export const hybridColumnText = (cell: FlagCell | undefined, column: number): string => hybridCodeText(...hybridColumnBytes(cell, column));

/** The volume field of a grid cell: this plus the volume 0 to 64; 0 is no volume. */
const VOLUME_BASE = 0x10;

/**
 * hybridTypedCode for effect column `effectColumn`: the fields to write, and whether the code now has four digits.
 * Null also for a first-column command typed in an extra column.
 *
 * C sets the volume as in ProTracker: it takes the place of the command in the column, as every typed code does, and the
 * digits typed where no command stands go to the volume of the row, held to 64 (0x40). A row without a volume takes none.
 */
export function hybridTypedColumn(
  cell: FlagCell, effectColumn: number, column: 'effTyp' | 'effParam' | 'effParam2', digit: number, key: string,
): { patch: FlagCell; wide: boolean } | null {
  const fields = hybridColumnFields(effectColumn);
  if (!fields) return null;
  const [command, p1, p2] = hybridColumnBytes(cell, effectColumn);
  const volume = cell.volume ?? 0;
  if (column === 'effTyp' && key.toUpperCase() === 'C') return { patch: { ...hybridClearedColumn(effectColumn), volume: volume || VOLUME_BASE }, wide: false };
  if (column === 'effParam' && !command && !p1 && volume >= VOLUME_BASE && /^[0-9a-f]$/i.test(key)) {
    return { patch: { volume: VOLUME_BASE + Math.min(64, withDigit(volume - VOLUME_BASE, digit, parseInt(key, 16))) }, wide: false };
  }
  const typed = hybridTypedCode({ effTyp: command, eff: p1, eff2: p2 }, column, digit, key);
  if (!typed || (effectColumn > 0 && HYBRID_FIRST_COLUMN_ONLY.has(typed.effTyp))) return null;
  return { patch: { [fields[0]]: typed.effTyp, [fields[1]]: typed.eff, [fields[2]]: typed.eff2 }, wide: hybridCodeText(typed.effTyp, typed.eff, typed.eff2).length > 3 };
}

/** The fields that empty effect column `column` of a cell. */
export function hybridClearedColumn(column: number): FlagCell {
  const fields = hybridColumnFields(column);
  return fields ? { [fields[0]]: 0, [fields[1]]: 0, [fields[2]]: 0 } : {};
}

/** Effect columns a track must show for this cell, the knob column not counted: 1, or up to the last one that holds a command. */
export const hybridColumnsOfCell = (cell: FlagCell): number =>
  Math.max(1, ...PLACES.map((_, k) => (hybridColumnBytes(cell, hybridGridSlot(cell, k + 1)).some(Boolean) ? k + 1 : 0)));

/**
 * The effect column a further command can take: the first empty one, while the accent and slide marks keep a command of
 * their own (hybridAcidOfCell). -1 when the cell has no room.
 */
export function hybridFreeColumn(cell: FlagCell): number {
  const acid = hybridAcidOfCell(cell);
  if (acid === null) return -1;
  const empty = [FIRST_FIELDS, ...HYBRID_EXTRA_FIELDS].map(([command, p1]) => !cell[command] && !cell[p1]);
  return empty.filter(Boolean).length > (acid ? 1 : 0) ? empty.indexOf(true) : -1;
}

/**
 * The knob column (owner 2026-12-27): the grid shows the knob codes of a track, Set a Knob (S) and Slide a Knob (Z), in a
 * column of their own left of the effect columns, so the effect columns stay free for the ProTracker codes. Grid column 0
 * is the knob column, 1 and up are the effect columns. This is the look only: a command stays in the place (0 to 3) the
 * file has it in, and every reader of a grid column asks hybridGridSlot for that place.
 */
export const HYBRID_GRID_COLUMNS = HYBRID_MAX_COLUMNS + 1;
const PLACES: readonly number[] = Array.from({ length: HYBRID_MAX_COLUMNS }, (_, place) => place);
export const hybridIsKnob = (command: number): boolean => command === HYBRID_SET_PARAMETER || command === HYBRID_SLIDE_PARAMETER;

/**
 * The command place grid column `gridColumn` of this cell shows, -1 when the cell has none for it. Knob column: the first
 * knob code, or on a row without one the place a new one takes (hybridFreeColumn). Effect column k: the k-th place that is
 * not the one of the knob column, so a second knob code of a row is shown among the effects.
 */
export function hybridGridSlot(cell: FlagCell | undefined, gridColumn: number): number {
  const knob = PLACES.find((place) => hybridIsKnob(hybridColumnBytes(cell, place)[0])) ?? -1;
  if (gridColumn === 0) return knob >= 0 || !cell ? knob : hybridFreeColumn(cell);
  return PLACES.filter((place) => place !== knob)[gridColumn - 1] ?? -1;
}

/**
 * The fields that write a command in place `place`. A first-place command meant for place 1 beside a knob code in place 0
 * takes place 0 and the knob code moves to place 1: the player reads a knob code from any place, and the grid shows both
 * where they were. Null when another command holds the place it needs.
 */
export function hybridPlacedCommand(cell: FlagCell, place: number, bytes: readonly [number, number, number]): FlagCell | null {
  const write = (to: number, values: readonly number[]): FlagCell => Object.fromEntries((hybridColumnFields(to) ?? []).map((field, i) => [field, values[i]]));
  if (place === 0 || !HYBRID_FIRST_COLUMN_ONLY.has(bytes[0])) return write(place, bytes);
  const first = hybridColumnBytes(cell, 0);
  return place === 1 && hybridIsKnob(first[0]) ? { ...write(0, bytes), ...write(1, first) } : null;
}

/**
 * hybridTypedColumn for a grid column. The knob column takes knob codes only and the effect columns none, so a typed code
 * never jumps to another column; a key typed beside a knob code goes to the next command place and the knob code stays.
 * A text says why a key that means something cannot be taken (the caller shows it); null is a key that says nothing.
 */
export function hybridTypedGrid(
  cell: FlagCell, gridColumn: number, column: 'effTyp' | 'effParam' | 'effParam2', digit: number, key: string,
): ReturnType<typeof hybridTypedColumn> | string {
  const slot = hybridGridSlot(cell, gridColumn);
  if (slot < 0) return gridColumn === 0 && column !== 'effTyp' ? null : 'This row has no free command place: a row holds four commands.';
  const typed = hybridTypedColumn(cell, slot, column, digit, key);
  if (!typed) {
    const [command, p1, p2] = hybridColumnBytes(cell, slot);
    const first = column === 'effTyp' && slot > 0 ? hybridTypedCode({ effTyp: command, eff: p1, eff2: p2 }, column, digit, key) : null;
    if (!first || !HYBRID_FIRST_COLUMN_ONLY.has(first.effTyp)) return null;
    const patch = gridColumn > 0 ? hybridPlacedCommand(cell, slot, [first.effTyp, first.eff, first.eff2]) : null;
    if (patch) return { patch, wide: false }; // behind the code the cursor goes to the first digit
    return 'The player reads this command from the first command place of a row only, and another command holds that place.';
  }
  const after = { ...cell, ...typed.patch };
  if (gridColumn === 0) {
    if (hybridIsKnob(hybridColumnBytes(after, slot)[0])) return typed;
    return column === 'effTyp' ? 'The knob column takes S (Set a Knob) and Z (Slide a Knob). Other codes go in the effect column.' : null;
  }
  return hybridGridSlot(after, gridColumn) === slot ? typed : 'S and Z are knob codes: type them in the knob column, left of the effect column.';
}

type FlagCell = Partial<Record<Td3FlagKey | 'volume' | 'effTyp' | 'eff' | 'eff2' | (typeof HYBRID_EXTRA_FIELDS)[number][number] | (typeof UNUSED_FIELDS)[number], number>>;

/** The first command of the cell without a command, 0 for the one of every cell and from 1 the extra ones; -1: all four are taken. */
const freeCommand = (cell: FlagCell): number =>
  !cell.effTyp && !cell.eff ? 0 : HYBRID_EXTRA_FIELDS.findIndex(([command, p1]) => !cell[command] && !cell[p1]) + 1 || -1;

/** The marks of a stored cell: 1 accent, 2 slide, 3 both; 0 for every other cell (an acid note without a mark stays a command). */
export function hybridAcidOfBytes(command: number, p1: number, p2: number): number {
  return command === HYBRID_ACID_NOTE && !p1 && p2 >= 1 && p2 <= 3 ? p2 : 0;
}

/**
 * The second parameter byte of command 0x12 that the marks of a grid cell stand for; 0 without marks. Null when the file
 * cannot hold them: the marks take a command of their own, so marks beside four other commands, or a mark the player does
 * not have (mute, hammer, tie), are not saved and the export names the cell.
 */
export function hybridAcidOfCell(cell: FlagCell): number | null {
  const acid = (cellHasTd3Flag(cell, TD3_FLAG_ACCENT) ? 1 : 0) | (cellHasTd3Flag(cell, TD3_FLAG_SLIDE) ? 2 : 0);
  if (TD3_FLAG_KEYS.some((k) => (cell[k] ?? 0) > TD3_FLAG_SLIDE)) return null;
  return acid && freeCommand(cell) < 0 ? null : acid;
}

/** What of this cell the player has no place for, in words; null when a file can hold the whole cell. */
function misfit(cell: FlagCell): string | null {
  if (TD3_FLAG_KEYS.some((k) => (cell[k] ?? 0) > TD3_FLAG_SLIDE)) return 'this track has the accent and slide marks only, no mute, hammer or tie';
  if (hybridAcidOfCell(cell) === null) return 'a row holds four commands, and its accent and slide marks count as one';
  if (HYBRID_EXTRA_FIELDS.some(([command]) => HYBRID_FIRST_COLUMN_ONLY.has(cell[command] ?? 0))) return 'the player reads this command from the first command place of a row only';
  return UNUSED_FIELDS.some((f) => cell[f]) ? 'an Amiga Hybrid row has no such effect field' : null;
}

/**
 * Why an edit cannot be kept: everything a row shows must have a place in the file, else it is lost at the save. The store
 * asks this for every edit (layoutEditRefusal). An edit that leaves an old fault of the row (`was`) as it is, is not refused.
 */
export function hybridCellRefusal(cell: FlagCell, was?: FlagCell): string | null {
  const reason = misfit(cell);
  return reason && was && misfit(was) === reason ? null : reason;
}

/** How many extra commands per cell the file needs for this cell. */
export function hybridExtrasOfCell(cell: FlagCell): number {
  const used = Math.max(0, ...HYBRID_EXTRA_FIELDS.map(([command, p1], i) => (cell[command] || cell[p1] ? i + 1 : 0)));
  return hybridAcidOfCell(cell) ? Math.max(used, freeCommand(cell)) : used;
}

/**
 * The commands of a grid cell as the file has them behind note, instrument and volume, for a file with `extras` extra commands
 * per cell. The accent and slide marks are command 0x12 in the first free place. Null when they do not all fit.
 */
export function hybridCommandsOfCell(cell: FlagCell, extras: number): number[] | null {
  const acid = hybridAcidOfCell(cell);
  if (acid === null || UNUSED_FIELDS.some((f) => cell[f]) || hybridExtrasOfCell(cell) > extras) return null;
  // A column clears its command through effTyp and the first parameter: the second one goes with them.
  const commands = [['effTyp', 'eff', 'eff2'] as const, ...HYBRID_EXTRA_FIELDS.slice(0, extras)]
    .map(([command, p1, p2]) => [cell[command] ?? 0, cell[p1] ?? 0, cell[command] || cell[p1] ? cell[p2] ?? 0 : 0]);
  if (acid) commands[freeCommand(cell)] = [HYBRID_ACID_NOTE, 0, acid];
  return commands.flatMap(([command, p1, p2], i) => (i ? [command, 0, p1, p2] : [command, p1, p2]));
}

/** The commands and marks of a cell that `fits` takes, each tried behind the ones before it: one that does not fit costs only itself. */
export function hybridFittingCommands(cell: FlagCell, extras: number, fits: (commands: number[]) => boolean): number[] {
  let kept: FlagCell = {}, commands = hybridCommandsOfCell(kept, extras) ?? [];
  const parts: Array<ReadonlyArray<keyof FlagCell>> = [FIRST_FIELDS, ...HYBRID_EXTRA_FIELDS, ...TD3_FLAG_KEYS.map((k) => [k])];
  for (const fields of parts) {
    const more = { ...kept, ...Object.fromEntries(fields.map((f) => [f, cell[f] ?? 0])) };
    const tried = hybridCommandsOfCell(more, extras);
    if (tried && fits(tried)) { kept = more; commands = tried; }
  }
  return commands;
}

/** The words of the marks of a cell, for the hover help and the MCP cell text; '' without marks. */
export function hybridAcidWords(cell: FlagCell | undefined): string {
  const acid = (cellHasTd3Flag(cell, TD3_FLAG_ACCENT) ? 1 : 0) | (cellHasTd3Flag(cell, TD3_FLAG_SLIDE) ? 2 : 0);
  return acid ? ACID_WORDS[acid] : '';
}
