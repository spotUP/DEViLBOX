/**
 * amigaHybridParams.ts - the parameters of an Amiga Hybrid patch: one table for the editor, the MIDI routes and the tests.
 *
 * A patch is 48 bytes, one byte per parameter (thoughts/shared/plans/2026-12-23-amiga-hybrid-synth-format.md, section 9).
 * The highest values are those of amiga-hybrid/core/hy_limits.h; amigaHybridEditor.test.tsx compares the two. The
 * laws that turn a byte into a time or a frequency are those of tools/amiga-hybrid-tables.py, which makes the player's tables.
 */
export const HYBRID_PATCH = 48;

/** 0 sample, 1 subtractive, 2 acid, 3 frozen: a subtractive voice rendered at load, with `frozen`. */
export type HybridKind = 0 | 1 | 2 | 3;

/** What the player renders of a frozen instrument (thoughts/spot/softsynth-freeze/CONTROLS.md). */
export interface HybridFrozen {
  /** Tenths of a second, 1 to 100. */
  length: number;
  /** Notes of the song, 1 to 96. */
  lowest: number;
  highest: number;
}

export interface AmigaHybridConfig {
  kind: HybridKind;
  /** Kind 3 needs it, kind 1 may keep it for the next time: the file holds it only while the instrument is frozen. */
  frozen?: HybridFrozen;
  /** The bytes of the patch as they are in the file. */
  params: number[];
  /** File offset of the patch: instruments with the same one share it. */
  patch: number;
  /** Paula period of the mix: 124 (28604 Hz) or 161 (22030 Hz). The times and frequencies follow it. */
  period: number;
}

export type HybridGroup = 'voice' | 'sample' | 'oscillator1' | 'oscillator2' | 'acid' | 'pitch' | 'amplitude' | 'filter' | 'filterEnvelope'
  | 'drive' | 'lfo' | 'sends' | 'unison' | 'phaseModulation' | 'wavetable' | 'vowel';

type Unit = 'percent' | 'signedPercent' | 'pan' | 'semitones' | 'fine' | 'time' | 'cutoff' | 'acidCutoff' | 'acidDecay' | 'lfoRate' | 'drive' | 'note' | 'lfoPitch' | 'width' | 'count' | 'cents' | 'cycles' | 'position' | 'signedPosition' | 'halfPosition' | 'vowel';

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

/** Oscillator 1 Wave from this value on plays a wavetable of the song; a song has 8 at most. */
export const HYBRID_FIRST_WAVETABLE = 5;
export const HYBRID_WAVETABLES = 8;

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

const SUBTRACTIVE: readonly HybridParam[] = [
  ...COMMON,
  choice(13, 'oscillator1Wave', 'Wave', 'oscillator1', ['Saw', 'Pulse', 'Triangle', 'Sine', 'Noise', ...Array.from({ length: HYBRID_WAVETABLES }, (_, i) => `Wavetable ${i + 1}`)]),
  knob(14, 'pulseWidth', 'Pulse Width', 'oscillator1', 'width', 128),
  knob(41, 'wavePosition', 'Position', 'wavetable', 'position'),
  signed(42, 'wavePositionEnvelope', 'Position Envelope Amount', 'wavetable', 'signedPosition'),
  knob(43, 'wavePositionLfo', 'Position Low Frequency Oscillator Amount', 'wavetable', 'halfPosition'),
  onOff(12, 0, 'oscillator2On', 'Oscillator 2', 'oscillator2'),
  choice(15, 'oscillator2Wave', 'Wave', 'oscillator2', ['Saw', 'Square', 'Triangle', 'Sine', 'Noise']),
  signed(16, 'oscillator2Pitch', 'Pitch', 'oscillator2', 'semitones'),
  signed(17, 'oscillator2Detune', 'Detune', 'oscillator2', 'fine'),
  knob(18, 'oscillator2Level', 'Level', 'oscillator2', 'percent', 255),
  knob(40, 'phaseModulation', 'Phase Modulation Amount', 'phaseModulation', 'cycles'),
  { ...knob(37, 'unisonVoices', 'Unison Voices', 'unison', 'count', 1, 7), min: 1 },
  knob(38, 'unisonDetune', 'Unison Detune', 'unison', 'cents', 0, 100),
  knob(39, 'unisonSpread', 'Unison Spread', 'unison'),
  knob(19, 'glide', 'Glide Time', 'pitch', 'time'),
  signed(35, 'pitchEnvelopeAmount', 'Envelope Amount', 'pitch', 'semitones'),
  knob(36, 'pitchEnvelopeDecay', 'Envelope Decay', 'pitch', 'time'),
  ...filterDriveLfo(20),
  knob(34, 'lfoToPulseWidth', 'To Pulse Width', 'lfo'),
  knob(44, 'vowel', 'Vowel', 'vowel', 'vowel'),
  knob(45, 'vowelAmount', 'Vowel Amount', 'vowel'),
  signed(46, 'vowelEnvelope', 'Vowel Envelope Amount', 'vowel', 'signedPosition'),
  knob(47, 'vowelLfo', 'Vowel Low Frequency Oscillator Amount', 'vowel', 'halfPosition'),
];

