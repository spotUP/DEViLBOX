/**
 * The D-50's preset bank: sounds made for DEViLBOX from the patch bytes (d50Params.ts), on top of D50_INIT_PATCH.
 * None is a Roland factory patch and none carries a Roland patch name. The idea of a small hand-made bank that covers
 * every structure, ring modulation, the pitch envelope and the effects is PicoFaceD5's (d5_presets.h, Michi71,
 * GPL-3.0-or-later, the source of our engine); no values are taken from there.
 *
 * Chosen by synthesis knowledge and by measurement (__tests__/d50Presets.test.ts renders each one through the engine).
 * Nobody has listened to them yet.
 */
import { D50_BLOCK, D50_INIT_PATCH, d50ByteKey } from './d50Patch';
import { D50_NAMES, D50_USED_BYTES, d50NameWrites } from './d50Params';

/** Byte in its block to value. */
type Bytes = Record<number, number>;
type Five = [number, number, number, number, number];
/** Five times, then Level 1 to 3, Sustain Level and End Level. */
type Shape = [times: Five, levels: Five];
/** Partial 1, partial 2, and the tone's common block. */
type Tone = [partial1: Bytes, partial2: Bytes, common?: Bytes];

const run = (from: number, values: readonly number[]): Bytes => Object.fromEntries(values.map((v, i) => [from + i, v]));

// ── A partial ──
// The sawtooth plays an octave above the square at the same Pitch Coarse (d50Patch.ts), hence 24 and 36.
const saw = (semitones = 0, cents = 0): Bytes => ({ 0: 24 + semitones, 1: 50 + cents, 6: 1, 8: 0 });
const square = (semitones = 0, cents = 0, width = 0): Bytes => ({ 0: 36 + semitones, 1: 50 + cents, 6: 0, 8: width });
/** A PCM wave by its number in D50_PCM_WAVES, counted from 0. Silent without the wave ROMs. */
const pcm = (wave: number, semitones = 0, cents = 0): Bytes => ({ 0: 36 + semitones, 1: 50 + cents, 7: wave });
/** LFO choice: 0 LFO 1, 2 LFO 2, 4 LFO 3 (the odd numbers are the same LFOs upside down). */
const pulseWidthLfo = (lfo: number, depth: number): Bytes => ({ 10: lfo, 11: depth });
const filterLfo = (lfo: number, depth: number): Bytes => ({ 32: lfo, 33: depth });
const levelLfo = (lfo: number, depth: number): Bytes => ({ 51: lfo, 52: depth });
const filter = (cutoff: number, resonance: number, depth: number, shape?: Shape): Bytes =>
  ({ 13: cutoff, 14: resonance, 18: depth, ...(shape && { ...run(22, shape[0]), ...run(27, shape[1]) }) });
const amp = (level: number, shape: Shape): Bytes => ({ 35: level, ...run(39, shape[0]), ...run(44, shape[1]) });
/** Pitch follows LFO 1 by the tone's Pitch LFO Depth; `LEVER`: only by the modulation lever and aftertouch. */
const VIBRATO: Bytes = { 3: 1 };
const VIBRATO_DOWN: Bytes = { 3: 2 };
const LEVER: Bytes = { 3: 3 };
const PITCH_ENVELOPE: Bytes = { 4: 1 };

// ── A tone's common block ──
// Structures: 1 two synthesized partials, 2 the same with ring modulation, 3 PCM and synthesized, 4 the same with
// ring modulation, 6 two PCM partials. A ring structure plays partial 1 plus the ring product of both.
const structure = (number: number): Bytes => ({ 10: number - 1 });
const RING = structure(2);
const chorus = (type: number, rate: number, depth: number, balance: number): Bytes => ({ 42: type - 1, 43: rate, 44: depth, 45: balance });
const lfo = (number: 1 | 2 | 3, wave: number, rate: number, delay = 0): Bytes => run(25 + (number - 1) * 4, [wave, rate, delay]);
const TRIANGLE = 0, SQUARE = 2, RANDOM = 3;
/** Four times (0 to 50), then Level 0 to 2, Sustain Level and End Level in steps either side of 0. */
const pitchEnvelope = (times: [number, number, number, number], levels: Five): Bytes => ({ ...run(13, times), ...run(17, levels.map((l) => 50 + l)) });
const pitchLfoDepth = (depth: number): Bytes => ({ 22: depth });
const partialBalance = (balance: number): Bytes => ({ 47: balance });

