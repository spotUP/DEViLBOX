/**
 * Knob pages for the synths that had none (NKS-ALL-SYNTHS step 2).
 *
 * Every row names a parameter its synth reads; __tests__/everySynthHasAKnobPage.test.ts checks each one against the
 * engine's own table (the shipped wasm where there is one). The first rows are the most useful ones: filter, envelope,
 * level. A synth whose ids had no route also gets its routes from the same rows (STANDALONE_ROUTES), so the range on
 * the page and the range sent to the engine cannot differ.
 */
import type { SynthType } from '@typedefs/instrument';
import type { NKSParameter } from './types';
import { NKSParameterType, NKSSection } from './types';
import { MINITONE303_PARAMS, MINITONE303_WAVES } from '@/engine/minitone303/miniTone303Params';
import { HYBRID_PARAMS, type HybridGroup, type HybridKind } from '@/engine/amigahybrid/amigaHybridParams';
import { ATEK303_PARAMS } from '@/engine/atek303/atek303Params';
import { DFD_ACID_CHOICES, DFD_ACID_LIVE_PARAMS } from '@/engine/dfd-acid/dfdAcidParams';
import { UP_ROUGH_TING_PARAMS, UP_ROUGH_TING_PUNCHES } from '@/engine/upRoughTing/upRoughTingParams';
import { TING_VOICE_PARAMS } from '@/engine/upRoughTing/upRoughTingVoice';
import { REBIRTH_808_LAYOUT, REBIRTH_909_LAYOUT, drumParamKey, type DrumKitLayout } from '@/engine/rebirthdrums/rebirthDrumLayout';
import { INSERT_PARAMS } from '@/engine/uprough/effects/insertEffects';
import { BUZZMACHINE_INFO, BuzzmachineType } from '@/engine/buzzmachines/BuzzmachineEngine';
import { CHIP_SYNTH_DEFS } from '@/constants/chipParameters';
import { AEOLUS_STOPS, AEOLUS_TEMPERAMENTS, type AeolusStop } from '@/engine/aeolus/aeolusStops';
import { VL1_RHYTHM_NAMES, VL1_SOUND_NAMES } from '@/engine/vl1/VL1Synth';
import { DEFAULT_TUNEFISH, type TunefishInstrumentConfig } from '@typedefs/tunefishInstrument';

const { SYNTHESIS, FILTER, ENVELOPE, LFO, EFFECTS, MODULATION, SEQUENCER, MIXER, OUTPUT } = NKSSection;

interface Row {
  /** Parameter key inside the synth; the page id is `<prefix>.<key>`. */
  key: string | number;
  name: string;
  section: NKSSection;
  def: number;
  min: number;
  max: number;
  /** Whole numbers only. */
  whole?: boolean;
  /** Equal ratios per step of the range (min above 0). */
  log?: true;
  /** Choice names, in order from min. */
  choices?: readonly string[];
  /** The engine takes the page value divided by this (VL-1 sounds are 0, 0.1, 0.2 ...). */
  divide?: number;
  /** Shown on a controller in these units instead of min..max. */
  shown?: Pick<NKSParameter, 'displayRange' | 'unit' | 'formatString'>;
}

type RowTuple = [key: string | number, name: string, def: number, min?: number, max?: number];

/** Continuous knobs of one section; the range is `lo..hi` where a row gives none. */
const knobs = (section: NKSSection, lo: number, hi: number, rows: RowTuple[]): Row[] =>
  rows.map(([key, name, def, min = lo, max = hi]) => ({ key, name, section, def, min, max }));
const whole = (section: NKSSection, rows: Array<[key: string | number, name: string, def: number, min: number, max: number]>): Row[] =>
  rows.map(([key, name, def, min, max]) => ({ key, name, section, def, min, max, whole: true }));
const choice = (section: NKSSection, key: string, name: string, def: number, choices: readonly string[], divide?: number): Row =>
  ({ key, name, section, def, min: 0, max: choices.length - 1, whole: true, choices, divide });

const OFF_ON = ['Off', 'On'] as const;
/** The usual controller numbers, for the first row of a page that has the name. */
const CC: Record<string, number> = { cutoff: 74, resonance: 71, 'low pass cutoff': 74, 'low pass resonance': 71, attack: 73, release: 72, volume: 7 };

function page(prefix: string, rows: Row[]): NKSParameter[] {
  return rows.map((r, i) => ({
    id: `${prefix}.${r.key}`,
    name: r.name,
    section: r.section,
    type: !r.whole ? NKSParameterType.FLOAT
      : !r.choices ? NKSParameterType.INT
        : r.choices === OFF_ON ? NKSParameterType.BOOLEAN : NKSParameterType.SELECTOR,
    min: r.min,
    max: r.max,
    defaultValue: r.def,
    ...(r.log ? { log: r.log } : {}),
    ...(r.choices ? { valueStrings: [...r.choices] } : {}),
    ...r.shown,
    page: Math.floor(i / 8),
    index: i % 8,
    ...(CC[r.name.toLowerCase()] !== undefined ? { ccNumber: CC[r.name.toLowerCase()] } : {}),
    isAutomatable: true,
  }));
}

// ── Engines with a parameter table in TypeScript ─────────────────────────────

interface TableParam { id: string; label: string; lo: number; hi: number; def: number; steps: number }

/** Rows for a whole table: the ids in `order` first, each in its section, then the rest as effects. */
function tableRows(table: readonly TableParam[], order: Array<[NKSSection, string[]]>, choicesOf: (id: string) => readonly string[] | undefined): Row[] {
  const sections = new Map(order.flatMap(([section, ids]) => ids.map((id) => [id, section] as const)));
  const rank = [...sections.keys()];
  const at = (id: string) => (sections.has(id) ? rank.indexOf(id) : rank.length);
  return [...table].sort((a, b) => at(a.id) - at(b.id)).map((p) => ({
    key: p.id, name: p.label, section: sections.get(p.id) ?? EFFECTS, def: p.def, min: p.lo, max: p.hi,
    whole: p.steps > 0, choices: p.steps === 2 && !choicesOf(p.id) ? OFF_ON : choicesOf(p.id),
  }));
}

const MINITONE303_ROWS = tableRows(MINITONE303_PARAMS, [
  [FILTER, ['cutoff', 'resonance', 'envMod']], [ENVELOPE, ['decay', 'accent']], [SYNTHESIS, ['wave']], [EFFECTS, ['drive']],
  [SYNTHESIS, ['pulseWidth']], [ENVELOPE, ['attack', 'ampDecay', 'sustain', 'release']], [SYNTHESIS, ['glide', 'legato']],
], (id) => (id === 'wave' ? MINITONE303_WAVES : undefined));

const ATEK303_ROWS = tableRows(ATEK303_PARAMS, [
  [FILTER, ['cutoff', 'resonance', 'envMod']], [ENVELOPE, ['decay', 'accent']], [SYNTHESIS, ['tuning', 'wave']], [EFFECTS, ['drive']],
  [SYNTHESIS, ['pulseWidth', 'squareDroop', 'sawReset', 'sawDroop']], [FILTER, ['filterDrive']],
  [SYNTHESIS, ['slideTime', 'autoLegato', 'otaSaturation', 'outputSaturation', 'drift', 'unit']],
], (id) => ATEK303_PARAMS.find((p) => p.id === id)?.choices);

const DFD_ACID_ROWS = tableRows(DFD_ACID_LIVE_PARAMS, [
  [FILTER, ['cutoff', 'res', 'envmod']], [ENVELOPE, ['decay', 'accent', 'vcadecay']], [EFFECTS, ['drive']], [OUTPUT, ['volume']],
  [SYNTHESIS, ['wave', 'pw', 'sub', 'noise', 'tune', 'oct', 'glide', 'voice', 'detune', 'pdrop', 'pdec']],
  [EFFECTS, ['drive2', 'tone', 'fold', 'growl', 'vowel', 'width']],
], (id) => DFD_ACID_CHOICES[id]);

/** The pad chosen on the front, its group and the master. Trim has a route but no page: its range is the length of the sound. */
const UP_ROUGH_TING_SECTIONS: Record<string, NKSSection> = { attack: ENVELOPE, release: ENVELOPE, lowPass: FILTER, highPass: FILTER, effectSend: EFFECTS, modulation: MODULATION, level: MIXER, pan: MIXER, amplitude: MIXER, volume: OUTPUT };
const UP_ROUGH_TING_ROWS: Row[] = (['pad', 'group', 'master'] as const).flatMap((block) => UP_ROUGH_TING_PARAMS[block]
  .filter((p) => !p.key.startsWith('trim'))
  .map((p): Row => ({
    key: `${block}.${p.key}`, name: block === 'master' ? p.label : `${block === 'pad' ? 'Pad' : 'Group'} ${p.label}`,
    section: UP_ROUGH_TING_SECTIONS[p.key] ?? (block === 'master' ? EFFECTS : SYNTHESIS), def: p.def, min: p.min, max: p.max, whole: true, choices: p.options,
  })))
  // the switch of each main effect (`master.effects.<kind>`) and the punches (`punch.<0 to 9>`, the value is the pressure): routes of parameterRouter.ts with no table row
  .concat(UP_ROUGH_TING_PARAMS.master.find((p) => p.key === 'effect')!.options!.slice(1).map((name, i): Row => ({ key: `master.effects.${i + 1}`, name: `${name} On`, section: EFFECTS, def: 0, min: 0, max: 1, whole: true, choices: OFF_ON })))
  .concat(UP_ROUGH_TING_PUNCHES.map((name, i): Row => ({ key: `punch.${i}`, name: `Punch ${name}`, section: EFFECTS, def: 0, min: 0, max: 255, whole: true })))
  // the live loop, a route as well
  .concat([
    { key: 'live.loop', name: 'Live Loop', section: EFFECTS, def: 0, min: 0, max: 1, whole: true, choices: OFF_ON },
    { key: 'live.leave', name: 'Live Loop Leave on Bar', section: EFFECTS, def: 0, min: 0, max: 1, whole: true, choices: OFF_ON },
    { key: 'live.size', name: 'Live Loop Length', section: EFFECTS, def: 0, min: 0, max: 4, whole: true, choices: ['1 Bar', '1/2 Bar', '1/4 Bar', '1/8 Bar', '1/16 Bar'] },
    { key: 'live.start', name: 'Live Loop Start', section: EFFECTS, def: 0, min: 0, max: 255, whole: true },
  ]);