/** By kind; the order is the order on the panel. A frozen instrument is a subtractive one. */
export const HYBRID_PARAMS: Readonly<Record<HybridKind, readonly HybridParam[]>> = {
  0: [
    ...COMMON,
    onOff(12, 0, 'interpolation', 'Linear Interpolation', 'sample'),
    knob(13, 'baseNote', 'Base Note', 'sample', 'note', 49, 96),
    ...filterDriveLfo(14),
  ],
  1: SUBTRACTIVE,
  2: [
    ...COMMON,
    choice(12, 'acidWave', 'Wave', 'oscillator1', ['Saw', 'Square']),
    knob(18, 'glide', 'Slide Time', 'pitch', 'time'),
    knob(13, 'cutoff', 'Cutoff', 'acid', 'acidCutoff', 128),
    knob(14, 'resonance', 'Resonance', 'acid'),
    knob(15, 'envelopeModulation', 'Envelope Modulation', 'acid'),
    knob(16, 'filterDecay', 'Decay', 'acid', 'acidDecay'),
    knob(17, 'accent', 'Accent', 'acid'),
    onOff(21, 0, 'oversampling', 'Oversampling', 'acid'),
    knob(19, 'drive', 'Drive', 'drive', 'percent', 255),
    knob(22, 'grit', 'Grit', 'drive'), // saturation after the ladder, before the sends, louder as it rises; 0 = off, near 160 the Distortion of the 303 songs
  ],
  3: SUBTRACTIVE,
};

export const hybridParam = (kind: HybridKind, key: string): HybridParam | undefined => HYBRID_PARAMS[kind].find((p) => p.key === key);

/** The value of a parameter in the patch bytes. */
export function hybridValue(params: readonly number[], def: HybridParam): number {
  const byte = params[def.offset] ?? 0;
  if (def.bit !== undefined) return (byte >> def.bit) & 1;
  return def.min < 0 && byte > 127 ? byte - 256 : Math.max(def.min, byte); // no unison is 0 or 1 in the file
}

/** The patch bytes with one parameter set, held inside its range. Every other bit stays. */
export function withHybridValue(params: readonly number[], def: HybridParam, value: number): number[] {
  const v = Math.min(def.max, Math.max(def.min, Math.round(value)));
  const out = Array.from({ length: HYBRID_PATCH }, (_, i) => params[i] ?? 0);
  out[def.offset] = def.bit === undefined ? v & 255 : (out[def.offset] & ~(1 << def.bit)) | (v << def.bit);
  return out;
}

/** How far the pairs of a unison lie from the note, as parts of the detune: one, two and three pairs. */
const UNISON_PAIRS = [[1], [1, 0.38], [1, 0.57, 0.18]] as const;

/** Every oscillator of a unison: cents from the note and place, -1 left to 1 right. */
export function hybridUnison(voices: number, detune: number, spread: number): Array<{ cents: number; place: number }> {
  const pairs = voices < 2 ? [] : UNISON_PAIRS[Math.min(voices >> 1, 3) - 1];
  const out = pairs.flatMap((part, i) => [1, -1].map((side) => ({ cents: side * part * detune, place: (side * (i % 2 ? 1 : -1) * spread) / 255 })));
  return voices % 2 ? [...out, { cents: 0, place: 0 }] : out;
}

/** Why unison plays one voice with this patch (hy_core.s, thoughts/spot/softsynth-waves/CONTROLS.md); '' when it plays all. */
export function hybridUnisonOff(params: readonly number[]): string {
  const wave = params[13] ?? 0;
  const reason = wave >= HYBRID_FIRST_WAVETABLE ? 'a wavetable' : wave === 4 ? 'noise' : (params[40] ?? 0) > 0 && (params[12] ?? 0) & 1 ? 'phase modulation' : '';
  return reason && `Unison plays one voice with ${reason}. The values stay in the patch.`;
}

/* ---- freeze: a subtractive voice rendered at load (amiga-hybrid/core/hy_freeze.s, thoughts/spot/softsynth-freeze/CONTROLS.md) ---- */

export interface HybridFreezeParam { key: string; label: string; min: number; max: number; def: number; field?: keyof HybridFrozen }
/** The switch and the settings of a freeze; they are in the instrument table of the file, not in the patch. */
export const HYBRID_FREEZE_PARAMS: readonly HybridFreezeParam[] = [
  { key: 'freeze', label: 'Freeze', min: 0, max: 1, def: 0 },
  { key: 'freezeLength', label: 'Freeze Length', min: 1, max: 100, def: 30, field: 'length' },
  { key: 'freezeLowest', label: 'Freeze Lowest Note', min: 1, max: 96, def: 37, field: 'lowest' },
  { key: 'freezeHighest', label: 'Freeze Highest Note', min: 1, max: 96, def: 72, field: 'highest' },
];
export const hybridFreezeParam = (key: string): HybridFreezeParam | undefined => HYBRID_FREEZE_PARAMS.find((p) => p.key === key);
export const hybridFreezeText = (def: HybridFreezeParam, value: number): string =>
  (def.field === 'length' ? `${(value / 10).toFixed(1)} s` : noteName(Math.round(value)));

