/**
 * upRoughTingKit.ts - reads and changes what an Up Rough Ting instrument stores: control values, and sounds on pads.
 * Used by the front, the MIDI routes and the synth. Nothing here makes sound.
 */
import { bytesToBase64 } from '@/lib/persistence/typedJson';
import { UP_ROUGH_TING_BLOCKS, UP_ROUGH_TING_FIRST_NOTE, UP_ROUGH_TING_PARAMS, type UpRoughTingBlock, type UpRoughTingConfig, type UpRoughTingParam, type UpRoughTingSound } from './upRoughTingParams';
import type { TingPack, TingPackProject, TingPackSound } from './upRoughTingPacks';
import { TING_VOICE_SLOTS, tingVoiceValue, withTingVoiceValue } from './upRoughTingVoice';
import { TING_FX } from '@/lib/import/formats/commandStreamEffectGlyphs';
import { TING_FIRST_SYNTH_NUMBER, TING_SYNTH_NAMES, tingSynthControl, tingSynthValue } from './upRoughTingSynths';
import { mergeValue } from '@/lib/tracker/patternMerge';
import { midiToNoteValue, noteValueToMidi } from '@/lib/tracker/noteValue';
import type { TrackerCell } from '@/types/tracker';
import { useTransportStore } from '@/stores/useTransportStore';
import { songBeatBpm } from '@/engine/songClock';

/** Pads in a group: lowest note first, dot 0 ENTER 1 2 3 4 5 6 7 8 9. */
export const TING_GROUP_PADS = 12;
/**
 * The keys 7 8 9 4 5 6 1 2 3 dot 0 ENTER, as places in the group. A project file counts its pads in the same order: p01 is
 * key 7, p10 the lowest pad. From Kevin Morrill, ep-series-sysex (MIT), docs/midi-reference.md; the files cannot prove it.
 */
export const TING_KEY_PLACES: readonly number[] = [9, 10, 11, 6, 7, 8, 3, 4, 5, 0, 1, 2];
const MAX_SOUND = 999;

/** A synth preset has more controls than the six of the table: its whole patch (upRoughTingSynths.ts). */
export const tingParam = (block: UpRoughTingBlock, key: string): UpRoughTingParam | undefined =>
  block === 'synth' ? tingSynthControl(key) : UP_ROUGH_TING_PARAMS[block]?.find((p) => p.key === key);

export function tingValue(config: UpRoughTingConfig, block: UpRoughTingBlock, index: number, key: string): number {
  if (block === 'synth') return tingSynthValue(config, index, key); // a preset starts as its sound, not as the plain voice
  return config[block]?.[index]?.[key] ?? loopStart(config, block, index, key) ?? oneEffect(config, block, index, key) ?? tingParam(block, key)?.def ?? 0;
}

/** The start value of `effects` in a config from before it was there: the one effect that `effect` names, one bit per kind (bit 0 = kind 1 Delay). */
function oneEffect(config: UpRoughTingConfig, block: UpRoughTingBlock, index: number, key: string): number | undefined {
  const kind = block === 'master' && key === 'effects' ? Math.round(config.master?.[index]?.effect ?? 0) : 0;
  return kind >= 1 && kind <= 7 ? 1 << (kind - 1) : undefined;
}

/** `playMode` of a pad that loops. */
export const TING_PLAY_LOOP = 3;
const TIME_TEMPO = 1, TIME_BARS = 2;
/**
 * Beat Slices of a pad that is made a Loop pad: by slices a loop in time takes the Pitch of the pad and Pitch and Tune of the group,
 * by pitch it cannot. As many as Chop to Pads starts with. It is stored with the play mode; the start value in the table stays 0, so a
 * Loop pad that is saved without slices, or comes from a pack, sounds as it did.
 */
export const TING_LOOP_SLICES = 8;
/**
 * The start value of a time control that was never set, on a Loop pad with a sound: it follows the tempo. Without a tempo from its file
 * the sound counts as 1, 2, 4, 8... beats, whichever is nearest to the tempo of the song. The panel shows both, the user corrects them.
 */
function loopStart(config: UpRoughTingConfig, block: UpRoughTingBlock, index: number, key: string): number | undefined {
  if (block !== 'pad' || (key !== 'timeMode' && key !== 'sampleTempo')) return undefined;
  const pad = config.pad?.[index], sound = pad?.playMode === TING_PLAY_LOOP ? config.sounds?.find((s) => s.number === pad.sound) : undefined;
  if (!sound) return undefined;
  if (key === 'timeMode') return TIME_TEMPO;
  const left = tingFrames(sound) - (pad?.trimStart ?? 0), frames = Math.min(pad?.trimLength || left, left);
  if (!(frames > 0)) return undefined;
  const oneBeat = 60 * sound.rate / frames, { min, max } = tingParam('pad', key)!;
  let tempo = oneBeat * 100 * 2 ** Math.round(Math.log2(useTransportStore.getState().bpm / oneBeat));
  while (tempo > max) tempo /= 2;
  while (tempo < min) tempo *= 2;
  return Math.round(tempo);
}

const bytesIn = (base64: string): number => base64.length / 4 * 3 - (base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0);
export const tingFrames = (sound: UpRoughTingSound): number => Math.floor(bytesIn(sound.pcm) / 2 / sound.channels);

/**
 * What all sounds of a kit can take in the browser, in bytes, one a frame: 50 minutes at 44100 Hz. The wasm build reads this line.
 * The memory grows with the kit. More would not help: a kit is saved as text of 512 MB at most, 2.7 characters a frame.
 */