/** The voice section: its own controls, the slot controls of the chosen slot, and the play button. The values of the chain have a route per row (`voice.<row>.<key>`), which no fixed page can name. */
const UP_ROUGH_TING_VOICE_ROWS: Row[] = [
  ...TING_VOICE_PARAMS.filter((p) => !/\d$/.test(p.key)),
  ...TING_VOICE_PARAMS.filter((p) => p.key.endsWith('1')).map((p) => ({ ...p, key: p.key.slice(0, -1), label: p.label.replace(/ of Slot 1$/, ' of the Voice Sample') })),
].map((p): Row => ({ key: `voice.${p.key}`, name: p.label, section: p.key.startsWith('lfo') ? LFO : EFFECTS, def: p.def, min: p.min, max: p.max, whole: true, choices: p.options }))
  .concat({ key: 'voice.play', name: 'Play Voice Sample', section: EFFECTS, def: 0, min: 0, max: 1, whole: true, choices: OFF_ON });

const drumRows = (kit: DrumKitLayout): Row[] => kit.groups.flatMap((g) => g.knobs.map((k): Row => ({
  key: drumParamKey(g.id, k.key), name: `${g.label} ${k.label}`, section: /level$/i.test(k.key) ? MIXER : /decay|attack/i.test(k.key) ? ENVELOPE : SYNTHESIS,
  def: k.def, min: 0, max: 1, ...(k.switchLabels ? { whole: true, choices: k.switchLabels } : {}),
})));

/** The effect knobs every Up Rough voice has. The other parameters differ per voice, so a page per type cannot name them. */
const SOFTSYNTH_ROWS: Row[] = INSERT_PARAMS.map((p) => ({
  key: p.key, name: p.label, section: EFFECTS, def: p.default, min: p.min ?? 0, max: p.max ?? (p.options ? p.options.length - 1 : 1),
  whole: p.type !== 'knob', choices: p.type === 'toggle' ? OFF_ON : p.options?.map((o) => o.label),
}));

// ── Engines whose table is inside the wasm (the key is the table index) ──────

const FM1DUB_ROWS: Row[] = [
  ...knobs(FILTER, 0, 100, [[12, 'Cutoff', 45], [38, 'Resonance', 0, -50, 50], [39, 'Envelope Amount', 0, -50, 50]]),
  ...knobs(ENVELOPE, 0, 100, [[13, 'Decay', 35]]),
  ...knobs(MIXER, 0, 100, [[0, 'Chord', 70], [1, 'Pings', 35], [2, 'Bass', 60], [3, 'Drums', 65]]),
  ...knobs(EFFECTS, 0, 100, [[8, 'Echo', 55], [11, 'Echo Feedback', 60], [118, 'Echo Tone', 50], [10, 'Reverb', 35], [31, 'Reverb Size', 55], [30, 'Duck', 50], [119, 'Width', 50], [226, 'DJ Filter', 0, -50, 50]]),
  ...knobs(SEQUENCER, 0, 100, [[4, 'Density', 30], [5, 'Vary', 82], [7, 'Hits', 50], [15, 'Motion', 50], [26, 'Swing', 10]]),
  ...knobs(MIXER, 0, 100, [[27, 'Hats', 50], [29, 'Crackle', 35], [32, 'Cloud', 30]]),
  ...knobs(ENVELOPE, 0, 100, [[36, 'Attack', 0], [42, 'Ping Length', 0, -50, 50]]),
  ...knobs(SYNTHESIS, 0, 100, [[14, 'Ping Tone', 40], [37, 'Colour', 0, -50, 50], [40, 'Tone', 0, -50, 50], [41, 'Ratio', 0, -50, 50], [47, 'Glide', 0, -50, 50], [25, 'Fifth', 20]]),
  ...whole(SYNTHESIS, [[22, 'Chord Voice', 0, 0, 6], [33, 'Ping Voice', 0, 0, 4], [34, 'Bass Voice', 0, 0, 4], [35, 'Drum Kit', 0, 0, 4], [21, 'Ping Octave', 0, -2, 2], [23, 'Bass Octave', 0, -1, 1], [16, 'Tune', 0, -50, 50]]),
  ...whole(SEQUENCER, [[18, 'Tempo', 122, 40, 160], [19, 'Root', 5, 0, 11], [20, 'Mode', 1, 0, 12], [24, 'Groove', 1, 0, 9], [28, 'Stabs', 3, 1, 9], [6, 'Change', 4, 0, 6]]),
  ...whole(EFFECTS, [[9, 'Echo Time', 1, 0, 5]]),
];

const FM1AMB_ROWS: Row[] = [
  ...knobs(FILTER, 0, 100, [[12, 'Bright', 40]]),
  ...knobs(ENVELOPE, 0, 100, [[13, 'Swell', 60]]),
  ...knobs(MIXER, 0, 100, [[0, 'Pad', 60], [1, 'Bells', 65], [2, 'Bass', 45], [3, 'Pulse', 40]]),
  ...knobs(EFFECTS, 0, 100, [[8, 'Echo', 45], [10, 'Reverb', 65], [11, 'Reverb Size', 80]]),
  ...knobs(SEQUENCER, 0, 100, [[4, 'Density', 40], [5, 'Evolve', 35], [7, 'Hits', 35], [15, 'Motion', 50], [26, 'Swing', 0]]),
  ...knobs(MIXER, 0, 100, [[27, 'Hats', 50]]),
  ...knobs(SYNTHESIS, 0, 100, [[6, 'Drift', 25], [14, 'Bell Tone', 50], [24, 'Glide', 20], [25, 'Fifth', 35]]),
  ...whole(SYNTHESIS, [[22, 'Pad Tone', 0, 0, 1], [21, 'Bell Octave', 0, -2, 2], [23, 'Bass Octave', 0, -1, 1], [16, 'Tune', 0, -50, 50]]),
  ...whole(SEQUENCER, [[18, 'Tempo', 72, 30, 120], [19, 'Root', 2, 0, 11], [20, 'Mode', 1, 0, 7]]),
  ...whole(EFFECTS, [[9, 'Echo Time', 3, 0, 5]]),
];

const KWASUB_ROWS: Row[] = [
  ...knobs(FILTER, 0, 127, [[27, 'Cutoff', 90], [28, 'Resonance', 15], [30, 'Filter Envelope Amount', 0, -64, 63], [29, 'Filter Drive', 0]]),
  ...knobs(ENVELOPE, 0, 127, [[33, 'Attack', 0], [34, 'Decay', 70], [35, 'Sustain', 127], [36, 'Release', 40]]),
  ...knobs(MIXER, 0, 127, [[1, 'Oscillator A Level', 100], [9, 'Oscillator B Level', 100], [18, 'Sub Level', 0], [20, 'Noise Level', 0]]),
  ...knobs(OUTPUT, 0, 127, [[98, 'Master Output', 90], [97, 'Sub Boost', 0], [96, 'Master Glue', 30]]),
  ...knobs(EFFECTS, 0, 127, [[77, 'Saturation Amount', 40]]),
  ...knobs(ENVELOPE, 0, 127, [[37, 'Filter Attack', 0], [38, 'Filter Decay', 70], [39, 'Filter Sustain', 64], [40, 'Filter Release', 40]]),
  ...whole(FILTER, [[26, 'Filter Type', 0, 0, 6]]),
  ...knobs(FILTER, 0, 127, [[31, 'Key Track', 64], [32, 'Velocity', 0]]),
  ...whole(SYNTHESIS, [[0, 'Oscillator A Engine', 0, 0, 10], [8, 'Oscillator B Engine', 0, 0, 10], [16, 'Sub Wave', 0, 0, 3], [17, 'Sub Octave', 1, 0, 2]]),
  ...knobs(SYNTHESIS, 0, 127, [[2, 'Oscillator A Parameter 1', 85], [3, 'Oscillator A Parameter 2', 0], [4, 'Oscillator A Parameter 3', 0], [21, 'Noise Color', 40], [23, 'Cross Mod', 0], [24, 'Drift', 10], [100, 'Glide', 0]]),
  ...knobs(LFO, 0, 127, [[47, 'LFO 1 Rate', 70], [49, 'LFO 1 Depth', 0, -64, 63], [56, 'LFO 2 Rate', 70], [58, 'LFO 2 Depth', 0, -64, 63]]),
  ...knobs(MODULATION, 0, 127, [[41, 'Mod Envelope Attack', 0], [42, 'Mod Envelope Decay', 50], [43, 'Mod Envelope Amount', 0, -64, 63]]),
  ...knobs(EFFECTS, 0, 127, [[86, 'Chorus Mix', 50], [123, 'Phaser Mix', 64], [91, 'Delay Mix', 30], [89, 'Delay Feedback', 60], [95, 'Reverb Mix', 25], [112, 'Compressor Amount', 50], [130, 'OTT Amount', 0]]),
];

