/**
 * Where macros and modulators stand now, for every instrument that has some, and the sum they give on each sounding
 * instance. Imports no store and no engine: ToneEngine, SynthParameterUpdates and AutomationPlayer all read it.
 * An instrument without macros never gets an entry here, so nothing about it changes.
 */
import * as Tone from 'tone';
import type { InstrumentConfig } from '@typedefs/instrument';
import { MACRO_PREFIX, macroParameter, type InstrumentModulators, type ModulationSource } from '@typedefs/instrument/modulators';
import { getManualOverrideManager } from '../ManualOverrideManager';
import { TONE_BLOCK_SYNTHS, toneParameterEdit, toneParameterValue } from '../tone/toneParameterPath';
import { modulatedValue, modulationOffset, modulationTravel, modulatorOutput, quantise, sourceCyclesPerSecond } from './modulationSum';

/** The song's clock and tempo; tests put their own here. */
export const modulationClock = {
  now: (): number => Tone.immediate(),
  bpm: (): number => Tone.getTransport().bpm.value,
};

interface LaneValue { value: number; followsKnob: boolean }

/** One sounding instance of a modulated instrument. */
interface Instance {
  id: number;
  /** The stored config last seen, and the config that counts: the same, or a knob drag the store has not written yet. */
  stored: InstrumentConfig;
  config: InstrumentConfig;
  lanes: Map<string, LaneValue>;
  /** Last value sent per parameter. */
  sent: Map<string, number>;
  /** Note starts on the audio clock; a note scheduled ahead waits behind the sounding one. */
  notes: number[];
}

const instances = new Map<object, Instance>();
/** Per instrument and source: where its clock stood, and when. */
const phases = new Map<string, { cycles: number; at: number }>();
const macroLanes = new Map<string, LaneValue>();
const key = (instrumentId: number, name: string): string => `${instrumentId}|${name}`;

/** Filled in by modulationRuntime: the instruments that have routes, and what to do when one of them starts a note. */
export const modulationLinks: {
  instruments: ReadonlySet<number>;
  refresh: ((instrumentId: number) => void) | null;
  /** The stored value of a knob that is not on a Tone.js synth. */
  knobOf: ((parameter: string, config: InstrumentConfig) => number | null) | null;
} = { instruments: new Set(), refresh: null, knobOf: null };

const SILENT_KEYS = new Set(['modulators', 'name']);

/** Two configs that sound the same: only their macros, modulators or name differ. */
export function soundsTheSame(a: InstrumentConfig, b: InstrumentConfig): boolean {
  if (a === b) return true;
  const [x, y] = [a, b] as unknown as Array<Record<string, unknown>>;
  return [...new Set([...Object.keys(x), ...Object.keys(y)])].every((k) => SILENT_KEYS.has(k) || x[k] === y[k]);
}

/** The knob as stored, 0..1; a section the song leaves out stands at the synth's own default. Null: it cannot be read. */
export function storedKnob(parameter: string, config: InstrumentConfig): number | null {
  const block = TONE_BLOCK_SYNTHS[config.synthType];
  return toneParameterValue(config, parameter)
    ?? (block ? toneParameterValue({ ...config, [block.key]: block.defaults } as InstrumentConfig, parameter) : null)
    ?? modulationLinks.knobOf?.(parameter, config) ?? null;
}

const laneInForce = (lane: LaneValue | undefined, parameter: string, id: number): number | null =>
  // A hand on the knob wins over a lane that sets the value; a lane that adds or scales moves with the knob.
  lane && (lane.followsKnob || !getManualOverrideManager().isOverridden(parameter, id)) ? lane.value : null;

function cyclesNow(id: number, source: Exclude<ModulationSource, { kind: 'macro' }>, now: number): number {
  const k = key(id, source.id);
  const phase = phases.get(k) ?? { cycles: 0, at: now };
  // Added up step by step, so a new rate or tempo carries on from here instead of jumping.
  if (now >= phase.at || !phases.has(k)) {
    const next = { cycles: phase.cycles + (now - phase.at) * sourceCyclesPerSecond(source, modulationClock.bpm()), at: now };
    phases.set(k, next);
    return next.cycles;
  }
  return phase.cycles;
}

function msSinceNote(notes: number[], now: number): number | null {
  while (notes.length > 1 && notes[1] <= now) notes.shift();
  return notes.length ? (now - notes[0]) * 1000 : null;
}

