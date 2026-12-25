/**
 * toneParameterPath - where a named parameter of a Tone.js instrument lives in its InstrumentConfig.
 *
 * Tone's own `set()` takes an options object and silently ignores `set(name, value)`, so a lane, a MIDI knob or the
 * drum pad stick cannot reach these synths the way it reaches a DevilboxSynth. They all go through here instead: a
 * lane name (`monosynth.filter.frequency`) plus a value becomes a config edit, and the config reaches the voice through
 * the same options builder the editor uses (toneSynthKnobs, or the factory wrapper's applyConfig).
 */
import type { InstrumentConfig } from '@typedefs/instrument';
import {
  DEFAULT_CHIP_SYNTH, DEFAULT_FORMANT_SYNTH, DEFAULT_ORGAN, DEFAULT_PWM_SYNTH, DEFAULT_STRING_MACHINE,
  DEFAULT_SUPERSAW, DEFAULT_WOBBLE_BASS,
} from '@/types/instrument';
import { getNKSParametersForSynth } from '@/midi/performance/synthParameterMaps';
import { WOBBLE_SYNC_STEPS } from '@/lib/automation/laneSteps';
import { TONE_KNOB_SYNTH_TYPES } from './toneSynthKnobs';
import { knobLane, knobLanes, type KnobLane } from '@/lib/automation/layoutLanes';

type Path = readonly string[];
type Node = Record<string, unknown>;

/** Synths whose factory wrapper takes its own config block through applyConfig: the block and its defaults. */
export const TONE_BLOCK_SYNTHS: Readonly<Record<string, { key: keyof InstrumentConfig; defaults: unknown }>> = {
  SuperSaw: { key: 'superSaw', defaults: DEFAULT_SUPERSAW },
  Organ: { key: 'organ', defaults: DEFAULT_ORGAN },
  ChipSynth: { key: 'chipSynth', defaults: DEFAULT_CHIP_SYNTH },
  PWMSynth: { key: 'pwmSynth', defaults: DEFAULT_PWM_SYNTH },
  WobbleBass: { key: 'wobbleBass', defaults: DEFAULT_WOBBLE_BASS },
  StringMachine: { key: 'stringMachine', defaults: DEFAULT_STRING_MACHINE },
  FormantSynth: { key: 'formantSynth', defaults: DEFAULT_FORMANT_SYNTH },
};

export const isToneParameterSynth = (synthType: string): boolean =>
  synthType === 'PolySynth' || TONE_KNOB_SYNTH_TYPES.has(synthType) || synthType in TONE_BLOCK_SYNTHS;

const NAMESPACES: ReadonlySet<string> = new Set([
  'monosynth', 'duosynth', 'polysynth', 'fmsynth', 'amsynth', 'membranesynth', 'metalsynth', 'noisesynth', 'plucksynth',
  'supersaw', 'organ', 'chipsynth', 'pwmsynth', 'wobblebass', 'stringmachine', 'formantsynth',
]);

function withoutNamespace(name: string): string {
  const dot = name.indexOf('.');
  return dot > 0 && NAMESPACES.has(name.slice(0, dot).toLowerCase()) ? name.slice(dot + 1) : name;
}

interface Target { paths: Path[]; stored: (value: number) => unknown }

const same = (v: number): number => v;
const ms = (v: number): number => v * 1000;
const percent = (v: number): number => v * 100;
const whole = (v: number): number => Math.round(v);
/** The lane's waveform list; Tone's Pulse at its resting width is a square, and the config has no pulse type. */
const WAVES = ['sine', 'square', 'sawtooth', 'triangle', 'square'] as const;
const NOISES = ['white', 'pink', 'brown'] as const;
const VOWELS = ['A', 'E', 'I', 'O', 'U'] as const;
const pick = (list: readonly string[]) => (v: number): string => list[Math.max(0, Math.min(list.length - 1, Math.round(v)))];

const at = (path: string, stored: Target['stored'] = same): Target => ({ paths: [path.split('.')], stored });
const envelopeStage = (key: string): Target | null => {
  const m = /^(envelope|modulationEnvelope)\.(attack|decay|sustain|release)$/.exec(key);
  return m ? at(key, m[2] === 'sustain' ? percent : ms) : null;
};