const DUBPLATE_ROWS: Row[] = [
  ...knobs(MIXER, 0, 100, [[0, 'Pad', 45], [1, 'Lead', 55], [2, 'Bass', 65], [3, 'Drums', 75]]),
  ...knobs(FILTER, 0, 100, [[9, 'Pad Bright', 35], [34, 'Acid Cutoff', 35], [35, 'Acid Resonance', 70], [36, 'Acid Envelope Mod', 55]]),
  ...knobs(ENVELOPE, 0, 100, [[12, 'Pad Attack', 45], [13, 'Pad Hold', 35], [14, 'Pad Release', 55], [37, 'Acid Decay', 40], [38, 'Acid Accent', 50]]),
  ...knobs(FILTER, 0, 100, [[24, 'Drone Cutoff', 45], [25, 'Drone Resonance', 45]]),
  ...knobs(SYNTHESIS, 0, 100, [[39, 'Acid Slide', 30]]),
  ...knobs(EFFECTS, 0, 100, [[67, 'Echo', 45], [69, 'Reverb', 40], [70, 'Reverb Size', 70]]),
  ...knobs(ENVELOPE, 0, 100, [[27, 'Drone Attack', 25], [28, 'Drone Decay', 55]]),
  ...knobs(MODULATION, 0, 100, [[29, 'Drone Amount', 35], [31, 'Drone Depth', 55], [17, 'Pad Depth', 25], [22, 'Pad Pump', 60]]),
  ...knobs(MIXER, 0, 100, [[4, 'Vinyl', 20], [49, 'Drum Level', 85], [98, 'Pluck', 30]]),
  ...knobs(EFFECTS, 0, 100, [[46, 'Drum Drive', 40]]),
  ...knobs(SEQUENCER, 0, 100, [[6, 'Evolve', 40], [7, 'Motion', 60], [8, 'Drift', 60], [41, 'Acid Density', 60], [47, 'Drum Swing', 0], [15, 'Pad Rest', 20], [100, 'Pluck Density', 45]]),
  ...knobs(ENVELOPE, 0, 100, [[102, 'Pluck Decay', 45]]),
  ...knobs(SYNTHESIS, 0, 100, [[11, 'Pad Detune', 30]]),
  ...whole(SYNTHESIS, [[10, 'Pad Sound', 1, 0, 29], [73, 'Tune', 0, -50, 50]]),
  ...whole(SEQUENCER, [[5, 'Tempo', 128, 56, 190], [71, 'Root', 9, 0, 11], [72, 'Mode', 5, 0, 17]]),
  ...whole(EFFECTS, [[68, 'Echo Time', 1, 0, 5]]),
];

const LOAFBREAKER_ROWS: Row[] = [
  ...knobs(OUTPUT, 0, 100, [[5, 'Volume', 80]]),
  ...knobs(ENVELOPE, 5, 100, [[4, 'Gate', 100]]),
  ...whole(SYNTHESIS, [[0, 'Break', 0, 0, 3], [2, 'Pitch', 0, -24, 24]]),
  ...whole(SEQUENCER, [[1, 'Tempo', 135, 60, 240], [3, 'Swing', 50, 50, 75]]),
];

/** The first three layers of the built-in firmware; another firmware gets the same table positions under these names. */
const VIBE_LAYER_DEFAULTS: Array<[layer: string, defaults: number[]]> = [
  ['A', [46, 22, 28, 1, 60, 70, 0, 100]], ['B', [40, 30, 45, 2, 30, 70, 0, 100]], ['C', [50, 10, 16, 80, 105, 35, 0, 100]],
];
const VIBE_ROWS: Row[] = VIBE_LAYER_DEFAULTS.flatMap(([layer, defs], l) => ([
  ['Cutoff', FILTER], ['Resonance', FILTER], ['Envelope Amount', FILTER], ['Attack', ENVELOPE], ['Release', ENVELOPE],
  ['LFO Rate', LFO], ['LFO To Filter', LFO], ['Volume', OUTPUT],
] as Array<[string, NKSSection]>).map(([name, section], i): Row => ({
  key: `p${l * 8 + i}`, name: `Layer ${layer} ${name}`, section, def: defs[i], min: i === 2 ? -64 : 0, max: i === 2 ? 63 : 127, whole: true,
})));

// ── Synths that need routes too ──────────────────────────────────────────────

const REBIRTH303_ROWS: Row[] = [
  ...knobs(FILTER, 0, 1, [['cutoff', 'Cutoff', 0.35], ['resonance', 'Resonance', 0.78], ['envmod', 'Envelope Mod', 0.55]]),
  ...knobs(ENVELOPE, 0, 1, [['decay', 'Decay', 0.4], ['accent', 'Accent', 0.7]]),
  ...knobs(OUTPUT, 0, 1, [['volume', 'Volume', 0.8]]),
  ...knobs(SYNTHESIS, 0, 1, [['tuning', 'Tuning', 0.5]]),
  choice(SYNTHESIS, 'waveform', 'Waveform', 0, ['Saw', 'Square']),
];

const NARRATOR_ROWS: Row[] = [
  ...whole(SYNTHESIS, [['pitch', 'Pitch', 110, 65, 320], ['rate', 'Rate', 150, 40, 400], ['sampfreq', 'Sample Rate', 22200, 5000, 28000]]),
  choice(SYNTHESIS, 'sex', 'Sex', 0, ['Male', 'Female']),
  choice(SYNTHESIS, 'mode', 'Mode', 0, ['Natural', 'Robotic']),
];

const VL1_ROWS: Row[] = [
  choice(SYNTHESIS, 'sound', 'Sound', 0, VL1_SOUND_NAMES, 10),
  ...knobs(ENVELOPE, 0, 1, [['attack', 'Attack', 0], ['decay', 'Decay', 0.4], ['sustainLevel', 'Sustain Level', 0.5], ['sustainTime', 'Sustain Time', 0.3], ['release', 'Release', 0.2]]),
  ...knobs(OUTPUT, 0, 1, [['volume', 'Volume', 0.7], ['balance', 'Balance', 0.5]]),
  ...knobs(MODULATION, 0, 1, [['vibrato', 'Vibrato', 0], ['tremolo', 'Tremolo', 0]]),
  choice(SYNTHESIS, 'octave', 'Octave', 1, ['Low', 'Mid', 'High'], 2),
  // VL1.worklet.js holds every value to 0..1 and reads the rhythm in ninths
  { key: 'tune', name: 'Tune', section: SYNTHESIS, def: 0.5, min: 0, max: 1, shown: { displayRange: [-100, 100], unit: ' cents', formatString: '%.0f' } },
  choice(SEQUENCER, 'rhythmOn', 'Rhythm', 0, OFF_ON),
  choice(SEQUENCER, 'rhythm', 'Rhythm Pattern', 0, VL1_RHYTHM_NAMES, 9),
  ...knobs(SEQUENCER, 0, 1, [['tempo', 'Tempo', 1]]),
];

const FLUIDSYNTH_ROWS: Row[] = [
  ...knobs(OUTPUT, 0, 10, [['gain', 'Gain', 0.4]]),
  ...whole(SYNTHESIS, [['program', 'Program', 0, 0, 127], ['bank', 'Bank', 0, 0, 128], ['transpose', 'Transpose', 0, -24, 24]]),
  ...knobs(EFFECTS, 0, 1, [['reverbLevel', 'Reverb Level', 0.9], ['reverbRoomSize', 'Reverb Room Size', 0.2, 0, 1.2], ['reverbDamping', 'Reverb Damping', 0], ['reverbWidth', 'Reverb Width', 0.5, 0, 100]]),
  ...knobs(EFFECTS, 0, 10, [['chorusLevel', 'Chorus Level', 2], ['chorusSpeed', 'Chorus Speed', 0.3, 0.1, 5], ['chorusDepth', 'Chorus Depth', 8, 0, 21]]),
  ...whole(EFFECTS, [['chorusVoices', 'Chorus Voices', 3, 0, 99]]),
  choice(EFFECTS, 'chorusType', 'Chorus Type', 0, ['Sine', 'Triangle']),
  ...whole(SYNTHESIS, [['polyphony', 'Polyphony', 64, 1, 256]]),
];