type HybridNotes = ReadonlyArray<{ channels: ReadonlyArray<{ rows: ReadonlyArray<{ note: number; instrument: number }> }> }>;

/** The settings a freeze starts with: the range of the notes that `instrument` (from 1) plays in the song. */
export function hybridFreezeStart(patterns: HybridNotes, order: readonly number[], instrument: number): HybridFrozen {
  let lowest = 97, highest = 0;
  const last: number[] = []; // a note without an instrument number keeps the one of its track
  for (const p of order.length ? order : patterns.keys()) {
    patterns[p]?.channels.forEach(({ rows }, track) => {
      for (const { note, instrument: own } of rows) {
        if (own) last[track] = own;
        if (last[track] !== instrument || note < 1 || note > 96) continue;
        lowest = Math.min(lowest, note);
        highest = Math.max(highest, note);
      }
    });
  }
  const [, length, low, high] = HYBRID_FREEZE_PARAMS;
  return highest ? { length: length.def, lowest, highest } : { length: length.def, lowest: low.def, highest: high.def };
}

/** One freeze control set, held inside its range; the lowest note takes the highest one along. `start`: the settings of an instrument without any. */
export function withHybridFreezeValue(config: AmigaHybridConfig, def: HybridFreezeParam, value: number, start: HybridFrozen): AmigaHybridConfig {
  const v = Math.min(def.max, Math.max(def.min, Math.round(value)));
  const frozen = { ...(config.frozen ?? start) };
  if (!def.field) return { ...config, kind: v ? 3 : 1, frozen };
  frozen[def.field] = v;
  frozen.highest = Math.max(frozen.lowest, frozen.highest);
  return { ...config, frozen };
}

/** What a frozen instrument takes, as freeze_shape in hy_freeze.s counts it. `block`: samples per block, `mono`: a song of four channels. */
export function hybridFreezeMemory(params: readonly number[], { length, lowest, highest }: HybridFrozen, block: number, mono: boolean): { renderings: number; bytes: number } {
  const twoSided = !mono && (params[37] ?? 0) >= 2 && (params[39] ?? 0) > 0 && !hybridUnisonOff(params);
  const renderings = Math.floor((highest - lowest + 2) / 5) + 1;
  return { renderings, bytes: renderings * (8 + length * 5 * block * (twoSided ? 4 : 2)) };
}

/** Bytes a frozen voice still follows: volume, pan, sends, amplitude envelope, glide (same_frozen in amiga_hybrid_wasm.c). */
const liveWhenFrozen = (byte: number): boolean => byte < 2 || (byte > 3 && byte < 12) || byte === 19;

/**
 * Everything the player renders at load, as text to compare: with another one it must load the song anew, so an edit is
 * sent once it rests. `file`: the song, for the harmonic levels a frozen wavetable instrument plays.
 */
export function hybridRenderingKey(instruments: ReadonlyArray<{ id: number; amigaHybrid?: AmigaHybridConfig }>, file?: ArrayBuffer | null): string {
  const frozen = instruments.flatMap(({ id, amigaHybrid: a }) => (a?.kind === 3 ? [[id, a.frozen, a.params.filter((_, i) => !liveWhenFrozen(i))]] : []));
  const waves = file && instruments.some(({ amigaHybrid: a }) => a?.kind === 3 && (a.params[13] ?? 0) >= HYBRID_FIRST_WAVETABLE);
  if (!waves) return JSON.stringify(frozen);
  const view = new DataView(file);
  const at = view.getUint32(0x3c);
  const tables = Array.from({ length: at ? view.getUint8(at) : 0 }, (_, i) => {
    const entry = at + 4 + i * 8;
    return [view.getUint16(entry + 4), ...new Uint8Array(file, view.getUint32(entry), view.getUint8(entry + 4) << view.getUint8(entry + 5))];
  });
  return JSON.stringify([frozen, tables]);
}
/** A change of the rendering is sent when no other one came for this long, in ms. */
export const HYBRID_RENDERING_REST_MS = 300;

/* ---- the wavetables of a song (amiga-hybrid/core/hy_waves.s, block at header 0x3C) ---- */

/** One wavetable: `frames` x 2^`power` harmonic levels, frame after frame. A level: 255 full, 16 less is half, 0 off. */
export interface HybridWavetable { frames: number; power: number; levels: number[] }

export interface HybridWaveParam { key: string; label: string; min: number; max: number; def: number; options?: readonly string[] }
/** The stored values of a wavetable. Frames x harmonics is 2048 at most. */
export const HYBRID_WAVE_PARAMS: readonly HybridWaveParam[] = [
  { key: 'wavetableFrames', label: 'Frames', min: 2, max: 64, def: 16 },
  { key: 'wavetableHarmonics', label: 'Harmonics', min: 0, max: 7, def: 7, options: [1, 2, 4, 8, 16, 32, 64, 128].map(String) },
  { key: 'wavetableHarmonicLevel', label: 'Harmonic Level', min: 0, max: 255, def: 0 },
];
export const hybridWaveParam = (key: string): HybridWaveParam | undefined => HYBRID_WAVE_PARAMS.find((p) => p.key === key);
const MOST_LEVELS = 2048;

