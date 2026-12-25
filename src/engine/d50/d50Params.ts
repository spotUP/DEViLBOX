/**
 * Every value a player can set on the D-50, in one table: the layout panel, the drawn front panel, the controller
 * routes, the knob pages and the SysEx reader all come from it. Byte positions and ranges are Roland's (MIDI
 * implementation); the inventory is thoughts/shared/research/d50-parameter-audit-2026-12-24.md, and
 * __tests__/d50Params.test.ts holds this table against its 127 rows (328 values).
 */
import { D50_BLOCK, D50_INIT_PATCH, d50ByteKey } from './d50Patch';

export interface D50Param {
  /** Name of its controller route without the `d50.` in front: `upper.partial1.tvf.cutoff`. */
  id: string;
  /** Where the instrument stores it, in `parameters`. */
  key: string;
  /** Byte in the patch; undefined for a playing control, which is not part of a patch. */
  position?: number;
  /** Label inside its section, and the full name with the section in front. */
  label: string;
  name: string;
  min: number;
  max: number;
  defaultValue: number;
  /** The values the machine knows, when they are not every whole number from min to max. */
  values?: readonly number[];
  /** Shown as a list of choices, not as a dial. */
  choice?: true;
  onOff?: true;
  /** The value as the machine shows it. */
  text: (value: number) => string;
}
export interface D50Section { title: string; params: D50Param[] }
export interface D50Page { id: string; label: string; short: string; base: number; sections: D50Section[] }

// ── Value texts ──
type Text = readonly string[] | ((value: number) => string);
const plain = (v: number): string => String(v);
const signed = (centre: number) => (v: number): string => (v > centre ? `+${v - centre}` : String(v - centre));
const from1 = (v: number): string => String(v + 1);
const KEYS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
/** `semitones` above C1. */
const keyName = (semitones: number): string => `${KEYS[semitones % 12]}${1 + Math.floor(semitones / 12)}`;
/** 0 to 63: below A1 to C7; 64 to 127: above A1 to C7. */
const biasPoint = (v: number): string => `${v < 64 ? 'Below' : 'Above'} ${keyName(9 + (v & 63))}`;

const PITCH_FOLLOW = ['-1', '-1/2', '-1/4', '0', '1/8', '1/4', '3/8', '1/2', '5/8', '3/4', '7/8', '1', '5/4', '3/2', '2', 'Stretch 1', 'Stretch 2'];
const FILTER_FOLLOW = PITCH_FOLLOW.slice(0, 15);
const LFO_SELECT = ['LFO 1 +', 'LFO 1 -', 'LFO 2 +', 'LFO 2 -', 'LFO 3 +', 'LFO 3 -'];
const LFO_WAVE = ['Triangle', 'Sawtooth', 'Square', 'Random'];
const OFF_ON = ['Off', 'On'];
const TONES = ['Upper', 'Lower', 'Both'];
/** PCM wave names as the machine shows them (d50-wasm/upstream/d5_sample_table.json, GPL-3.0). */
export const D50_PCM_WAVES = (
  'Marmba Vibes Xylo1 Xylo2 Log_Bs Hammer JpnDrm Kalmba Pluck Chink Agogo 3angle Bells Nails Pick Lpiano Mpiano Hpiano Harpsi Harp '
  + 'OrgPrc Steel Nylon Eguit1 Eguit2 Dirt P_Bass Pop Thump Uprite Clarnt Breath Steam FluteH FluteL Guiro IndFlt Harmo Lips1 Lips2 '
  + 'Trumpt Bones Contra Cello VioBow Violns Pizz Drawbr Horgan Lorgan EP_lp1 EP_lp2 CLAVlp HC_lp EB_lp1 AB_lp EB_lp2 EB_lp3 EG_lp CELLlp '
  + 'VIOLlp Reedlp SAXlp1 SAXlp2 Aah_lp Ooh_lp Manlp1 Spect1 Spect2 Spect3 Spect4 Spect5 Spect6 Spect7 Manlp2 Noise Loop01 Loop02 Loop03 Loop04 '
  + 'Loop05 Loop06 Loop07 Loop08 Loop09 Loop10 Loop11 Loop12 Loop13 Loop14 Loop15 Loop16 Loop17 Loop18 Loop19 Loop20 Loop21 Loop22 Loop23 Loop24'
).split(' ');
export const D50_EQ_LOW_HZ = [63, 75, 88, 105, 125, 150, 175, 210, 250, 300, 350, 420, 500, 600, 700, 840];
export const D50_EQ_HIGH_HZ = [250, 300, 350, 420, 500, 600, 700, 840, 1000, 1200, 1400, 1700, 2000, 2400, 2800, 3400, 4000, 4800, 5700, 6700, 8000, 9500];
export const D50_EQ_HIGH_Q = [0.3, 0.5, 0.7, 1.0, 1.4, 2.0, 3.0, 4.2, 6.0];
const hz = (list: number[]) => list.map((f) => `${f} Hz`);