/** The value of every source of one instrument, for one instance (its own notes start its envelopes). */
function outputs(id: number, modulators: InstrumentModulators, notes: number[]): (source: ModulationSource) => number {
  const now = modulationClock.now();
  const outputOf = (source: ModulationSource): number => {
    if (source.kind !== 'macro') return modulatorOutput(source, cyclesNow(id, source, now), msSinceNote(notes, now));
    const parameter = macroParameter(source.id);
    const base = laneInForce(macroLanes.get(key(id, source.id)), parameter, id) ?? source.value;
    return modulatedValue(base, modulationOffset(modulators, parameter, outputOf));
  };
  return outputOf;
}

/** Note the stored config of an instance and get the one that counts. Unknown instances keep the stored one. */
export function configInForce(instance: object, stored: InstrumentConfig): InstrumentConfig {
  const entry = instances.get(instance);
  if (!entry) return stored;
  if (entry.stored !== stored) {
    if (!soundsTheSame(entry.config, stored)) entry.sent.clear();
    entry.stored = entry.config = stored;
  }
  return entry.config;
}

const routedParameters = (modulators: InstrumentModulators | undefined): string[] =>
  [...new Set((modulators?.routes ?? []).map((r) => r.parameter))].filter((p) => !p.startsWith(MACRO_PREFIX));

/** Every routed knob of one instance with its sum now; knobs that cannot be read are left alone. */
function sums(entry: Instance, config: InstrumentConfig): Array<[string, number]> {
  const { modulators } = config;
  if (!modulators) return [];
  const outputOf = outputs(entry.id, modulators, entry.notes);
  return routedParameters(modulators).flatMap((parameter): Array<[string, number]> => {
    const under = laneInForce(entry.lanes.get(parameter), parameter, entry.id) ?? storedKnob(parameter, config);
    return under === null ? [] : [[parameter, quantise(modulatedValue(under, modulationOffset(modulators, parameter, outputOf)))]];
  });
}

/** `config` with the sums in place of the routed knobs, for one instance. Never stored. */
export function withModulation(instance: object, config: InstrumentConfig): InstrumentConfig {
  const entry = instances.get(instance);
  if (!entry || !config.modulators) return config;
  let live = config;
  for (const [parameter, value] of sums(entry, config)) live = { ...live, ...toneParameterEdit(live, parameter, value) };
  return live;
}

/** A knob drag sends a synth its block before the store has it: put the sums into that block. */
export function withModulationInBlock(instance: object, block: unknown): unknown {
  const entry = instances.get(instance);
  const blockKey = entry && TONE_BLOCK_SYNTHS[entry.config.synthType]?.key;
  if (!entry || !blockKey) return block;
  const before = (entry.config as unknown as Record<string, object | undefined>)[blockKey];
  const config = { ...entry.config, [blockKey]: { ...before, ...(block as object) } } as InstrumentConfig;
  return (withModulationInConfig(instance, config) as unknown as Record<string, unknown>)[blockKey];
}

/** The same for a synth that is sent its whole config. */
export function withModulationInConfig(instance: object, config: InstrumentConfig): InstrumentConfig {
  const entry = instances.get(instance);
  if (!entry) return config;
  entry.config = config;
  entry.sent.clear();
  return withModulation(instance, config);
}

/** What to send an instance now: every routed knob that moved, and the plain value of one whose route is gone. */
export function modulationChanges(instance: object, instrumentId: number, stored: InstrumentConfig): Array<[string, number]> {
  let entry = instances.get(instance);
  if (!entry) {
    if (!stored.modulators?.routes.length) return [];
    instances.set(instance, entry = { id: instrumentId, stored, config: stored, lanes: new Map(), sent: new Map(), notes: [] });
  }
  const config = configInForce(instance, stored);
  const now = sums(entry, config);
  const routed = new Set(routedParameters(config.modulators));
  for (const parameter of [...entry.sent.keys()]) {
    if (routed.has(parameter)) continue;
    entry.sent.delete(parameter);
    const under = laneInForce(entry.lanes.get(parameter), parameter, instrumentId) ?? storedKnob(parameter, config);
    if (under !== null) now.push([parameter, under]);
  }
  const changed = now.filter(([parameter, value]) => entry.sent.get(parameter) !== value);
  for (const [parameter, value] of changed) if (routed.has(parameter)) entry.sent.set(parameter, value);
  return changed;
}