const BLOCK_TARGETS: Record<string, Record<string, Target>> = {
  SuperSaw: {
    detune: at('detune'), mix: at('mix', percent), voices: at('voices', whole),
    'filter.cutoff': at('filter.cutoff'), 'filter.frequency': at('filter.cutoff'), 'filter.resonance': at('filter.resonance', percent),
  },
  Organ: {
    ...Object.fromEntries(Array.from({ length: 9 }, (_, i) => [`drawbar${i + 1}`, at(`drawbars.${i}`, (v) => v * 8)])),
    percussion: at('percussion.enabled', (v) => v >= 0.5),
    vibrato: at('vibrato.depth', percent), keyClick: at('keyClick', percent),
  },
  ChipSynth: {
    // Square, two narrower pulses, triangle, noise: the voice has one pulse, and its width is the duty knob's
    waveform: at('channel', pick(['pulse1', 'pulse2', 'pulse2', 'triangle', 'noise'])),
    // 1-48 is in the editor's range for each of its speed units
    arpSpeed: at('arpeggio.speed', (v) => Math.round(1 + v * 47)),
  },
  PWMSynth: {
    'lfo.rate': at('pwmRate'), 'lfo.depth': at('pwmDepth', (v) => v * 200),
    'filter.cutoff': at('filter.cutoff'), 'filter.resonance': at('filter.resonance', percent),
  },
  WobbleBass: {
    'lfo.rate': at('wobbleLFO.rate'), 'lfo.depth': at('wobbleLFO.amount', percent),
    'filter.cutoff': at('filter.cutoff'), 'filter.resonance': at('filter.resonance', percent), distortion: at('distortion.drive', percent),
    'lfo.sync': at('wobbleLFO.sync', pick(WOBBLE_SYNC_STEPS)), 'lfo.pitch': at('wobbleLFO.pitchAmount'),
    'lfo.fm': at('wobbleLFO.fmAmount', percent), 'lfo.phase': at('wobbleLFO.phase'),
    'osc1.level': at('osc1.level', percent), 'osc1.detune': at('osc1.detune'),
    'osc2.level': at('osc2.level', percent), 'osc2.detune': at('osc2.detune'), 'sub.level': at('sub.level', percent),
    'fm.amount': at('fm.amount', percent), 'fm.ratio': at('fm.ratio'), 'fm.envelope': at('fm.envelope', percent),
    'unison.voices': at('unison.voices', whole), 'unison.detune': at('unison.detune'), 'unison.stereoSpread': at('unison.stereoSpread', percent),
    'filter.drive': at('filter.drive', percent), 'filter.keyTracking': at('filter.keyTracking', percent),
    'filterEnvelope.amount': at('filterEnvelope.amount', percent), 'filterEnvelope.attack': at('filterEnvelope.attack', ms),
    'filterEnvelope.decay': at('filterEnvelope.decay', ms), 'filterEnvelope.sustain': at('filterEnvelope.sustain', percent),
    'filterEnvelope.release': at('filterEnvelope.release', ms), 'distortion.tone': at('distortion.tone', percent),
    'formant.morph': at('formant.morph', percent), 'formant.lfo': at('formant.lfoAmount', percent),
  },
  StringMachine: {
    ensemble: at('ensemble.depth', percent),
    // The factory's cutoff is 2000 Hz + brightness * 80 Hz.
    'filter.cutoff': at('brightness', (v) => Math.max(0, Math.min(100, (v - 2000) / 80))),
    'envelope.attack': at('attack', ms), 'envelope.release': at('release', ms),
  },
  FormantSynth: { vowel: at('vowel', pick(VOWELS)) },
};

const FILTER_TYPES: ReadonlySet<string> = new Set(['Synth', 'PolySynth', 'MonoSynth', 'DuoSynth', 'FMSynth', 'ToneAM']);

