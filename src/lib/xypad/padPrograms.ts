/**
 * The programs of the X/Y effect pad: which effect a slot runs and what X and Y do to it.
 * Data only. The engine (src/engine/xypad) and the bar (src/components/xypad) both read this table.
 */

export type PadGroup = 'loop' | 'filter' | 'echo' | 'cloud';

export const PAD_GROUPS: { id: PadGroup; label: string }[] = [
  { id: 'loop', label: 'Stutter and loop' },
  { id: 'filter', label: 'Filter and dirt' },
  { id: 'echo', label: 'Echo and dub' },
  { id: 'cloud', label: 'Grain clouds and vocoder' },
];

export interface PadAxis {
  /** Effect parameter key, `wet` (0-100) for the effect's own mix, `level` (0-1) for its loudness in the slot, or a looper field. */
  param: string;
  label: string;
  min: number;
  max: number;
  curve?: 'exp';
  unit?: string;
  /** Lengths in beats to step through in place of min..max. */
  beats?: readonly number[];
  /** Decibels added to the slot at the top of this axis, for an effect that gets quieter (or, negative, louder) along it. */
  lift?: number;
}

export interface PadProgram {
  id: string;
  label: string;
  group: PadGroup;
  /** Set: the slot runs the pad's own beat looper in this mode. Not set: `effectType`. */
  looper?: 'loop' | 'tape';
  /** Id in the effect registry. */
  effectType?: string;
  /** The effect plays on top of the music (an echo); not set: in its place (a filter). Its own output must hold no dry sound. */
  adds?: true;
  /** dB on the whole effect, where it is measured louder than the music it replaces or lies over. */
  trim?: number;
  /** It sounds, or holds an offset, with nothing coming in: the slot steps aside when the pad is let go. */
  hiss?: true;
  /** How much of the slot's effect goes to the pad's shared echo and reverb at full Space: [echo, reverb], 0..1. */
  space?: readonly [echo: number, reverb: number];
  /** Hz: a low pass behind the effect, for one whose highs fizz. */
  soften?: number;
  /** Laid over the effect's default parameters (looper: fixed looper fields). */
  parameters: Record<string, number | string>;
  x: PadAxis;
  y: PadAxis;
}

const SHORT = [0.125, 0.25, 0.5, 1] as const;
const LONG = [0.5, 1, 2, 4] as const;
const BEAT_LABELS: Record<number, string> = { 0.125: '1/32', 0.25: '1/16', 0.5: '1/8', 1: '1/4', 2: '1/2', 4: '1 bar' };

const CLOUDS_BASE = { dryWet: 1, reverb: 0 } as const;