// ── The rows: [byte in its block, id, label, highest value, text, 'choice' | 'switch' | 'ends'] ──
// 'ends': the byte is a switch between 0 and 100 (the end level of a filter or level envelope).
type Row = [byte: number, id: string, label: string, max: number, text?: Text, kind?: 'choice' | 'switch' | 'ends'];
type SectionRows = [title: string, prefix: string, rows: Row[]];

const envelopeRows = (id: string, time: number, level: number): Row[] => [
  ...[1, 2, 3, 4, 5].map((n): Row => [time + n - 1, `${id}.time${n}`, `Time ${n}`, 100]),
  ...[1, 2, 3].map((n): Row => [level + n - 1, `${id}.level${n}`, `Level ${n}`, 100]),
  [level + 3, `${id}.sustainlevel`, 'Sustain Level', 100],
  [level + 4, `${id}.endlevel`, 'End Level', 100, plain, 'ends'],
];

const PARTIAL: SectionRows[] = [
  ['Pitch', 'Pitch', [
    [0, 'wg.coarse', 'Coarse', 72, keyName], [1, 'wg.fine', 'Fine', 100, signed(50)], [2, 'wg.keyFollow', 'Key Follow', 16, PITCH_FOLLOW],
    [3, 'wg.lfoMode', 'LFO Mode', 3, ['Off', 'Plus', 'Minus', 'Aftertouch and Lever'], 'choice'],
    [4, 'wg.envMode', 'Envelope Mode', 2, ['Off', 'Plus', 'Minus'], 'choice'],
    [5, 'wg.bendMode', 'Bender Mode', 2, ['Off', 'Key Follow', 'Normal'], 'choice'],
  ]],
  ['Waveform', '', [
    [6, 'wg.wave', 'Waveform', 1, ['Square', 'Sawtooth'], 'choice'],
    [7, 'wg.pcm', 'PCM Wave', 99, D50_PCM_WAVES.map((n, i) => `${i + 1} ${n}`), 'choice'],
    [8, 'wg.pw', 'Pulse Width', 100], [9, 'wg.pwVelo', 'Pulse Width Velocity', 14, signed(7)],
    [10, 'wg.pwLfo', 'Pulse Width LFO', 5, LFO_SELECT, 'choice'], [11, 'wg.pwLfoDepth', 'Pulse Width LFO Depth', 100],
    [12, 'wg.pwAfter', 'Pulse Width Aftertouch', 14, signed(7)],
  ]],
  ['Filter', 'Filter', [
    [13, 'tvf.cutoff', 'Cutoff', 100], [14, 'tvf.resonance', 'Resonance', 30], [15, 'tvf.keyFollow', 'Key Follow', 14, FILTER_FOLLOW],
    [16, 'tvf.biasPoint', 'Bias Point', 127, biasPoint], [17, 'tvf.biasLevel', 'Bias Level', 14, signed(7)],
    [32, 'tvf.lfo', 'LFO', 5, LFO_SELECT, 'choice'], [33, 'tvf.lfoDepth', 'LFO Depth', 100], [34, 'tvf.after', 'Aftertouch', 14, signed(7)],
  ]],
  ['Filter Envelope', 'Filter Envelope', [
    [18, 'tvf.envDepth', 'Depth', 100], [19, 'tvf.envVelo', 'Velocity', 100],
    [20, 'tvf.envDepthKf', 'Depth Key Follow', 4], [21, 'tvf.envTimeKf', 'Time Key Follow', 4],
    ...envelopeRows('tvf.env', 22, 27),
  ]],
  ['Amplifier', 'Amplifier', [
    [35, 'tva.level', 'Level', 100], [36, 'tva.velo', 'Velocity', 100, signed(50)],
    [37, 'tva.biasPoint', 'Bias Point', 127, biasPoint], [38, 'tva.biasLevel', 'Bias Level', 12, (v) => String(v - 12)],
    [51, 'tva.lfo', 'LFO', 5, LFO_SELECT, 'choice'], [52, 'tva.lfoDepth', 'LFO Depth', 100], [53, 'tva.after', 'Aftertouch', 14, signed(7)],
  ]],
  ['Amplifier Envelope', 'Amplifier Envelope', [
    [49, 'tva.envVelo', 'Velocity Follow', 4], [50, 'tva.envTimeKf', 'Time Key Follow', 4],
    ...envelopeRows('tva.env', 39, 44),
  ]],
];