// ── The patch block ──
const SPLIT_AT_C4: Bytes = { 18: 2, 19: 24 };
const SOLO: Bytes = { 18: 4 };
const DUAL_SOLO: Bytes = { 18: 5 };
const reverb = (type: number, balance: number): Bytes => ({ 30: type - 1, 31: balance });
const glide = (time: number): Bytes => ({ 41: 1, 20: 2, 28: time });
const chase = (level: number, time: number): Bytes => ({ 40: 1, 34: 0, 35: level, 36: time });
const toneDetune = (cents: number): Bytes => ({ 24: 50 - cents, 25: 50 + cents });

// ── Level envelopes ──
const PAD: Shape = [[60, 50, 60, 60, 62], [100, 95, 90, 85, 0]];
const STRINGS: Shape = [[46, 50, 60, 60, 54], [100, 95, 90, 88, 0]];
const BRASS: Shape = [[24, 45, 55, 60, 38], [100, 92, 85, 82, 0]];
const ORGAN: Shape = [[3, 20, 20, 20, 18], [100, 100, 100, 100, 0]];
const LEAD: Shape = [[8, 40, 55, 60, 35], [100, 95, 90, 90, 0]];
const BASS: Shape = [[3, 40, 55, 60, 30], [100, 85, 75, 70, 0]];
const KEYS: Shape = [[3, 45, 58, 72, 45], [100, 70, 45, 0, 0]];
/** A slower start than KEYS: the partials of a chord do not all reach their first edge at full level together. */
const SOFT_KEYS: Shape = [[18, 45, 58, 72, 45], [100, 70, 45, 0, 0]];
const CLAV: Shape = [[3, 42, 50, 60, 25], [100, 70, 35, 0, 0]];
const BELL: Shape = [[3, 50, 60, 70, 62], [100, 75, 45, 0, 0]];
const CLICK: Shape = [[0, 25, 35, 40, 20], [100, 30, 0, 0, 0]];
const BREATH: Shape = [[3, 40, 50, 60, 40], [100, 60, 30, 20, 0]];
// ── Filter envelopes ──
const SLOW_OPEN: Shape = [[58, 60, 65, 65, 60], [100, 80, 70, 65, 0]];
const SWEEP: Shape = [[70, 70, 70, 70, 60], [100, 70, 50, 45, 0]];
const PLUCK: Shape = [[0, 38, 50, 60, 40], [100, 40, 20, 15, 0]];
const BLOW: Shape = [[32, 50, 60, 60, 45], [100, 75, 65, 60, 0]];
const STAB: Shape = [[16, 40, 55, 60, 40], [100, 60, 45, 40, 0]];

interface Definition {
  name: string;
  group: string;
  upper: Tone;
  /** With a lower tone the patch is Dual, unless `patch` says otherwise; without one it is Whole. */
  lower?: Tone;
  patch?: Bytes;
  needsRom?: true;
}

const padSaw = (semitones: number, cents: number, cutoff = 48, level = 85): Bytes =>
  ({ ...saw(semitones, cents), ...filter(cutoff, 4, 30, SLOW_OPEN), ...amp(level, PAD) });
const stringSaw = (semitones: number, cents: number, level = 85): Bytes =>
  ({ ...saw(semitones, cents), ...filter(58, 2, 15, SLOW_OPEN), ...amp(level, STRINGS), ...VIBRATO });
const BOWING = { ...pitchLfoDepth(10), ...lfo(1, TRIANGLE, 58, 60) };