export const TING_ROOM = 134217728;

/** What the user is told when the memory has no room for some of these sounds, loaded in this order; '' when all fit. Counts as ur_load_sample does. */
export function tingNoRoom(sounds: readonly { name: string; rate: number; frames: number }[]): string {
  let free = TING_ROOM;
  const refused: { name: string; rate: number; left: number }[] = [];
  for (const { name, rate, frames } of sounds) {
    let kept = rate, step = 1;
    while (kept > 65535) { kept = Math.floor(kept / 2); step *= 2; }
    const size = Math.floor(frames / step);
    if (size < free) free = Math.max(0, free - Math.floor((size + 4) / 4) * 4);
    else refused.push({ name, rate, left: Math.floor(free * step / rate) });
  }
  if (!refused.length) return '';
  const [{ name, rate, left }] = refused, one = refused.length === 1;
  const all = Math.floor(TING_ROOM * (rate > 65535 ? 2 ** Math.ceil(Math.log2(rate / 65535)) : 1) / rate);
  return `No memory for ${refused.map((s) => s.name).join(', ')}. ${one ? 'It does' : 'They do'} not play. All sounds of a kit together can be ${all} seconds at ${rate} Hz; ${left} seconds are left for ${one ? 'it' : name}. Make the sounds shorter.`;
}

export const tingSoundOf = (config: UpRoughTingConfig, pad: number): UpRoughTingSound | undefined =>
  config.sounds?.find((s) => s.number === tingValue(config, 'pad', pad, 'sound'));

/** The range a knob turns through. Trim ends where the sound of the pad ends. */
export function tingRange(config: UpRoughTingConfig, block: UpRoughTingBlock, index: number, key: string): [min: number, max: number] {
  if (block === 'pad' && (key === 'trimStart' || key === 'trimLength')) {
    const sound = tingSoundOf(config, index);
    return [0, sound ? tingFrames(sound) : 0];
  }
  const p = tingParam(block, key);
  return p ? [p.min, p.max] : [0, 0];
}

function stored(config: UpRoughTingConfig, block: UpRoughTingBlock, index: number, key: string, value: number): UpRoughTingConfig {
  const p = tingParam(block, key);
  if (!p || !(index >= 0 && index < UP_ROUGH_TING_BLOCKS[block]) || !Number.isFinite(value)) return config;
  const whole = Math.min(p.max, Math.max(p.min, Math.round(value)));
  return { ...config, [block]: { ...config[block], [index]: { ...config[block]?.[index], [key]: whole } } };
}

/** The Send a bank gets when nobody chose one: half the sound itself, half the effect. */
const SEND_START = 128;
const holdsSound = (config: UpRoughTingConfig, pad: number): boolean => tingSynthOf(config, pad) > 0 || !!tingSoundOf(config, pad);
const filledPads = (config: UpRoughTingConfig): number[] => Array.from({ length: UP_ROUGH_TING_BLOCKS.pad }, (_, pad) => pad).filter((pad) => holdsSound(config, pad));

/** An effect is on and no bank sends to it: the banks that hold sounds do. A Send that was moved, also to 0, stays. */
function withSends(config: UpRoughTingConfig): UpRoughTingConfig {
  const banks = Array.from({ length: UP_ROUGH_TING_BLOCKS.group }, (_, bank) => bank);
  if (!tingEffectBits(config) || banks.some((bank) => tingValue(config, 'group', bank, 'effectSend'))) return config;
  const filled = new Set(filledPads(config).map((pad) => Math.floor(pad / TING_GROUP_PADS)));
  return banks.filter((bank) => filled.has(bank) && config.group?.[bank]?.effectSend === undefined)
    .reduce((next, bank) => stored(next, 'group', bank, 'effectSend', SEND_START), config);
}

const ALL_BANKS = 15;
const firstSource = (config: UpRoughTingConfig): number => (filledPads(config)[0] ?? -1) + 1;
const SIDECHAIN: readonly (readonly [string, (config: UpRoughTingConfig) => number])[] = [['duckSource', firstSource], ['duckTargets', () => ALL_BANKS]];
const TEMPO_TIME = [['timeMode', () => TIME_TEMPO]] as const;
/** A control that is silent while another one stands at 0, and what that other one gets when the control is moved; 0 = leave it. */
const NEEDS: Readonly<Record<string, readonly (readonly [key: string, start: (config: UpRoughTingConfig) => number])[]>> = {
  masterSpeed: [['masterDrive', () => 128]],
  duckSource: [['duckTargets', (c) => (tingValue(c, 'master', 0, 'duckSource') ? ALL_BANKS : 0)]],
  duckTargets: [['duckSource', (c) => (tingValue(c, 'master', 0, 'duckTargets') ? firstSource(c) : 0)]],
  duckLength: SIDECHAIN, duckShape: SIDECHAIN,
  sampleTempo: TEMPO_TIME, slices: TEMPO_TIME, bars: [['timeMode', () => TIME_BARS]],
};

/**
 * Moves one control. What it needs to be heard comes with it, in the same edit, when nobody chose that yet: the start values
 * in the table stay, because a saved kit holds only what was moved and would sound different with other ones.
 */