const VFX_ROWS: Row[] = [
  // The ES5506 has no resonance: this parameter is its second filter cutoff.
  ...knobs(FILTER, 0, 1, [['cutoff', 'Cutoff', 0.7], ['resonance', 'Second Cutoff', 1], ['filter_env', 'Filter Envelope', 0.5], ['filter_vel', 'Filter Velocity', 0.5]]),
  ...knobs(ENVELOPE, 0, 1, [['attack', 'Attack', 0], ['decay', 'Decay', 0.3], ['sustain', 'Sustain', 0.7], ['release', 'Release', 0.3]]),
  ...knobs(OUTPUT, 0, 1, [['volume', 'Volume', 0.8]]),
  ...knobs(SYNTHESIS, 0, 1, [['wave', 'Wave', 0], ['wave_start', 'Wave Start', 0], ['wave_end', 'Wave End', 1 / 64], ['pitch', 'Pitch', 0.5], ['fine', 'Fine Tune', 0.5]]),
  // The effect chip. A setting's name and range belong to the chosen effect (the panel shows them), so the page
  // numbers them; the firmware's default of a setting is not 0, it loads with the effect.
  ...knobs(EFFECTS, 0, 1, [['effect', 'Effect', 0], ['output', 'Voice Output', 0.5],
    ...Array.from({ length: 12 }, (_, i): RowTuple => [`fx${i + 1}`, `Effect Setting ${i + 1}`, 0])]),
];

const OSC_BASS_ROWS: Row[] = [
  ...knobs(OUTPUT, 0, 0.9, [['level', 'Level', 0.45]]),
  ...knobs(FILTER, 1, 30, [['resonance', 'Resonance', 18]]),
  ...knobs(ENVELOPE, 1, 2000, [['attackMs', 'Attack', 80], ['releaseMs', 'Release', 200]]),
];
const CRUSH_BASS_ROWS: Row[] = [
  ...knobs(FILTER, 300, 8000, [['lpHz', 'Cutoff', 2000]]),
  ...knobs(OUTPUT, 0, 0.9, [['level', 'Level', 0.55]]),
  ...whole(SYNTHESIS, [['bits', 'Bits', 3, 1, 8]]),
  ...knobs(ENVELOPE, 1, 2000, [['attackMs', 'Attack', 60], ['releaseMs', 'Release', 200]]),
];
const SONAR_PING_ROWS: Row[] = [
  ...knobs(OUTPUT, 0, 1, [['level', 'Level', 0.8]]),
  ...knobs(ENVELOPE, 20, 2000, [['durationMs', 'Duration', 140], ['decayRatio', 'Decay Ratio', 0.35, 0.02, 0.95]]),
];
const RADIO_RISER_ROWS: Row[] = [
  ...knobs(OUTPUT, 0, 1, [['level', 'Level', 0.7]]),
  ...knobs(FILTER, 20, 12000, [['startHz', 'Start Frequency', 200], ['endHz', 'End Frequency', 5000], ['bandwidth', 'Bandwidth', 6, 1, 20]]),
  ...knobs(ENVELOPE, 0.05, 10, [['sweepSec', 'Sweep Time', 1.2]]),
];
const SUB_SWELL_ROWS: Row[] = [
  ...knobs(OUTPUT, 0, 1, [['level', 'Level', 0.8]]),
  ...knobs(ENVELOPE, 50, 4000, [['durationMs', 'Duration', 400]]),
  ...knobs(SYNTHESIS, 0, 4, [['pitchOctaves', 'Octaves Down', 0]]),
];

/** Ranges from helm_common.cpp; the keys are Helm's own parameter names. */
const HELM_ROWS: Row[] = [
  ...knobs(FILTER, 0, 1, [['cutoff', 'Cutoff', 80, 28, 127], ['resonance', 'Resonance', 0.5], ['fil_env_depth', 'Filter Envelope Depth', 0, -128, 128], ['keytrack', 'Filter Key Track', 0, -1, 1]]),
  ...knobs(ENVELOPE, 0, 4, [['amp_attack', 'Attack', 0.11], ['amp_decay', 'Decay', 1.5], ['amp_sustain', 'Sustain', 1, 0, 1], ['amp_release', 'Release', 0.3]]),
  ...knobs(ENVELOPE, 0, 4, [['fil_attack', 'Filter Attack', 0], ['fil_decay', 'Filter Decay', 1.5], ['fil_sustain', 'Filter Sustain', 0.5, 0, 1], ['fil_release', 'Filter Release', 1.5]]),
  choice(FILTER, 'filter_on', 'Filter', 0, OFF_ON),
  ...knobs(FILTER, 0, 2, [['filter_blend', 'Filter Blend', 0]]),
  ...knobs(OUTPUT, 0, 1.4143, [['volume', 'Volume', 0.7071]]),
  ...knobs(SYNTHESIS, -9, -1, [['portamento', 'Portamento', -7]]),
  ...knobs(MIXER, 0, 1, [['osc_1_volume', 'Oscillator 1 Volume', 0.548], ['osc_2_volume', 'Oscillator 2 Volume', 0.548], ['sub_volume', 'Sub Volume', 0], ['noise_volume', 'Noise Volume', 0]]),
  ...whole(SYNTHESIS, [['osc_1_waveform', 'Oscillator 1 Waveform', 4, 0, 10], ['osc_2_waveform', 'Oscillator 2 Waveform', 4, 0, 10], ['osc_1_transpose', 'Oscillator 1 Transpose', 0, -48, 48], ['osc_2_transpose', 'Oscillator 2 Transpose', 0, -48, 48], ['osc_1_unison_voices', 'Oscillator 1 Unison Voices', 1, 1, 15]]),
  ...knobs(SYNTHESIS, 0, 100, [['osc_1_unison_detune', 'Oscillator 1 Unison Detune', 10], ['osc_2_unison_detune', 'Oscillator 2 Unison Detune', 10], ['cross_modulation', 'Cross Modulation', 0, 0, 0.5], ['osc_feedback_amount', 'Oscillator Feedback', 0, -1, 1]]),
  ...knobs(LFO, -1, 1, [['mono_lfo_1_frequency', 'LFO 1 Frequency', 1, -7, 6], ['mono_lfo_1_amplitude', 'LFO 1 Amplitude', 1]]),
  choice(EFFECTS, 'distortion_on', 'Distortion', 0, OFF_ON),
  ...knobs(EFFECTS, 0, 1, [['distortion_drive', 'Distortion Drive', 0, -30, 30], ['distortion_mix', 'Distortion Mix', 1]]),
  choice(EFFECTS, 'delay_on', 'Delay', 0, OFF_ON),
  ...knobs(EFFECTS, 0, 1, [['delay_dry_wet', 'Delay Mix', 0.5], ['delay_feedback', 'Delay Feedback', 0.4, -1, 1]]),
  choice(EFFECTS, 'reverb_on', 'Reverb', 0, OFF_ON),
  ...knobs(EFFECTS, 0, 1, [['reverb_dry_wet', 'Reverb Mix', 0.5], ['reverb_feedback', 'Reverb Feedback', 0.9, 0.8, 1], ['reverb_damping', 'Reverb Damping', 0.5]]),
];

/** PARAMS of juce-wasm/sorcer/SorcerWASM.cpp; the key is the parameter number. */
const SORCER_ROWS: Row[] = [
  ...knobs(FILTER, 0, 1, [[5, 'Cutoff', 1], [6, 'Filter LFO Range', 0]]),
  ...knobs(ENVELOPE, 0, 1, [[11, 'Attack', 0.01, 0.01], [12, 'Decay', 0.3], [13, 'Sustain', 1], [14, 'Release', 0.2]]),
  ...knobs(OUTPUT, 0, 1, [[15, 'Volume', 0.3]]),
  ...knobs(LFO, 0, 1, [[7, 'LFO Frequency', 0.3], [8, 'LFO Amplitude', 0.1], [9, 'LFO To Wavetable 1 Position', 0], [10, 'LFO To Wavetable 2 Position', 0]]),
  ...knobs(MIXER, 0, 1, [[0, 'Oscillator 1 Volume', 0.3], [1, 'Oscillator 2 Volume', 0.3], [2, 'Oscillator 3 Volume', 0.3]]),
  ...knobs(SYNTHESIS, 0, 1, [[3, 'Wavetable 1 Position', 0], [4, 'Wavetable 2 Position', 0]]),
  choice(EFFECTS, '16', 'Compressor', 0, OFF_ON),
  ...knobs(EFFECTS, 0, 1, [[17, 'Compressor Threshold', 0], [18, 'Compressor Attack', 0], [19, 'Compressor Release', 0], [20, 'Compressor Makeup', 0]]),
];

