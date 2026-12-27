/**
 * upRoughTingVoice.ts - what an Up Rough Ting instrument stores of its voice section: the chain of effects behind the
 * microphone, where handle, shake and LFO go, and the four sample slots. Nothing here makes sound; the sound is
 * up-rough-ting/core/ur_voice.c. Numbers are the core's: the numbers of a pack file times 10000.
 * Section G of thoughts/shared/research/up-rough-ting-parameter-audit-2026-12-26.md.
 */
import type { TingPreset, TingPresetTarget } from './upRoughTingPacks';
import type { UpRoughTingConfig, UpRoughTingParam, UpRoughTingSound } from './upRoughTingParams';

const U = 10000;
export const TING_VOICE_ONE = U;
/** UR_VOICE_ROWS, UR_VALUES and UR_SLOTS of the core. */
export const TING_VOICE_ROWS = 16, TING_VOICE_VALUES = 8, TING_VOICE_SLOTS = 4;

export interface TingVoiceEffectParam { key: string; label: string; low: number; high: number; start: number }
export interface TingVoiceEffect { name: string; label: string; params: readonly TingVoiceEffectParam[] }

const WORDS: Record<string, string> = { lowpass: 'Low Pass', highpass: 'High Pass', Q: 'Resonance' };
const labelOf = (key: string): string => key.split('-').map((w) => WORDS[w] ?? w[0].toUpperCase() + w.slice(1)).join(' ');
const effect = (name: string, label: string, ...params: [key: string, low: number, high: number, start: number][]): TingVoiceEffect =>
  ({ name, label, params: params.map(([key, low, high, start]) => ({ key, label: labelOf(key), low, high, start })) });

/** ur_voice_effects[] of ur_voice.c: the index is the core's number of the effect; upRoughTingVoiceTable.test.ts compares the two. */
export const TING_VOICE_EFFECTS: readonly TingVoiceEffect[] = [
  effect('', 'None'),
  effect('HIGHPASS', 'High Pass', ['cutoff', 0, U, 0], ['Q', 0, U, 0]),
  effect('LOWPASS', 'Low Pass', ['cutoff', 0, U, U], ['Q', 0, U, 0]),
  effect('DIST', 'Distortion', ['amount', 0, 40 * U, 8 * U], ['lowpass-cutoff', 0, U, U], ['highpass-cutoff', 0, U, 0], ['mix', 0, U, U]),
  effect('SSB', 'Frequency Shift', ['frequency', -20000 * U, 20000 * U, 5 * U]),
  effect('RING', 'Ring Modulator', ['frequency', 0, 20000 * U, 100 * U], ['mix', 0, U, U]),
  effect('REVERB', 'Reverb', ['dry-level', 0, U, U], ['wet-level', 0, U, U / 2], ['time', 0, U, U / 2], ['spring-mix', 0, U, U], ['highpass-cutoff', 0, U, 0]),
  effect('HARMONY', 'Harmony', ['dry-level', 0, U, 0], ['pitch', U / 2, 2 * U, U]),
  effect('DELAY', 'Delay', ['time', 0, 11 * U / 10, U / 4], ['lowpass-cutoff', 0, U, U], ['highpass-cutoff', 0, U, 0], ['wet-level', 0, U, U],
    ['dry-level', 0, U, U], ['echo', 0, U, 0], ['cross-feed', 0, U, 0], ['balance', 0, U, U / 2]),
  effect('BALANCE', 'Balance', ['balance', 0, U, U / 2]),
  effect('SAMPLE', 'Sample', ['speed', 0, 4 * U, U], ['pitch', -24 * U, 24 * U, 0], ['level', 0, U, U / 2], ['balance', 0, U, U / 2]),
  effect('EQUALIZER', 'Equalizer', ['cutoff', 0, U, 0], ['Q', 0, U, 0], ['gain', -U, U, 0]),
];
const SAMPLE_EFFECT = TING_VOICE_EFFECTS.findIndex((e) => e.name === 'SAMPLE');
/** What a new row holds where the start values of the core change nothing. They go in the row: a saved row without them keeps the core's. */
const ROW_STARTS: Readonly<Record<string, Readonly<Record<string, number>>>> = {
  HIGHPASS: { cutoff: 3 * U / 10 },
  LOWPASS: { cutoff: 4 * U / 10 },
  HARMONY: { pitch: 3 * U / 2 },
  EQUALIZER: { cutoff: 4 * U / 10, gain: U / 2 },
};
/** What handle or shake move when they aim at the LFO, in the core's order. */
export const TING_VOICE_LFO_PARAMS: readonly string[] = ['depth', 'speed', 'phase'];
const SHAPES = ['Sine', 'Square', 'Sawtooth', 'Random'] as const;
const PLAY_MODES = ['Oneshot', 'Hold', 'Start and Stop'] as const; // UR_MODE_ONESHOT, _HOLD, _STARTSTOP

