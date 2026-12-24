/**
 * amigaHybridParams.ts - the parameters of an Amiga Hybrid patch: one table for the editor, the MIDI routes and the tests.
 *
 * A patch is 48 bytes, one byte per parameter (thoughts/shared/plans/2026-12-23-amiga-hybrid-synth-format.md, section 9).
 * The highest values are those of amiga-hybrid/core/hy_limits.h; amigaHybridEditor.test.tsx compares the two. The
 * laws that turn a byte into a time or a frequency are those of tools/amiga-hybrid-tables.py, which makes the player's tables.
 */
export const HYBRID_PATCH = 48;

/** 0 sample, 1 subtractive, 2 acid, 3 rendered at load (reserved: the player is silent on it). */
export type HybridKind = 0 | 1 | 2 | 3;

export interface AmigaHybridConfig {
  kind: HybridKind;
  /** The bytes of the patch as they are in the file. */
  params: number[];
  /** File offset of the patch: instruments with the same one share it. */
  patch: number;
  /** Paula period of the mix: 124 (28604 Hz) or 161 (22030 Hz). The times and frequencies follow it. */
  period: number;
}

export type HybridGroup = 'voice' | 'sample' | 'oscillator1' | 'oscillator2' | 'acid' | 'pitch' | 'amplitude' | 'filter' | 'filterEnvelope'
  | 'drive' | 'lfo' | 'sends';

type Unit = 'percent' | 'signedPercent' | 'pan' | 'semitones' | 'fine' | 'time' | 'cutoff' | 'lfoRate' | 'drive' | 'note' | 'lfoPitch' | 'width';

export interface HybridParam {
  /** Byte in the patch. */
  offset: number;
  key: string;
  label: string;
  group: HybridGroup;
  min: number;
  max: number;
  def: number;
  unit: Unit;
  /** A choice: the names of values 0 and up. */
  options?: readonly string[];
  /** A switch: its bit in the byte. */
  bit?: number;
}

const knob = (offset: number, key: string, label: string, group: HybridGroup, unit: Unit = 'percent', def = 0, max = 255): HybridParam =>
  ({ offset, key, label, group, min: 0, max, def, unit });
const signed = (offset: number, key: string, label: string, group: HybridGroup, unit: Unit): HybridParam =>
  ({ offset, key, label, group, min: -128, max: 127, def: 0, unit });
const choice = (offset: number, key: string, label: string, group: HybridGroup, options: readonly string[]): HybridParam =>
  ({ offset, key, label, group, min: 0, max: options.length - 1, def: 0, unit: 'percent', options });
const onOff = (offset: number, bit: number, key: string, label: string, group: HybridGroup): HybridParam =>
  ({ offset, bit, key, label, group, min: 0, max: 1, def: 0, unit: 'percent' });

const COMMON: readonly HybridParam[] = [
  knob(0, 'volume', 'Volume', 'voice', 'percent', 255),
  knob(1, 'pan', 'Pan', 'voice', 'pan', 128),
  signed(2, 'transpose', 'Transpose', 'voice', 'semitones'),
  signed(3, 'fineTune', 'Fine Tune', 'voice', 'fine'),
  knob(4, 'sendDelay1', 'Delay 1', 'sends'),
  knob(5, 'sendDelay2', 'Delay 2', 'sends'),
  knob(6, 'sendReverb', 'Reverb', 'sends'),
  knob(7, 'sendChorus', 'Chorus', 'sends'),
  knob(8, 'attack', 'Attack', 'amplitude', 'time'),
  knob(9, 'decay', 'Decay', 'amplitude', 'time'),
  knob(10, 'sustain', 'Sustain', 'amplitude', 'percent', 255),
  knob(11, 'release', 'Release', 'amplitude', 'time'),
];