/** All OB-Xf parameters are 0-1 (juce-wasm/obxf/OBXfWASM.cpp, PARAM_DEFAULTS); the keys are its preset names (obxfParams.ts). */
const OBXF_ROWS: Row[] = [
  ...knobs(FILTER, 0, 1, [['FilterCutoff', 'Cutoff', 1], ['FilterResonance', 'Resonance', 0], ['FilterEnvAmount', 'Filter Envelope Amount', 0], ['FilterKeyFollow', 'Filter Key Follow', 0], ['FilterMode', 'Filter Mode', 0]]),
  ...knobs(ENVELOPE, 0, 1, [['AmpEnvAttack', 'Attack', 0], ['AmpEnvRelease', 'Release', 0]]),
  ...knobs(OUTPUT, 0, 1, [['Volume', 'Volume', 0.5]]),
  ...knobs(ENVELOPE, 0, 1, [
    ['AmpEnvDecay', 'Decay', 0], ['AmpEnvSustain', 'Sustain', 1],
    ['FilterEnvAttack', 'Filter Attack', 0], ['FilterEnvDecay', 'Filter Decay', 0], ['FilterEnvSustain', 'Filter Sustain', 1], ['FilterEnvRelease', 'Filter Release', 0],
  ]),
  ...knobs(SYNTHESIS, 0, 1, [
    ['Osc1Pitch', 'Oscillator 1 Pitch', 0.5], ['Osc2Pitch', 'Oscillator 2 Pitch', 0.5], ['Osc2Detune', 'Oscillator 2 Detune', 0], ['OscPW', 'Pulse Width', 0.5],
    ['OscCrossmod', 'Cross Modulation', 0], ['OscBrightness', 'Brightness', 1], ['Portamento', 'Portamento', 0], ['UnisonDetune', 'Unison Detune', 0.25],
  ]),
  ...knobs(MIXER, 0, 1, [['Osc1Mix', 'Oscillator 1 Level', 1], ['Osc2Mix', 'Oscillator 2 Level', 0], ['RingModMix', 'Ring Modulation Level', 0], ['NoiseMix', 'Noise Level', 0]]),
  ...knobs(LFO, 0, 1, [['LFO1Rate', 'LFO 1 Rate', 0.5], ['LFO1ModAmount1', 'LFO 1 Amount 1', 0], ['LFO1ModAmount2', 'LFO 1 Amount 2', 0], ['LFO2Rate', 'LFO 2 Rate', 0.5], ['VibratoRate', 'Vibrato Rate', 0.3]]),
];

// ── Sound chips: the rows are the chip's own parameter list ──────────────────

const CHIP_SECTIONS: Array<[RegExp, NKSSection]> = [
  [/^(Output|Master)$/, OUTPUT], [/^Filter$/, FILTER], [/Env/, ENVELOPE], [/^(LFO|Vibrato)$/, LFO],
  [/^(Mixer|Levels)$/, MIXER], [/^(Effects|Chorus|Tremolo|Phaser)$/, EFFECTS], [/^FM$/, MODULATION],
];

/** Rows from CHIP_SYNTH_DEFS. Texts have no knob. */
function chipRows(defName: string): Row[] {
  const params = CHIP_SYNTH_DEFS[defName].parameters.filter((p) => p.type !== 'text' && p.type !== 'vowelEditor');
  return params.map((p): Row => ({
    key: p.key,
    name: params.some((o) => o !== p && o.label === p.label) ? `${p.group} ${p.label}` : p.label,
    section: CHIP_SECTIONS.find(([group]) => group.test(p.group))?.[1] ?? SYNTHESIS,
    def: p.default,
    min: p.min ?? p.options?.[0].value ?? 0,
    max: p.max ?? p.options?.at(-1)?.value ?? 1,
    whole: p.type !== 'knob' || p.formatValue === 'int' || (p.step ?? 0) >= 1,
    // Only here: the lanes of the other logarithmic chip knobs are saved on a linear range, a change moves them.
    ...((defName === 'MAMEKS0164' || defName === 'MAMEZSG2' || defName === 'MAMEASC') && p.logarithmic ? { log: true as const } : {}),
    choices: p.type === 'toggle' ? OFF_ON : p.options?.map((o) => o.label),
  }));
}

/** Chips that have a panel but no engine: swp20 and multipcm were never compiled. */
const CHIPS_WITHOUT_ENGINE = ['MAMESWP20', 'MAMEMultiPCM'] as const satisfies readonly SynthType[];
/** CEM3394 and MAMERSA have pages in synthParameterMaps.ts; MAMEAICA is no synth type. */
const NO_CHIP_ROWS = new Set<string>([...CHIPS_WITHOUT_ENGINE, 'CEM3394', 'MAMERSA', 'MAMEAICA']);

const CHIP_ROWS: Array<[type: SynthType, prefix: string, rows: Row[]]> = [
  ...Object.keys(CHIP_SYNTH_DEFS).filter((t) => !NO_CHIP_ROWS.has(t)).map((t): [SynthType, string, Row[]] =>
    [t as SynthType, t.toLowerCase(), chipRows(t)]),
  // The ES5503 under another name; it starts at full level (registry/sdk/misc.ts)
  ['MAMEDOC', 'mamedoc', chipRows('MAMEES5503').map((r) => (r.key === 'volume' ? { ...r, def: 1 } : r))],
];

// ── Synths that borrowed another synth's page ────────────────────────────────

/** Ranges from juce-wasm/tonewheel/TonewheelOrganSynth.cpp; the keys are TONEWHEEL_PARAMETER_ORDER. */
const TONEWHEEL_ROWS: Row[] = [
  ...whole(SYNTHESIS, [['drawbar16', "Drawbar 16'", 8, 0, 8], ['drawbar513', "Drawbar 5 1/3'", 8, 0, 8], ['drawbar8', "Drawbar 8'", 8, 0, 8], ['drawbar4', "Drawbar 4'", 0, 0, 8],
    ['drawbar223', "Drawbar 2 2/3'", 0, 0, 8], ['drawbar2', "Drawbar 2'", 0, 0, 8], ['drawbar135', "Drawbar 1 3/5'", 0, 0, 8], ['drawbar113', "Drawbar 1 1/3'", 0, 0, 8], ['drawbar1', "Drawbar 1'", 0, 0, 8]]),
  choice(SYNTHESIS, 'percussion', 'Percussion', 0, ['Off', '2nd', '3rd']),
  choice(SYNTHESIS, 'percussionFast', 'Percussion Fast', 1, OFF_ON), choice(SYNTHESIS, 'percussionSoft', 'Percussion Soft', 0, OFF_ON),
  choice(MODULATION, 'vibratoType', 'Vibrato Type', 2, ['V1', 'V2', 'V3', 'C1', 'C2', 'C3']),
  ...knobs(MODULATION, 0, 1, [['vibratoDepth', 'Vibrato Depth', 0.5]]),
  ...knobs(EFFECTS, 0, 1, [['click', 'Key Click', 0.3], ['overdrive', 'Overdrive', 0]]),
  ...knobs(OUTPUT, 0, 1, [['volume', 'Volume', 0.8]]),
];

/** Ranges from juce-wasm/melodica/MelodicaSynth.cpp; the keys are MELODICA_PARAMETER_ORDER. */
const MELODICA_ROWS: Row[] = [
  ...knobs(SYNTHESIS, 0, 1, [['breath', 'Breath', 0.7], ['brightness', 'Brightness', 0.5]]),
  ...knobs(ENVELOPE, 0, 1, [['attack', 'Attack', 0.15], ['release', 'Release', 0.2]]),
  ...knobs(MODULATION, 0, 1, [['vibratoRate', 'Vibrato Rate', 4.5, 0, 10], ['vibratoDepth', 'Vibrato Depth', 0.2]]),
  ...knobs(SYNTHESIS, 0, 1, [['portamento', 'Portamento', 0.1]]),
  ...knobs(OUTPUT, 0, 1, [['volume', 'Volume', 0.8]]),
  ...knobs(SYNTHESIS, 0, 1, [['detune', 'Detune', 5, -50, 50], ['noise', 'Noise', 0.15]]),
];

/** The keys and ranges of the amsynth panel (constants/synthLayouts/amsynth.ts). */
const AMSYNTH_WAVES = ['Sine', 'Pulse', 'Saw', 'Noise', 'Random'];
const AMSYNTH_ROWS: Row[] = [
  ...knobs(FILTER, 0, 1, [['filterCutoff', 'Cutoff', 0.8, -0.5, 1.5], ['filterResonance', 'Resonance', 0.3, 0, 0.97], ['filterEnvAmount', 'Filter Envelope Amount', 4, -16, 16]]),
  ...knobs(ENVELOPE, 0, 2.5, [['ampAttack', 'Attack', 0.01], ['ampDecay', 'Decay', 0.5], ['ampSustain', 'Sustain', 0.8, 0, 1], ['ampRelease', 'Release', 0.3]]),
  ...knobs(OUTPUT, 0, 1, [['masterVol', 'Volume', 0.7]]),
  ...knobs(ENVELOPE, 0, 2.5, [['filterAttack', 'Filter Attack', 0.01], ['filterDecay', 'Filter Decay', 0.5], ['filterSustain', 'Filter Sustain', 0.8, 0, 1], ['filterRelease', 'Filter Release', 0.3]]),
  choice(FILTER, 'filterType', 'Filter Type', 0, ['Low Pass', 'High Pass', 'Band Pass', 'Band Stop', 'Bypass']),
  choice(FILTER, 'filterSlope', 'Filter Slope', 1, ['12 dB', '24 dB']),
  ...knobs(FILTER, 0, 1, [['filterKbdTrack', 'Filter Key Track', 0.5], ['filterVelSens', 'Filter Velocity', 0.5]]),
  choice(SYNTHESIS, 'osc1Waveform', 'Oscillator 1 Waveform', 2, AMSYNTH_WAVES), choice(SYNTHESIS, 'osc2Waveform', 'Oscillator 2 Waveform', 2, AMSYNTH_WAVES),
  ...knobs(SYNTHESIS, 0, 1, [['osc1Pulsewidth', 'Oscillator 1 Pulse Width', 0.5], ['osc2Pulsewidth', 'Oscillator 2 Pulse Width', 0.5], ['oscMix', 'Oscillator Mix', 0, -1], ['osc2Detune', 'Oscillator 2 Detune', 0, -1]]),
  ...whole(SYNTHESIS, [['osc2Range', 'Oscillator 2 Octave', 0, -3, 4], ['osc2Pitch', 'Oscillator 2 Semitones', 0, -12, 12]]),
  choice(SYNTHESIS, 'osc2Sync', 'Oscillator 2 Sync', 0, OFF_ON), choice(SYNTHESIS, 'oscMixMode', 'Oscillator Mix Mode', 0, ['Mix', 'Ring']),
  ...knobs(LFO, -1, 1, [['lfoFreq', 'LFO Rate', 3, 0, 7.5], ['freqModAmount', 'LFO To Pitch', 0, 0, 1.26], ['filterModAmount', 'LFO To Filter', 0], ['ampModAmount', 'LFO To Amplifier', 0]]),
  choice(LFO, 'lfoWaveform', 'LFO Waveform', 0, ['Sine', 'Square', 'Triangle', 'Noise', 'Random', 'Saw Up', 'Saw Down']),
  choice(LFO, 'freqModOsc', 'LFO Pitch Target', 0, ['Both', 'Oscillator 1', 'Oscillator 2']),
  ...knobs(EFFECTS, 0, 1, [['distortionCrunch', 'Distortion', 0, 0, 0.9], ['reverbWet', 'Reverb', 0], ['reverbRoomsize', 'Reverb Size', 0.5], ['reverbDamp', 'Reverb Damping', 0.5], ['reverbWidth', 'Reverb Width', 0.5]]),
  ...knobs(ENVELOPE, 0, 1, [['ampVelSens', 'Amplifier Velocity', 0.5]]),
  ...knobs(SYNTHESIS, 0, 1, [['portamentoTime', 'Portamento', 0]]),
  choice(SYNTHESIS, 'portamentoMode', 'Portamento Mode', 0, ['Always', 'Legato']), choice(SYNTHESIS, 'keyboardMode', 'Keyboard Mode', 0, ['Poly', 'Mono', 'Legato']),
];

