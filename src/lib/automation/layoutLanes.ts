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

/** Every knob but the volume makes these start again, or reaches only their next build. */
const VOLUME_ONLY: ReadonlySet<string> = new Set([
  'Sampler', 'Player', 'GranularSynth', 'DrumKit', 'Wavetable', 'DrumMachine', 'Odin2', 'Surge', 'Vital',
]);

/** Knobs the live update of a Tone.js synth does not read (its applyConfig in the synth factories). */
const NEXT_BUILD_ONLY: Readonly<Record<string, RegExp>> = {
  PolySynth: /^polySynth\./,
  ChipSynth: /^chipSynth\.(sampleRate|vibrato\.)/,
  PWMSynth: /^pwmSynth\.(pulseWidth|oscillators|detune|filter\.envelopeAmount|filter\.keyTracking|filterEnvelope\.)/,
  StringMachine: /^stringMachine\.sections\./,
  FormantSynth: /^formantSynth\.(vowelMorph\.|formants\.|brightness)/,
};

/** Why the running synth cannot follow this knob, or null when it can. */
export function knobLaneRefusal(synthType: string, path: string): string | null {
  if (isWholeSongSynth(synthType)) return 'one shared player renders the whole song';
  if (path === 'pan') return 'no engine reads the instrument pan while it plays';
  if (path === 'volume') return null;
  if (VOLUME_ONLY.has(synthType)) return 'the synth has no live update for its panel';
  if (synthType.startsWith('Furnace') && !path.startsWith('furnace.')) return 'the Furnace update does not read this block';
  if (NEXT_BUILD_ONLY[synthType]?.test(path)) return 'the synth reads it only when it is built';
  return null;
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
    const path = control.key.startsWith('~') ? control.key.slice(1) : [layout.configKey, control.key].filter(Boolean).join('.');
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