export const PAD_PROGRAMS: PadProgram[] = [
  // Space: much on what cuts the music up or thins it out, little on what is an echo, a reverb or a cloud itself.
  { id: 'stutter', label: 'Stutter', group: 'loop', looper: 'loop', space: [0.5, 0.45], parameters: { dir: 1 },
    x: { param: 'beats', label: 'Length', min: 0, max: 0, beats: SHORT },
    y: { param: 'speed', label: 'Pitch', min: 1, max: 2, unit: 'x' } },
  { id: 'loopRoll', label: 'Loop roll', group: 'loop', looper: 'loop', space: [0.3, 0.4], parameters: { dir: 1 },
    x: { param: 'beats', label: 'Length', min: 0, max: 0, beats: LONG },
    y: { param: 'speed', label: 'Speed', min: 1, max: 0.5, unit: 'x' } },
  { id: 'reverse', label: 'Reverse', group: 'loop', looper: 'loop', space: [0.3, 0.45], parameters: { dir: -1 },
    x: { param: 'beats', label: 'Length', min: 0, max: 0, beats: LONG },
    y: { param: 'speed', label: 'Speed', min: 1, max: 0.5, unit: 'x' } },
  { id: 'tapeStop', label: 'Tape stop', group: 'loop', looper: 'tape', space: [0.45, 0.5], parameters: {},
    x: { param: 'glide', label: 'Stop time', min: 2, max: 0.1, unit: 's' },
    y: { param: 'speed', label: 'Stop at', min: 0.5, max: 0, unit: 'x' } },
  { id: 'halfSpeed', label: 'Half speed', group: 'loop', looper: 'tape', space: [0.25, 0.4], parameters: {},
    x: { param: 'glide', label: 'Slow down time', min: 1, max: 0.02, unit: 's' },
    y: { param: 'speed', label: 'Speed', min: 1, max: 0.5, unit: 'x' } },

  // Resonance is the peak in dB of each of the filter's two stages: 12 was a 24 dB whistle that sat on
  // the limiter. 7 is a 14 dB peak, and the slot comes down 4 dB at the top to make room for it.
  { id: 'lowPass', label: 'Low pass filter', group: 'filter', effectType: 'Filter', space: [0.45, 0.4], parameters: { type: 'lowpass', rolloff: -24 },
    x: { param: 'frequency', label: 'Cutoff', min: 80, max: 16000, curve: 'exp', unit: 'Hz' },
    y: { param: 'Q', label: 'Resonance', min: 0.7, max: 7, lift: -4 } },
  { id: 'highPass', label: 'High pass filter', group: 'filter', effectType: 'Filter', space: [0.45, 0.45], parameters: { type: 'highpass', rolloff: -24 },
    x: { param: 'frequency', label: 'Cutoff', min: 40, max: 8000, curve: 'exp', unit: 'Hz' },
    y: { param: 'Q', label: 'Resonance', min: 0.7, max: 7, lift: -4 } },
  // Not below 4 bits or fully wet: rounding would turn quiet music into silence.
  { id: 'bitCrusher', label: 'Bit crusher', group: 'filter', effectType: 'BitCrusher', space: [0.3, 0.35], soften: 7000, parameters: {},
    x: { param: 'bits', label: 'Bits', min: 16, max: 4 },
    y: { param: 'wet', label: 'Mix', min: 30, max: 90, unit: '%' } },
  { id: 'ringModulator', label: 'Ring modulator', group: 'filter', effectType: 'RingMod', space: [0.35, 0.45], soften: 7000, parameters: {},
    x: { param: 'frequency', label: 'Frequency', min: 40, max: 4000, curve: 'exp', unit: 'Hz' },
    y: { param: 'mix', label: 'Mix', min: 0, max: 100, unit: '%' } },
  { id: 'tapeDirt', label: 'Tape dirt', group: 'filter', effectType: 'TapeDegradation', hiss: true, space: [0.2, 0.35], parameters: {},
    x: { param: 'wow', label: 'Wow', min: 0, max: 100, unit: '%' },
    y: { param: 'saturation', label: 'Saturation', min: 0, max: 100, unit: '%', lift: 12 } },
  { id: 'frequencyShifter', label: 'Frequency shifter', group: 'filter', effectType: 'FrequencyShifter', space: [0.4, 0.45], soften: 9000, parameters: {},
    x: { param: 'frequency', label: 'Shift', min: -500, max: 500, unit: 'Hz' },
    y: { param: 'wet', label: 'Mix', min: 0, max: 100, unit: '%' } },

  // Feedback stops at 0.68 (reTapeEchoIntensity(1) of the dub bus): above it the echo howls louder than the music.
  { id: 'tapeEcho', label: 'Tape echo', group: 'echo', effectType: 'RETapeEcho', adds: true, space: [0, 0.25], parameters: {},
    x: { param: 'repeatRate', label: 'Repeat rate', min: 0, max: 1 },
    y: { param: 'intensity', label: 'Feedback', min: 0, max: 0.68 } },
  { id: 'dubEcho', label: 'Dub echo', group: 'echo', effectType: 'SpaceEcho', adds: true, space: [0, 0.25], parameters: {},
    x: { param: 'rate', label: 'Delay time', min: 50, max: 800, unit: 'ms' },
    y: { param: 'intensity', label: 'Feedback', min: 0, max: 1 } },
  { id: 'springReverb', label: 'Spring reverb', group: 'echo', effectType: 'SpringReverb', adds: true, space: [0.2, 0], parameters: { mix: 1 },
    x: { param: 'decay', label: 'Decay', min: 0.1, max: 1 },
    y: { param: 'level', label: 'Mix', min: 0, max: 1 } },

  // Freeze 2 takes grains of the live sound; scatter and spray reach the whole half second it keeps.
  { id: 'grainCloud', label: 'Grain cloud', group: 'cloud', effectType: 'GranularFreeze', adds: true, trim: -6, space: [0.15, 0.3], parameters: { freeze: 2, density: 20, scatter: 50, spray: 100 },
    x: { param: 'grainSize', label: 'Grain size', min: 50, max: 250, unit: 'ms' },
    y: { param: 'pitch', label: 'Pitch', min: -12, max: 12, unit: 'st' } },
  { id: 'vocoder', label: 'Vocoder', group: 'cloud', effectType: 'Vocoder', trim: -6, space: [0.4, 0.55], parameters: { source: 'self' },
    x: { param: 'carrierFreq', label: 'Carrier', min: 55, max: 440, curve: 'exp', unit: 'Hz' },
    y: { param: 'formantShift', label: 'Formant', min: 0.5, max: 2, unit: 'x' } },

  // Mutable Instruments Clouds, one program per playback mode: all wet, its own reverb off (Space is the room).
  // New programs go at the end of their kind here; saved slots and sets hold the id, never a place in this list.
  { id: 'cloudsGranular', label: 'Granular cloud', group: 'cloud', effectType: 'Clouds', adds: true, space: [0.1, 0.3],
    parameters: { ...CLOUDS_BASE, playbackMode: 0, density: 0.8 },
    x: { param: 'position', label: 'Position', min: 0, max: 1 },
    y: { param: 'size', label: 'Grain size', min: 0.2, max: 1 } },
  { id: 'cloudsStretch', label: 'Time stretch', group: 'cloud', effectType: 'Clouds', adds: true, space: [0.1, 0.3],
    parameters: { ...CLOUDS_BASE, playbackMode: 1 },
    x: { param: 'position', label: 'Position', min: 0, max: 1 },
    y: { param: 'pitch', label: 'Pitch', min: -12, max: 12, unit: 'st' } },
  { id: 'cloudsDelay', label: 'Looping delay', group: 'cloud', effectType: 'Clouds', adds: true, space: [0.1, 0.3],
    parameters: { ...CLOUDS_BASE, playbackMode: 2 },
    x: { param: 'position', label: 'Delay time', min: 0, max: 1 },
    y: { param: 'feedback', label: 'Feedback', min: 0, max: 0.7 } },
  { id: 'cloudsSpectral', label: 'Spectral cloud', group: 'cloud', effectType: 'Clouds', adds: true, space: [0.1, 0.3],
    parameters: { ...CLOUDS_BASE, playbackMode: 3 },
    // Not Position: on a live sound it changes nothing that can be measured in this mode.
    x: { param: 'pitch', label: 'Pitch', min: -12, max: 12, unit: 'st' },
    y: { param: 'texture', label: 'Texture', min: 0, max: 1 } },

  // Mutable Instruments Warps. Level 1 is the drive of the carrier input, or the pitch of the internal
  // oscillator when one is on; in the hidden frequency shifter Algorithm is the shift and Level 1 the feedback.
  { id: 'warpsFolder', label: 'Wave folder', group: 'filter', effectType: 'Warps', hiss: true, trim: -4, space: [0.35, 0.45], soften: 5000,
    parameters: { algorithm: 0.125, carrierShape: 0 },
    x: { param: 'timbre', label: 'Fold', min: 0, max: 1 },
    y: { param: 'level1', label: 'Drive', min: 0.3, max: 1, lift: -6 } },
  { id: 'warpsCrossModulator', label: 'Cross modulator', group: 'filter', effectType: 'Warps', trim: 3, space: [0.35, 0.45], soften: 9000,
    parameters: { algorithm: 0.25, carrierShape: 1 },
    x: { param: 'level1', label: 'Oscillator pitch', min: 0, max: 1 },
    y: { param: 'timbre', label: 'Timbre', min: 0, max: 1, lift: -10 } },
  { id: 'warpsVocoder', label: 'Robot vocoder', group: 'filter', effectType: 'Warps', hiss: true, trim: -6, space: [0.35, 0.45], soften: 9000,
    // The voice input full open, and no higher or further than this: beyond it the bands miss the music.
    parameters: { algorithm: 0.95, carrierShape: 1, level2: 1 },
    x: { param: 'level1', label: 'Oscillator pitch', min: 0, max: 0.5 },
    y: { param: 'timbre', label: 'Formant', min: 0.3, max: 0.7 } },
  { id: 'warpsShifter', label: 'Warped shifter', group: 'filter', effectType: 'Warps', space: [0.35, 0.45], soften: 9000,
    parameters: { frequencyShifter: 1 },
    x: { param: 'algorithm', label: 'Shift', min: 0.3, max: 0.7 },
    y: { param: 'level1', label: 'Feedback', min: 0, max: 0.7 } },
];