/** Amplitude of a level byte. */
export const hybridHarmonicLevel = (byte: number): number => (byte ? 2 ** ((byte - 255) / 16) : 0);
export const hybridLevelText = (byte: number): string => (byte ? `${(((byte - 255) * 6.0206) / 16).toFixed(1)} dB` : 'Off');

/** The table with one stored value set: `frame` and `harmonic` (from 0) say which level. New frames copy the last one, new harmonics are off. */
export function withHybridWaveValue(table: HybridWavetable, key: string, value: number, frame = 0, harmonic = 0): HybridWavetable {
  const def = hybridWaveParam(key);
  if (!def) return table;
  const v = Math.min(def.max, Math.max(def.min, Math.round(value)));
  const width = 1 << table.power;
  const rows = Array.from({ length: table.frames }, (_, f) => table.levels.slice(f * width, (f + 1) * width));
  if (key === 'wavetableFrames') {
    const frames = Math.min(v, MOST_LEVELS >> table.power);
    return { ...table, frames, levels: Array.from({ length: frames }, (_, f) => rows[Math.min(f, rows.length - 1)]).flat() };
  }
  if (key === 'wavetableHarmonics') {
    let power = v;
    while (table.frames << power > MOST_LEVELS) power--;
    return { ...table, power, levels: rows.flatMap((row) => Array.from({ length: 1 << power }, (_, h) => row[h] ?? 0)) };
  }
  const at = Math.min(table.frames - 1, Math.max(0, frame)) * width + Math.min(width - 1, Math.max(0, harmonic));
  return { ...table, levels: table.levels.map((level, i) => (i === at ? v : level)) };
}
export const hybridWaveValue = (table: HybridWavetable, key: string, frame = 0, harmonic = 0): number =>
  (key === 'wavetableFrames' ? table.frames : key === 'wavetableHarmonics' ? table.power : table.levels[frame * (1 << table.power) + harmonic] ?? 0);

/** Level bytes of amplitudes: the loudest harmonic of each frame is 255 (the player brings every frame to the same peak anyway). */
const levelBytes = (rows: number[][]): number[] => rows.flatMap((row) => {
  const top = Math.max(...row);
  return row.map((a) => (a > 0 && top > 0 ? Math.max(0, Math.round(255 + 16 * Math.log2(a / top))) : 0));
});
const steps = (from: number, to: number, count: number): number[] => Array.from({ length: count }, (_, i) => from + ((to - from) * i) / (count - 1));
const harmonics = (count: number): number[] => Array.from({ length: count }, (_, i) => i + 1);
const PIPES = [1, 2, 3, 4, 6, 8, 10, 12, 16];

/** The starter wavetables, our own formulas (thoughts/spot/softsynth-waves/tests/rig.py, STARTER). */
export const HYBRID_WAVE_GENERATORS: ReadonlyArray<{ label: string; make: () => HybridWavetable }> = [
  { label: 'Saw To Square', make: () => ({ frames: 16, power: 7, levels: levelBytes(steps(0, 1, 16).map((t) => harmonics(128).map((n) => (n % 2 ? 1 : 1 - t) / n))) }) },
  { label: 'Growing Harmonics', make: () => ({ frames: 16, power: 7, levels: levelBytes(steps(0, 7, 16).map((e) => harmonics(128).map((n) => (e ? 1 / n / (1 + (n / 2 ** e) ** 6) : n === 1 ? 1 : 0)))) }) },
  { label: 'Formant Sweep', make: () => ({ frames: 16, power: 7, levels: levelBytes(steps(1, Math.log2(48), 16).map((c) => harmonics(128).map((n) => 0.35 / n + Math.exp(-((Math.log2(n / 2 ** c) / 0.33) ** 2)) / n ** 0.5))) }) },
  { label: 'Organ Drawbars', make: () => ({ frames: 16, power: 4, levels: levelBytes(steps(0, 8, 16).map((t) => harmonics(16).map((n) => {
    const i = PIPES.indexOf(n);
    return i < 0 ? 0 : Math.min(1, Math.max(0, t - i + 1)) * 0.85 ** i;
  }))) }) },
];

/* ---- the player's laws (tools/amiga-hybrid-tables.py) ---- */

