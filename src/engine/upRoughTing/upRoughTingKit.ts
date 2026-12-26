/**
 * upRoughTingKit.ts - reads and changes what an Up Rough Ting instrument stores: control values, and sounds on pads.
 * Used by the front, the MIDI routes and the synth. Nothing here makes sound.
 */
import { bytesToBase64 } from '@/lib/persistence/typedJson';
import { UP_ROUGH_TING_BLOCKS, UP_ROUGH_TING_PARAMS, type UpRoughTingBlock, type UpRoughTingConfig, type UpRoughTingParam, type UpRoughTingSound } from './upRoughTingParams';
import type { TingPack, TingPackProject, TingPackSound } from './upRoughTingPacks';

/** Pads in a group: lowest note first, dot 0 ENTER 1 2 3 4 5 6 7 8 9. */
export const TING_GROUP_PADS = 12;
/**
 * The keys 7 8 9 4 5 6 1 2 3 dot 0 ENTER, as places in the group. A project file counts its pads in the same order: p01 is
 * key 7, p10 the lowest pad. From Kevin Morrill, ep-series-sysex (MIT), docs/midi-reference.md; the files cannot prove it.
 */
export const TING_KEY_PLACES: readonly number[] = [9, 10, 11, 6, 7, 8, 3, 4, 5, 0, 1, 2];
const MAX_SOUND = 999;

export const tingParam = (block: UpRoughTingBlock, key: string): UpRoughTingParam | undefined =>
  UP_ROUGH_TING_PARAMS[block]?.find((p) => p.key === key);

export function tingValue(config: UpRoughTingConfig, block: UpRoughTingBlock, index: number, key: string): number {
  return config[block]?.[index]?.[key] ?? tingParam(block, key)?.def ?? 0;
}

const bytesIn = (base64: string): number => base64.length / 4 * 3 - (base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0);
const framesOf = (sound: UpRoughTingSound): number => Math.floor(bytesIn(sound.pcm) / 2 / sound.channels);

export const tingSoundOf = (config: UpRoughTingConfig, pad: number): UpRoughTingSound | undefined =>
  config.sounds?.find((s) => s.number === tingValue(config, 'pad', pad, 'sound'));

/** The range a knob turns through. Trim ends where the sound of the pad ends. */
export function tingRange(config: UpRoughTingConfig, block: UpRoughTingBlock, index: number, key: string): [min: number, max: number] {
  if (block === 'pad' && (key === 'trimStart' || key === 'trimLength')) {
    const sound = tingSoundOf(config, index);
    return [0, sound ? framesOf(sound) : 0];
  }
  const p = tingParam(block, key);
  return p ? [p.min, p.max] : [0, 0];
}

export function withTingValue(config: UpRoughTingConfig, block: UpRoughTingBlock, index: number, key: string, value: number): UpRoughTingConfig {
  const p = tingParam(block, key);
  if (!p || !(index >= 0 && index < UP_ROUGH_TING_BLOCKS[block]) || !Number.isFinite(value)) return config;
  const whole = Math.min(p.max, Math.max(p.min, Math.round(value)));
  return { ...config, [block]: { ...config[block], [index]: { ...config[block]?.[index], [key]: whole } } };
}

/** `position` 0..1 over the range of the control. */
export function withTingPosition(config: UpRoughTingConfig, block: UpRoughTingBlock, index: number, key: string, position: number): UpRoughTingConfig {
  const [min, max] = tingRange(config, block, index, key);
  return withTingValue(config, block, index, key, min + Math.min(1, Math.max(0, position)) * (max - min));
}

export function tingPosition(config: UpRoughTingConfig, block: UpRoughTingBlock, index: number, key: string): number {
  const [min, max] = tingRange(config, block, index, key);
  return max > min ? Math.min(1, Math.max(0, (tingValue(config, block, index, key) - min) / (max - min))) : 0;
}

/** The pack that is open on an instrument, with the sound number each of its sounds has there. */
export interface OpenTingPack { pack: TingPack; numbers: readonly number[] }