/** Filter, drive and LFO: the same fourteen bytes in both kinds, six later in the subtractive one. */
const filterDriveLfo = (at: number): HybridParam[] => [
  onOff(12, 1, 'filterOn', 'Filter', 'filter'),
  choice(at, 'filterType', 'Filter Type', 'filter', ['Low Pass', 'Band Pass', 'High Pass']),
  knob(at + 1, 'cutoff', 'Cutoff', 'filter', 'cutoff', 255),
  knob(at + 2, 'resonance', 'Resonance', 'filter'),
  knob(at + 8, 'keyFollow', 'Key Follow', 'filter'),
  signed(at + 3, 'filterEnvelopeAmount', 'Amount', 'filterEnvelope', 'signedPercent'),
  knob(at + 4, 'filterAttack', 'Attack', 'filterEnvelope', 'time'),
  knob(at + 5, 'filterDecay', 'Decay', 'filterEnvelope', 'time'),
  knob(at + 6, 'filterSustain', 'Sustain', 'filterEnvelope'),
  knob(at + 7, 'filterRelease', 'Release', 'filterEnvelope', 'time'),
  onOff(12, 2, 'driveOn', 'Drive', 'drive'),
  knob(at + 9, 'drive', 'Amount', 'drive', 'drive'),
  choice(at + 11, 'lfoShape', 'Shape', 'lfo', ['Sine', 'Triangle', 'Saw', 'Square']),
  knob(at + 10, 'lfoRate', 'Rate', 'lfo', 'lfoRate'),
  knob(at + 12, 'lfoToPitch', 'To Pitch', 'lfo', 'lfoPitch'),
  knob(at + 13, 'lfoToCutoff', 'To Cutoff', 'lfo'),
];

/** By kind; the order is the order on the panel. Kind 3 has no parameters. */
export const HYBRID_PARAMS: Readonly<Record<HybridKind, readonly HybridParam[]>> = {
  0: [
    ...COMMON,
    onOff(12, 0, 'interpolation', 'Linear Interpolation', 'sample'),
    knob(13, 'baseNote', 'Base Note', 'sample', 'note', 49, 96),
    ...filterDriveLfo(14),
  ],
  1: [
    ...COMMON,
    choice(13, 'oscillator1Wave', 'Wave', 'oscillator1', ['Saw', 'Pulse', 'Triangle', 'Sine', 'Noise']),
    knob(14, 'pulseWidth', 'Pulse Width', 'oscillator1', 'width', 128),
    onOff(12, 0, 'oscillator2On', 'Oscillator 2', 'oscillator2'),
    choice(15, 'oscillator2Wave', 'Wave', 'oscillator2', ['Saw', 'Square', 'Triangle', 'Sine', 'Noise']),
    signed(16, 'oscillator2Pitch', 'Pitch', 'oscillator2', 'semitones'),
    signed(17, 'oscillator2Detune', 'Detune', 'oscillator2', 'fine'),
    knob(18, 'oscillator2Level', 'Level', 'oscillator2', 'percent', 255),
    knob(19, 'glide', 'Glide Time', 'pitch', 'time'),
    signed(35, 'pitchEnvelopeAmount', 'Envelope Amount', 'pitch', 'semitones'),
    knob(36, 'pitchEnvelopeDecay', 'Envelope Decay', 'pitch', 'time'),
    ...filterDriveLfo(20),
    knob(34, 'lfoToPulseWidth', 'To Pulse Width', 'lfo'),
  ],
  2: [
    ...COMMON,
    choice(12, 'acidWave', 'Wave', 'oscillator1', ['Saw', 'Square']),
    knob(18, 'glide', 'Slide Time', 'pitch', 'time'),
    knob(13, 'cutoff', 'Cutoff', 'acid', 'cutoff', 128),
    knob(14, 'resonance', 'Resonance', 'acid'),
    knob(15, 'envelopeModulation', 'Envelope Modulation', 'acid'),
    knob(16, 'filterDecay', 'Decay', 'acid', 'time'),
    knob(17, 'accent', 'Accent', 'acid'),
    knob(19, 'drive', 'Drive', 'drive', 'percent', 255),
  ],
  3: [],
};

export const hybridParam = (kind: HybridKind, key: string): HybridParam | undefined => HYBRID_PARAMS[kind].find((p) => p.key === key);

