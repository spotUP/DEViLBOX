/**
 * The stored form of an instrument preset, and the way back.
 *
 * A preset keeps the whole instrument config except the fields named here, so the settings of a new synth are saved
 * without an edit. The form is plain JSON: presets live in localStorage, in the account and in exported files, and
 * JSON alone would turn sample bytes and SunVox patches into empty objects.
 */

import type { InstrumentConfig, InstrumentMetadata, SampleConfig, SynthType } from '@typedefs/instrument';
import { bytesToBase64, fromTypedJson, toTypedJson } from '@/lib/persistence/typedJson';

export type PresetConfig = Omit<InstrumentConfig, 'id'>;

/** What belongs to the slot in the song, not to the sound: never saved, and a loaded preset leaves it on the instrument. */
const SLOT_KEYS = ['id', 'isLive', 'color', 'manualInstrumentType', 'bridgeSlotId', 'uadeChipRam'] as const satisfies readonly (keyof InstrumentConfig)[];
/** Neither saved nor left standing: a whole song file, and the note that a sample did not load. */
const DROPPED_KEYS = ['uade', 'chiptuneModule', 'loadError'] as const satisfies readonly (keyof InstrumentConfig)[];
/** Import data in `metadata`; the rest of it (envelopes, auto-vibrato, sample tuning, multi-samples) is sound. */
const SLOT_METADATA = [
  'bank', 'emptySound', 'protrekkr303Unit', 'importedFrom', 'preservedSample', 'preservedSynth', 'transformHistory',
  'mlSongData', 'mlInstIdx', 'fpInstrPtr', 'rjpSample', 'soundFactoryInstrument', 'soundFactoryPitch', 'loadedVolume',
  'hippelKeySeq', 'keyNoteShift',
] as const satisfies readonly (keyof InstrumentMetadata)[];
/** Where the sample lies in the loaded song file. */
const SLOT_SAMPLE = ['uadeSamplePtr', 'uadeSampleLength', 'fpInstrPtr', 'fpIsWavetable', 'fpSampleSize'] as const satisfies readonly (keyof SampleConfig)[];
/** Which instrument of the song a slice was cut from; the slice holds its own audio. */
const SLICE_ORIGIN = ['sourceInstrumentId', 'sliceStart', 'sliceEnd'] as const satisfies readonly (keyof SampleConfig)[];
/** Places in the song's file inside a sound block, with the value of a sound that is in no file. */
const SLOT_POSITIONS: readonly [block: keyof InstrumentConfig, key: string, none: number | undefined][] = [
  ['amigaHybrid', 'patch', 0], ['synTracker', 'block', undefined], ['sf2', 'instIndex', 0], ['parameters', 'sonixIndex', 0],
];

/** These play a whole song file, which no preset holds. */
export const SONG_FILE_SYNTHS: ReadonlySet<SynthType> = new Set<SynthType>(['UADESynth', 'ChiptuneModule']);

type Fields = Record<string, unknown>;
const isRecord = (value: unknown): value is Fields =>
  !!value && typeof value === 'object' && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);
const without = (value: object, keys: readonly string[]): Fields => Object.fromEntries(Object.entries(value).filter(([key]) => !keys.includes(key)));
const only = (value: object | undefined, keys: readonly string[]): Fields =>
  Object.fromEntries(Object.entries(value ?? {}).filter(([key, v]) => keys.includes(key) && v !== undefined));

/** `edit` on every plain object in `value`, inner ones first. */
function mapRecords(value: unknown, edit: (record: Fields) => Fields): unknown {
  if (Array.isArray(value)) return value.map((v) => mapRecords(v, edit));
  if (!isRecord(value)) return value;
  return edit(Object.fromEntries(Object.entries(value).map(([key, v]) => [key, mapRecords(v, edit)])));
}

const hasBytes = (record: Fields): boolean => record.audioBuffer instanceof ArrayBuffer && record.audioBuffer.byteLength > 0;