const stopRows = (division: string, stops: readonly AeolusStop[]): Row[] =>
  stops.map(({ key, name, on }) => choice(SYNTHESIS, key, `${division} ${name}`, on, OFF_ON));
const AEOLUS_ROWS: Row[] = [
  ...knobs(OUTPUT, 0, 1, [['volume', 'Volume', 0.8], ['greatExpression', 'Great Expression', 1], ['swellExpression', 'Swell Expression', 0.7]]),
  choice(MODULATION, 'tremulantOn', 'Tremulant', 0, OFF_ON),
  ...knobs(MODULATION, 0, 1, [['tremulantSpeed', 'Tremulant Speed', 0.5], ['tremulantDepth', 'Tremulant Depth', 0.5]]),
  ...knobs(EFFECTS, 0, 1, [['reverbAmount', 'Reverb', 0.3], ['reverbSize', 'Reverb Size', 0.5]]),
  ...stopRows('Great', AEOLUS_STOPS.great), ...stopRows('Swell', AEOLUS_STOPS.swell), ...stopRows('Pedal', AEOLUS_STOPS.pedal),
  ...knobs(SYNTHESIS, 415, 466, [['tuning', 'Tuning', 440]]),
  // the rest of the engine's 32 parameters (AEOLUS_ENGINE_PARAM); start values as DEFAULT_AEOLUS
  ...knobs(OUTPUT, 0, 1, [['pedalExpression', 'Pedal Expression', 1], ['azimuth', 'Position', 0.5], ['stereoWidth', 'Stereo Width', 0.8], ['directLevel', 'Direct Sound', 0.56], ['reflectLevel', 'Reflections', 0.25]]),
  ...knobs(EFFECTS, 0, 1, [['reverbDelay', 'Reverb Delay', 0.04 / 0.14], ['reverbBassTime', 'Reverb Bass Time', 4 / 14], ['reverbTrebleTime', 'Reverb Treble Time', 1.5 / 4.5]]),
  choice(SYNTHESIS, 'temperament', 'Temperament', 5, AEOLUS_TEMPERAMENTS),
];

const V2_SPEECH_ROWS: Row[] = [
  ...whole(SYNTHESIS, [['speed', 'Speed', 64, 0, 127], ['pitch', 'Pitch', 64, 0, 127], ['formantShift', 'Formant Shift', 64, 0, 127]]),
  choice(SYNTHESIS, 'singMode', 'Sing Mode', 1, OFF_ON), choice(SYNTHESIS, 'vowelLoopSingle', 'Loop Single Vowel', 1, OFF_ON),
  // The V2 voice only (ronan.cpp, controller 4: 0 to 62 chooses the text)
  ...whole(SYNTHESIS, [['textNumber', 'Text Line', 0, 0, 62]]),
];
/** The V2 voice's speed knob: controller 4 reads 64 (fast) to 127 (slow) as speed, so the whole travel is used. */
const V2_RONAN_SPEED: Row = { key: 'speed', name: 'Speed', section: SYNTHESIS, def: 64, min: 64, max: 127, whole: true };
/** The controller page of the V2 voice: its own speed range, and neither Pitch nor Loop Single Vowel (the SAM voice's). */
export const V2_SPEECH_VOICE_PAGE: NKSParameter[] = page('v2Speech', [
  { ...V2_RONAN_SPEED, key: 'ronanSpeed' },
  ...V2_SPEECH_ROWS.filter((r) => r.key === 'formantShift' || r.key === 'singMode' || r.key === 'textNumber'),
]);

/** A Buzz machine's page straight from its parameter table: filter first, then envelopes, oscillators and LFOs. */
const BUZZ_SECTIONS: NKSSection[] = [FILTER, ENVELOPE, SYNTHESIS, LFO];
const buzzSection = (name: string): NKSSection =>
  /^LFO/.test(name) ? LFO
    : /Attack|Decay|Sustain|Release|Envelope/.test(name) ? ENVELOPE
      : /Cutoff|Resonance|^Filter/.test(name) ? FILTER : SYNTHESIS;
const buzzRows = (type: BuzzmachineType): Row[] => BUZZMACHINE_INFO[type].parameters
  .map((p): Row => ({
    key: p.index, name: p.name, section: buzzSection(p.name), def: p.defaultValue, min: p.minValue, max: p.maxValue, whole: true,
    ...(p.minValue === 0 && p.maxValue === 1 ? { choices: OFF_ON } : {}),
  }))
  .sort((a, b) => BUZZ_SECTIONS.indexOf(a.section) - BUZZ_SECTIONS.indexOf(b.section));
const BUZZ_ROWS: ReadonlyArray<[type: SynthType, prefix: string, rows: Row[]]> = [
  ['BuzzKick', 'buzzkick', buzzRows(BuzzmachineType.FSM_KICK)],
  ['BuzzKickXP', 'buzzkickxp', buzzRows(BuzzmachineType.FSM_KICKXP)],
  ['BuzzTrilok', 'buzztrilok', buzzRows(BuzzmachineType.JESKOLA_TRILOK)],
  ['BuzzNoise', 'buzznoise', buzzRows(BuzzmachineType.JESKOLA_NOISE)],
  ['BuzzM3', 'buzzm3', buzzRows(BuzzmachineType.MAKK_M3)],
  ['BuzzM4', 'buzzm4', buzzRows(BuzzmachineType.MAKK_M4)],
  ['BuzzDynamite6', 'buzzdynamite6', buzzRows(BuzzmachineType.MADBRAIN_DYNAMITE6)],
  ['BuzzFreqBomb', 'buzzfreqbomb', buzzRows(BuzzmachineType.ELENZIL_FREQUENCYBOMB)],
  ['BuzzDTMF', 'buzzdtmf', buzzRows(BuzzmachineType.CYANPHASE_DTMF)],
];

/** MadBrain 4FM2F: the key is the machine's parameter index (BUZZMACHINE_INFO); oscillator 4 comes first in the machine. */
const fm2fOscillator = (n: number): Row[] => {
  const at = 1 + (4 - n) * 8;
  const o = `Oscillator ${n}`;
  return [
    ...whole(SYNTHESIS, [[at, `${o} Waveform`, 1, 1, 16], [at + 1, `${o} Frequency Ratio`, 1, 0, 32], [at + 2, `${o} Fine Tune`, 0, 0, 254], [at + 3, `${o} Volume`, n === 1 ? 56 : 32, 0, 64]]),
    ...whole(ENVELOPE, [[at + 4, `${o} Attack`, 32, 0, 32], [at + 5, `${o} Decay`, 8, 0, 32], [at + 6, `${o} Sustain`, 31, 0, 63], [at + 7, `${o} Release`, 16, 0, 32]]),
  ];
};
const BUZZ_4FM2F_ROWS: Row[] = [
  ...whole(FILTER, [[33, 'Cutoff', 108, 0, 128], [34, 'Resonance', 0, 0, 128], [35, 'Filter Key Follow', 0, 0, 128], [36, 'Filter Envelope Depth', 0, 0, 128]]),
  ...whole(ENVELOPE, [[37, 'Filter Attack', 32, 0, 32], [38, 'Filter Decay', 8, 0, 32], [39, 'Filter Sustain', 31, 0, 63], [40, 'Filter Release', 16, 0, 32]]),
  ...[1, 2, 3, 4].flatMap(fm2fOscillator),
  ...whole(SYNTHESIS, [[0, 'Routing', 1, 1, 15]]),
];