const DEFINITIONS: Definition[] = [
  // ── Pads ──
  { name: 'Slow Tide', group: 'Pads',
    upper: [padSaw(0, -6), padSaw(0, 7), chorus(3, 45, 55, 55)],
    lower: [padSaw(-12, -4, 42), { ...square(0, 5, 30), ...pulseWidthLfo(0, 40), ...filter(44, 4, 25, SLOW_OPEN), ...amp(75, PAD) }, { ...chorus(5, 40, 50, 50), ...lfo(1, TRIANGLE, 40) }],
    patch: reverb(3, 50) },
  { name: 'Hollow Halo', group: 'Pads',
    upper: [{ ...square(0, -5, 40), ...pulseWidthLfo(0, 45), ...filter(55, 6, 20, SLOW_OPEN), ...amp(85, PAD) },
      { ...square(0, 6, 55), ...pulseWidthLfo(2, 50), ...filter(55, 6, 20, SLOW_OPEN), ...amp(85, PAD) },
      { ...lfo(1, TRIANGLE, 38), ...lfo(2, TRIANGLE, 44), ...chorus(2, 50, 50, 50) }],
    lower: [{ ...square(-12, -3, 30), ...pulseWidthLfo(0, 40), ...filter(45, 2, 20, SLOW_OPEN), ...amp(80, PAD) }, padSaw(0, 4, 38, 60), lfo(1, TRIANGLE, 35)],
    patch: reverb(4, 50) },
  { name: 'Fifth Lantern', group: 'Pads',
    upper: [padSaw(0, -4, 50), padSaw(7, 3, 46, 75), chorus(4, 45, 50, 50)],
    lower: [{ ...square(12, 0, 20), ...filter(60, 2, 25, SLOW_OPEN), ...amp(70, PAD) }, { ...square(19, 4), ...filter(60, 2, 25, SLOW_OPEN), ...amp(85, PAD) }, { ...RING, ...partialBalance(40) }],
    patch: reverb(3, 55) },
  { name: 'Winter Glass', group: 'Pads',
    upper: [{ ...square(12), ...filter(70, 3, 20, SLOW_OPEN), ...amp(85, STRINGS) }, { ...square(24, 10), ...filter(75, 0, 10), ...amp(90, STRINGS) }, { ...RING, ...partialBalance(45), ...chorus(6, 50, 45, 55) }],
    lower: [padSaw(0, -5, 40), padSaw(0, 5, 40), chorus(3, 40, 50, 50)],
    patch: reverb(4, 55) },
  { name: 'Dusk Sweep', group: 'Pads',
    upper: [{ ...saw(0, -7), ...filter(25, 18, 70, SWEEP), ...amp(85, PAD) }, { ...saw(0, 7), ...filter(25, 18, 70, SWEEP), ...amp(85, PAD) }, chorus(3, 40, 55, 50)],
    lower: [{ ...square(-12, 0, 50), ...pulseWidthLfo(0, 35), ...filter(35, 6, 40, SWEEP), ...amp(80, PAD) }, padSaw(-12, 5, 36, 70), lfo(1, TRIANGLE, 36)],
    patch: reverb(3, 45) },
  { name: 'Wide Veil', group: 'Pads',
    upper: [padSaw(12, -9, 50, 75), padSaw(12, 9, 50, 75), chorus(7, 45, 65, 60)],
    lower: [padSaw(0, -8, 46), padSaw(0, 8, 46), chorus(5, 38, 60, 60)],
    patch: { ...toneDetune(5), ...reverb(3, 50) } },

  // ── Keys and bells ──
  { name: 'Tine Keys', group: 'Keys and Bells',
    upper: [{ ...square(), ...filter(45, 2, 35, PLUCK), ...amp(90, KEYS) }, { ...square(19), ...filter(70, 0, 20, PLUCK), ...amp(75, CLAV) }, { ...RING, ...partialBalance(55), ...chorus(2, 50, 35, 40) }],
    lower: [{ ...saw(0, -3), ...filter(35, 2, 30, PLUCK), ...amp(85, KEYS) }, { ...square(0, 3, 30), ...filter(40, 2, 30, PLUCK), ...amp(80, KEYS) }, chorus(3, 45, 40, 40)],
    patch: reverb(2, 35) },
  { name: 'Frost Bell', group: 'Keys and Bells',
    upper: [{ ...square(12), ...filter(80, 0, 10), ...amp(100, BELL) }, { ...square(19, 20), ...filter(85, 0, 10), ...amp(100, BELL) }, { ...RING, ...chorus(4, 45, 40, 45) }],
    lower: [{ ...saw(12), ...filter(60, 0, 20, PLUCK), ...amp(85, BELL) }, { ...saw(21), ...filter(70, 0, 10), ...amp(95, BELL) }, RING],
    patch: reverb(3, 55) },
  { name: 'Tin Chime', group: 'Keys and Bells',
    upper: [{ ...square(24), ...filter(85, 0, 10), ...amp(100, BELL) }, { ...square(35), ...filter(90, 0, 0), ...amp(100, CLAV) }, RING],
    lower: [{ ...square(12, 0, 20), ...filter(55, 4, 35, PLUCK), ...amp(90, CLAV) }, { ...saw(24, 5), ...filter(50, 2, 30, PLUCK), ...amp(70, CLAV) }, chorus(2, 55, 30, 35)],
    patch: reverb(1, 45) },
  { name: 'Clav Wire', group: 'Keys and Bells',
    upper: [{ ...square(0, -4, 30), ...filter(46, 4, 30, PLUCK), ...amp(100, SOFT_KEYS) }, { ...saw(0, 5), ...filter(50, 3, 25, PLUCK), ...amp(70, SOFT_KEYS) }, chorus(1, 50, 20, 15)],
    patch: reverb(7, 20) },
  { name: 'Music Box Ring', group: 'Keys and Bells',
    upper: [{ ...saw(24), ...filter(75, 0, 15, PLUCK), ...amp(100, BELL) }, { ...square(31), ...filter(85, 0, 0), ...amp(100, CLAV) }, { ...RING, ...partialBalance(45) }],
    lower: [{ ...square(12, 0, 40), ...filter(50, 0, 25, PLUCK), ...amp(90, CLAV) }, { ...square(24, 0, 60), ...filter(55, 0, 25, PLUCK), ...amp(70, CLAV) }, chorus(2, 50, 30, 30)],
    patch: reverb(2, 45) },

  // ── Basses ──
  { name: 'Round Sub', group: 'Basses',
    upper: [{ ...square(), ...filter(30, 0, 25, PLUCK), ...amp(100, BASS) }, { ...square(-12), ...filter(25, 0, 15, PLUCK), ...amp(100, BASS) }, chorus(1, 50, 0, 0)],
    patch: reverb(7, 10) },
  { name: 'Rubber Pulse', group: 'Basses',
    upper: [{ ...square(0, 0, 30), ...pulseWidthLfo(0, 25), ...filter(38, 6, 40, PLUCK), ...amp(95, BASS) },
      { ...square(0, 6, 40), ...pulseWidthLfo(0, 25), ...filter(38, 6, 40, PLUCK), ...amp(95, BASS) }, { ...lfo(1, TRIANGLE, 50), ...chorus(1, 50, 20, 15) }],
    patch: reverb(7, 12) },
  { name: 'Saw Floor', group: 'Basses',
    upper: [{ ...saw(0, -5), ...filter(38, 12, 50, PLUCK), ...amp(90, BASS) }, { ...saw(0, 5), ...filter(38, 12, 50, PLUCK), ...amp(90, BASS) }, chorus(1, 50, 25, 20)],
    lower: [{ ...square(-12), ...filter(30, 0, 20, PLUCK), ...amp(100, BASS) }, { ...saw(-12, 3), ...filter(32, 4, 30, PLUCK), ...amp(80, BASS) }, chorus(1, 50, 0, 0)],
    patch: reverb(7, 12) },
  { name: 'Ring Grit', group: 'Basses',
    upper: [{ ...saw(), ...filter(65, 8, 40, PLUCK), ...amp(100, BASS) }, { ...square(12, 8), ...filter(60, 4, 30, PLUCK), ...amp(100, BASS) }, { ...RING, ...chorus(1, 50, 15, 15) }],
    patch: reverb(7, 12) },
  { name: 'Split Bass Keys', group: 'Basses',
    upper: [{ ...saw(0, -3), ...filter(45, 4, 35, PLUCK), ...amp(90, KEYS) }, { ...square(0, 4, 35), ...filter(50, 2, 30, PLUCK), ...amp(85, KEYS) }, chorus(3, 45, 40, 40)],
    lower: [{ ...square(0, 0, 40), ...filter(34, 8, 45, PLUCK), ...amp(100, BASS) }, { ...saw(0, 4), ...filter(30, 4, 35, PLUCK), ...amp(85, BASS) }, chorus(1, 50, 10, 10)],
    patch: { ...SPLIT_AT_C4, ...reverb(2, 25) } },

  // ── Leads ──
  { name: 'Saw Soloist', group: 'Leads',
    upper: [{ ...saw(0, -6), ...filter(62, 8, 30, STAB), ...amp(95, LEAD), ...VIBRATO }, { ...saw(0, 6), ...filter(62, 8, 30, STAB), ...amp(95, LEAD), ...VIBRATO },
      { ...pitchLfoDepth(18), ...lfo(1, TRIANGLE, 58, 55), ...chorus(2, 50, 30, 30) }],
    patch: { ...SOLO, ...glide(30), ...reverb(12, 30) } },
  { name: 'Square Whistle', group: 'Leads',
    upper: [{ ...square(12), ...filter(50, 20, 20, BLOW), ...amp(100, LEAD), ...VIBRATO }, { ...square(), ...filter(40, 4, 10), ...amp(60, LEAD), ...VIBRATO },
      { ...pitchLfoDepth(14), ...lfo(1, TRIANGLE, 60, 50), ...chorus(2, 50, 25, 25) }],
    patch: reverb(2, 40) },
  { name: 'Pulse Glide', group: 'Leads',
    upper: [{ ...square(0, -4, 50), ...pulseWidthLfo(2, 60), ...filter(60, 6, 25, STAB), ...amp(95, LEAD), ...LEVER },
      { ...square(0, 5, 65), ...pulseWidthLfo(4, 50), ...filter(60, 6, 25, STAB), ...amp(90, LEAD), ...LEVER }, { ...lfo(2, TRIANGLE, 45), ...lfo(3, TRIANGLE, 50) }],
    lower: [{ ...saw(-12), ...filter(50, 4, 25, STAB), ...amp(75, LEAD), ...LEVER }, { ...square(-12, 3, 30), ...filter(45, 4, 20, STAB), ...amp(75, LEAD), ...LEVER }],
    patch: { ...DUAL_SOLO, ...glide(40), ...reverb(13, 30) } },
  { name: 'Ring Shout', group: 'Leads',
    upper: [{ ...saw(), ...filter(65, 10, 25, STAB), ...amp(95, LEAD), ...PITCH_ENVELOPE, ...LEVER }, { ...saw(7), ...filter(70, 4, 15, STAB), ...amp(90, LEAD), ...PITCH_ENVELOPE, ...LEVER },
      { ...RING, ...pitchEnvelope([10, 20, 0, 0], [-12, 0, 0, 0, 0]), ...chorus(2, 50, 30, 30) }],
    patch: reverb(12, 35) },
  { name: 'Fifth Caller', group: 'Leads',
    upper: [{ ...saw(0, -3), ...filter(55, 8, 35, BLOW), ...amp(95, LEAD), ...LEVER }, { ...saw(7, 3), ...filter(55, 8, 35, BLOW), ...amp(80, LEAD), ...LEVER }, chorus(2, 50, 30, 30)],
    lower: [{ ...square(0, 0, 35), ...filter(50, 4, 25, BLOW), ...amp(80, LEAD), ...LEVER }, { ...square(-12), ...filter(40, 2, 15, BLOW), ...amp(70, LEAD), ...LEVER }],
    patch: reverb(2, 35) },

  // ── Strings and brass ──
  { name: 'Slow Bows', group: 'Strings and Brass',
    upper: [stringSaw(0, -8), stringSaw(0, 8), { ...BOWING, ...chorus(5, 45, 60, 60) }],
    lower: [stringSaw(0, -3), stringSaw(12, 4, 60), { ...BOWING, ...chorus(3, 40, 55, 55) }],
    patch: reverb(3, 50) },
  { name: 'Octave Bows', group: 'Strings and Brass',
    upper: [stringSaw(12, -6, 75), stringSaw(12, 7, 75), { ...BOWING, ...chorus(5, 45, 60, 60) }],
    lower: [stringSaw(0, -7), { ...square(-12, 0, 45), ...pulseWidthLfo(2, 40), ...filter(45, 2, 15, SLOW_OPEN), ...amp(75, STRINGS) }, { ...BOWING, ...lfo(2, TRIANGLE, 40), ...chorus(3, 40, 50, 50) }],
    patch: reverb(2, 45) },
  { name: 'Soft Brass', group: 'Strings and Brass',
    upper: [{ ...saw(0, -4), ...filter(35, 5, 55, BLOW), ...amp(95, BRASS), ...LEVER }, { ...saw(0, 4), ...filter(35, 5, 55, BLOW), ...amp(95, BRASS), ...LEVER }, chorus(2, 50, 30, 30)],
    lower: [{ ...saw(), ...filter(32, 3, 50, BLOW), ...amp(85, BRASS), ...LEVER }, { ...saw(-12), ...filter(30, 3, 45, BLOW), ...amp(70, BRASS), ...LEVER }],
    patch: reverb(2, 40) },
  { name: 'Brass Stab', group: 'Strings and Brass',
    upper: [{ ...saw(0, -5), ...filter(40, 6, 60, STAB), ...amp(95, LEAD), ...PITCH_ENVELOPE }, { ...saw(0, 5), ...filter(40, 6, 60, STAB), ...amp(95, LEAD), ...PITCH_ENVELOPE },
      { ...pitchEnvelope([8, 15, 0, 0], [-6, 0, 0, 0, 0]), ...chorus(2, 50, 30, 30) }],
    lower: [{ ...saw(-12), ...filter(38, 4, 55, STAB), ...amp(80, LEAD), ...PITCH_ENVELOPE }, { ...square(0, 3, 30), ...filter(40, 4, 50, STAB), ...amp(75, LEAD), ...PITCH_ENVELOPE },
      pitchEnvelope([8, 15, 0, 0], [-6, 0, 0, 0, 0])],
    patch: reverb(1, 35) },

  // ── Organs ──
  { name: 'Pulse Organ', group: 'Organs',
    upper: [{ ...square(), ...filter(70, 0, 0), ...amp(90, ORGAN) }, { ...square(12), ...filter(70, 0, 0), ...amp(75, ORGAN) }, chorus(6, 60, 40, 50)],
    lower: [{ ...square(19), ...filter(70, 0, 0), ...amp(55, ORGAN) }, { ...square(-12), ...filter(60, 0, 0), ...amp(80, ORGAN) }, chorus(6, 55, 40, 50)],
    patch: reverb(1, 25) },
  { name: 'Reed Organ', group: 'Organs',
    upper: [{ ...square(0, -3, 70), ...filter(60, 4, 0), ...amp(90, BRASS) }, { ...square(0, 3, 80), ...filter(60, 4, 0), ...amp(85, BRASS) }, chorus(3, 45, 35, 40)],
    lower: [{ ...saw(-12), ...filter(45, 2, 0), ...amp(80, BRASS) }, { ...square(12, 0, 60), ...filter(55, 0, 0), ...amp(50, BRASS) }],
    patch: reverb(4, 35) },
  { name: 'Ring Organ', group: 'Organs',
    upper: [{ ...square(), ...filter(65, 0, 0), ...amp(90, ORGAN) }, { ...square(24), ...filter(80, 0, 0), ...amp(85, CLICK) }, { ...RING, ...chorus(6, 60, 35, 45) }],
    lower: [{ ...square(-12), ...filter(55, 0, 0), ...amp(85, ORGAN) }, { ...square(12), ...filter(60, 0, 0), ...amp(60, ORGAN) }, chorus(6, 55, 35, 45)],
    patch: reverb(1, 25) },

  // ── Effects and textures ──
  { name: 'Falling Star', group: 'Effects and Textures',
    upper: [{ ...square(12), ...filter(80, 0, 10), ...amp(100, BELL), ...PITCH_ENVELOPE }, { ...square(19, 20), ...filter(85, 0, 0), ...amp(100, BELL), ...PITCH_ENVELOPE },
      { ...RING, ...pitchEnvelope([20, 35, 45, 50], [12, 0, -12, -24, -24]) }],
    lower: [{ ...saw(12, -6), ...filter(60, 10, 30, SWEEP), ...amp(85, BELL), ...PITCH_ENVELOPE }, { ...saw(12, 6), ...filter(60, 10, 30, SWEEP), ...amp(85, BELL), ...PITCH_ENVELOPE },
      pitchEnvelope([25, 40, 45, 50], [0, 0, -12, -24, -24])],
    patch: reverb(13, 60) },
  { name: 'Siren Machine', group: 'Effects and Textures',
    upper: [{ ...square(), ...filter(60, 15, 0), ...amp(90, ORGAN), ...VIBRATO }, { ...saw(), ...filter(55, 10, 0), ...amp(80, ORGAN), ...VIBRATO_DOWN },
      { ...pitchLfoDepth(80), ...lfo(1, SQUARE, 45), ...chorus(1, 50, 20, 20) }],
    patch: reverb(12, 35) },
  { name: 'Random Sparks', group: 'Effects and Textures',
    upper: [{ ...square(12), ...filter(55, 18, 0), ...filterLfo(0, 60), ...amp(100, LEAD), ...VIBRATO }, { ...square(19, 15), ...filter(60, 10, 0), ...filterLfo(0, 40), ...amp(100, LEAD), ...VIBRATO },
      { ...RING, ...pitchLfoDepth(70), ...lfo(1, RANDOM, 75) }],
    patch: reverb(14, 45) },
  { name: 'Metal Rain', group: 'Effects and Textures',
    upper: [{ ...square(7), ...filter(80, 0, 0), ...amp(100, BELL), ...levelLfo(2, 30) }, { ...square(18, 35), ...filter(85, 0, 0), ...amp(100, BELL) }, { ...RING, ...lfo(2, TRIANGLE, 80) }],
    lower: [{ ...saw(-7), ...filter(70, 6, 10), ...amp(90, BELL), ...levelLfo(2, 30) }, { ...square(4, 20), ...filter(80, 0, 0), ...amp(100, BELL) }, { ...RING, ...lfo(2, TRIANGLE, 72) }],
    patch: { ...chase(60, 40), ...reverb(14, 60) } },

  // ── With the PCM waves of the machine: these need the uploaded wave ROMs ──
  { name: 'Breath Pad', group: 'Needs Wave ROM', needsRom: true,
    upper: [{ ...pcm(31), ...amp(100, PAD) }, padSaw(0, 5, 45), { ...structure(3), ...chorus(3, 45, 50, 50) }],
    lower: [padSaw(0, -6), padSaw(-12, 6, 42, 75), chorus(5, 40, 50, 50)],
    patch: reverb(3, 50) },
  { name: 'Choir Glass', group: 'Needs Wave ROM', needsRom: true,
    upper: [{ ...pcm(64), ...amp(90, STRINGS) }, { ...square(12, 0, 30), ...filter(50, 2, 20, SLOW_OPEN), ...amp(60, PAD) }, { ...structure(3), ...chorus(4, 45, 50, 55) }],
    lower: [{ ...pcm(65), ...amp(85, STRINGS) }, padSaw(0, 6, 40, 65), { ...structure(3), ...chorus(3, 40, 50, 50) }],
    patch: reverb(4, 55) },
  { name: 'Hammer Keys', group: 'Needs Wave ROM', needsRom: true,
    upper: [{ ...pcm(15), ...amp(100, KEYS) }, { ...saw(0, 3), ...filter(40, 3, 35, PLUCK), ...amp(100, KEYS) }, { ...structure(3), ...chorus(2, 50, 30, 30) }],
    lower: [{ ...square(0, -3, 20), ...filter(40, 2, 30, PLUCK), ...amp(95, KEYS) }, { ...square(12, 0, 40), ...filter(45, 2, 25, PLUCK), ...amp(65, KEYS) }],
    patch: reverb(2, 35) },
  { name: 'Plucked Steel', group: 'Needs Wave ROM', needsRom: true,
    upper: [{ ...pcm(21), ...amp(100, KEYS) }, { ...square(0, 0, 70), ...filter(55, 8, 40, PLUCK), ...amp(90, CLAV) }, { ...structure(3), ...chorus(2, 50, 30, 30) }],
    lower: [{ ...pcm(8), ...amp(100, CLAV) }, { ...saw(12, 5), ...filter(50, 4, 35, PLUCK), ...amp(75, CLAV) }, structure(3)],
    patch: reverb(2, 35) },
  { name: 'Bowed Air', group: 'Needs Wave ROM', needsRom: true,
    upper: [{ ...pcm(44), ...amp(100, STRINGS) }, stringSaw(0, -7), { ...structure(3), ...BOWING, ...chorus(5, 45, 60, 60) }],
    lower: [stringSaw(0, 7), stringSaw(12, 0, 55), { ...BOWING, ...chorus(3, 40, 55, 55) }],
    patch: reverb(3, 50) },
  { name: 'Spectrum Bell', group: 'Needs Wave ROM', needsRom: true,
    upper: [{ ...pcm(67), ...amp(100, BELL) }, { ...square(19), ...filter(80, 0, 0), ...amp(100, BELL) }, { ...structure(4), ...chorus(4, 45, 40, 45) }],
    lower: [{ ...pcm(12), ...amp(100, BELL) }, { ...square(12, 0, 30), ...filter(55, 0, 20, PLUCK), ...amp(75, BELL) }, structure(3)],
    patch: reverb(3, 55) },
  { name: 'Flute Layer', group: 'Needs Wave ROM', needsRom: true,
    upper: [{ ...pcm(34), ...amp(95, BREATH) }, { ...square(0, 0, 10), ...filter(42, 2, 10, BLOW), ...amp(85, LEAD), ...VIBRATO },
      { ...structure(3), ...pitchLfoDepth(12), ...lfo(1, TRIANGLE, 58, 55), ...chorus(2, 50, 25, 25) }],
    patch: reverb(2, 40) },
  { name: 'Loop Machine', group: 'Needs Wave ROM', needsRom: true,
    upper: [{ ...pcm(76), ...amp(90, ORGAN) }, { ...pcm(80), ...amp(80, ORGAN) }, structure(6)],
    lower: [{ ...pcm(84), ...amp(80, ORGAN) }, { ...pcm(75), ...amp(30, ORGAN) }, structure(6)],
    patch: reverb(12, 35) },
];