const PAULA_HZ = 3546895;
export const hybridMixRate = (period: number): number => PAULA_HZ / period;
/** Control steps per second: a block of 572 or 440 samples is 18 or 14 slices. */
const slicesPerSecond = (period: number): number => (hybridMixRate(period) * (period === 161 ? 14 / 440 : 18 / 572));
/** Time of a full envelope or glide stage. */
export const hybridSeconds = (byte: number, period: number): number => (1 + Math.round(9000 * (byte / 255) ** 2)) / slicesPerSecond(period);
/** The acid voice's cutoff in octaves above 200 Hz, its lowest frequency, and the time constant of its decay in seconds. */
export const hybridAcidOctaves = (cutoff: number): number => (5324 + (cutoff * 24110) / 256) / 8192;
export const hybridAcidDecay = (byte: number): number => 0.03 * 100 ** (byte / 255);
/** Highest position of the state variable filter: 12.1 kHz at period 124. */
export const HYBRID_FILTER_TOP = 298;
/** Filter position of a cutoff byte: 32 steps per octave up to 232, then about 11, so that 255 is the top. */
export const hybridFilterPosition = (byte: number): number => (byte <= 232 ? byte : 232 + ((byte - 232) * 735) / 256);
/** Centre frequency of the state variable filter; position 255 is a sixth of the mix rate. */
export const hybridCutoffHz = (position: number, period: number): number => {
  const at = Math.min(HYBRID_FILTER_TOP, Math.max(0, position));
  return at <= 255 ? (hybridMixRate(period) / Math.PI) * Math.asin(2 ** ((at - 255) / 32) / 2) : (hybridMixRate(period) / 6) * 2 ** ((at - 255) / 32);
};
export const hybridLfoHz = (byte: number): number => 0.05 * 512 ** (byte / 255);
export const hybridDrive = (byte: number): number => 32 ** (byte / 255);

const NOTES = ['C-', 'C#', 'D-', 'D#', 'E-', 'F-', 'F#', 'G-', 'G#', 'A-', 'A#', 'B-'];
const noteName = (note: number): string => `${NOTES[(note - 1) % 12]}${Math.floor((note - 1) / 12)}`;
const plus = (v: number, text: string): string => (v > 0 ? `+${text}` : text);

/** The vowel filter goes through these; a value between two of them mixes both. */
export const HYBRID_VOWELS = ['A', 'E', 'I', 'O', 'U'] as const;
export function hybridVowelText(byte: number): string {
  const place = (Math.min(255, Math.max(0, byte)) / 255) * 4, from = Math.min(3, Math.floor(place)), share = Math.round((place - from) * 100);
  return share === 0 ? HYBRID_VOWELS[from] : share === 100 ? HYBRID_VOWELS[from + 1] : `${HYBRID_VOWELS[from]} to ${HYBRID_VOWELS[from + 1]} ${share}%`;
}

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
    case 'time':
    case 'acidDecay': {
      const ms = (def.unit === 'acidDecay' ? hybridAcidDecay(v) : hybridSeconds(v, period)) * 1000;
      return ms >= 1000 ? `${(ms / 1000).toFixed(1)} s` : ms >= 10 ? `${Math.round(ms)} ms` : `${ms.toFixed(1)} ms`;
    }
    case 'cutoff': return hertz(hybridCutoffHz(hybridFilterPosition(v), period));
    case 'acidCutoff': return hertz(200 * 2 ** hybridAcidOctaves(v));
    case 'lfoRate': return hertz(hybridLfoHz(v));
    case 'drive': return `x${hybridDrive(v).toFixed(1)}`;
    case 'note': return v ? noteName(v) : 'None';
    case 'lfoPitch': return `${(v / 64).toFixed(2)} st`;
    case 'count': return String(v);
    case 'cents': return `${v} cents`;
    case 'cycles': return `${(v / 128).toFixed(2)} cycles`;
    case 'position': return `${Math.round((v / 255) * 100)}%`;
    case 'signedPosition': return plus(v, `${Math.round((v / 128) * 100)}%`);
    case 'halfPosition': return `${Math.round((v / 512) * 100)}%`;
    case 'vowel': return hybridVowelText(v);
    case 'width': return `${Math.round((v / 256) * 100)}%`;
    default: return percent;
  }
}

/* ---- the song: effect block and header ---- */

export type HybridSongGroup = 'delay1' | 'delay2' | 'reverb' | 'chorus' | 'ducking' | 'notDucked' | 'compressor' | 'output' | 'song';
type SongUnit = 'percent' | 'delay' | 'echo' | 'reverbDecay' | 'damping' | 'lfoRate' | 'samples' | 'depth' | 'level' | 'knee' | 'count' | 'clock' | 'tempo'
  | 'motion' | 'preDelay' | 'track' | 'duckGain' | 'time' | 'threshold' | 'ratio' | 'attack' | 'compressorRelease' | 'makeup' | 'stereoWidth';

export interface HybridSongParam {
  key: string;
  label: string;
  group: HybridSongGroup;
  /** Block of the file (readHybridBlock): 0 the effects, -2 the song settings. */
  block: 0 | -2;
  offset: number;
  min: number;
  max: number;
  def: number;
  unit: SongUnit;
  bit?: number;
  /** A switch of a whole byte: on while the byte is above 0. No number of its own in the file. */
  toggle?: boolean;
  /** Two bytes, high byte first. */
  word?: boolean;
  /** A choice: the value in the file and its name. */
  options?: ReadonlyArray<{ value: number; label: string }>;
}

/** The two parameter blocks of a song, the length of its order list and its number of tracks. */
export interface HybridSongBlocks { effects: number[]; song: number[]; orders: number; tracks: number }

const effect = (offset: number, key: string, label: string, group: HybridSongGroup, unit: SongUnit, def = 0): HybridSongParam =>
  ({ key, label, group, block: 0, offset, min: 0, max: 255, def, unit });