/** What BuzzmachineGenerator.applyTB303Config reads; the key is the path inside the tb303 config. */
const BUZZ_3O3_ROWS: Row[] = [
  ...knobs(FILTER, 0, 1, [['filter.cutoff', 'Cutoff', 0.5], ['filter.resonance', 'Resonance', 0.5], ['filterEnvelope.envMod', 'Envelope Modulation', 0.5]]),
  ...knobs(ENVELOPE, 0, 1, [['filterEnvelope.decay', 'Decay', 0.5], ['accent.amount', 'Accent', 0.5]]),
  choice(SYNTHESIS, 'oscillator.waveformBlend', 'Waveform', 0, ['Saw', 'Square']),
  ...knobs(EFFECTS, 0, 1, [['overdrive.amount', 'Overdrive', 0]]),
  ...knobs(OUTPUT, 0, 1, [['volume', 'Volume', 1]]),
  ...knobs(SYNTHESIS, 0, 1, [['tuning', 'Tuning', 0.5], ['slide.time', 'Slide Time', 0.162]]),
  ...knobs(ENVELOPE, 0, 1, [['devilFish.accentDecay', 'Accent Decay', 0.057], ['devilFish.vegDecay', 'Volume Envelope Decay', 0.5], ['devilFish.vegSustain', 'Volume Envelope Sustain', 0], ['devilFish.softAttack', 'Soft Attack', 0.25]]),
  ...knobs(FILTER, 0, 1, [['devilFish.filterTracking', 'Filter Tracking', 0]]),
];

/** The InStereo! instrument fields, with the ranges of the panel both versions share (InStereo2Controls.tsx). */
const inStereoRows = (vibratoLevel: number): Row[] => [
  ...whole(OUTPUT, [['volume', 'Volume', 64, 0, 64]]),
  ...whole(SYNTHESIS, [['waveformLength', 'Waveform Length', 256, 2, 256], ['portamentoSpeed', 'Portamento Speed', 0, 0, 255]]),
  ...whole(MODULATION, [['vibratoDelay', 'Vibrato Delay', 0, 0, 255], ['vibratoSpeed', 'Vibrato Speed', 0, 0, 255], ['vibratoLevel', 'Vibrato Level', vibratoLevel, 0, 255]]),
  ...whole(ENVELOPE, [['adsrLength', 'Envelope Length', 0, 0, 127], ['adsrRepeat', 'Envelope Repeat', 0, 0, 127], ['sustainPoint', 'Sustain Point', 0, 0, 127], ['sustainSpeed', 'Sustain Speed', 0, 0, 255]]),
  ...whole(LFO, [['amfLength', 'Pitch Table Length', 0, 0, 127], ['amfRepeat', 'Pitch Table Repeat', 0, 0, 127]]),
  choice(SYNTHESIS, 'egMode', 'Waveform Generator Mode', 0, ['Disabled', 'Calculated', 'Free']),
  ...whole(SYNTHESIS, [['egStartLen', 'Waveform Generator Start', 0, 0, 255], ['egStopRep', 'Waveform Generator Stop', 0, 0, 255], ['egSpeedUp', 'Waveform Generator Speed Up', 0, 0, 255], ['egSpeedDown', 'Waveform Generator Speed Down', 0, 0, 255]]),
];

const INSTEREO1_ROWS = inStereoRows(128);
const INSTEREO2_ROWS = inStereoRows(0);

const tunefishKnobs = (section: NKSSection, rows: Array<[keyof TunefishInstrumentConfig, string]>): Row[] =>
  knobs(section, 0, 1, rows.map(([key, name]) => [key, name, DEFAULT_TUNEFISH[key]]));
/**
 * Keys of TunefishInstrumentConfig. The envelopes of the engine are not in that config, so they have no knob here.
 * A filter, the chorus and the vowel are heard only with their own On, Level or Amount above 0. The synth reads the
 * five vowels as 0, 0.25 ... 1.
 */
const TUNEFISH_ROWS: Row[] = [
  ...tunefishKnobs(OUTPUT, [['globalGain', 'Volume']]),
  ...tunefishKnobs(SYNTHESIS, [
    ['genBandwidth', 'Bandwidth'], ['genNumHarmonics', 'Harmonics'], ['genDamp', 'Damp'], ['genVolume', 'Generator Volume'],
    ['genDetune', 'Detune'], ['genFreq', 'Frequency'], ['noiseAmount', 'Noise'],
  ]),
  ...tunefishKnobs(FILTER, [['lpFilterCutoff', 'Low Pass Cutoff'], ['lpFilterResonance', 'Low Pass Resonance'], ['hpFilterCutoff', 'High Pass Cutoff']]),
  ...tunefishKnobs(EFFECTS, [['distortAmount', 'Distortion']]),
  choice(FILTER, 'lpFilterOn', 'Low Pass Filter', 0, OFF_ON), choice(FILTER, 'hpFilterOn', 'High Pass Filter', 0, OFF_ON),
  ...tunefishKnobs(FILTER, [['hpFilterResonance', 'High Pass Resonance']]),
  ...tunefishKnobs(EFFECTS, [
    ['formantWet', 'Formant Amount'], ['delayLeft', 'Delay Left'], ['delayRight', 'Delay Right'], ['delayDecay', 'Delay Decay'],
    ['reverbRoomsize', 'Reverb Size'], ['reverbWet', 'Reverb'], ['chorusRate', 'Chorus Rate'], ['chorusDepth', 'Chorus Depth'], ['chorusGain', 'Chorus Level'],
  ]),
  choice(EFFECTS, 'formantMode', 'Formant Vowel', 0, ['A', 'E', 'I', 'O', 'U'], 4),
];

// ── Routes made from the rows ────────────────────────────────────────────────

export interface StandaloneRoute {
  /** Where the value is kept in the instrument config; the store's live path carries it to the synth. */
  path: string;
  transform: (normalized: number) => number;
}

/** Page value (0-1) to the engine's own units. */
function toEngine({ min, max, whole: round, log, divide = 1 }: Row): (n: number) => number {
  return (n) => {
    const v = log ? min * (max / min) ** n : min + n * (max - min);
    return (round ? Math.round(v) : v) / divide;
  };
}
const configRoutes = (prefix: string, rows: Row[], path = prefix): Array<[string, StandaloneRoute]> =>
  rows.map((r) => [`${prefix}.${r.key}`, { path: `${path}.${r.key}`, transform: toEngine(r) }]);

const REBIRTH808_ROWS = drumRows(REBIRTH_808_LAYOUT);
const REBIRTH909_ROWS = drumRows(REBIRTH_909_LAYOUT);

export const STANDALONE_ROUTES: ReadonlyArray<[id: string, route: StandaloneRoute]> = [
  ...configRoutes('rebirth303', REBIRTH303_ROWS),
  ...configRoutes('rebirth808', REBIRTH808_ROWS),
  ...configRoutes('rebirth909', REBIRTH909_ROWS),
  ...configRoutes('narrator', NARRATOR_ROWS),
  ...configRoutes('vl1', VL1_ROWS),
  ...configRoutes('fluidsynth', FLUIDSYNTH_ROWS),
  ...configRoutes('upRoughSoftsynth', SOFTSYNTH_ROWS, 'upRoughSoftsynth.params'),
  ...configRoutes('oscBass', OSC_BASS_ROWS),
  ...configRoutes('crushBass', CRUSH_BASS_ROWS),
  ...configRoutes('sonarPing', SONAR_PING_ROWS),
  ...configRoutes('radioRiser', RADIO_RISER_ROWS),
  ...configRoutes('subSwell', SUB_SWELL_ROWS),
  ...configRoutes('helm', HELM_ROWS, 'parameters'),
  ...configRoutes('sorcer', SORCER_ROWS, 'parameters'),
  ...configRoutes('obxf', OBXF_ROWS, 'parameters'),
  ...configRoutes('tonewheel', TONEWHEEL_ROWS, 'parameters'),
  ...configRoutes('melodica', MELODICA_ROWS, 'parameters'),
  ...configRoutes('amsynth', AMSYNTH_ROWS),
  ...configRoutes('aeolus', AEOLUS_ROWS),
  ...configRoutes('v2Speech', V2_SPEECH_ROWS),
  ['v2Speech.ronanSpeed', { path: 'v2Speech.speed', transform: toEngine(V2_RONAN_SPEED) }],
  ...configRoutes('buzz4fm2f', BUZZ_4FM2F_ROWS, 'buzzmachine.parameters'),
  ...BUZZ_ROWS.flatMap(([, prefix, rows]) => configRoutes(prefix, rows, 'buzzmachine.parameters')),
  ...configRoutes('buzz3o3', BUZZ_3O3_ROWS, 'tb303'),
  ...configRoutes('inStereo1', INSTEREO1_ROWS),
  ...configRoutes('inStereo2', INSTEREO2_ROWS),
  ...configRoutes('tunefish', TUNEFISH_ROWS),
  ...CHIP_ROWS.flatMap(([, prefix, rows]) => configRoutes(prefix, rows, 'parameters')),
];

// ── Pages ────────────────────────────────────────────────────────────────────

/** For a synth whose only control that is the same for every instrument is its output level. */
const VOLUME_NKS_PARAMETERS: NKSParameter[] = page('mixer', knobs(OUTPUT, 0, 1, [['volume', 'Volume', 0.7]]));