/**
 * Total Volume per preset, measured (__tests__/d50Presets.test.ts): it brings the loudest 300 ms of one held key to
 * the level of the starting patch. A preset that is not listed plays at 100, like the starting patch.
 */
const TOTAL_VOLUME: Record<string, number> = {
  'Slow Tide': 75, 'Hollow Halo': 73, 'Fifth Lantern': 98, 'Winter Glass': 98, 'Wide Veil': 89, 'Frost Bell': 60,
  'Tin Chime': 53, 'Clav Wire': 80, 'Music Box Ring': 65, 'Round Sub': 51, 'Rubber Pulse': 56, 'Saw Floor': 54,
  'Split Bass Keys': 69, 'Saw Soloist': 79, 'Square Whistle': 96, 'Pulse Glide': 55, 'Fifth Caller': 74, 'Slow Bows': 85,
  'Octave Bows': 96, 'Soft Brass': 51, 'Brass Stab': 58, 'Pulse Organ': 59, 'Reed Organ': 88, 'Ring Organ': 57,
  'Falling Star': 68, 'Siren Machine': 55, 'Random Sparks': 81, 'Metal Rain': 82, 'Breath Pad': 87, 'Choir Glass': 48,
  'Hammer Keys': 76, 'Bowed Air': 93, 'Loop Machine': 61,
};