export function getPadProgram(id: string): PadProgram | undefined {
  return PAD_PROGRAMS.find((p) => p.id === id);
}

export type PadAxes = 'normal' | 'flipX' | 'flipY' | 'flipBoth' | 'swap';

export const PAD_AXES: { value: PadAxes; label: string }[] = [
  { value: 'normal', label: 'X right, Y up' },
  { value: 'flipX', label: 'X left, Y up' },
  { value: 'flipY', label: 'X right, Y down' },
  { value: 'flipBoth', label: 'X left, Y down' },
  { value: 'swap', label: 'X and Y swapped' },
];

export interface PadSlot {
  on: boolean;
  program: string;
  /** 0..1: how much of the slot's effect is mixed over what comes into it. */
  depth: number;
  axes: PadAxes;
}

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));

export function axisValue(axis: PadAxis, t: number): number {
  const u = clamp01(t);
  if (axis.beats) return axis.beats[Math.min(axis.beats.length - 1, Math.floor(u * axis.beats.length))];
  if (axis.curve === 'exp') return axis.min * Math.pow(axis.max / axis.min, u);
  return axis.min + (axis.max - axis.min) * u;
}

/** The parameter values a slot gets for a pad position (x left to right, y bottom to top, both 0..1). */
export function padValues(program: PadProgram, axes: PadAxes, x: number, y: number): Record<string, number> {
  const fx = axes === 'swap' ? y : axes === 'flipX' || axes === 'flipBoth' ? 1 - x : x;
  const fy = axes === 'swap' ? x : axes === 'flipY' || axes === 'flipBoth' ? 1 - y : y;
  const values = { [program.x.param]: axisValue(program.x, fx), [program.y.param]: axisValue(program.y, fy) };
  const dB = (program.trim ?? 0) + (program.y.lift ?? 0) * clamp01(fy);
  if (dB) values.level = (values.level ?? 1) * Math.pow(10, dB / 20);
  return values;
}