export function withTingValue(config: UpRoughTingConfig, block: UpRoughTingBlock, index: number, key: string, value: number): UpRoughTingConfig {
  let next = stored(config, block, index, key, value);
  if (next === config) return config;
  if (block === 'pad' && key === 'playMode' && next.pad?.[index].playMode === TING_PLAY_LOOP
    && tingValue(config, block, index, key) !== TING_PLAY_LOOP && next.pad[index].slices === undefined) next = stored(next, block, index, 'slices', TING_LOOP_SLICES);
  for (const [need, start] of (block === 'pad' || block === 'master' ? NEEDS[key] : undefined) ?? []) {
    const at = next[block]?.[index]?.[need] === undefined && !tingValue(next, block, index, need) ? start(next) : 0;
    if (at) next = stored(next, block, index, need, at);
  }
  // only an effect that comes on: switching one off, or a value beside it, moves no Send
  return tingEffectBits(next) & ~tingEffectBits(config) ? withSends(next) : next;
}

/** `position` 0..1 over the range of the control. */
export function withTingPosition(config: UpRoughTingConfig, block: UpRoughTingBlock, index: number, key: string, position: number): UpRoughTingConfig {
  const [min, max] = tingRange(config, block, index, key);
  return withTingValue(config, block, index, key, min + Math.min(1, Math.max(0, position)) * (max - min));
}

const tingEffectBits = (config: UpRoughTingConfig): number => tingValue(config, 'master', 0, 'effects');
/** `kind` 1 to 7 as in the core's `UR_FX_*`. */
export const tingEffectOn = (config: UpRoughTingConfig, kind: number): boolean => (tingEffectBits(config) >> (kind - 1) & 1) === 1;
/** The one effect the box view shows: the chosen one while it is on, else the first of the chain that is on, 0 = all off. */
export const tingShownEffect = (config: UpRoughTingConfig): number => {
  const chosen = tingValue(config, 'master', 0, 'effect');
  return [chosen, 1, 2, 3, 4, 5, 6, 7].find((kind) => kind > 0 && tingEffectOn(config, kind)) ?? 0;
};
/** Switches one main effect; the others stay as they are. */
export const withTingEffect = (config: UpRoughTingConfig, kind: number, on: boolean): UpRoughTingConfig => {
  if (!(Number.isInteger(kind) && kind >= 1 && kind <= 7)) return config;
  const bits = tingEffectBits(config), bit = 1 << (kind - 1);
  return withTingValue(config, 'master', 0, 'effects', on ? bits | bit : bits & ~bit);
};
/** The box view's one choice: exactly this effect on, 0 = all off. */
export const withOnlyTingEffect = (config: UpRoughTingConfig, kind: number): UpRoughTingConfig => {
  const one = Math.min(7, Math.max(0, Math.round(kind)));
  return withTingValue(withTingValue(config, 'master', 0, 'effect', one), 'master', 0, 'effects', one ? 1 << (one - 1) : 0);
};

export function tingPosition(config: UpRoughTingConfig, block: UpRoughTingBlock, index: number, key: string): number {
  const [min, max] = tingRange(config, block, index, key);
  return max > min ? Math.min(1, Math.max(0, (tingValue(config, block, index, key) - min) / (max - min))) : 0;
}

/** The pack that is open on an instrument, with the sound number each of its sounds has there. */
export interface OpenTingPack { pack: TingPack; numbers: readonly number[] }

const isPackSound = (s: UpRoughTingSound, sound: TingPackSound): boolean =>
  s.name === sound.name && s.rate === sound.rate && s.channels === sound.channels && tingFrames(s) === sound.frames;

/** The open pack with numbers that fit the kit, after Undo or Redo put another kit back: a number must not name two sounds. */
export function refitTingPack(config: UpRoughTingConfig, open: OpenTingPack): OpenTingPack {
  const fits = (config.sounds ?? []).every((s) => {
    const at = open.numbers.indexOf(s.number);
    return at >= 0 ? isPackSound(s, open.pack.sounds[at]) : !open.pack.sounds.some((sound) => isPackSound(s, sound));
  });
  return fits ? open : numberTingPack(config, open.pack);
}

/** A sound the instrument already holds keeps its number; the rest take the number of the pack, or the next free one. 0: no number left. */
export function numberTingPack(config: UpRoughTingConfig, pack: TingPack): OpenTingPack {
  const stored = config.sounds ?? [];
  const taken = new Set(stored.map((s) => s.number));
  const numbers = pack.sounds.map((sound) => {
    const same = stored.find((s) => isPackSound(s, sound));
    return same?.number ?? 0;
  });
  const take = (i: number, number: number): void => { numbers[i] = number; taken.add(number); };
  pack.sounds.forEach((sound, i) => {
    const own = sound.number ?? 0;
    if (!numbers[i] && Number.isInteger(own) && own >= 1 && own <= MAX_SOUND && !taken.has(own)) take(i, own);
  });
  let next = 1;
  pack.sounds.forEach((_, i) => {
    if (numbers[i]) return;
    while (taken.has(next)) next++;
    if (next <= MAX_SOUND) take(i, next);
  });
  return { pack, numbers };
}

/** `hold` and `startstop` belong to a voice slot of the effect box and have no pad mode: the pad stays on Oneshot. */
const PLAY_MODES: Partial<Record<NonNullable<TingPackSound['mode']>, number>> = { oneshot: 0, key: 1, legato: 2, loop: 3 };

