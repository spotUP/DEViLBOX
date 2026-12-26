/**
 * An automation lane for every synth panel knob the engine takes live.
 *
 * The panel layouts are the list of knobs, so they are the list of lanes too: name, config path and range come from the
 * knob itself. A parameter that already has a named lane (synthParameterMaps) keeps that one: the callers leave its path
 * out. `knobLaneRefusal` holds the knobs a running engine does not read; they get no lane.
 */
import { getInstrumentLayout } from '@/constants/synthLayouts';
import { isWholeSongSynth } from '@/engine/wholeSongSynths';
import type { InstrumentConfig } from '@typedefs/instrument';
import type { SynthPanelLayout } from '@/types/synthPanel';

export const KNOB_LANE_PREFIX = 'knob.';

export interface KnobLane {
  /** The curve's parameter name: `knob.` plus the config path. */
  id: string;
  path: readonly string[];
  name: string;
  section: string;
  min: number;
  max: number;
  /** What the knob shows while the config holds no value. */
  shown: number;
}

type LayoutOwner = Pick<InstrumentConfig, 'synthType' | 'xrns' | 'parameters'>;

/** These show their own hardware panel, whose controls set the synth's parameters directly; nothing reads the layout's values. */
const OTHER_PANEL: ReadonlySet<string> = new Set(['Odin2', 'Surge', 'Vital']);

/** Panel knobs whose value no sound code reads, neither live nor at a build. */
const UNUSED: Readonly<Record<string, RegExp>> = {
  Sampler: /^sample\.playbackRate/,
  Player: /^sample\.playbackRate/,
  GranularSynth: /^(filter\.|granular\.(?!(grainSize|grainOverlap|detune|playbackRate)$))/,
  DrumMachine: /^drumMachine\.(kick|snare)\.tone$/,
  Synare: /^synare\.noise\.color$/,
};

/** Does the synth ignore this stored setting, so that nothing can be heard from it? */
export const isUnusedSetting = (synthType: string, path: string | null): boolean => path !== null && !!UNUSED[synthType]?.test(path);

/** Knobs each new note takes from the stored sound, which a lane leaves alone. */
const NOTE_START_ONLY: Readonly<Record<string, RegExp>> = {
  Sampler: /^sample\.detune/, Player: /^sample\.detune/, GranularSynth: /^granular\.playbackRate/,
};

/** The config path of a panel control: a key with `~` counts from the instrument, any other from the panel's block. */
const pathOfControl = (layout: SynthPanelLayout, key: string): string =>
  (key.startsWith('~') ? key.slice(1) : [layout.configKey, key].filter(Boolean).join('.'));

/** Why the running synth cannot follow this knob, or null when it can. */
export function knobLaneRefusal(synthType: string, path: string): string | null {
  if (isWholeSongSynth(synthType)) return 'one shared player renders the whole song';
  if (path === 'pan') return 'no engine reads the instrument pan while it plays';
  if (path === 'volume') return null;
  if (OTHER_PANEL.has(synthType)) return 'the synth shows another panel, which does not use this knob';
  if (synthType.startsWith('Furnace') && !path.startsWith('furnace.')) return 'the Furnace update does not read this block';
  if (isUnusedSetting(synthType, path)) return 'no part of the synth uses it';
  if (NOTE_START_ONLY[synthType]?.test(path)) return 'a note takes it from the stored sound when it starts';
  if (path === 'polySynth.voiceCount') return 'the synth reads it only when it is built';
  return null;
}

/** Where a panel control keeps its value, and that value for a 0-1 turn. `stored` is the value it replaces: its kind stays. */
export interface PanelControlValue {
  path: string;
  valueAt: (turn: number, stored: unknown) => number | boolean | string | Record<string, unknown>;
}