const effectOn = (bit: number, key: string, label: string, group: HybridSongGroup): HybridSongParam =>
  ({ key, label, group, block: -2, offset: 8, bit, min: 0, max: 1, def: 0, unit: 'count' });
const setting = (offset: number, key: string, label: string, min: number, max: number, def: number, unit: SongUnit, more: Partial<HybridSongParam> = {}): HybridSongParam =>
  ({ key, label, group: 'song', block: -2, offset, min, max, def, unit, ...more });
const TEMPO_AT = 9;
const DUCK_SOURCE = 18, COMPRESSOR_RATIO = 21;

/**
 * What an effect that is switched on for the first time starts with, [effect byte, value]: every one of these that is still 0.
 * Ducking: the setting the owner chose by ear (2026-12-25). Compressor: a clear pump, also by the owner (2026-12-25). On Ladder
 * Weather it takes 5.8 dB off on the kick and 1.4 dB just before the next one, and the make-up of 6 dB gives the level back.
 * public/templates/amigaHybrid.hyb holds the same five bytes, so a new song starts with it on.
 */
export const HYBRID_DUCKING_START = [[27, 215], [19, 55]] as const;
export const HYBRID_COMPRESSOR_START_RATIO = 224;
export const HYBRID_COMPRESSOR_START = [[20, 120], [COMPRESSOR_RATIO, HYBRID_COMPRESSOR_START_RATIO], [22, 32], [23, 56], [24, 64]] as const;

/** The controls of a song, in the order of the panel. No key is also a patch key: both are `amigaHybrid.<key>` for MIDI. */
export const HYBRID_SONG_PARAMS: readonly HybridSongParam[] = [
  effectOn(0, 'delay1On', 'Delay 1', 'delay1'),
  effect(0, 'delay1Left', 'Time Left', 'delay1', 'delay'),
  effect(1, 'delay1Right', 'Time Right', 'delay1', 'delay'),
  effect(2, 'delay1Feedback', 'Feedback', 'delay1', 'echo'),
  effectOn(1, 'delay2On', 'Delay 2', 'delay2'),
  effect(4, 'delay2Left', 'Time Left', 'delay2', 'delay'),
  effect(5, 'delay2Right', 'Time Right', 'delay2', 'delay'),
  effect(6, 'delay2Feedback', 'Feedback', 'delay2', 'echo'),
  effectOn(2, 'reverbOn', 'Reverb', 'reverb'),
  effect(8, 'reverbSize', 'Size', 'reverb', 'percent'),
  effect(9, 'reverbDecay', 'Decay', 'reverb', 'reverbDecay'),
  effect(10, 'reverbDamping', 'Damping', 'reverb', 'damping'),
  effect(26, 'reverbPreDelay', 'Reverb Pre-Delay', 'reverb', 'preDelay'),
  effect(11, 'reverbMotion', 'Reverb Motion', 'reverb', 'motion'),
  effectOn(3, 'chorusOn', 'Chorus', 'chorus'),
  effect(12, 'chorusRate', 'Rate', 'chorus', 'lfoRate'),
  effect(13, 'chorusDepth', 'Depth', 'chorus', 'depth'),
  effect(14, 'chorusDelay', 'Base Delay', 'chorus', 'samples'),
  effect(DUCK_SOURCE, 'duckSource', 'Duck Source', 'ducking', 'track'),
  effect(27, 'duckAmount', 'Duck Amount', 'ducking', 'duckGain'),
  effect(19, 'duckRelease', 'Duck Release', 'ducking', 'time'),
  ...Array.from({ length: 16 }, (_, i): HybridSongParam =>
    ({ key: `notDucked${i + 1}`, label: `Track ${i + 1}`, group: 'notDucked', block: 0, offset: i < 8 ? 29 : 28, bit: i % 8, min: 0, max: 1, def: 0, unit: 'count' })),
  { ...effect(COMPRESSOR_RATIO, 'compressorOn', 'Compressor', 'compressor', 'count'), max: 1, toggle: true },
  effect(20, 'compressorThreshold', 'Compressor Threshold', 'compressor', 'threshold'),
  effect(COMPRESSOR_RATIO, 'compressorRatio', 'Compressor Ratio', 'compressor', 'ratio'),
  effect(22, 'compressorAttack', 'Compressor Attack', 'compressor', 'attack'),
  effect(23, 'compressorRelease', 'Compressor Release', 'compressor', 'compressorRelease'),
  effect(24, 'compressorMakeup', 'Compressor Makeup', 'compressor', 'makeup'),
  effect(16, 'masterLevel', 'Master Level', 'output', 'level', 255),
  effectOn(4, 'softLimitOn', 'Soft Limit', 'output'),
  effect(17, 'softLimitKnee', 'Soft Limit Knee', 'output', 'knee', 128),
  { ...effect(25, 'stereoWidth', 'Stereo Width', 'output', 'stereoWidth'), min: -128, max: 127 },
  setting(0, 'fourChannels', 'Four Channels', 0, 1, 0, 'count', { bit: 0 }),
  setting(1, 'mixRate', 'Mix Rate', 0, 1, 0, 'count', { options: [{ value: 0, label: '28604 Hz' }, { value: 1, label: '22030 Hz' }] }),
  setting(2, 'processor', 'Target Processor', 2, 6, 6, 'count', { options: [2, 3, 4, 6].map((value) => ({ value, label: `680${value}0` })) }),
  setting(3, 'clock', 'Target Clock', 700, 20000, 5000, 'clock', { word: true }),
  setting(5, 'restart', 'Restart Position', 0, 65535, 0, 'count', { word: true }),
  setting(7, 'speed', 'Ticks per Row', 1, 255, 6, 'count'),
  setting(TEMPO_AT, 'tempo', 'Tempo', 32, 255, 125, 'tempo', { word: true }),
];