/** The pad controls a file gives for a sound. A value that is not in the file is not here. */
function padValuesOf(sound: TingPackSound): Record<string, number> {
  const given = {
    playMode: sound.mode && PLAY_MODES[sound.mode], rootNote: sound.root, pitch: sound.pitch, pan: sound.pan, amplitude: sound.amplitude,
    attack: sound.attack, release: sound.release, sampleTempo: sound.tempo && sound.tempo * 100, timeMode: sound.followsTempo ? 1 : undefined, slices: sound.slices,
  };
  return Object.fromEntries(Object.entries(given).flatMap(([key, value]) => {
    const p = tingParam('pad', key)!;
    // Outside our range is not the file's value any more: the pad keeps its own
    return value !== undefined && Math.round(value) >= p.min && Math.round(value) <= p.max ? [[key, Math.round(value)]] : [];
  }));
}

export function littleEndianBase64(frames: Int16Array): string {
  const view = new DataView(new ArrayBuffer(frames.length * 2));
  frames.forEach((v, i) => view.setInt16(i * 2, v, true));
  return bytesToBase64(new Uint8Array(view.buffer));
}

/** Puts a sound on a pad. Its settings come from the pack; what the sound before it brought goes, what the user turned stays. */
export const withTingSound = (config: UpRoughTingConfig, pad: number, number: number, open?: OpenTingPack | null): UpRoughTingConfig =>
  firstSound(config, soundOnPad(config, pad, number, open));

/** An effect that was switched on in an empty kit is heard with the first sound. */
const firstSound = (before: UpRoughTingConfig, next: UpRoughTingConfig): UpRoughTingConfig => (tingEffectBits(before) && !filledPads(before).length ? withSends(next) : next);

function soundOnPad(config: UpRoughTingConfig, pad: number, number: number, open?: OpenTingPack | null): UpRoughTingConfig {
  const at = open && number ? open.numbers.indexOf(number) : -1;
  let sounds = config.sounds ?? [];
  if (number && !sounds.some((s) => s.number === number)) {
    if (at < 0) return config;
    const { name, rate, channels } = open!.pack.sounds[at];
    sounds = [...sounds, { number, name, rate, channels, pcm: littleEndianBase64(open!.pack.read(at)) }];
  }
  const { trimStart: _start, trimLength: _length, ...kept } = config.pad?.[pad] ?? {};
  if (number) delete kept.source; // a sample on a synth pad makes it a sample pad
  // a pack sound with its own play mode replaces the one of the pad, and with it the slices that one started with
  if (at >= 0 && padValuesOf(open!.pack.sounds[at]).playMode !== undefined && kept.playMode === TING_PLAY_LOOP && kept.slices === TING_LOOP_SLICES) delete kept.slices;
  const before = open ? open.numbers.indexOf(kept.sound ?? 0) : -1;
  if (before >= 0) for (const [key, value] of Object.entries(padValuesOf(open!.pack.sounds[before]))) if (kept[key] === value) delete kept[key];
  const pads = { ...config.pad, [pad]: { ...kept, ...(at >= 0 && padValuesOf(open!.pack.sounds[at])), sound: number } };
  // A sound no pad plays stays only when the open pack cannot give it again
  const used = new Set(Object.values(pads).map((p) => p.sound));
  sounds = sounds.filter((s) => used.has(s.number) || !open?.numbers.includes(s.number));
  return { ...config, pad: pads, sounds };
}

/** Chop to Pads: what it changed, or why it changed nothing. */
export interface TingChop { config: UpRoughTingConfig; /** the pads that got a part, in order */ pads: number[]; problem?: string }

/**
 * Chop to Pads: the region a sample pad plays, cut in `parts` equal parts onto the pads after it (by pad number, so by rising
 * note; they can run on into the next group). The pad keeps the whole sample. A part is the same sound with its own trim,
 * so no audio is copied. It keeps what was turned on the pad but plays Oneshot with Time Mode Off: a part is not a loop.
 * What was on the filled pads goes; their sounds stay in the kit. The panel makes it one undo step.
 */
export function withTingChop(config: UpRoughTingConfig, pad: number, parts: number): TingChop {
  const no = (problem: string): TingChop => ({ config, pads: [], problem });
  if (tingValue(config, 'pad', pad, 'source') === 1) return no('A synth pad has no sample to chop');
  const sound = tingSoundOf(config, pad);
  if (!sound) return no('No sample on this pad');
  if (!(parts >= 1) || pad + parts >= UP_ROUGH_TING_BLOCKS.pad) return no(`Needs ${parts} pads after this one`);
  const from = tingValue(config, 'pad', pad, 'trimStart'), left = tingFrames(sound) - from;
  const frames = Math.min(tingValue(config, 'pad', pad, 'trimLength') || left, left), length = Math.floor(frames / parts);
  if (length < 1) return no('The sample is shorter than the parts');
  const { trimStart: _start, trimLength: _length, playMode: _mode, timeMode: _time, sampleTempo: _tempo, bars: _bars, slices: _slices, ...kept } = config.pad?.[pad] ?? {};
  const pads = Array.from({ length: parts }, (_, i) => pad + 1 + i), next = { ...config.pad };
  // the last part takes the frames the division left over
  pads.forEach((p, i) => { next[p] = { ...kept, sound: sound.number, trimStart: from + i * length, trimLength: i === parts - 1 ? frames - i * length : length }; });
  return { config: { ...config, pad: next }, pads };
}

/** A printed sound: 16 bit frames, and the Amplitude and Pan at which a pad plays it as the printed pad sounded. */
export interface TingPrint { rate: number; channels: 1 | 2; frames: Int16Array; amplitude: number; pan: number }
/** Bounce to Pad: the pad the print goes to (-1: none) and the kit with it, or why nothing changed. */
export interface TingBounce { config: UpRoughTingConfig; pad: number; problem?: string; /** the bank of the new pad adds the effect: print the pad without it */ dry?: boolean }