const lfoRows = (n: number, byte: number): SectionRows => [`LFO ${n}`, `LFO ${n}`, [
  [byte, `lfo${n}.wave`, 'Waveform', 3, LFO_WAVE, 'choice'], [byte + 1, `lfo${n}.rate`, 'Rate', 100], [byte + 2, `lfo${n}.delay`, 'Delay', 100],
  [byte + 3, `lfo${n}.sync`, 'Sync', n === 1 ? 2 : 1, n === 1 ? ['Off', 'On', 'Key'] : OFF_ON, 'choice'],
]];
const COMMON: SectionRows[] = [
  ['Tone', '', [
    [10, 'structure', 'Structure', 6, from1],
    [46, 'partialsOn', 'Partials On', 3, ['None', 'Partial 1', 'Partial 2', 'Both'], 'choice'], [47, 'partialBalance', 'Partial Balance', 100],
  ]],
  ['Pitch Envelope', 'Pitch Envelope', [
    [11, 'pitch.velo', 'Velocity', 2], [12, 'pitch.timeKf', 'Time Key Follow', 4],
    ...[1, 2, 3, 4].map((n): Row => [12 + n, `pitch.env.time${n}`, `Time ${n}`, 50]),
    ...[0, 1, 2].map((n): Row => [17 + n, `pitch.env.level${n}`, `Level ${n}`, 100, signed(50)]),
    [20, 'pitch.env.sustainlevel', 'Sustain Level', 100, signed(50)], [21, 'pitch.env.endlevel', 'End Level', 100, signed(50)],
  ]],
  ['Pitch Modulation', 'Pitch', [
    [22, 'pitch.lfoDepth', 'LFO Depth', 100], [23, 'pitch.lever', 'Lever Depth', 100], [24, 'pitch.after', 'Aftertouch Depth', 100],
  ]],
  lfoRows(1, 25), lfoRows(2, 29), lfoRows(3, 33),
  ['Equalizer', 'Equalizer', [
    [37, 'eq.lowFreq', 'Low Frequency', 15, hz(D50_EQ_LOW_HZ)], [38, 'eq.lowGain', 'Low Gain', 24, (v) => `${signed(12)(v)} dB`],
    [39, 'eq.highFreq', 'High Frequency', 21, hz(D50_EQ_HIGH_HZ)], [40, 'eq.highQ', 'High Q', 8, D50_EQ_HIGH_Q.map((q) => q.toFixed(1))],
    [41, 'eq.highGain', 'High Gain', 24, (v) => `${signed(12)(v)} dB`],
  ]],
  ['Chorus', 'Chorus', [
    [42, 'chorus.type', 'Type', 7, from1], [43, 'chorus.rate', 'Rate', 100], [44, 'chorus.depth', 'Depth', 100], [45, 'chorus.balance', 'Balance', 100],
  ]],
];