export function formatAxis(axis: PadAxis, value: number): string {
  if (axis.beats) return BEAT_LABELS[value] ?? String(value);
  const digits = Math.abs(value) >= 100 ? 0 : Math.abs(value) >= 10 ? 1 : 2;
  return `${value.toFixed(digits)}${axis.unit ? ` ${axis.unit}` : ''}`;
}

/** "Cutoff 1200 Hz, Resonance 4.2" for the readout beside the pointer. */
export function padReadout(slot: PadSlot, x: number, y: number): string {
  const program = getPadProgram(slot.program);
  if (!program) return '';
  const v = padValues(program, slot.axes, x, y);
  return `${program.x.label} ${formatAxis(program.x, v[program.x.param])}, ${program.y.label} ${formatAxis(program.y, v[program.y.param])}`;
}

/** "Cutoff 155 Hz": what a slot does at a place along one direction of the pad (0..1 from left, or from the bottom). */
export function padZoneText(slot: PadSlot, along: 'x' | 'y', t: number): string {
  const program = getPadProgram(slot.program);
  if (!program) return '';
  const axis = (along === 'x') !== (slot.axes === 'swap') ? program.x : program.y;
  return `${axis.label} ${formatAxis(axis, padValues(program, slot.axes, t, t)[axis.param])}`;
}

/** What the beat looper is told for a set of values at a tempo. */
export function looperSettings(program: PadProgram, values: Record<string, number>, bpm: number):
  { mode: 'loop' | 'tape'; seconds: number; dir: number; speed: number; glide: number } {
  const beats = values.beats ?? 1;
  return {
    mode: program.looper ?? 'loop',
    seconds: (beats * 60) / (bpm > 0 ? bpm : 120),
    dir: Number(program.parameters.dir ?? 1),
    speed: values.speed ?? 1,
    glide: values.glide ?? 0,
  };
}