export interface D50Preset {
  name: string;
  group: string;
  /** Uses PCM waves: incomplete until the wave ROMs are uploaded. */
  needsRom: boolean;
  bytes: Uint8Array;
}

function build(d: Definition): D50Preset {
  const bytes = Uint8Array.from(D50_INIT_PATCH);
  const put = (base: number, block: Bytes | undefined) => {
    for (const [byte, value] of Object.entries(block ?? {})) bytes[base + Number(byte)] = value;
  };
  put(D50_BLOCK.upperPartial1, d.upper[0]);
  put(D50_BLOCK.upperPartial2, d.upper[1]);
  put(D50_BLOCK.upperCommon, d.upper[2]);
  put(D50_BLOCK.lowerPartial1, d.lower?.[0]);
  put(D50_BLOCK.lowerPartial2, d.lower?.[1]);
  put(D50_BLOCK.lowerCommon, d.lower?.[2]);
  put(D50_BLOCK.patch, { 18: d.lower ? 1 : 0, 32: TOTAL_VOLUME[d.name] ?? 100, ...d.patch });
  for (const [key, value] of Object.entries(d50NameWrites(D50_NAMES[0], d.name))) bytes[Number(key.slice(1))] = value;
  return { name: d.name, group: d.group, needsRom: d.needsRom === true, bytes };
}

export const D50_PRESETS: D50Preset[] = DEFINITIONS.map(build);

/**
 * A patch as an instrument stores it. Every byte is written, not only those that differ from the starting patch:
 * choosing a preset after another one must leave nothing of the first.
 */
export const d50PresetParameters = (bytes: Uint8Array): Record<string, number> =>
  ({ ...Object.fromEntries(D50_USED_BYTES.map((p) => [d50ByteKey(p), bytes[p]])), volume: 0.8 });