export const D50_KEY_MODES = ['Whole', 'Dual', 'Split', 'Separate', 'Whole Solo', 'Dual Solo', 'Split Upper Solo', 'Split Lower Solo', 'Separate Solo'];
const PATCH: SectionRows[] = [
  ['Keyboard', '', [
    [18, 'keyMode', 'Key Mode', 8, D50_KEY_MODES, 'choice'], [19, 'splitPoint', 'Split Point', 60, (v) => keyName(12 + v)],
    [33, 'toneBalance', 'Tone Balance', 100],
    [22, 'upperShift', 'Upper Key Shift', 48, signed(24)], [23, 'lowerShift', 'Lower Key Shift', 48, signed(24)],
    [24, 'upperFine', 'Upper Fine Tune', 100, signed(50)], [25, 'lowerFine', 'Lower Fine Tune', 100, signed(50)],
  ]],
  ['Bend and Portamento', '', [
    [26, 'bendRange', 'Bender Range', 12], [27, 'afterBend', 'Aftertouch Pitch Bend', 24, signed(12)],
    [41, 'portaSwitch', 'Portamento Switch', 1, OFF_ON, 'switch'], [20, 'portaMode', 'Portamento Mode', 2, TONES, 'choice'],
    [28, 'portaTime', 'Portamento Time', 100], [21, 'holdMode', 'Hold Mode', 2, TONES, 'choice'],
  ]],
  ['Output', '', [
    [32, 'volume', 'Total Volume', 100], [29, 'outputMode', 'Output Mode', 3, ['Mode 1', 'Mode 2', 'Mode 3', 'Mode 4'], 'choice'],
    [30, 'reverbType', 'Reverb Type', 31, from1], [31, 'reverbBalance', 'Reverb Balance', 100],
  ]],
  ['Chase', '', [
    [40, 'chaseSwitch', 'Chase Switch', 1, OFF_ON, 'switch'],
    [34, 'chaseMode', 'Chase Mode', 2, ['Upper Lower', 'Upper Lower Lower', 'Upper Lower Upper'], 'choice'],
    [35, 'chaseLevel', 'Chase Level', 100], [36, 'chaseTime', 'Chase Time', 100],
  ]],
];

function page(id: string, idPrefix: string, label: string, short: string, base: number, sections: SectionRows[]): D50Page {
  return {
    id, label, short, base,
    sections: sections.map(([title, prefix, rows]) => ({
      title,
      params: rows.map(([byte, rowId, rowLabel, max, text = plain, kind]): D50Param => ({
        id: `${idPrefix}.${rowId}`, key: d50ByteKey(base + byte), position: base + byte,
        label: rowLabel, name: `${prefix} ${rowLabel}`.trim(),
        min: 0, max, defaultValue: D50_INIT_PATCH[base + byte],
        ...(kind === 'ends' && { values: [0, 100], choice: true as const }),
        ...(kind === 'choice' && { choice: true as const }),
        ...(kind === 'switch' && { onOff: true as const }),
        text: typeof text === 'function' ? text : (v) => text[v] ?? String(v),
      })),
    })),
  };
}

/** Playing controls the instrument keeps beside the patch. `volume` is the slider after the engine. */
export const D50_PLAYING: D50Param[] = [
  { id: 'system.transpose', key: 'transpose', label: 'Key Transpose', name: 'Key Transpose', min: -24, max: 24, defaultValue: 0, text: signed(0) },
  { id: 'performance.bend', key: 'bend', label: 'Pitch Bender', name: 'Pitch Bender', min: -64, max: 64, defaultValue: 0, text: signed(0) },
  { id: 'performance.modulation', key: 'modulation', label: 'Modulation Lever', name: 'Modulation Lever', min: 0, max: 127, defaultValue: 0, text: plain },
  { id: 'performance.aftertouch', key: 'aftertouch', label: 'Aftertouch', name: 'Aftertouch', min: 0, max: 127, defaultValue: 0, text: plain },
  { id: 'performance.hold', key: 'hold', label: 'Hold Pedal', name: 'Hold Pedal', min: 0, max: 1, defaultValue: 0, onOff: true, text: (v) => OFF_ON[v] ?? String(v) },
];