function coreTarget(synthType: string, key: string): Target | null {
  const parameter = (...keys: string[]): Path[] => keys.map((k) => ['parameters', k]);
  if (key === 'filter.frequency' || key === 'filter.Q') {
    if (!FILTER_TYPES.has(synthType)) return null;
    if (synthType === 'DuoSynth') return { paths: parameter(`voice0.${key}`, `voice1.${key}`), stored: same };
    return at(synthType === 'MonoSynth' && key === 'filter.frequency' ? 'filterEnvelope.baseFrequency' : key);
  }
  if (key === 'filterEnvelope.amount') return at('filterEnvelope.octaves', (v) => v * 8);
  if (key === 'oscillator.type') return at(key, pick(WAVES));
  if (key === 'oscillator.detune') return at(key);
  if (key === 'noise.type') return { paths: parameter(key), stored: pick(NOISES) };
  if (key.endsWith('.oscillator.type')) return { paths: parameter(key), stored: pick(WAVES) };
  if (key === 'voice0.envelope.attack') return { paths: parameter(key), stored: ms };
  if (synthType === 'MembraneSynth' && key === 'envelope.sustain') return { paths: parameter('sustain'), stored: same };
  const stage = envelopeStage(key);
  if (stage) return stage;
  // A new voice count rebuilds the synth, and the note sets a metal synth's frequency: neither is a live value.
  if (key === 'maxPolyphony' || key === 'frequency') return null;
  if ((key === 'harmonicity' || key === 'modulationIndex') && (synthType === 'FMSynth' || synthType === 'ToneAM')) {
    return key === 'modulationIndex' && synthType === 'ToneAM' ? null : at(key);
  }
  return { paths: parameter(key), stored: same };
}

const ALIASES: Record<string, string> = { cutoff: 'filter.frequency', vibratoDepth: 'vibrato' };
const FALLBACK_RANGES: Record<string, readonly [number, number]> = { 'filter.frequency': [20, 20000], 'filter.Q': [0, 20], keyClick: [0, 1] };

interface Address extends Target { range: readonly [number, number]; log?: true }

/** The lane's own unit (Hz, seconds, 0-1) at a 0-1 place in its range. */
const inRange = ({ range: [min, max], log }: Address, v: number): number => (log ? min * (max / min) ** v : min + v * (max - min));

function addressOf(synthType: string, name: string): Address | null {
  if (!isToneParameterSynth(synthType)) return null;
  const knob = knobLane({ synthType: synthType as InstrumentConfig['synthType'] }, name);
  if (knob) return { paths: [knob.path], stored: same, range: [knob.min, knob.max] };
  const raw = withoutNamespace(name);
  const params = getNKSParametersForSynth(synthType as InstrumentConfig['synthType']);
  const listed = (key: string) => params.find((p) => withoutNamespace(p.id) === key);
  let key = listed(raw) ? raw : ALIASES[raw] ?? raw;
  if (key === 'resonance' && !listed(key)) key = 'filter.Q';
  if (key === 'volume') return { paths: [['volume']], stored: (v) => -40 + v * 40, range: [0, 1] };
  const definition = listed(key);
  const range = definition ? [definition.min, definition.max] as const : FALLBACK_RANGES[key];
  const block = TONE_BLOCK_SYNTHS[synthType];
  if (block) {
    const inner = BLOCK_TARGETS[synthType][key] ?? (key === 'filter.Q' ? BLOCK_TARGETS[synthType]['filter.resonance'] : null) ?? envelopeStage(key);
    if (!inner) return null;
    // A block's resonance is a 0-1 value, whichever name asks for it.
    return { paths: inner.paths.map((p) => [String(block.key), ...p]), stored: inner.stored, range: key === 'filter.Q' ? [0, 1] : range ?? [0, 1], log: definition?.log };
  }
  if (!range) return null;
  const target = coreTarget(synthType, key);
  return target && { ...target, range };
}

/** The config with the block a wrapper reads, and the static filter, filled in, so that an edit never leaves half of one. */
function withDefaults(config: InstrumentConfig, path: Path): Node {
  const root = config as unknown as Node;
  const block = TONE_BLOCK_SYNTHS[config.synthType];
  if (block && path[0] === block.key) return { ...root, [block.key]: { ...(block.defaults as Node), ...(root[block.key] as Node | undefined) } };
  if (path[0] === 'filter' && !config.filter) return { ...root, filter: { type: 'lowpass', frequency: 20000, Q: 1, rolloff: -12 } };
  return root;
}

function replaced(node: unknown, path: Path, value: unknown): unknown {
  if (path.length === 0) return value;
  const [head, ...rest] = path;
  if (Array.isArray(node)) return node.map((item, i) => (String(i) === head ? replaced(item, rest, value) : item));
  const object = (node ?? {}) as Node;
  return { ...object, [head]: replaced(object[head], rest, value) };
}

const read = (node: unknown, path: Path): unknown => path.reduce<unknown>((n, key) => (n as Node | undefined)?.[key], node);