/**
 * Bounce to Pad: where the print of `pad` goes, and with `print` the kit that holds it as a sound of the kit, as a pack sound is.
 * It goes to the first empty pad by rising number, from the pad's own group on and around, in a group whose Effect Send is 0.
 * The send is a mix from the sound alone (0) to the effect alone (255), ur_kit.c: on such a pad the print plays dry, so the
 * effect that is printed in it is not on it a second time. When every empty pad is in a group that sends, it goes to one whose
 * Effect Send is that of the printed pad, and the print is made without the effect (`dry`): the group adds it again as it plays.
 * A pad with a sample or a synth is never taken.
 */
export function withTingBounce(config: UpRoughTingConfig, pad: number, open?: OpenTingPack | null, print?: TingPrint & { name: string; dry?: boolean }): TingBounce {
  const no = (problem: string): TingBounce => ({ config, pad: -1, problem });
  const value = (p: number, key: string): number => tingValue(config, 'pad', p, key), all = UP_ROUGH_TING_BLOCKS.pad;
  if (value(pad, 'source') !== 1 && !tingSoundOf(config, pad)) return no('No sound on this pad');
  const first = Math.floor(pad / TING_GROUP_PADS) * TING_GROUP_PADS;
  const empty = Array.from({ length: all }, (_, i) => (first + i) % all).filter((p) => !value(p, 'sound') && value(p, 'source') !== 1);
  if (!empty.length) return no('No pad is empty. Nothing was changed');
  const send = (p: number): number => tingValue(config, 'group', Math.floor(p / TING_GROUP_PADS), 'effectSend');
  const silent = print?.dry ? undefined : empty.find((p) => !send(p)), dry = silent === undefined;
  const to = silent ?? (print && !print.dry ? undefined : empty.find((p) => send(p) === send(pad)));
  if (to === undefined) return no('Every empty pad is in a group with another Effect Send, where the print would get the effect in another amount. Turn the Effect Send of such a group to 0');
  // a number of the open pack stays the pack's, so the list does not name two sounds with it
  const taken = new Set([...(config.sounds ?? []).map((s) => s.number), ...(open?.numbers ?? [])]);
  let number = 1;
  while (taken.has(number)) number++;
  if (number > MAX_SOUND) return no('No sound number is left');
  if (!print) return { config, pad: to, ...(dry && { dry }) };
  const { name, rate, channels, frames, amplitude, pan } = print;
  return { config: { ...config, pad: { ...config.pad, [to]: { sound: number, amplitude, ...(pan && { pan }) } }, sounds: [...(config.sounds ?? []), { number, name, rate, channels, pcm: littleEndianBase64(frames) }] }, pad: to, ...(dry && { dry }) };
}

/** Makes a pad a synth pad that plays `preset` (1 to 12). Its sample and what was turned on the pad stay. */
export const withTingSynth = (config: UpRoughTingConfig, pad: number, preset: number): UpRoughTingConfig =>
  firstSound(config, withTingValue(withTingValue(config, 'pad', pad, 'source', 1), 'pad', pad, 'synthPreset', preset));

/** The synth preset (1 to 12) a pad plays, 0 for a sample pad. */
export const tingSynthOf = (config: UpRoughTingConfig, pad: number): number =>
  (tingValue(config, 'pad', pad, 'source') === 1 ? tingValue(config, 'pad', pad, 'synthPreset') : 0);

/** The values of a pad before and after one Hear in the sound list. */
export interface TingHeard { pad: number; before: Record<number | string, number>; after: Record<number | string, number> }

/** Cancel of the sound list: takes back what each Hear changed and keeps what was turned meanwhile. `opened`: the sounds when the list opened. */
export function withoutTingHeard(config: UpRoughTingConfig, opened: readonly UpRoughTingSound[], heard: readonly TingHeard[]): UpRoughTingConfig {
  const pads = { ...config.pad };
  for (const { pad, before, after } of [...heard].reverse()) pads[pad] = mergeValue(pads[pad] ?? {}, after, before);
  const used = new Set(Object.values(pads).map((p) => p.sound)), had = new Set(opened.map((s) => s.number));
  return { ...config, pad: pads, sounds: [...opened, ...(config.sounds ?? []).filter((s) => !had.has(s.number) && used.has(s.number))] };
}

/** The pad of a file's pad: a project counts from key 7, we count from the lowest note. */
export const tingFilePad = (filePad: number): number => {
  const key = filePad % TING_GROUP_PADS;
  return filePad - key + TING_KEY_PLACES[key];
};

/**
 * A project of a .pak on the pads: each pad gets the sound the project names for it, with the sound's own settings and over
 * them what the project gives the pad itself: level, pitch, pan, attack, release, choke and trim. The
 * other pads become empty. Keys goes off: each pad plays its own sound.
 */
/** The controls a project sets on each pad it fills: nothing of the kit before stays in them. */
const PROJECT_PAD_KEYS = ['amplitude', 'pitch', 'pan', 'attack', 'release', 'muteGroup'];