/** The part of an instrument a preset stores, as plain JSON detached from the instrument. */
export function toPresetConfig(instrument: Partial<InstrumentConfig>): PresetConfig {
  const config = without(instrument, [...SLOT_KEYS, ...DROPPED_KEYS]);
  if (instrument.metadata) {
    const metadata = without(instrument.metadata, SLOT_METADATA);
    if (Object.keys(metadata).length > 0) config.metadata = metadata; else delete config.metadata;
  }
  if (instrument.sample) config.sample = without(instrument.sample, [...SLOT_SAMPLE, ...SLICE_ORIGIN]);
  // Cinter renders its PCM from the parameters; the sample is a copy of that.
  if (instrument.parameters?.cinter === 1) delete config.sample;
  // A Sampler plays `sample`; the older address beside it is the same audio a second time.
  if (instrument.synthType === 'Sampler' && instrument.parameters?.sampleUrl && (instrument.sample?.audioBuffer || instrument.sample?.url)) {
    config.parameters = without(instrument.parameters, ['sampleUrl']);
  }
  for (const [block, key, none] of SLOT_POSITIONS) {
    const value = config[block];
    if (isRecord(value) && key in value) config[block] = { ...value, [key]: none };
  }
  // The bytes are what plays; an address beside them is a second copy, or dies with the tab.
  const once = mapRecords(config, (record) => (hasBytes(record) && 'url' in record ? { ...record, url: '' } : record));
  return JSON.parse(JSON.stringify(toTypedJson(once))) as PresetConfig;
}

/** A stored preset as an instrument's fields, sample bytes and typed arrays in place. Also takes presets stored as they were. */
export function fromPresetConfig<C extends object>(config: C): C {
  return mapRecords(fromTypedJson(config), (record) => (hasBytes(record) && record.url === ''
    ? { ...record, url: `data:audio/wav;base64,${bytesToBase64(new Uint8Array(record.audioBuffer as ArrayBuffer))}` } : record)) as C;
}

/**
 * The fields of `current` that stay when the sound `next` replaces it: what belongs to its slot, and the fields every
 * instrument has when the preset (an imported file, say) names none.
 */
export function slotFieldsOf(current: InstrumentConfig, next: Partial<InstrumentConfig>, given: object): Partial<InstrumentConfig> {
  const kept: Fields = only(current, SLOT_KEYS);
  for (const key of ['name', 'effects', 'volume', 'pan'] as const) if (!(key in given)) kept[key] = current[key];
  const metadata = { ...next.metadata, ...only(current.metadata, SLOT_METADATA) };
  if (Object.keys(metadata).length > 0) kept.metadata = metadata;
  if (next.sample) kept.sample = { ...next.sample, ...only(current.sample, SLOT_SAMPLE) };
  for (const [block, key] of SLOT_POSITIONS) {
    const mine = current[block] as Fields | undefined;
    const theirs = next[block] as Fields | undefined;
    if (theirs && mine?.[key] !== undefined) kept[block] = { ...theirs, [key]: mine[key] };
  }
  return kept as Partial<InstrumentConfig>;
}

/**
 * shortcut: localStorage holds about 5 million characters for the whole app, so one preset may take a fifth of it;
 * longer samples need the presets moved to IndexedDB.
 */
const MAX_PRESET_CHARS = 1_000_000;
/** Songs are harvested without being asked, so their presets take less. */
export const MAX_RIPPED_CHARS = 100_000;

/** Why this instrument cannot be saved as a preset without losing its sound, or null. */
export function presetRefusal(synthType: SynthType, config: PresetConfig, maxChars = MAX_PRESET_CHARS): string | null {
  if (SONG_FILE_SYNTHS.has(synthType)) return 'Preset not saved: this instrument plays a whole song file.';
  const text = JSON.stringify(config);
  if (text.includes('"blob:')) return 'Preset not saved: a sample of this instrument exists only until the page closes.';
  if (text.length > maxChars) {
    return `Preset not saved: the sound data takes ${(text.length / 1e6).toFixed(1)} MB, and a preset can hold ${(maxChars / 1e6).toFixed(1)} MB.`;
  }
  return null;
}