export const hybridSongParam = (key: string): HybridSongParam | undefined => HYBRID_SONG_PARAMS.find((p) => p.key === key);
export const hybridSongPeriod = (blocks: Pick<HybridSongBlocks, 'song'>): 124 | 161 => (blocks.song[1] ? 161 : 124);
/** The restart position ends at the last order, the duck source at the last track. */
export const hybridSongMax = (blocks: HybridSongBlocks, def: HybridSongParam): number => 
  (def.key === 'restart' ? blocks.orders - 1 : def.key === 'duckSource' ? blocks.tracks : def.max);
/** A tick at 125 BPM is 20 ms: BPM of a tick of so many mixed samples, and the other way round. */
const tempoSwap = (value: number, period: number): number => Math.round((hybridMixRate(period) * 2.5) / Math.max(1, value));

export function hybridSongValue(blocks: HybridSongBlocks, def: HybridSongParam): number {
  const bytes = def.block ? blocks.song : blocks.effects;
  const byte = bytes[def.offset] ?? 0;
  if (def.bit !== undefined) return (byte >> def.bit) & 1;
  if (def.toggle) return byte ? 1 : 0;
  if (def.min < 0) return byte > 127 ? byte - 256 : byte;
  const value = def.word ? byte * 256 + (bytes[def.offset + 1] ?? 0) : byte;
  return def.unit === 'tempo' ? tempoSwap(value, hybridSongPeriod(blocks)) : value;
}

/** The player counts a delay time of 0 as 1, and refuses 0 in a delay that is on: the effects with 1 there. `on`: byte 8 of the song settings. */
export const withDelayTimes = (effects: number[], on: number): number[] =>
  effects.map((time, at) => (((at < 2 && on & 1) || ((at === 4 || at === 5) && on & 2)) ? Math.max(1, time) : time));

/** The tempo word of `song` for the mix rate of `next`: a tick keeps its time at another rate. */
const tempoAtRateOf = (song: number[], next: number[]): number => Math.max(1, Math.round(
  ((song[TEMPO_AT] * 256 + song[TEMPO_AT + 1]) * hybridSongPeriod({ song })) / hybridSongPeriod({ song: next })));

/** `now` with the change from `from` to `to`, control by control; a control that someone changed since `from` stays. */
export function mergeHybridSong(
  now: Pick<HybridSongBlocks, 'effects' | 'song'>, from: Pick<HybridSongBlocks, 'effects' | 'song'>, to: Pick<HybridSongBlocks, 'effects' | 'song'>,
): Pick<HybridSongBlocks, 'effects' | 'song'> {
  const next = { effects: [...now.effects], song: [...now.song] };
  let ownTempo = false;
  for (const def of HYBRID_SONG_PARAMS) {
    const block = def.block ? 'song' : 'effects';
    const mask = def.bit === undefined ? 255 : 1 << def.bit;
    const places = def.word ? [def.offset, def.offset + 1] : [def.offset];
    const same = (a: typeof now, b: typeof now): boolean => places.every((at) => ((a[block][at] ^ b[block][at]) & mask) === 0);
    const kept = !same(now, from);
    if (def.key === 'tempo') ownTempo = kept;
    if (kept || same(from, to)) continue;
    for (const at of places) next[block][at] = (next[block][at] & ~mask) | (to[block][at] & mask);
  }
  if (ownTempo && next.song[1] !== now.song[1]) {
    const samples = tempoAtRateOf(now.song, next.song);
    next.song[TEMPO_AT] = samples >> 8;
    next.song[TEMPO_AT + 1] = samples & 255;
  }
  next.effects = withDelayTimes(next.effects, next.song[8]);
  return next;
}