export function withTingProject(config: UpRoughTingConfig, open: OpenTingPack, project: TingPackProject): UpRoughTingConfig {
  let next = withTingKeys(config, { on: false });
  for (let filePad = 0; filePad < UP_ROUGH_TING_BLOCKS.pad; filePad++) {
    const { pad: _pad, sound: own, ...settings } = project.pads.find((p) => p.pad === filePad) ?? {};
    const pad = tingFilePad(filePad);
    const at = own ? open.pack.sounds.findIndex((s) => s.number === own) : -1;
    if (next.pad?.[pad] && (own || project.synths?.some((p) => p.pad === filePad))) next = { ...next, pad: { ...next.pad, [pad]: Object.fromEntries(Object.entries(next.pad[pad]).filter(([key]) => !PROJECT_PAD_KEYS.includes(key))) } };
    if (tingSynthOf(next, pad)) next = withTingValue(next, 'pad', pad, 'source', 0); // the pads of a project replace a synth pad too, also with an empty one
    next = soundOnPad(next, pad, at >= 0 ? open.numbers[at] : 0, open);
    if (at >= 0) next = { ...next, pad: { ...next.pad, [pad]: { ...next.pad?.[pad], ...settings } } };
  }
  for (const { pad: filePad, synth, ...settings } of project.synths ?? []) {
    const pad = tingFilePad(filePad);
    next = withTingSynth(next, pad, synth);
    next = { ...next, pad: { ...next.pad, [pad]: { ...next.pad?.[pad], ...settings } } };
  }
  return withSends(next);
}

/** The sounds a pad can get: those of the instrument and of the open pack, by number. What a file does not say is not there. */
export interface TingListSound { number: number; name: string; seconds: number; loop?: boolean; tempo?: number; /** a synth sound: its preset, 1 to 12 */ synth?: number }
/** The synth sounds of the list, after the samples. */
export const TING_SYNTH_SOUNDS: readonly TingListSound[] = TING_SYNTH_NAMES.map((name, i) => ({ number: TING_FIRST_SYNTH_NUMBER + i, name, seconds: 0, synth: i + 1 }));
export function listTingSounds(config: UpRoughTingConfig, open?: OpenTingPack | null): TingListSound[] {
  const all = new Map<number, TingListSound>();
  for (const s of config.sounds ?? []) all.set(s.number, { number: s.number, name: s.name, seconds: tingFrames(s) / s.rate });
  open?.pack.sounds.forEach((s, i) => {
    if (open.numbers[i]) all.set(open.numbers[i], { number: open.numbers[i], name: s.name, seconds: s.frames / s.rate, loop: s.mode ? s.mode === 'loop' : undefined, tempo: s.tempo });
  });
  return [...all.values()].sort((a, b) => a.number - b.number);
}

/** The next or the last sound for a pad, through the sounds of the instrument and of the open pack; 0 is the empty pad. */
export function stepTingSound(config: UpRoughTingConfig, pad: number, direction: -1 | 1, open?: OpenTingPack | null): UpRoughTingConfig {
  const numbers = [...new Set([0, ...(config.sounds ?? []).map((s) => s.number), ...(open?.numbers ?? [])])].sort((a, b) => a - b);
  const now = numbers.indexOf(tingValue(config, 'pad', pad, 'sound'));
  const next = numbers[Math.min(numbers.length - 1, Math.max(0, now + direction))];
  return next === numbers[now] ? config : withTingSound(config, pad, next, open);
}

/** What opening a pack did: the kit after it, the pack with its numbers there, the pad the front now chooses, and what the user must be told. `whole`: the pack replaced the kit. */
export interface TingPackLoad { config: UpRoughTingConfig; open: OpenTingPack; pad: number; whole: boolean; notices: string[] }

/** The four groups: the one source of their names. */
export const TING_GROUP_NAMES = ['Drums', 'Bass', 'Chords', 'Shots'] as const;
/** By letter and name, as the front, the display and the messages call them: A Drums, B Bass, C Chords, D Shots. */
export const TING_GROUP_LABELS: readonly string[] = TING_GROUP_NAMES.map((name, i) => `${'ABCD'[i]} ${name}`);
/** What the name of a sound says about its group, in the order of TING_GROUP_NAMES; the first that fits counts ("sub kick" is a drum). */
const GROUP_WORDS: readonly RegExp[] = [
  /\b(dru?ms?|fills?|kicks?|kik|snares?|sn|hats?|hi-?hats?|hh|(?:digi)?toms?|perc|percussion|\w*claps?|rims?|rimshot|crash|ride|cymbals?|cow|cowbell|shakes?|shakers?|sticks?|tamb|tambourine|bongos?|congas?|breaks?)\b/,
  /bass\b|\bsub\b/,
  /\b(mel|melo|melody|melodica|chords?|skanks?|guit|guitar|piano\w*|organ|horns?|synth|lead)\b/,
  /\b(vox|voices?|vocals?|voc|shouts?|shots?|sfx|fx|sirens?|syren)\b/,
];

/**
 * The pad of each sound of a pack without a project: in the group its name says, lowest pad first. A name that says nothing, and
 * a sound its full group has no pad for, take the free pads from group A on. No pad left: undefined.
 */
function padsByName(pack: TingPack): (number | undefined)[] {
  const given = padsByPrefix(pack);
  if (given) return given;
  const taken = new Set<number>();
  const take = (from: number, to: number): number | undefined => {
    for (let pad = from; pad < to; pad++) if (!taken.has(pad)) { taken.add(pad); return pad; }
    return undefined;
  };
  const named = pack.sounds.map(({ name }) => {
    // A pack with projects has a layout of its own, which the user opens
    const group = pack.projects.length ? -1 : GROUP_WORDS.findIndex((words) => words.test(name.toLowerCase().replace(/[_\d]+/g, ' ')));
    return group < 0 ? undefined : take(group * TING_GROUP_PADS, (group + 1) * TING_GROUP_PADS);
  });
  return named.map((pad) => pad ?? take(0, UP_ROUGH_TING_BLOCKS.pad));
}