/**
 * Song replayers (the song data sets the sound, the instrument is a label or a keyboard voice of it) and hosts whose
 * parameters belong to the loaded plugin, patch or SynthDef.
 */
export const VOLUME_ONLY_TYPES = [
  // Hosts: the parameters differ per plugin, patch, SynthDef or project.
  'WAM', 'WAMFaustFlute', 'WAMOBXd', 'WAMSynth101', 'WAMTinySynth', 'SuperCollider', 'SunVoxSynth', 'SunVoxModular', 'ModularSynth',
  // The generic Buzz type: the parameters differ per machine.
  'Buzzmachine',
  // Keyboard voices of a song format: the imported instrument data is the sound.
  'SunTronicSynth', 'HippelStSynth', 'MedleySynth', 'LMESynth', 'SynTrackerSynth', 'GlueMonSynth', 'MajorTomSynth', 'AProSysSynth', 'JxsSynth',
  // Whole-song replayers.
  'V2MSynth', 'UADEEditableSynth', 'MaxTraxSynth', 'AyletSynth', 'PiyoPiyoSynth', 'PsgplaySynth', 'GmeSynth', 'S98Synth', 'TFMSynth',
  'StoneTrackerSynth', 'NuadeSynth', 'EaglePlayerSynth', 'MusicMakerSynth', 'QsfSynth', 'GsfSynth', 'FmplayerSynth', 'SawteethSynth', 'EupminiSynth', 'RobHubbardSTSynth',
  'FutureComposerWasmSynth', 'QuadraComposerWasmSynth', 'ArtOfNoiseSynth', 'MusicAssemblerSynth', 'BenDaglishSynth',
  'SoundControlWasmSynth', 'ActionamicsWasmSynth', 'JxsWasmSynth', 'BeRoTrackerWasmSynth', 'AxsWasmSynth', 'BuzWasmSynth',
  'KdmWasmSynth', 'PieceWasmSynth', 'T0astWasmSynth', 'Voices8WasmSynth', 'MonotoneWasmSynth', 'ActivisionProWasmSynth',
  'FaceTheMusicWasmSynth', 'SonixSynth', 'IxalanceSynth', 'CpsycleSynth', 'ProTrekkrSynth', 'PumaTrackerSynth', 'HippelSynth',
  'Cinter4Synth', 'DavidWhittakerWasmSynth', 'DeltaMusic1WasmSynth', 'DeltaMusic2WasmSynth', 'DigMugWasmSynth', 'DssWasmSynth',
  'FredReplayerWasmSynth2', 'GmcWasmSynth', 'InStereo1WasmSynth', 'InStereo2WasmSynth', 'MdxminiSynth', 'OktalyzerWasmSynth',
  'PmdminiSynth', 'RonKlarenWasmSynth', 'SidMon2Synth', 'SonicArrangerWasmSynth', 'SoundFactory2WasmSynth', 'SoundFxWasmSynth',
  'SoundMonWasmSynth', 'SynthesisWasmSynth', 'TFMXModuleSynth', 'VoodooWasmSynth',
] as const satisfies readonly SynthType[];

/** Types with no page, and why. */
export const NO_KNOB_PAGE: Partial<Record<SynthType, string>> = {
  SF2Synth: 'has no synth per instrument: the SID engine plays the song',
  RonKlarenSynth: 'has no engine of its own: the format plays on RonKlarenWasmSynth',
  Kontakt: 'an external plugin host: its controls belong to the loaded instrument',
  AUPlugin: 'an external plugin host: its controls belong to the loaded plugin',
  ...Object.fromEntries(CHIPS_WITHOUT_ENGINE.map((t) => [t, 'the engine has no build of this chip'])),
};

const VFX_PAGE = page('mamevfx', VFX_ROWS);

const HYBRID_SECTIONS: Record<HybridGroup, NKSSection> = {
  voice: OUTPUT, sample: SYNTHESIS, oscillator1: SYNTHESIS, oscillator2: SYNTHESIS, unison: SYNTHESIS, phaseModulation: SYNTHESIS, wavetable: SYNTHESIS,
  pitch: SYNTHESIS, acid: FILTER, filter: FILTER, vowel: FILTER, amplitude: ENVELOPE, filterEnvelope: ENVELOPE, lfo: LFO, drive: EFFECTS, sends: EFFECTS,
};
const groupWords = (group: HybridGroup): string => group.replace(/[A-Z0-9]/g, ' $&').replace(/^./, (c) => c.toUpperCase());

/** The knobs of one kind of Amiga Hybrid patch: its parameters with a lane. A switch is a bit of a byte, has no lane and is left out. */
const hybridPage = (kind: HybridKind): NKSParameter[] => {
  const defs = HYBRID_PARAMS[kind].filter((def) => def.bit === undefined);
  return page('amigaHybrid', defs.map(({ key, label, group, def, min, max, options }) => ({
    // The panel shows Attack under two titles; a controller has no titles.
    key, name: defs.some((d) => d.key !== key && d.label === label) ? `${label} (${groupWords(group)})` : label,
    section: HYBRID_SECTIONS[group], def, min, max, whole: true, choices: options,
  })));
};

/** The page name of each kind of Amiga Hybrid patch, for knobPageOf; a frozen patch has the subtractive knobs. */
export const HYBRID_PAGE_NAMES: Readonly<Record<HybridKind, string>> = {
  0: 'Amiga Hybrid Sample', 1: 'Amiga Hybrid Subtractive', 2: 'Amiga Hybrid Acid', 3: 'Amiga Hybrid Subtractive',
};
export const HYBRID_PAGES: Readonly<Record<string, NKSParameter[]>> = {
  [HYBRID_PAGE_NAMES[0]]: hybridPage(0), [HYBRID_PAGE_NAMES[1]]: hybridPage(1), [HYBRID_PAGE_NAMES[2]]: hybridPage(2),
};

export const STANDALONE_PAGES: Partial<Record<SynthType, NKSParameter[]>> = {
  AmigaHybridSynth: HYBRID_PAGES[HYBRID_PAGE_NAMES[1]], // an instrument has the page of its kind: knobPageOf
  ...Object.fromEntries(VOLUME_ONLY_TYPES.map((t) => [t, VOLUME_NKS_PARAMETERS])),
  MiniTone303: page('miniTone303', MINITONE303_ROWS),
  Atek303: page('atek303', ATEK303_ROWS),
  DfdAcid: page('dfdAcid', DFD_ACID_ROWS),
  UpRoughTing: page('upRoughTing', [...UP_ROUGH_TING_ROWS, ...UP_ROUGH_TING_VOICE_ROWS]),
  Fm1Dub: page('fm1dub', FM1DUB_ROWS),
  Fm1Amb: page('fm1amb', FM1AMB_ROWS),
  KWasub: page('kwasub', KWASUB_ROWS),
  Dubplate: page('dubplate', DUBPLATE_ROWS),
  LoafBreaker: page('loafbreaker', LOAFBREAKER_ROWS),
  VibeHost: page('vibeHost', VIBE_ROWS),
  ReRebirth303: page('rebirth303', REBIRTH303_ROWS),
  ReRebirth808: page('rebirth808', REBIRTH808_ROWS),
  ReRebirth909: page('rebirth909', REBIRTH909_ROWS),
  Narrator: page('narrator', NARRATOR_ROWS),
  VL1: page('vl1', VL1_ROWS),
  FluidSynth: page('fluidsynth', FLUIDSYNTH_ROWS),
  UpRoughSoftsynth: page('upRoughSoftsynth', SOFTSYNTH_ROWS),
  VFX: VFX_PAGE,
  MAMEVFX: VFX_PAGE,
  OscBass: page('oscBass', OSC_BASS_ROWS),
  CrushBass: page('crushBass', CRUSH_BASS_ROWS),
  SonarPing: page('sonarPing', SONAR_PING_ROWS),
  RadioRiser: page('radioRiser', RADIO_RISER_ROWS),
  SubSwell: page('subSwell', SUB_SWELL_ROWS),
  Helm: page('helm', HELM_ROWS),
  Sorcer: page('sorcer', SORCER_ROWS),
  OBXf: page('obxf', OBXF_ROWS),
  TonewheelOrgan: page('tonewheel', TONEWHEEL_ROWS),
  Melodica: page('melodica', MELODICA_ROWS),
  Amsynth: page('amsynth', AMSYNTH_ROWS),
  Aeolus: page('aeolus', AEOLUS_ROWS),
  V2Speech: page('v2Speech', V2_SPEECH_ROWS),
  Buzz4FM2F: page('buzz4fm2f', BUZZ_4FM2F_ROWS),
  ...Object.fromEntries(BUZZ_ROWS.map(([type, prefix, rows]) => [type, page(prefix, rows)])),
  Buzz3o3: page('buzz3o3', BUZZ_3O3_ROWS),
  Buzz3o3DF: page('buzz3o3', BUZZ_3O3_ROWS),
  InStereo1Synth: page('inStereo1', INSTEREO1_ROWS),
  InStereo2Synth: page('inStereo2', INSTEREO2_ROWS),
  TunefishSynth: page('tunefish', TUNEFISH_ROWS),
  ...Object.fromEntries(CHIP_ROWS.map(([type, prefix, rows]) => [type, page(prefix, rows)])),
};