/** The blocks with one control set, held inside its range, and with what must follow it. */
export function withHybridSongValue(blocks: HybridSongBlocks, def: HybridSongParam, value: number): HybridSongBlocks {
  const v = Math.min(hybridSongMax(blocks, def), Math.max(def.min, Math.round(value)));
  const next = { ...blocks, effects: [...blocks.effects], song: [...blocks.song] };
  const bytes = def.block ? next.song : next.effects;
  const word = (at: number, w: number): void => { bytes[at] = w >> 8; bytes[at + 1] = w & 255; };
  if (def.bit !== undefined) bytes[def.offset] = (bytes[def.offset] & ~(1 << def.bit)) | (v << def.bit);
  else if (def.word) word(def.offset, def.unit === 'tempo' ? tempoSwap(v, hybridSongPeriod(blocks)) : v);
  else if (def.toggle) bytes[def.offset] = v ? bytes[def.offset] || HYBRID_COMPRESSOR_START_RATIO : 0; // the compressor is the only one
  else bytes[def.offset] = v & 255;
  // Off to on with nothing set: at 0 the ducking does nothing, and neither does the compressor with its threshold at the top.
  const starts = (on: number, needs: number, values: ReadonlyArray<readonly [number, number]>): void => {
    if (!blocks.effects[on] && next.effects[on] && !next.effects[needs]) for (const [at, start] of values) next.effects[at] ||= start;
  };
  starts(DUCK_SOURCE, 27, HYBRID_DUCKING_START);
  starts(COMPRESSOR_RATIO, 20, HYBRID_COMPRESSOR_START);
  if (def.key === 'mixRate' && v !== blocks.song[1]) word(TEMPO_AT, tempoAtRateOf(blocks.song, next.song));
  next.effects = withDelayTimes(next.effects, next.song[8]);
  return next;
}

/* The laws of the effects (amiga-hybrid/core/hy_core.s). */
export const hybridDelaySeconds = (byte: number, period: number): number => (128 * Math.max(1, byte)) / hybridMixRate(period);
export const hybridReverbFeedback = (byte: number): number => (16384 + 62 * byte) / 32768;
export const hybridReverbDamping = (byte: number): number => (103 * byte) / 32768;
export const hybridKnee = (byte: number): number => (8192 + 96 * byte) / 32768;
/** Lowest gain of a track that ducks. */
export const hybridDuckGain = (byte: number): number => 1 - (byte + (byte >> 7)) / 256;
export const hybridThresholdDb = (byte: number): number => (-6.0206 * byte) / 32;
/** Share of the level above the threshold that is taken off: 0 off, 1 a limiter. */
export const hybridCompression = (byte: number): number => (byte + (byte >> 7)) / 256;
export const hybridMakeupDb = (byte: number): number => (6.0206 * byte) / 64;
/** Time constants: 63 percent of the way. */
export const hybridCompressorAttack = (byte: number, period: number): number => (1 + (byte * byte) / 512) * hybridSeconds(0, period);
export const hybridCompressorRelease = (byte: number, period: number): number => (1 + (byte * byte) / 32) * hybridSeconds(0, period);
/** Level of the side signal, 0 mono, 1 as it is. */
export const hybridStereoWidth = (value: number): number => 1 + value / 128;
/** Way of the reverb's delays and its pre-delay, in samples of the mix. */
export const hybridReverbMotion = (byte: number): number => byte / 8;
export const hybridPreDelay = (byte: number): number => 16 * byte;

export function hybridSongValueText(def: HybridSongParam, value: number, period: number): string {
  const v = Math.round(value);
  const ms = (samples: number): string => `${((samples / hybridMixRate(period)) * 1000).toFixed(2)} ms`;
  const time = (seconds: number): string => (seconds >= 1 ? `${seconds.toFixed(1)} s` : `${(seconds * 1000).toFixed(seconds >= 0.01 ? 0 : 1)} ms`);
  const decibels = (db: number): string => `${db.toFixed(1)} dB`;
  switch (def.unit) {
    case 'delay': return `${Math.round(hybridDelaySeconds(v, period) * 1000)} ms`;
    case 'echo': case 'percent': return `${Math.round((v / 256) * 100)}%`;
    case 'level': return `${Math.round(((v + (v >> 7)) / 256) * 100)}%`;
    case 'reverbDecay': return `${Math.round(hybridReverbFeedback(v) * 100)}%`;
    case 'damping': return `${Math.round(hybridReverbDamping(v) * 100)}%`;
    case 'knee': return `${Math.round(hybridKnee(v) * 100)}%`;
    case 'lfoRate': return `${hybridLfoHz(v).toFixed(2)} Hz`;
    case 'depth': return ms(2 * v);
    case 'samples': return ms(2 + 4 * v);
    case 'motion': return v ? ms(hybridReverbMotion(v)) : 'Off';
    case 'preDelay': return v ? ms(hybridPreDelay(v)) : 'Off';
    case 'track': return v ? `Track ${v}` : 'Off';
    case 'duckGain': return v ? (hybridDuckGain(v) ? decibels(20 * Math.log10(hybridDuckGain(v))) : 'Silent') : 'Off';
    case 'time': return time(hybridSeconds(v, period));
    case 'attack': return time(hybridCompressorAttack(v, period));
    case 'compressorRelease': return time(hybridCompressorRelease(v, period));
    case 'threshold': return decibels(hybridThresholdDb(v));
    case 'ratio': return !v ? 'Off' : v === 255 ? 'Limiter' : `${(1 / (1 - hybridCompression(v))).toFixed(1)} to 1`;
    case 'makeup': return plus(v, decibels(hybridMakeupDb(v)));
    case 'stereoWidth': return v === -128 ? 'Mono' : `${Math.round(hybridStereoWidth(v) * 100)}%`;
    case 'clock': return `${(v / 100).toFixed(2)} MHz`;
    case 'tempo': return `${v} BPM`;
    default: return String(v);
  }
}