const row = (key: string, label: string, min: number, max: number, def: number, unit: string, options?: readonly string[]): UpRoughTingParam =>
  ({ key, label, min, max, def, unit, ...(options && { options }) });

/** The controls that are one number each, `config.voice.values[key]`. The slot controls end in the number of their slot. */
export const TING_VOICE_PARAMS: readonly UpRoughTingParam[] = [
  row('preset', 'Voice Preset', 0, 4, 0, 'choice', ['Off', '1', '2', '3', '4']),
  row('slot', 'Voice Sample', 1, TING_VOICE_SLOTS, 1, 'slot'),
  row('level', 'Voice Level', 0, 255, 255, 'fader byte, squared'),
  row('inputGain', 'Input Gain', 0, 255, 128, 'byte, squared; 128 = as it comes'),
  row('inputSend', 'Input Send', 0, 255, 0, 'byte'),
  row('handle', 'Handle', 0, U, 0, 'position times 10000'),
  row('shake', 'Shake', 0, U, 0, 'position times 10000'),
  row('lfoShape', 'Shape', 0, 3, 0, 'choice', SHAPES),
  row('lfoSpeed', 'Speed', 0, 200 * U, U, 'hertz times 10000'),
  row('lfoPhase', 'Phase', 0, U, 0, 'cycles times 10000'),
  ...Array.from({ length: TING_VOICE_SLOTS }, (_, i) => [
    row(`sound${i + 1}`, `Sound of Slot ${i + 1}`, 0, 999, 0, 'number of a sound of the kit, 0 = empty'),
    row(`playMode${i + 1}`, `Play Mode of Slot ${i + 1}`, 0, 2, 0, 'choice', PLAY_MODES),
    row(`loop${i + 1}`, `Loop of Slot ${i + 1}`, 0, 1, 0, 'choice', ['Off', 'On']),
    row(`duck${i + 1}`, `Duck of Slot ${i + 1}`, 0, U, 0, 'how much of the voice goes away while the sample plays, times 10000'),
  ]).flat(),
];
/** Stored and shown, not in the sound: the main effects it would send to are not built (step one, item 4). */
export const TING_VOICE_SILENT: ReadonlySet<string> = new Set(['inputSend']);
/** The slot controls without their number: the front and MIDI turn those of the chosen slot. */
export const TING_VOICE_SLOT_KEYS: readonly string[] = ['sound', 'playMode', 'loop', 'duck'];

export interface TingVoiceRow {
  /** Index in TING_VOICE_EFFECTS. */
  effect: number;
  /** 1 or 2; not there = in series. */
  bus?: number;
  /** By the number of the parameter; one that is not there has the start value of the effect. */
  values?: Record<number, number>;
}
/** value + depth x position. `lfo`: `param` is one of TING_VOICE_LFO_PARAMS and `row` does not count. */
export interface TingVoiceTarget { row: number; param: number; depth: number; lfo?: boolean }
export type TingVoiceMover = 'handle' | 'shake' | 'lfo';
export const TING_VOICE_MOVERS: readonly TingVoiceMover[] = ['handle', 'shake', 'lfo']; // UR_VOICE_HANDLE, _SHAKE, _LFO

export interface UpRoughTingVoice {
  values?: Record<string, number>;
  rows?: TingVoiceRow[];
  handle?: TingVoiceTarget;
  shake?: TingVoiceTarget;
  lfo?: TingVoiceTarget;
  /** Row of the SAMPLE the play button starts; not there = the first one. */
  trigger?: number;
  /** Name of the preset the chain came from. */
  name?: string;
}

const clamp = (v: number, low: number, high: number): number => Math.min(high, Math.max(low, Math.round(v)));
const voiceOf = (config: UpRoughTingConfig): UpRoughTingVoice => config.voice ?? {};
const rowsOf = (config: UpRoughTingConfig): TingVoiceRow[] => voiceOf(config).rows ?? [];
const withVoice = (config: UpRoughTingConfig, change: Partial<UpRoughTingVoice>): UpRoughTingConfig => ({ ...config, voice: { ...config.voice, ...change } });