/**
 * The config edit for a named parameter: top-level keys only, each whole. `value` is 0-1 over the lane's range, or a
 * value in the lane's own unit (Hz, seconds, 0-1) with `unit: 'lane'`. Null when the synth has no such live parameter.
 */
export function toneParameterEdit(
  config: InstrumentConfig, name: string, value: number, unit: 'normalized' | 'lane' = 'normalized',
): Partial<InstrumentConfig> | null {
  const address = addressOf(config.synthType, name);
  if (!address || !Number.isFinite(value)) return null;
  const stored = address.stored(unit === 'lane' ? value : inRange(address, Math.max(0, Math.min(1, value))));
  let next: unknown = config;
  for (const path of address.paths) next = replaced(withDefaults(next as InstrumentConfig, path), path, stored);
  return Object.fromEntries(address.paths.map((path) => [path[0], (next as Node)[path[0]]])) as Partial<InstrumentConfig>;
}

/** The 0-1 input that `forward` turns into `target`, for a monotonic `forward`; the middle of the step where it has steps. */
export function normalizedFor(forward: (normalized: number) => number, target: number): number {
  if (forward(0) === target) return 0;
  if (forward(1) === target) return 1;
  const rising = forward(1) >= forward(0);
  const edge = (before: (value: number) => boolean): number => {
    let lo = 0;
    let hi = 1;
    for (let i = 0; i < 40; i++) {
      const mid = (lo + hi) / 2;
      if (before(forward(mid))) lo = mid;
      else hi = mid;
    }
    return (lo + hi) / 2;
  };
  const start = edge((value) => (rising ? value < target : value > target));
  const end = edge((value) => (rising ? value <= target : value >= target));
  return Math.round(((start + end) / 2) * 1e6) / 1e6;
}

/** The 0-1 lane value of what the config stores for `name`; null when the config holds no such value. */
export function toneParameterValue(config: InstrumentConfig, name: string): number | null {
  const address = addressOf(config.synthType, name);
  if (!address) return null;
  const stored = read(config, address.paths[0]);
  if (stored === undefined) return null;
  const [min, max] = address.range;
  const forward = (v: number) => address.stored(inRange(address, v));
  if (typeof stored === 'number') return normalizedFor((v) => Number(forward(v)), stored);
  const steps = Math.max(1, Math.round(max - min));
  return Array.from({ length: steps + 1 }, (_, i) => i / steps).find((v) => forward(v) === stored) ?? null;
}

/** The panel knobs of a Tone.js synth that none of its named parameters covers. */
export const toneKnobLanes = (synthType: InstrumentConfig['synthType']): KnobLane[] =>
  knobLanes({ synthType }).filter(({ path }) => toneParameterAtPath(synthType, path.join('.')) === null);

/** The lanes whose value differs between two configs of one instrument, with the 0-1 value the lane needs. */
export function toneParameterMoves(prev: InstrumentConfig, next: InstrumentConfig): Array<{ param: string; value: number }> {
  if (!isToneParameterSynth(next.synthType)) return [];
  const moves: Array<{ param: string; value: number }> = [];
  for (const definition of [...getNKSParametersForSynth(next.synthType), ...toneKnobLanes(next.synthType)]) {
    const address = addressOf(next.synthType, definition.id);
    if (!address) continue;
    const after = read(next, address.paths[0]);
    if (after === undefined || after === read(prev, address.paths[0])) continue;
    const value = toneParameterValue(next, definition.id);
    if (value !== null) moves.push({ param: definition.id, value });
  }
  return moves;
}

const lanesAtPaths = new Map<string, Map<string, string>>();

/** The lane name of the knob that stores its value at `path` (dotted, from the config root); null when it has none. */
export function toneParameterAtPath(synthType: string, path: string): string | null {
  let lanes = lanesAtPaths.get(synthType);
  if (!lanes) {
    lanes = new Map();
    for (const definition of isToneParameterSynth(synthType) ? getNKSParametersForSynth(synthType as InstrumentConfig['synthType']) : []) {
      const at = addressOf(synthType, definition.id)?.paths[0].join('.');
      if (at !== undefined && !lanes.has(at)) lanes.set(at, definition.id);
    }
    lanesAtPaths.set(synthType, lanes);
  }
  return lanes.get(path) ?? null;
}