/** A pack made here names the pad at the start of each file, "A01 " to "D12 ", counted as a project counts: 01 is key 7. */
export const tingPadPrefix = (pad: number): string =>
  `${'ABCD'[Math.floor(pad / TING_GROUP_PADS)]}${String(TING_KEY_PLACES.indexOf(pad % TING_GROUP_PADS) + 1).padStart(2, '0')} `;
const PAD_PREFIX = /^([A-D])(0[1-9]|1[0-2]) /;
export const withoutTingPadPrefix = (name: string): string => name.replace(PAD_PREFIX, '');

/** The pads the names give, only when every sound names one and no two the same: any other pack is placed as before. */
function padsByPrefix(pack: TingPack): number[] | undefined {
  const pads = pack.sounds.map(({ name }) => {
    const found = PAD_PREFIX.exec(name);
    return found ? tingFilePad('ABCD'.indexOf(found[1]) * TING_GROUP_PADS + Number(found[2]) - 1) : -1;
  });
  return !pack.projects.length && pads.every((pad) => pad >= 0) && new Set(pads).size === pads.length ? pads : undefined;
}

const TO_THE_LIST = 'Press Sound twice for the list of sounds, or Minus and Plus, to put a sound of the pack on a pad.';

/**
 * One sound goes on the chosen pad, unless it is a pack made here, whose name says the pad. A pack replaces the whole kit: all pads, their settings and the sounds go, also from the
 * voice slots, and the pack fills the pads as padsByName says. Keys goes off, or every pad would
 * play the first sound in pitch. Group, master and other voice settings stay.
 * A sound that cannot be read throws, and the given config is as it was.
 */
export function loadTingPack(config: UpRoughTingConfig, pad: number, pack: TingPack): TingPackLoad {
  // A WAV loaded alone has the name of its file as the name of the pack: it stays a single sound, whatever it is called
  if (pack.sounds.length === 1 && (pack.name === pack.sounds[0].name || !padsByPrefix(pack))) {
    const open = numberTingPack(config, pack);
    return { config: withTingSound(config, pad, open.numbers[0], open), open, pad, whole: false, notices: [] };
  }
  const open = numberTingPack({}, pack), pads = UP_ROUGH_TING_BLOCKS.pad;
  let next: UpRoughTingConfig = { ...withTingKeys(config, { on: false }), pad: {}, sounds: [] };
  // The numbers now name sounds of the pack: a slot that kept its number would play another sound
  for (let slot = 1; slot <= TING_VOICE_SLOTS; slot++) if (tingVoiceValue(next, `sound${slot}`)) next = withTingVoiceValue(next, `sound${slot}`, 0);
  const places = padsByName(pack);
  places.forEach((place, i) => { if (place !== undefined) next = soundOnPad(next, place, open.numbers[i], open); });
  const left = pack.sounds.filter((_, i) => places[i] === undefined).map((s) => s.name);
  const notices = left.length
    ? [`${left.length} ${left.length === 1 ? 'sound' : 'sounds'} of the pack found no pad, all ${pads} are in use${left.length <= 3 ? `: ${left.join(', ')}` : ''}. ${TO_THE_LIST} The song keeps only the sounds that are on a pad: after a reload, load the pack again for the others.`] : [];
  return { config: withSends(next), open, pad: Math.min(pads, ...places.map((place) => place ?? pads)) % pads, whole: true, notices };
}

/** A turn of Tempo, 0 to 1 over its range. The synth plays the tempo of the song, never a stored one, so that is what turns. */
export function turnTingTempo(position: number): void {
  const { min, max } = tingParam('master', 'tempo')!;
  useTransportStore.getState().setBPM((min + position * (max - min)) / 100 / songBeatBpm(1));
}

/** The tempo most of the sounds that follow the song were made at, in BPM. */
export function tingPackTempo(pack: TingPack): number | undefined {
  const count = new Map<number, number>();
  for (const { tempo, followsTempo } of pack.sounds) if (tempo && followsTempo) count.set(tempo, (count.get(tempo) ?? 0) + 1);
  return [...count].sort((a, b) => b[1] - a[1])[0]?.[0];
}

// ---- Keys: the chosen pad played in pitch. Design: thoughts/spot/ting-keys-design-2026-12-26.md ----

/** Plain music theory, our own table: the semitones of each step above the root. */
export const TING_SCALES: readonly { name: string; steps: readonly number[] }[] = [
  { name: 'Major', steps: [0, 2, 4, 5, 7, 9, 11] },
  { name: 'Minor', steps: [0, 2, 3, 5, 7, 8, 10] },
  { name: 'Lydian', steps: [0, 2, 4, 6, 7, 9, 11] },
  { name: 'Minor Pentatonic', steps: [0, 3, 5, 7, 10] },
  { name: 'Twelve Tone', steps: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] },
];
export const TING_KEY_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'] as const;
/** The note at which a pad with the usual root note (60) sounds as it is: key C, octave 0, pad 1. */
export const TING_KEYS_MIDDLE = 60;
const KEYS_OCTAVES = 4;
/** The place of pad 1, the root: the bottom row (Dot, 0, Enter) holds the three scale steps below it. */
const ROOT_PLACE = 3;