/** A sound the instrument already holds keeps its number; the rest take the number of the pack, or the next free one. 0: no number left. */
export function numberTingPack(config: UpRoughTingConfig, pack: TingPack): OpenTingPack {
  const stored = config.sounds ?? [];
  const taken = new Set(stored.map((s) => s.number));
  const numbers = pack.sounds.map((sound) => {
    const same = stored.find((s) => s.name === sound.name && s.rate === sound.rate && s.channels === sound.channels && framesOf(s) === sound.frames);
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
    attack: sound.attack, release: sound.release, sampleTempo: sound.tempo && sound.tempo * 100, timeMode: sound.followsTempo ? 1 : undefined,
  };
  return Object.fromEntries(Object.entries(given).flatMap(([key, value]) => {
    const p = tingParam('pad', key)!;
    // Outside our range is not the file's value any more: the pad keeps its own
    return value !== undefined && Math.round(value) >= p.min && Math.round(value) <= p.max ? [[key, Math.round(value)]] : [];
  }));
}

function littleEndianBase64(frames: Int16Array): string {
  const view = new DataView(new ArrayBuffer(frames.length * 2));
  frames.forEach((v, i) => view.setInt16(i * 2, v, true));
  return bytesToBase64(new Uint8Array(view.buffer));
}

/** Puts a sound on a pad. Its settings come from the pack; what the sound before it brought goes, what the user turned stays. */
export function withTingSound(config: UpRoughTingConfig, pad: number, number: number, open?: OpenTingPack | null): UpRoughTingConfig {
  const at = open && number ? open.numbers.indexOf(number) : -1;
  let sounds = config.sounds ?? [];
  if (number && !sounds.some((s) => s.number === number)) {
    if (at < 0) return config;
    const { name, rate, channels } = open!.pack.sounds[at];
    sounds = [...sounds, { number, name, rate, channels, pcm: littleEndianBase64(open!.pack.read(at)) }];
  }
  const { trimStart: _start, trimLength: _length, ...kept } = config.pad?.[pad] ?? {};
  const before = open ? open.numbers.indexOf(kept.sound ?? 0) : -1;
  if (before >= 0) for (const [key, value] of Object.entries(padValuesOf(open!.pack.sounds[before]))) if (kept[key] === value) delete kept[key];
  const pads = { ...config.pad, [pad]: { ...kept, ...(at >= 0 && padValuesOf(open!.pack.sounds[at])), sound: number } };
  // A sound no pad plays stays only when the open pack cannot give it again
  const used = new Set(Object.values(pads).map((p) => p.sound));
  sounds = sounds.filter((s) => used.has(s.number) || !open?.numbers.includes(s.number));
  return { ...config, pad: pads, sounds };
}

/**
 * A project of a .pak on the pads: each pad gets the sound the project names for it, with the sound's own settings, and the
 * other pads become empty.
 */
export function withTingProject(config: UpRoughTingConfig, open: OpenTingPack, project: TingPackProject): UpRoughTingConfig {
  let next = config;
  for (let filePad = 0; filePad < UP_ROUGH_TING_BLOCKS.pad; filePad++) {
    const own = project.pads.find((p) => p.pad === filePad)?.sound;
    const key = filePad % TING_GROUP_PADS, pad = filePad - key + TING_KEY_PLACES[key];
    const at = own ? open.pack.sounds.findIndex((s) => s.number === own) : -1;
    next = withTingSound(next, pad, at >= 0 ? open.numbers[at] : 0, open);
  }
  return next;
}

/** The sounds a pad can get: those of the instrument and of the open pack, by number. What a file does not say is not there. */
export interface TingListSound { number: number; name: string; seconds: number; loop?: boolean; tempo?: number }
export function listTingSounds(config: UpRoughTingConfig, open?: OpenTingPack | null): TingListSound[] {
  const all = new Map<number, TingListSound>();
  for (const s of config.sounds ?? []) all.set(s.number, { number: s.number, name: s.name, seconds: framesOf(s) / s.rate });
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

/** What opening a pack did: the kit after it, the pad the front now chooses, and what the user must be told. */
export interface TingPackLoad { config: UpRoughTingConfig; pad: number; notices: string[] }

/** The four groups: the one source of their names. */
export const TING_GROUP_NAMES = ['Drums', 'Bass', 'Chords', 'Shots'] as const;
/** By letter and name, as the front, the display and the messages call them: A Drums, B Bass, C Chords, D Shots. */
export const TING_GROUP_LABELS: readonly string[] = TING_GROUP_NAMES.map((name, i) => `${'ABCD'[i]} ${name}`);
const TO_THE_LIST = 'Press Sound twice for the list of sounds, or Minus and Plus, to put a sound of the pack on a pad.';

/**
 * One sound goes on the chosen pad. A pack goes on the empty pads of the chosen pad's group, lowest note first. When that group
 * is full it goes on the next group that is all empty, or else the next with an empty pad. No pad is written over.
 */
export function loadTingPack(config: UpRoughTingConfig, pad: number, open: OpenTingPack): TingPackLoad {
  const numbers = open.numbers.filter((n) => n > 0);
  if (numbers.length === 1) return { config: withTingSound(config, pad, numbers[0], open), pad, notices: [] };
  const groups = UP_ROUGH_TING_BLOCKS.pad / TING_GROUP_PADS, chosen = Math.floor(pad / TING_GROUP_PADS);
  const emptyOf = (group: number): number[] =>
    Array.from({ length: TING_GROUP_PADS }, (_, i) => group * TING_GROUP_PADS + i).filter((p) => !tingValue(config, 'pad', p, 'sound'));
  const order = Array.from({ length: groups }, (_, i) => (chosen + i) % groups);
  const group = emptyOf(chosen).length ? chosen
    : order.find((g) => emptyOf(g).length === TING_GROUP_PADS) ?? order.find((g) => emptyOf(g).length);
  if (group === undefined) return { config, pad, notices: [`All ${UP_ROUGH_TING_BLOCKS.pad} pads hold a sound, so no sound of the pack is on a pad. ${TO_THE_LIST}`] };
  const empty = emptyOf(group);
  const notices = group === chosen ? [] : [`Group ${TING_GROUP_LABELS[chosen]} is full: the pack is on group ${TING_GROUP_LABELS[group]}.`];
  const left = numbers.slice(empty.length).map((n) => open.pack.sounds[open.numbers.indexOf(n)].name);
  if (left.length) {
    notices.push(`${left.length} ${left.length === 1 ? 'sound' : 'sounds'} of the pack found no empty pad in group ${TING_GROUP_LABELS[group]}${left.length <= 3 ? `: ${left.join(', ')}` : ''}. ${TO_THE_LIST}`);
  }
  return {
    config: empty.reduce((c, p, i) => (i < numbers.length ? withTingSound(c, p, numbers[i], open) : c), config),
    pad: group * TING_GROUP_PADS + pad % TING_GROUP_PADS, notices,
  };
}