export const tingVoiceParam = (key: string): UpRoughTingParam | undefined => TING_VOICE_PARAMS.find((p) => p.key === key);
export const tingVoiceValue = (config: UpRoughTingConfig, key: string): number => voiceOf(config).values?.[key] ?? tingVoiceParam(key)?.def ?? 0;

export function withTingVoiceValue(config: UpRoughTingConfig, key: string, value: number): UpRoughTingConfig {
  const p = tingVoiceParam(key);
  if (!p || !Number.isFinite(value)) return config;
  const next = withVoice(config, { values: { ...voiceOf(config).values, [key]: clamp(value, p.min, p.max) } });
  // a slot is heard through a SAMPLE row: the first sound in a slot brings one
  return /^sound\d/.test(key) && value >= 1 && !tingVoiceValue(config, key) && !rowsOf(next).some((r) => r.effect === SAMPLE_EFFECT)
    ? withTingVoiceEffect(next, rowsOf(next).length, SAMPLE_EFFECT) : next;
}

export const tingVoiceRows = rowsOf;
export const tingVoiceRowParam = (config: UpRoughTingConfig, at: number, param: number): TingVoiceEffectParam | undefined =>
  TING_VOICE_EFFECTS[rowsOf(config)[at]?.effect]?.params[param];
export const tingVoiceRowValue = (config: UpRoughTingConfig, at: number, param: number): number =>
  rowsOf(config)[at]?.values?.[param] ?? tingVoiceRowParam(config, at, param)?.start ?? 0;

export function withTingVoiceRowValue(config: UpRoughTingConfig, at: number, param: number, value: number): UpRoughTingConfig {
  const p = tingVoiceRowParam(config, at, param);
  if (!p || !Number.isFinite(value)) return config;
  return withVoice(config, { rows: rowsOf(config).map((r, i) => (i === at ? { ...r, values: { ...r.values, [param]: clamp(value, p.low, p.high) } } : r)) });
}

/** The targets after the rows moved: `to(row)` is the new place of a row, or undefined when it is gone. */
function moved(config: UpRoughTingConfig, rows: TingVoiceRow[], to: (row: number) => number | undefined): UpRoughTingConfig {
  const voice = voiceOf(config), next: UpRoughTingVoice = { ...voice, rows };
  for (const mover of TING_VOICE_MOVERS) {
    const target = voice[mover];
    if (!target || target.lfo) continue;
    const place = to(target.row);
    if (place === undefined) delete next[mover]; else next[mover] = { ...target, row: place };
  }
  const trigger = voice.trigger === undefined ? undefined : to(voice.trigger);
  if (trigger === undefined) delete next.trigger; else next.trigger = trigger;
  return { ...config, voice: next };
}

/** Puts an effect in a row, with values that are heard; `at` behind the last row adds one. What aimed at the old effect lets go. */
export function withTingVoiceEffect(config: UpRoughTingConfig, at: number, effectNumber: number): UpRoughTingConfig {
  const rows = rowsOf(config);
  if (!(at >= 0 && at <= rows.length && at < TING_VOICE_ROWS) || !TING_VOICE_EFFECTS[effectNumber]) return config;
  if (rows[at]?.effect === effectNumber) return config;
  const next = [...rows];
  const { name, params } = TING_VOICE_EFFECTS[effectNumber];
  const values = Object.fromEntries(Object.entries(ROW_STARTS[name] ?? {}).map(([key, value]) => [params.findIndex((p) => p.key === key), value]));
  next[at] = { effect: effectNumber, ...(rows[at]?.bus && { bus: rows[at].bus }), ...(ROW_STARTS[name] && { values }) };
  return moved(config, next, (r) => (r === at ? undefined : r));
}

export function withoutTingVoiceRow(config: UpRoughTingConfig, at: number): UpRoughTingConfig {
  const rows = rowsOf(config);
  if (!(at >= 0 && at < rows.length)) return config;
  return moved(config, rows.filter((_, i) => i !== at), (r) => (r === at ? undefined : r > at ? r - 1 : r));
}

/** Moves a row to another place in the order; handle, shake and LFO follow their row. */
export function withTingVoiceRowMoved(config: UpRoughTingConfig, from: number, to: number): UpRoughTingConfig {
  const rows = rowsOf(config);
  if (!(from >= 0 && from < rows.length && to >= 0 && to < rows.length) || from === to) return config;
  const order = rows.map((_, i) => i);
  order.splice(to, 0, ...order.splice(from, 1));
  return moved(config, order.map((i) => rows[i]), (r) => order.indexOf(r));
}

