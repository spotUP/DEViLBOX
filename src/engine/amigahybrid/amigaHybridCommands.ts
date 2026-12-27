/**
 * amigaHybridCommands.ts - the pattern commands of an Amiga Hybrid song in words: one table for the grid text, the
 * command list, the hover help and the MCP cell text.
 *
 * A cell holds one command and two parameter bytes, p1 and p2 (format plan, section 10; docs/formats/amiga-hybrid-effects.md).
 * Commands 0x10 and 0x11 name a parameter in p1: 0x00-0x2F a byte of the track's working patch, 0x80-0x9F a byte of the
 * song's effect block. Their names, ranges and value laws are those of amigaHybridParams.ts; nothing is listed twice.
 * A command or parameter number that is in neither table shows as unknown with its raw numbers.
 */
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

const signedText = (v: number): string => (v > 0 ? `+${v}` : String(v));
const number = (label: string, bytes: FieldBytes, min = 0, max = bytes === 'p1p2' ? 65535 : bytes === 'p1' || bytes === 'p2' ? 255 : 15): HybridCommandField =>
  ({ label, bytes, min, max, text: String, plain: true });
const options = (label: string, bytes: FieldBytes, names: readonly string[]): HybridCommandField =>
  ({ label, bytes, min: 0, max: names.length - 1, text: (v) => names[v] ?? String(v) });

const PAN = HYBRID_PARAMS[1].find((p) => p.key === 'pan') as HybridParam;
const PROTRACKER_VOLUME = [number('Up', 'p2High'), number('Down', 'p2Low')];

const COMMANDS: ReadonlyArray<[command: number, name: string, fields: HybridCommandField[]]> = [
  [0x01, 'Slide Up', [number('Step per Tick', 'p1p2')]],
  [0x02, 'Slide Down', [number('Step per Tick', 'p1p2')]],
  [0x03, 'Slide to Note', [number('Step per Tick', 'p1p2')]],
  [0x04, 'Vibrato', [number('Rate', 'p1'), number('Depth', 'p2')]],
  [0x05, 'Arpeggio', [number('Second Note', 'p1'), number('Third Note', 'p2')]],
  [0x06, 'Volume Slide', [number('Up', 'p1'), number('Down', 'p2')]],
  [0x07, 'Pan', [{ label: 'Position', bytes: 'p2', min: 0, max: 255, text: (v) => hybridValueText(PAN, v, 124) }]],
  [0x08, 'Note Cut', [number('Tick', 'p2')]],
  [0x09, 'Note Delay', [number('Tick', 'p2')]],
  [0x0a, 'Sample Offset', [number('Blocks of 256 Bytes', 'p1p2')]],
  [0x0b, 'Jump to Order', [number('Order', 'p1p2')]],
  [0x0c, 'Pattern Break', [number('Row', 'p2')]],
  [0x0d, 'Ticks per Row', [number('Ticks', 'p2', 1)]],
  [0x0e, 'Samples per Tick', [number('Samples', 'p1p2', 1)]],
  [0x12, 'Acid Note', [options('Kind', 'p2', ['Plain', 'Accent', 'Slide', 'Accent and Slide'])]],
  [0x13, 'ProTracker Slide Up', [number('Periods', 'p2')]],
  [0x14, 'ProTracker Slide Down', [number('Periods', 'p2')]],
  [0x15, 'ProTracker Slide to Note', [number('Periods', 'p2')]],
  [0x16, 'ProTracker Vibrato', [number('Speed', 'p2High'), number('Depth', 'p2Low')]],
  [0x17, 'ProTracker Volume Slide', PROTRACKER_VOLUME],
  [0x18, 'ProTracker Glide and Volume', PROTRACKER_VOLUME],
  [0x19, 'ProTracker Vibrato and Volume', PROTRACKER_VOLUME],
  [0x1a, 'Pattern Loop', [{ label: 'Rounds', bytes: 'p2', min: 0, max: 15, text: (v) => (v ? `${v} times` : 'Start') }]],
  [0x1b, 'Step Sample Start', [{ label: 'Blocks of 256 Bytes', bytes: 'p1p2', min: -32768, max: 32767, text: signedText, plain: true }]],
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
    ...COMMANDS.map(([command, name, fields]): HybridCommandChoice => ({ group: 'Commands', name, command, fields })),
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