/** Keys mode of an instrument. `pad` 0..47 is the pad that is played in pitch; `octave` moves the twelve pads only. */
export interface TingKeys { on: boolean; pad: number; scale: number; key: number; octave: number }
export type TingKeysControl = keyof TingKeys;
/** The range of each Keys control: the editor, the front and the MIDI route share it. */
export const TING_KEYS_RANGES: Readonly<Record<TingKeysControl, readonly [min: number, max: number]>> = {
  on: [0, 1], pad: [0, UP_ROUGH_TING_BLOCKS.pad - 1], scale: [0, TING_SCALES.length - 1], key: [0, 11], octave: [-KEYS_OCTAVES, KEYS_OCTAVES],
};
// shortcut: `keys` is not in the type UpRoughTingConfig (upRoughTingParams.ts, the core lane's file); drop this type and the casts when it is
type WithKeys = UpRoughTingConfig & { keys?: Partial<Record<TingKeysControl, number>> };

export function tingKeys(config: UpRoughTingConfig): TingKeys {
  const k = (config as WithKeys).keys ?? {};
  const at = (c: TingKeysControl): number => Math.min(TING_KEYS_RANGES[c][1], Math.max(TING_KEYS_RANGES[c][0], Math.round(k[c] ?? 0) || 0));
  return { on: at('on') === 1, pad: at('pad'), scale: at('scale'), key: at('key'), octave: at('octave') };
}

export function withTingKeys(config: UpRoughTingConfig, change: Partial<TingKeys>): UpRoughTingConfig {
  const now = tingKeys(config), next = tingKeys({ ...config, keys: { ...now, ...change, on: Number(change.on ?? now.on) } } as WithKeys);
  if ((Object.keys(now) as TingKeysControl[]).every((c) => now[c] === next[c])) return config;
  return { ...config, keys: { ...next, on: Number(next.on) } } as WithKeys;
}

/** `position` 0..1 over the range of a Keys control: the MIDI route. */
export function withTingKeysPosition(config: UpRoughTingConfig, control: TingKeysControl, position: number): UpRoughTingConfig {
  const [min, max] = TING_KEYS_RANGES[control], value = Math.round(min + Math.min(1, Math.max(0, position)) * (max - min));
  return withTingKeys(config, control === 'on' ? { on: value === 1 } : { [control]: value });
}

/** The root with its octave, named as the pattern grid names notes: C4 is note 60, where a pad with root 60 sounds as it is. */
export const tingKeysRootName = (keys: TingKeys): string => `${TING_KEY_NAMES[keys.key]}${4 + keys.octave}`;

/**
 * The note of a pad place in Keys mode (0..11, lowest first: Dot 0 Enter 1 2 3 4 5 6 7 8 9). Pad 1 is the root, 1 to 8
 * climb the scale (8 is the octave in a scale of seven steps), 9 is the step above, the bottom row the three steps below.
 */
export function tingScaleNote(keys: TingKeys, place: number): number {
  const steps = TING_SCALES[keys.scale].steps, degree = place - ROOT_PLACE, octave = Math.floor(degree / steps.length);
  const note = TING_KEYS_MIDDLE + keys.key + 12 * keys.octave + 12 * octave + steps[degree - octave * steps.length];
  return Math.min(127, Math.max(0, note));
}

/** What a key (MIDI number) of the keyboard, a MIDI keyboard or a front pad plays: in Keys mode the Keys pad at that note, in all twelve tones. Null: Keys is off, the key is a pad. */
export function tingPlayed(config: UpRoughTingConfig, midi: number): { pad: number; pitch: number } | null {
  const keys = tingKeys(config);
  return keys.on ? { pad: keys.pad, pitch: Math.min(127, Math.max(0, Math.round(midi))) } : null;
}

/**
 * What record mode writes for a played key (a note value of the grid): in Keys mode the pad as the note and the key as
 * effect K, so nobody types the pitch. With Keys off the note is the pad, and a K the cell held before goes.
 * `asPad`: the note is the pad itself also in Keys mode, as the pads of the desktop view play.
 * shortcut: K goes into the first effect column and replaces what is there; choose a free column when that is reported
 */
export function tingNotePatch(config: UpRoughTingConfig, noteValue: number, effectNow?: number, asPad = false): Pick<TrackerCell, 'note'> & Partial<Pick<TrackerCell, 'effTyp' | 'eff'>> {
  const midi = noteValueToMidi(noteValue), key = midi === null || asPad ? null : tingPlayed(config, midi);
  if (key) return { note: midiToNoteValue(UP_ROUGH_TING_FIRST_NOTE + key.pad), effTyp: TING_FX.key, eff: key.pitch };
  return effectNow === TING_FX.key ? { note: noteValue, effTyp: 0, eff: 0 } : { note: noteValue };
}

/** The key a pattern row gives its pad note: the K effect of any effect column. None: the pad plays at its own pitch. */
export function tingRowPitch(row: TrackerCell): number | undefined {
  const columns = [[row.effTyp, row.eff], [row.effTyp2, row.eff2], [row.effTyp3, row.eff3], [row.effTyp4, row.eff4],
    [row.effTyp5, row.eff5], [row.effTyp6, row.eff6], [row.effTyp7, row.eff7], [row.effTyp8, row.eff8]];
  const k = columns.find(([typ]) => typ === TING_FX.key);
  return k ? Math.min(127, k[1] ?? 0) : undefined;
}