export function withTingVoiceBus(config: UpRoughTingConfig, at: number, bus: number): UpRoughTingConfig {
  if (!rowsOf(config)[at]) return config;
  return withVoice(config, { rows: rowsOf(config).map((r, i) => (i === at ? { effect: r.effect, ...(r.values && { values: r.values }), ...((bus === 1 || bus === 2) && { bus }) } : r)) });
}

/** The range of a depth: the whole way of the parameter it moves, either direction. */
export function tingVoiceDepthRange(config: UpRoughTingConfig, target: Pick<TingVoiceTarget, 'row' | 'param' | 'lfo'>): number {
  if (target.lfo) return target.param === 1 ? 200 * U : U;
  const p = tingVoiceRowParam(config, target.row, target.param);
  return p ? p.high - p.low : 0;
}

/** Where handle, shake or the LFO goes; no target = nowhere. A new aim with depth 0 gets half the way, to the side with more room. */
export function withTingVoiceTarget(config: UpRoughTingConfig, mover: TingVoiceMover, target: TingVoiceTarget | undefined): UpRoughTingConfig {
  const next: UpRoughTingVoice = { ...voiceOf(config) };
  delete next[mover];
  if (target) {
    const lfo = !!target.lfo && mover !== 'lfo';
    if (lfo ? !TING_VOICE_LFO_PARAMS[target.param] : !tingVoiceRowParam(config, target.row, target.param)) return config;
    const range = tingVoiceDepthRange(config, { ...target, lfo });
    const row = lfo ? 0 : target.row, now = voiceOf(config)[mover], kept = now?.row === row && now.param === target.param && !!now.lfo === lfo;
    const p = lfo ? undefined : tingVoiceRowParam(config, row, target.param);
    const start = p && tingVoiceRowValue(config, row, target.param) > (p.low + p.high) / 2 ? -range / 2 : range / 2;
    next[mover] = { row, param: target.param, depth: clamp(target.depth || (kept ? 0 : start), -range, range), ...(lfo && { lfo }) };
  }
  return { ...config, voice: next };
}

/** Loads a preset of a pack or one of our own: the chain, the targets and the LFO. Level, gain and the slots stay. */
export function withTingVoicePreset(config: UpRoughTingConfig, preset: TingPreset): UpRoughTingConfig {
  const rows = preset.rows.slice(0, TING_VOICE_ROWS).map((r): TingVoiceRow => {
    const number = Math.max(0, TING_VOICE_EFFECTS.findIndex((e) => e.name === r.effect)), params = TING_VOICE_EFFECTS[number].params;
    const values = Object.fromEntries(Object.entries(r.values).flatMap(([key, v]) => {
      const n = params.findIndex((p) => p.key === key);
      return n < 0 ? [] : [[n, clamp(v * U, params[n].low, params[n].high)]];
    }));
    return { effect: number, ...(r.bus && { bus: r.bus }), ...(Object.keys(values).length && { values }) };
  });
  const target = (t: TingPresetTarget | undefined): TingVoiceTarget | undefined => {
    if (!t) return undefined;
    if (t.target === 'lfo') return { row: 0, param: Math.max(0, TING_VOICE_LFO_PARAMS.indexOf(t.param)), depth: Math.round(t.depth * U), lfo: true };
    const param = TING_VOICE_EFFECTS[rows[t.row ?? -1]?.effect]?.params.findIndex((p) => p.key === t.param) ?? -1;
    return param < 0 ? undefined : { row: t.row as number, param, depth: Math.round(t.depth * U) };
  };
  const voice: UpRoughTingVoice = { values: voiceOf(config).values, rows, name: preset.name };
  for (const mover of TING_VOICE_MOVERS) {
    const t = target(preset[mover]);
    if (t) voice[mover] = t;
  }
  if (preset.trigger !== undefined) voice.trigger = preset.trigger;
  let next: UpRoughTingConfig = { ...config, voice };
  next = withTingVoiceValue(next, 'preset', preset.position + 1);
  next = withTingVoiceValue(next, 'lfoShape', Math.max(0, SHAPES.findIndex((s) => s.toLowerCase() === preset.shape)));
  next = withTingVoiceValue(next, 'lfoSpeed', (preset.speed ?? 1) * U);
  return withTingVoiceValue(next, 'lfoPhase', (preset.phase ?? 0) * U);
}

/** Preset Off: no chain, so the section is silent. */
export const withoutTingVoicePreset = (config: UpRoughTingConfig): UpRoughTingConfig =>
  withTingVoiceValue({ ...config, voice: { values: voiceOf(config).values } }, 'preset', 0);

