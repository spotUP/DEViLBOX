/**
 * Surge XT patch loading: the single path every Surge patch source uses (file import, a restored song, a user preset).
 * The instrument keeps the whole .fxp file as base64; the WASM wrapper strips the VST2 header and hands the chunk to
 * SurgeSynthesizer::loadRaw through the VSTBridge extension command 'loadPatch' (juce-wasm/surge/SurgeWASM.cpp).
 */
import { dx7SysexFromBase64 as base64ToBytes } from '@engine/dx7/dx7sysex';

/** Key in InstrumentConfig.parameters that holds the .fxp file (base64). */
export const SURGE_PATCH_PARAM_KEY = 'surgePatch';

/** The index of the factory patches shipped with the page (tools/surge-skins.py patches). */
export const SURGE_PATCH_LIBRARY = '/surge/patches/index.json';

/**
 * "Filter 2 Offset Mode" of scene A and B, by engine id: the engine rescales these values (Filter 2 cutoff, envelope
 * amount, keytrack) when the switch changes.
 */
export const SURGE_OFFSET_SWITCHES: Readonly<Record<number, readonly number[]>> = { 315: [314, 318, 319], 588: [587, 591, 592] };

/**
 * Engine id of a step sequencer step (0-1 for -1..1), stored with the knobs: 16 for each of the 12 LFOs of a scene
 * (STEP_PARAM_BASE in juce-wasm/surge/SurgeWASM.cpp).
 */
export const surgeStepId = (scene: number, lfo: number, step: number): number => 100000 + (scene * 12 + lfo) * 16 + step;

const idsAfter = (first: number, count: number): number[] => Array.from({ length: count }, (_, i) => first + i);
/** Every effect slot and oscillator, by the engine id of its type: a new type puts its own start values into these. */
const SURGE_TYPES: Readonly<Record<number, readonly number[]>> = Object.fromEntries([
  ...idsAfter(0, 16).map((slot) => 11 + slot * 13).map((type) => [type, idsAfter(type + 1, 12)]),
  ...[222, 234, 246, 495, 507, 519].map((type) => [type, idsAfter(type + 3, 7)]),
]);
/** A new filter type picks a subtype. */
const SURGE_FILTER_TYPES: Readonly<Record<number, readonly number[]>> = { 306: [307], 312: [313], 579: [580], 585: [586] };
/** Values the engine moves with a switch that keep their meaning: they go in again after it. */
export const SURGE_KEPT_VALUES: Readonly<Record<number, readonly number[]>> = { ...SURGE_OFFSET_SWITCHES, ...SURGE_FILTER_TYPES };

/** The effect type when `id` is the choice of an Airwindows effect (the first value of such a slot). */
export const surgeAirwindowsType = (id: number, valueOf: (id: number) => number | undefined): number | undefined =>
  (SURGE_TYPES[id - 1]?.length === 12 && Math.round((valueOf(id - 1) ?? 0) * 31) === 14 ? id - 1 : undefined);

/** The values that get another meaning when `id` changes: those of a new effect, Airwindows effect or oscillator. */
export const surgeResetValues = (id: number, valueOf: (id: number) => number | undefined): readonly number[] => {
  const airwindows = surgeAirwindowsType(id, valueOf);
  return SURGE_TYPES[id] ?? (airwindows === undefined ? [] : SURGE_TYPES[airwindows].slice(1));
};

/**
 * True when the running engine may start effect `id` on other values than an opened song: Distortion, Conditioner,
 * CHOW and Convolution keep a part of the effect before. Only a new engine then sounds like the saved song.
 */
export const surgeStartsOnOldValues = (id: number, knobs: Record<string, number>): boolean =>
  SURGE_TYPES[id]?.length === 12 && [5, 8, 18, 31].includes(Math.round(knobs[id] * 31)) && !SURGE_TYPES[id].some((moved) => moved in knobs);

/**
 * Knobs to store after an edit. A type changed without values for it (panel, MIDI) leaves those of the type before:
 * they are dropped, as the engine starts the new type on its own values.
 */
export function withoutStaleSurgeKnobs(before: Record<string, number> = {}, after: Record<string, number>): Record<string, number> {
  const stale = Object.keys(after).filter((key) => before[key] !== after[key]).flatMap((key) => {
    const reset = surgeResetValues(Number(key), (id) => after[id]).filter((id) => id in after);
    return reset.every((id) => before[id] === after[id]) ? reset.map(String) : [];
  });
  return stale.length ? Object.fromEntries(Object.entries(after).filter(([key]) => !stale.includes(key))) : after;
}

/** Values by engine id in the order the engine must get them: a switch before the values it rescales. */
export const surgeLoadOrder = <T>(values: Record<string, T>): Array<[string, T]> =>
  Object.entries(values).sort(([a], [b]) => Number(b in SURGE_OFFSET_SWITCHES) - Number(a in SURGE_OFFSET_SWITCHES));

/** Minimal surface of VSTBridgeSynth the loader needs. */
export interface SurgeCommandTarget {
  sendCommand(commandType: string, data?: Uint8Array): Promise<boolean>;
  /** The engine's parameter values by id after 'loadPatch'. */
  readonly patchValues?: readonly number[];
}

interface PatchReading { values: Promise<Record<string, number>>; tell: (values: Record<string, number>) => void }
// By patch, not by synth: an import rebuilds the synth, and the panel shows the patch before the next one exists.
// shortcut: kept for the session (766 numbers a patch); bound it when songs with hundreds of patches exist
const readings = new Map<string, PatchReading>();

function readingOf(fxpBase64: string): PatchReading {
  let reading = readings.get(fxpBase64);
  if (!reading) {
    let tell: PatchReading['tell'] = () => {};
    const values = new Promise<Record<string, number>>((resolve) => { tell = resolve; });
    reading = { values, tell };
    readings.set(fxpBase64, reading);
  }
  return reading;
}

/** The value of every parameter (0-1, by engine id) in a patch, as the engine read it. Settles when a synth has loaded it. */
export const surgePatchValues = (fxpBase64: string): Promise<Record<string, number>> => readingOf(fxpBase64).values;

export async function loadSurgePatch(synth: SurgeCommandTarget, fxpBase64: string): Promise<boolean> {
  const loaded = await synth.sendCommand('loadPatch', base64ToBytes(fxpBase64));
  if (loaded && synth.patchValues) readingOf(fxpBase64).tell(Object.fromEntries(synth.patchValues.entries()));
  return loaded;
}