export const D50_PAGES: D50Page[] = [
  page('patch', 'patch', 'Patch', 'Patch', D50_BLOCK.patch, PATCH),
  page('upper.common', 'upper', 'Upper Common', 'Upper', D50_BLOCK.upperCommon, COMMON),
  page('upper.partial1', 'upper.partial1', 'Upper Partial 1', 'Upper 1', D50_BLOCK.upperPartial1, PARTIAL),
  page('upper.partial2', 'upper.partial2', 'Upper Partial 2', 'Upper 2', D50_BLOCK.upperPartial2, PARTIAL),
  page('lower.common', 'lower', 'Lower Common', 'Lower', D50_BLOCK.lowerCommon, COMMON),
  page('lower.partial1', 'lower.partial1', 'Lower Partial 1', 'Lower 1', D50_BLOCK.lowerPartial1, PARTIAL),
  page('lower.partial2', 'lower.partial2', 'Lower Partial 2', 'Lower 2', D50_BLOCK.lowerPartial2, PARTIAL),
];
/** The patch values that are one byte: 313. With the three names a patch has 316 values. */
export const D50_PARAMS: D50Param[] = D50_PAGES.flatMap((p) => p.sections).flatMap((s) => s.params);
const BY_KEY = new Map([...D50_PARAMS, ...D50_PLAYING].map((p) => [p.key, p]));
export const d50ParamOfKey = (key: string): D50Param | undefined => BY_KEY.get(key);

/** The nearest value the machine knows. */
export function d50Snap(param: D50Param, value: number): number {
  const v = Math.max(param.min, Math.min(param.max, Math.round(value)));
  return param.values ? param.values.reduce((best, o) => (Math.abs(o - v) < Math.abs(best - v) ? o : best)) : v;
}
/** The value for a 0 to 1 turn. */
export const d50ValueAt = (param: D50Param, turn: number): number => d50Snap(param, param.min + turn * (param.max - param.min));

// ── Names ──
/** Character codes 0 to 63. From memory of Roland's MIDI implementation; not checked against a real bank. */
export const D50_CHARACTERS = ' ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz1234567890-';
export interface D50Name { id: string; page: string; label: string; position: number; length: number }
export const D50_NAMES: D50Name[] = [
  { id: 'patch.name', page: 'patch', label: 'Patch Name', position: D50_BLOCK.patch, length: 18 },
  { id: 'upper.name', page: 'upper.common', label: 'Upper Tone Name', position: D50_BLOCK.upperCommon, length: 10 },
  { id: 'lower.name', page: 'lower.common', label: 'Lower Tone Name', position: D50_BLOCK.lowerCommon, length: 10 },
];
export const d50NameOf = (name: D50Name, byteAt: (position: number) => number): string =>
  Array.from({ length: name.length }, (_, i) => D50_CHARACTERS[byteAt(name.position + i)] ?? ' ').join('').trimEnd();
/** The bytes that spell `text`; a character the machine does not have becomes a space. */
export const d50NameWrites = (name: D50Name, text: string): Record<string, number> =>
  Object.fromEntries(Array.from({ length: name.length }, (_, i) => [
    d50ByteKey(name.position + i), Math.max(0, D50_CHARACTERS.indexOf(text[i] ?? ' ')),
  ]));

/** The byte positions a patch gives a meaning: the 313 values and the characters of the names. */
export const D50_USED_BYTES: number[] = [
  ...D50_PARAMS.map((p) => p.position!), ...D50_NAMES.flatMap((n) => Array.from({ length: n.length }, (_, i) => n.position + i)),
].sort((a, b) => a - b);

/** Values of the audit's third table: settings and controls outside the patch. `status` says where each one is. */
export const D50_INSTRUMENT_ROWS: ReadonlyArray<{ id: string; exposed: boolean; where: string }> = [
  { id: 'system.tune', exposed: false, where: 'open: the engine has no master tune' },
  ...D50_PLAYING.map((p) => ({ id: p.id, exposed: true, where: `parameters.${p.key}` })),
  { id: 'preset.index', exposed: true, where: 'front panel: Bank and Number buttons' },
  { id: 'view state', exposed: true, where: 'front panel: edit buttons, Exit, Increment, Decrement' },
  { id: 'editor actions', exposed: true, where: 'front panel: Copy, Compare, Undo, Write' },
  { id: 'same keys as the patch rows', exposed: true, where: 'front panel: shortcut buttons' },
  { id: 'view state', exposed: true, where: 'front panel: display and lamps' },
  { id: 'preset bank', exposed: true, where: 'Load Patch File, .syx' },
];

/** The whole name of a value: `Upper Partial 1 Filter Cutoff`, `Key Mode`. */
export const d50FullName = (page: D50Page, param: D50Param): string => (page.id === 'patch' ? param.name : `${page.label} ${param.name}`);