/** Preset by its number on the front: 0 = off, 1..4 = the preset at that position of the list; a position the list lacks changes nothing. */
export function withTingVoicePresetNumber(config: UpRoughTingConfig, presets: readonly TingPreset[], number: number): UpRoughTingConfig {
  if (number <= 0) return withoutTingVoicePreset(config);
  const preset = presets.find((p) => p.position === number - 1);
  return preset ? withTingVoicePreset(config, preset) : config;
}

/** Where a control stands, 0..1. */
export function tingVoicePosition(config: UpRoughTingConfig, key: string): number {
  const p = tingVoiceParam(key);
  return p ? (tingVoiceValue(config, key) - p.min) / (p.max - p.min) : 0;
}

const ROW_NUMBERS = 2 + TING_VOICE_VALUES, T_TARGETS = TING_VOICE_ROWS * ROW_NUMBERS, T_LFO = T_TARGETS + 12;
const squared = (byte: number, one: number): number => (byte / one) ** 2;

/** The whole state for the worklet: the table of ur_wasm_voice_table (up-rough-ting-wasm/src/up_rough_ting_voice.c), and the two gains. */
export function tingVoiceState(config: UpRoughTingConfig): { table: Int32Array; rows: number; gain: number; level: number } {
  const voice = voiceOf(config), rows = rowsOf(config).slice(0, TING_VOICE_ROWS), table = new Int32Array(T_LFO + 6);
  rows.forEach((r, i) => {
    table[i * ROW_NUMBERS] = r.effect;
    table[i * ROW_NUMBERS + 1] = r.bus ?? 0;
    for (let k = 0; k < TING_VOICE_VALUES; k++) table[i * ROW_NUMBERS + 2 + k] = tingVoiceRowValue(config, i, k);
  });
  TING_VOICE_MOVERS.forEach((mover, i) => {
    const t = voice[mover];
    table.set(t ? [t.row, t.param, t.depth, t.lfo ? 1 : 0] : [-1, 0, 0, 0], T_TARGETS + i * 4);
  });
  table.set([tingVoiceValue(config, 'lfoShape'), tingVoiceValue(config, 'lfoSpeed'), tingVoiceValue(config, 'lfoPhase'),
    voice.trigger ?? -1, tingVoiceValue(config, 'handle'), tingVoiceValue(config, 'shake')], T_LFO);
  return { table, rows: rows.length, gain: squared(tingVoiceValue(config, 'inputGain'), 128), level: squared(tingVoiceValue(config, 'level'), 255) };
}

export interface TingVoiceSlot { slot: number; sound: UpRoughTingSound | undefined; mode: number; loop: number; duck: number }
/** The four slots with the sound of the kit each one plays. */
export const tingVoiceSlots = (config: UpRoughTingConfig): TingVoiceSlot[] => Array.from({ length: TING_VOICE_SLOTS }, (_, slot) => {
  const number = tingVoiceValue(config, `sound${slot + 1}`);
  return {
    slot, sound: number ? config.sounds?.find((s) => s.number === number) : undefined,
    mode: tingVoiceValue(config, `playMode${slot + 1}`), loop: tingVoiceValue(config, `loop${slot + 1}`), duck: tingVoiceValue(config, `duck${slot + 1}`),
  };
});

/**
 * A MIDI knob, `position` 0..1. `field` is what stands behind `upRoughTing.voice.`: a control ('level'), a slot control
 * without its number ('duck': the chosen slot), or `<row>.<key>` for a value of the chain ('0.cutoff').
 */
export function withTingVoicePosition(config: UpRoughTingConfig, field: string, position: number): UpRoughTingConfig {
  const at = Math.min(1, Math.max(0, position)), [first, key] = field.split('.');
  if (key !== undefined) {
    const param = TING_VOICE_EFFECTS[rowsOf(config)[Number(first)]?.effect]?.params.findIndex((p) => p.key === key) ?? -1;
    const p = tingVoiceRowParam(config, Number(first), param);
    return p ? withTingVoiceRowValue(config, Number(first), param, p.low + at * (p.high - p.low)) : config;
  }
  const name = TING_VOICE_SLOT_KEYS.includes(first) ? `${first}${tingVoiceValue(config, 'slot')}` : first;
  const p = tingVoiceParam(name);
  // a preset is loaded, not turned: the front does it
  return p && name !== 'preset' ? withTingVoiceValue(config, name, p.min + at * (p.max - p.min)) : config;
}