/** A lane gives a knob `value`: the sum to send in its place, or `value` itself where nothing is routed to that knob. */
export function overLane(instance: object, parameter: string, value: number, followsKnob: boolean): number {
  const entry = instances.get(instance);
  if (!entry) return value;
  entry.lanes.set(parameter, { value, followsKnob });
  const sum = sums(entry, entry.config).find(([p]) => p === parameter)?.[1];
  if (sum === undefined) return value;
  entry.sent.set(parameter, sum);
  return sum;
}

/** A lane gives a macro a value. */
export function setMacroLane(instrumentId: number, parameter: string, value: number, followsKnob: boolean): void {
  macroLanes.set(key(instrumentId, parameter.slice(MACRO_PREFIX.length)), { value, followsKnob });
  modulationLinks.refresh?.(instrumentId);
}

/** One lane ended: its knob counts again. */
export function endLane(instrumentId: number | null, parameter: string): void {
  if (instrumentId === null) return;
  if (parameter.startsWith(MACRO_PREFIX)) macroLanes.delete(key(instrumentId, parameter.slice(MACRO_PREFIX.length)));
  for (const entry of instances.values()) if (entry.id === instrumentId) entry.lanes.delete(parameter);
}

/** Playback stopped or jumped: every knob counts again, and what was sent is sent afresh. */
export function endAllLanes(): void {
  macroLanes.clear();
  for (const entry of instances.values()) {
    entry.lanes.clear();
    entry.sent.clear();
  }
}

/** Every clock starts from the place in the song, so the same bar always sounds the same. */
export function alignModulationToSong(instrumentId: number, modulators: InstrumentModulators, songSeconds: number, at: number): void {
  for (const source of modulators.sources) {
    if (source.kind === 'macro') continue;
    phases.set(key(instrumentId, source.id), { cycles: songSeconds * sourceCyclesPerSecond(source, modulationClock.bpm()), at });
  }
}

/** ToneEngine calls this for every note, before the note sounds: envelopes start, and a new instance gets its sums. */
export function modulationNoteOn(instrumentId: number, instance: object, time: number): void {
  if (!modulationLinks.instruments.has(instrumentId)) return;
  if (!instances.has(instance)) modulationLinks.refresh?.(instrumentId);
  const entry = instances.get(instance);
  if (!entry) return;
  entry.notes.push(time);
  if (entry.notes.length > 32) entry.notes.shift();
  modulationLinks.refresh?.(instrumentId);
}

/** Forget instances that no longer exist. */
export function keepOnlyInstances(instrumentId: number, alive: readonly unknown[]): void {
  for (const [instance, entry] of instances) if (entry.id === instrumentId && !alive.includes(instance)) instances.delete(instance);
}

export function forgetInstrument(instrumentId: number): void {
  keepOnlyInstances(instrumentId, []);
  for (const map of [phases, macroLanes]) for (const k of map.keys()) if (k.startsWith(`${instrumentId}|`)) map.delete(k);
}

/** For the bar under a knob: the value under the sum, how far the routes can move it, and where it is now. */
export interface ModulationReading { under: number; low: number; high: number; now: number }

/** Null when nothing is routed to the knob. Works without a sounding instance too. */
export function readModulation(stored: InstrumentConfig, parameter: string): ModulationReading | null {
  const { modulators } = stored;
  if (!modulators?.routes.some((r) => r.parameter === parameter)) return null;
  const entry = [...instances.values()].filter((e) => e.id === stored.id).at(-1);
  const macro = parameter.startsWith(MACRO_PREFIX) ? parameter.slice(MACRO_PREFIX.length) : null;
  const macroBase = (id: string): number => {
    const source = modulators.sources.find((s) => s.id === id);
    return laneInForce(macroLanes.get(key(stored.id, id)), macroParameter(id), stored.id) ?? (source?.kind === 'macro' ? source.value : 0);
  };
  const under = macro !== null ? macroBase(macro)
    : laneInForce(entry?.lanes.get(parameter), parameter, stored.id) ?? storedKnob(parameter, stored);
  if (under === null) return null;
  const outputOf = outputs(stored.id, modulators, entry?.notes ?? []);
  return {
    under, ...modulationTravel(modulators, parameter, under, macroBase),
    now: modulatedValue(under, modulationOffset(modulators, parameter, outputOf)),
  };
}
