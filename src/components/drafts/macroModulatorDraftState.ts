/** Demo state and sums of the macro and modulator draft. Fake clock, no sound, nothing is wired. */

export interface DraftParam { id: string; label: string; min: number; max: number; unit: string; log?: boolean; initial: number }

/** Wobble Bass knobs, with the names and ranges of its editor (src/constants/synthLayouts/wobbleBass.ts). */
export const DRAFT_PARAMS: DraftParam[] = [
  { id: 'rate', label: 'Wobble Rate', min: 0.1, max: 20, unit: ' Hz', log: true, initial: 4 },
  { id: 'depth', label: 'Wobble Depth', min: 0, max: 100, unit: '%', initial: 80 },
  { id: 'cutoff', label: 'Cutoff', min: 20, max: 20000, unit: ' Hz', log: true, initial: 800 },
  { id: 'resonance', label: 'Resonance', min: 0, max: 100, unit: '%', initial: 60 },
  { id: 'drive', label: 'Filter Drive', min: 0, max: 100, unit: '%', initial: 20 },
  { id: 'distortion', label: 'Distortion', min: 0, max: 100, unit: '%', initial: 30 },
  { id: 'morph', label: 'Formant Morph', min: 0, max: 100, unit: '%', initial: 0 },
  { id: 'volume', label: 'Volume', min: -60, max: 0, unit: ' dB', initial: -12 },
];

export const toNorm = (p: DraftParam, v: number): number =>
  p.log ? Math.log(v / p.min) / Math.log(p.max / p.min) : (v - p.min) / (p.max - p.min);
export const fromNorm = (p: DraftParam, n: number): number =>
  p.log ? p.min * (p.max / p.min) ** n : p.min + n * (p.max - p.min);
export const showValue = (p: DraftParam, v: number): string => `${Math.abs(v) >= 100 ? Math.round(v) : v.toFixed(1)}${p.unit}`;

export type SourceKind = 'macro' | 'lfo' | 'envelope' | 'steps';
export interface DraftSource { id: string; kind: SourceKind; name: string; about: string }

export const DRAFT_SOURCES: DraftSource[] = [
  ...[1, 2, 3, 4].map((n): DraftSource => ({ id: `macro${n}`, kind: 'macro', name: `Macro ${n}`, about: 'A knob you turn, by hand or from a MIDI controller.' })),
  { id: 'lfo1', kind: 'lfo', name: 'LFO 1', about: 'Swings up and down around the knob.' },
  { id: 'envelope1', kind: 'envelope', name: 'Envelope 1', about: 'Starts on every note, then falls back.' },
  { id: 'steps1', kind: 'steps', name: 'Step sequencer 1', about: 'Eight levels played one after the other.' },
];

/** Cycles or steps per bar of four beats. */
export const DIVISIONS: Record<string, number> = { '1 bar': 1, '1/2': 2, '1/4': 4, '1/8': 8, '1/8 triplet': 12, '1/16': 16 };
export const DIVISION_OPTIONS = Object.keys(DIVISIONS).map((value) => ({ value, label: value }));

const SHAPES: Record<string, (x: number) => number> = {
  Sine: (x) => Math.sin(2 * Math.PI * x),
  Triangle: (x) => 1 - 4 * Math.abs(x - 0.5),
  Saw: (x) => 2 * x - 1,
  Square: (x) => (x < 0.5 ? 1 : -1),
};
export const SHAPE_OPTIONS = Object.keys(SHAPES).map((value) => ({ value, label: value }));

export interface SourceSettings {
  macros: Record<string, number>; // 0..100
  shape: string;
  sync: boolean;
  division: string;
  rate: number; // Hz, used when sync is off
  attack: number; // ms
  decay: number; // ms
  steps: number[]; // 0..100
  stepDivision: string;
}

export const INITIAL_SETTINGS: SourceSettings = {
  macros: { macro1: 60, macro2: 0, macro3: 0, macro4: 0 },
  shape: 'Sine', sync: true, division: '1/4', rate: 2,
  attack: 20, decay: 300,
  steps: [100, 20, 60, 0, 80, 40, 100, 10], stepDivision: '1/8',
};

/** -100..100: how far the source moves the knob, in percent of the knob's travel. The sign is the direction. */
export interface Assignment { source: string; param: string; amount: number }

export const INITIAL_ASSIGNMENTS: Assignment[] = [
  { source: 'macro1', param: 'rate', amount: 40 },
  { source: 'macro1', param: 'distortion', amount: -25 },
  { source: 'lfo1', param: 'cutoff', amount: 30 },
  { source: 'steps1', param: 'morph', amount: 70 },
];

const DEMO_BEATS_PER_SECOND = 2; // the fake clock runs at 120 BPM

/** Lowest output of a source: an LFO swings both ways, the others only push. */
export const sourceFloor = (kind: SourceKind): number => (kind === 'lfo' ? -1 : 0);

/** What a source puts out at a time: -1..1 for an LFO, 0..1 for the others. */
export function sourceOutput(source: DraftSource, s: SourceSettings, seconds: number): number {
  const beats = seconds * DEMO_BEATS_PER_SECOND;
  switch (source.kind) {
    case 'macro': return s.macros[source.id] / 100;
    case 'lfo': {
      const cycles = s.sync ? beats * (DIVISIONS[s.division] / 4) : seconds * s.rate;
      return SHAPES[s.shape](cycles % 1);
    }
    case 'envelope': {
      const ms = ((beats % 1) / DEMO_BEATS_PER_SECOND) * 1000; // the demo plays a note on every beat
      return ms < s.attack ? ms / s.attack : Math.max(0, 1 - (ms - s.attack) / s.decay);
    }
    case 'steps': return s.steps[Math.floor(beats * (DIVISIONS[s.stepDivision] / 4)) % s.steps.length] / 100;
  }
}

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

/**
 * One parameter, all 0..1 of the knob's travel: where it is now, and the lowest and highest place its sources can
 * take it. Order: the knob is the base, every source adds its share, the sum stops at the ends of the knob.
 */
export function modulation(param: DraftParam, base: number, assignments: Assignment[], s: SourceSettings, seconds: number) {
  let now = toNorm(param, base), low = now, high = now;
  for (const a of assignments) {
    if (a.param !== param.id) continue;
    const source = DRAFT_SOURCES.find((x) => x.id === a.source);
    if (!source) continue;
    const share = a.amount / 100;
    now += share * sourceOutput(source, s, seconds);
    const ends = [share * sourceFloor(source.kind), share];
    low += Math.min(...ends);
    high += Math.max(...ends);
  }
  return { now: clamp01(now), low: clamp01(low), high: clamp01(high) };
}