/** The panel control with this key, or undefined when the panel the synth shows has none. */
export function panelControl(instrument: LayoutOwner, key: string): PanelControlValue | undefined {
  const layout = OTHER_PANEL.has(instrument.synthType) ? null : getInstrumentLayout(instrument);
  if (!layout) return undefined;
  const control = [...(layout.sections ?? []), ...(layout.tabs ?? []).flatMap((tab) => tab.sections)]
    .flatMap((section) => section.controls)
    .find((c) => c.key === key || c.key === `~${key}`);
  if (!control) return undefined;
  const path = pathOfControl(layout, control.key);
  switch (control.type) {
    case 'toggle':
      return { path, valueAt: (turn, stored) => (typeof stored === 'number' ? Number(turn >= 0.5) : turn >= 0.5) };
    case 'switch3way':
      return { path, valueAt: (turn) => Math.round(turn * 2) };
    case 'select':
      return { path, valueAt: (turn, stored) => {
        const { value } = control.options[Math.round(turn * (control.options.length - 1))];
        return typeof stored === 'number' ? Number(value) : value;
      } };
    default: {
      const { min = 0, max = 1 } = control;
      const whole = control.type === 'knob' && control.step !== undefined && Number.isInteger(control.step) && Number.isInteger(min);
      return { path, valueAt: (turn) => (whole ? Math.round(min + turn * (max - min)) : min + turn * (max - min)) };
    }
  }
}

const lanesOfLayout = new WeakMap<SynthPanelLayout, { synthType: string; lanes: KnobLane[] }>();

/** The lanes of an instrument's panel knobs, in panel order. */
export function knobLanes(instrument: LayoutOwner): KnobLane[] {
  const layout = getInstrumentLayout(instrument);
  if (!layout) return [];
  const cached = lanesOfLayout.get(layout);
  if (cached?.synthType === instrument.synthType) return cached.lanes;
  const tabs = layout.tabs ?? [{ label: '', sections: layout.sections ?? [] }];
  const knobs = tabs.flatMap((tab) => tab.sections.flatMap((section) => section.controls.flatMap((control) => {
    if (control.type !== 'knob' && control.type !== 'slider') return [];
    const path = pathOfControl(layout, control.key);
    const names = [control.label, `${section.label} ${control.label}`, `${tab.label} ${section.label} ${control.label}`];
    return [{ control, path, names, section: section.label }];
  })));
  const lanes = new Map<string, KnobLane>();
  for (const { control, path, names, section } of knobs) {
    if (lanes.has(path) || knobLaneRefusal(instrument.synthType, path)) continue;
    const { min = 0, max = 1 } = control;
    lanes.set(path, {
      id: KNOB_LANE_PREFIX + path,
      path: path.split('.'),
      // The shortest name no other knob of the panel has.
      name: names.find((name, i) => !knobs.some((k) => k.path !== path && k.names[i] === name)) ?? names[2],
      section,
      min,
      max,
      shown: (control.type === 'knob' ? control.defaultValue : undefined) ?? 0.5,
    });
  }
  const result = [...lanes.values()];
  lanesOfLayout.set(layout, { synthType: instrument.synthType, lanes: result });
  return result;
}

export const knobLane = (instrument: LayoutOwner, id: string): KnobLane | undefined =>
  (id.startsWith(KNOB_LANE_PREFIX) ? knobLanes(instrument).find((lane) => lane.id === id) : undefined);

export const readAt = (node: unknown, path: readonly string[]): unknown =>
  path.reduce<unknown>((n, key) => (n as Record<string, unknown> | undefined)?.[key], node);

/** `node` with `value` at `path`; arrays stay arrays. */
export function replacedAt(node: unknown, path: readonly string[], value: unknown): unknown {
  if (path.length === 0) return value;
  const [head, ...rest] = path;
  if (Array.isArray(node)) return node.map((item, i) => (String(i) === head ? replacedAt(item, rest, value) : item));
  const object = (node ?? {}) as Record<string, unknown>;
  return { ...object, [head]: replacedAt(object[head], rest, value) };
}

/** The config with the value the panel shows for each of these knobs that the config does not hold. */
export function withShownKnobs(config: InstrumentConfig, ids: Iterable<string>): InstrumentConfig {
  let next: unknown = config;
  for (const id of ids) {
    const lane = knobLane(config, id);
    if (lane && readAt(next, lane.path) === undefined) next = replacedAt(next, lane.path, lane.shown);
  }
  return next as InstrumentConfig;
}