/** The value of a parameter in the patch bytes. */
export function hybridValue(params: readonly number[], def: HybridParam): number {
  const byte = params[def.offset] ?? 0;
  if (def.bit !== undefined) return (byte >> def.bit) & 1;
  return def.min < 0 && byte > 127 ? byte - 256 : byte;
}

/** The patch bytes with one parameter set, held inside its range. Every other bit stays. */
export function withHybridValue(params: readonly number[], def: HybridParam, value: number): number[] {
  const v = Math.min(def.max, Math.max(def.min, Math.round(value)));
  const out = Array.from({ length: HYBRID_PATCH }, (_, i) => params[i] ?? 0);
  out[def.offset] = def.bit === undefined ? v & 255 : (out[def.offset] & ~(1 << def.bit)) | (v << def.bit);
  return out;
}

/* ---- the player's laws (tools/amiga-hybrid-tables.py) ---- */

const PAULA_HZ = 3546895;
export const hybridMixRate = (period: number): number => PAULA_HZ / period;
/** Control steps per second: a block of 572 or 440 samples is 18 or 14 slices. */
const slicesPerSecond = (period: number): number => (hybridMixRate(period) * (period === 161 ? 14 / 440 : 18 / 572));
/** Time of a full envelope or glide stage. */
export const hybridSeconds = (byte: number, period: number): number => (1 + Math.round(9000 * (byte / 255) ** 2)) / slicesPerSecond(period);
/** Coefficient of the filters for a cutoff position 0 to 255. */
export const hybridCutoffStep = (position: number): number => 2 ** ((Math.min(255, Math.max(0, position)) - 255) / 32);
/** Centre frequency of the state variable filter: its coefficient is 2 sin(pi f / rate). */
export const hybridCutoffHz = (position: number, period: number): number =>
  (hybridMixRate(period) / Math.PI) * Math.asin(hybridCutoffStep(position) / 2);
export const hybridLfoHz = (byte: number): number => 0.05 * 512 ** (byte / 255);
export const hybridDrive = (byte: number): number => 32 ** (byte / 255);

const NOTES = ['C-', 'C#', 'D-', 'D#', 'E-', 'F-', 'F#', 'G-', 'G#', 'A-', 'A#', 'B-'];
const plus = (v: number, text: string): string => (v > 0 ? `+${text}` : text);

/** What the knob shows. */
export function hybridValueText(def: HybridParam, value: number, period: number): string {
  const v = Math.round(value);
  const percent = `${Math.round((v / 255) * 100)}%`;
  const hertz = (hz: number): string => (hz >= 1000 ? `${(hz / 1000).toFixed(1)} kHz` : hz >= 10 ? `${Math.round(hz)} Hz` : `${hz.toFixed(2)} Hz`);
  switch (def.unit) {
    case 'signedPercent': return plus(v, `${Math.round((v / 128) * 100)}%`);
    case 'pan': return v === 128 ? 'Centre' : v < 128 ? `L ${Math.round((1 - v / 128) * 100)}%` : `R ${Math.round(((v - 128) / 127) * 100)}%`;
    case 'semitones': return plus(v, String(v));
    case 'fine': return plus(v, `${((v / 64) * 100).toFixed(0)} ct`);
    case 'time': {
      const ms = hybridSeconds(v, period) * 1000;
      return ms >= 1000 ? `${(ms / 1000).toFixed(1)} s` : ms >= 10 ? `${Math.round(ms)} ms` : `${ms.toFixed(1)} ms`;
    }
    case 'cutoff': return hertz(hybridCutoffHz(v, period));
    case 'lfoRate': return hertz(hybridLfoHz(v));
    case 'drive': return `x${hybridDrive(v).toFixed(1)}`;
    case 'note': return v ? `${NOTES[(v - 1) % 12]}${Math.floor((v - 1) / 12)}` : 'None';
    case 'lfoPitch': return `${(v / 64).toFixed(2)} st`;
    case 'width': return `${Math.round((v / 256) * 100)}%`;
    default: return percent;
  }
}
