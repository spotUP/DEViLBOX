/**
 * The programs of the X/Y effect pad: which effect a slot runs and what X and Y do to it.
 * Data only. The engine (src/engine/xypad) and the bar (src/components/xypad) both read this table.
 */

export type PadGroup = 'loop' | 'filter' | 'motion' | 'dirt' | 'echo' | 'reverb' | 'cloud' | 'bank' | 'synth';

/** A sample bank of the pad: nothing in it, taking sound in, holding sound, or sounding. */
export type PadBankState = 'empty' | 'waiting' | 'recording' | 'stopped' | 'playing';
export const PAD_BANK_COUNT = 4;
/** Decision 2026-12-26: bank sound is in no song and no saved set. It lives until the page is closed, and the pad says so. */
export const BANKS_NOT_SAVED = 'The sample banks are kept until the page is closed. They are not saved with a song.';

/** The headings of the program picker, in its order. */
export const PAD_GROUPS: { id: PadGroup; label: string }[] = [
  { id: 'loop', label: 'Stutter and loop' },
  { id: 'filter', label: 'Filter' },
  { id: 'motion', label: 'Sweep, flanger and slicer' },
  { id: 'dirt', label: 'Dirt and pitch' },
  { id: 'echo', label: 'Echo and dub' },
  { id: 'reverb', label: 'Reverb' },
  { id: 'cloud', label: 'Grain clouds and vocoder' },
  { id: 'bank', label: 'Sample banks' },
  { id: 'synth', label: 'Pad synths' },
];

export interface PadAxis {
  /**
   * Effect parameter key, `wet` (0-100) for the effect's own mix, `level` (0-1) for its loudness in the slot, or a looper field.
   * `then.<key>` is the same on the program's second effect. `lfo.rate` is the speed of the program's own sweep.
   */
  param: string;
  label: string;
  min: number;
  max: number;
  curve?: 'exp';
  unit?: string;
  /** Lengths in beats to step through in place of min..max. */
  beats?: readonly number[];
  /** With `beats`, on an effect: what the effect is given for that length at the tempo. Hz is one turn per length. */
  per?: 's' | 'ms' | 'Hz';
  /** Whole numbers only (the third slice, not slice 3.4). */
  whole?: true;
  /** With `whole`: what each value is called, from `min` up (a note name, a direction). */
  names?: readonly string[];
  /** Decibels added to the slot at the top of this axis, for an effect that gets quieter (or, negative, louder) along it. */
  lift?: number;
}

export interface PadProgram {
  id: string;
  label: string;
  group: PadGroup;
  /** Set: the slot runs the pad's own beat looper in this mode. Not set: `effectType`. */
  looper?: 'loop' | 'tape' | 'grain';
  /** Id in the effect registry. */
  effectType?: string;
  /**
   * Set: the slot runs this processor of the pad's worklet file, told `parameters` and the two axis values by name
   * (a length in beats as seconds). The bank player plays the pad's sample banks, the synth is its own sound source,
   * the pump turns what goes through it down on the beat.
   * With `looper` too, the looper runs beside it.
   */
  worklet?: 'xy-bank-player' | 'xy-pad-synth' | 'xy-pad-pump';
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
  /**
   * How much of the first effect stands in its sound (0..1, default 1), where the effect is the beat between it and the
   * plain sound: a phaser or a chorus alone only turns the phase, and nobody hears that.
   */
  wet?: number;
  /** Laid over the effect's default parameters (looper: fixed looper fields). */
  parameters: Record<string, number | string>;
  /** A second effect behind the first, in the same slot. `wet` (0..1, default 1) is how much of it lies over the first. */
  then?: { effectType: string; wet?: number; parameters: Record<string, number | string> };
  /**
   * The pad's own sweep on the first effect's cutoff, in step with the song and started at the touch:
   * `octaves` wide around the cutoff. Saw and step take one turn per length of the `lfo.rate` axis,
   * random one new value per length.
   */
  lfo?: { shape: PadLfoShape; octaves: number };
  x: PadAxis;
  y: PadAxis;
}

export type PadLfoShape = 'saw' | 'square' | 'random' | 'step';

const SHORT = [0.125, 0.25, 0.5, 1] as const;
const LONG = [0.5, 1, 2, 4] as const;
const BEAT_LABELS: Record<number, string> = {
  0.03125: '1/128', 0.0625: '1/64', 0.125: '1/32', 0.25: '1/16', 0.375: '3/32', 0.5: '1/8', 0.75: '3/16', 1: '1/4', 2: '1/2', 4: '1 bar', 8: '2 bars', 16: '4 bars',
};
// One turn of a sweep, slow at the left; one repeat of an echo, short at the left.
const SWEEP = [16, 8, 4, 2, 1, 0.5] as const;
const CHOP = [2, 1, 0.5, 0.25, 0.125] as const;
const ECHO = [0.125, 0.25, 0.375, 0.5, 0.75, 1] as const;
const turn = (beats: readonly number[], label = 'Speed'): PadAxis => ({ param: 'frequency', label, min: 0, max: 0, beats, per: 'Hz' });
// The dub echo's tape: its time glides, where a plain delay line clicks at every step of the hand.
const echoTime = (param = 'rate'): PadAxis => ({ param, label: 'Delay time', min: 0, max: 0, beats: ECHO, per: 'ms' });
const lfoTurn = (beats: readonly number[], label: string): PadAxis => ({ param: 'lfo.rate', label, min: 0, max: 0, beats, per: 'Hz' });
const STEPS = [1, 0.5, 0.25, 0.125] as const;
const CUTOFF = { param: 'frequency', label: 'Cutoff', curve: 'exp', unit: 'Hz' } as const;

const LEVEL: PadAxis = { param: 'level', label: 'Level', min: 0.4, max: 1 };
const BANK: PadAxis = { param: 'bank', label: 'Bank', min: 1, max: 4 };
const NOTE_NAMES = ['A', 'A#', 'B', 'C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#'] as const;
// Two octaves of semitones up from the A of `octave` (A1 is 55 Hz). The pad has no scale setting, so every semitone is there.
const pitch = (octave: number): PadAxis => ({
  param: 'note', label: 'Pitch', min: 0, max: 24, whole: true,
  names: Array.from({ length: 25 }, (_, i) => `${NOTE_NAMES[i % 12]}${octave + Math.floor((i + 9) / 12)}`),
});
const rootOf = (octave: number): number => 55 * 2 ** (octave - 1);
// One wave of a pad synth's own sweep, slow at the bottom.
const SYNTH_TURN: PadAxis = { param: 'turn', label: 'Sweep length', min: 0, max: 0, beats: [4, 2, 1, 0.5, 0.25], per: 's' };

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
    y: { param: 'speed', label: 'Speed', min: 0.85, max: 0.5, unit: 'x' } },

  // Resonance is the peak in dB of each of the filter's two stages: 12 was a 24 dB whistle that sat on
  // the limiter. 7 is a 14 dB peak, and the slot comes down 4 dB at the top to make room for it.
  { id: 'lowPass', label: 'Low pass filter', group: 'filter', effectType: 'Filter', space: [0.45, 0.4], parameters: { type: 'lowpass', rolloff: -24 },
    x: { param: 'frequency', label: 'Cutoff', min: 80, max: 8000, curve: 'exp', unit: 'Hz' },
    y: { param: 'Q', label: 'Resonance', min: 0.7, max: 5, lift: -4 } },
  { id: 'highPass', label: 'High pass filter', group: 'filter', effectType: 'Filter', space: [0.45, 0.45], parameters: { type: 'highpass', rolloff: -24 },
    x: { param: 'frequency', label: 'Cutoff', min: 80, max: 4000, curve: 'exp', unit: 'Hz' },
    y: { param: 'Q', label: 'Resonance', min: 0.7, max: 7, lift: -4 } },
  // Above 4 bits the noise hides under the music. Never fully wet: rounding turns quiet music into silence, and the plain
  // share (a quarter of the mix is 8 dB down) is what is left of it.
  { id: 'bitCrusher', label: 'Bit crusher', group: 'dirt', effectType: 'BitCrusher', trim: -2.5, space: [0.3, 0.35], soften: 7000, parameters: {},
    x: { param: 'bits', label: 'Bits', min: 4, max: 3 },
    y: { param: 'wet', label: 'Mix', min: 55, max: 75, unit: '%' } },
  { id: 'ringModulator', label: 'Ring modulator', group: 'dirt', effectType: 'RingMod', space: [0.35, 0.45], soften: 7000, parameters: {},
    x: { param: 'frequency', label: 'Frequency', min: 40, max: 4000, curve: 'exp', unit: 'Hz' },
    y: { param: 'mix', label: 'Mix', min: 35, max: 100, unit: '%', lift: -3 } },
  { id: 'tapeDirt', label: 'Tape dirt', group: 'dirt', effectType: 'TapeDegradation', hiss: true, trim: 2, space: [0.2, 0.35], parameters: {},
    x: { param: 'wow', label: 'Wow', min: 40, max: 100, unit: '%' },
    y: { param: 'saturation', label: 'Saturation', min: 30, max: 100, unit: '%', lift: 6.4 } },
  { id: 'frequencyShifter', label: 'Frequency shifter', group: 'dirt', effectType: 'FrequencyShifter', space: [0.4, 0.45], soften: 9000, parameters: {},
    x: { param: 'frequency', label: 'Shift', min: -500, max: 500, unit: 'Hz' },
    y: { param: 'wet', label: 'Mix', min: 40, max: 100, unit: '%' } },

  // The RE-201, not RETapeEcho: that one's head stands at 40 ms whatever its Repeat rate says, so its echo is gone before
  // the hand is off. One head without the spring, 602 to 245 ms; at most 0.9 x 0.85 of a repeat comes back, so it cannot howl.
  { id: 'tapeEcho', label: 'Tape echo', group: 'echo', effectType: 'RE201', adds: true, space: [0, 0.25], parameters: { delayMode: 1, reverbVolume: 0, echoVolume: 1 },
    x: { param: 'repeatRate', label: 'Repeat rate', min: 0.15, max: 0.7 },
    y: { param: 'intensity', label: 'Feedback', min: 0.5, max: 0.9 } },
  { id: 'dubEcho', label: 'Dub echo', group: 'echo', effectType: 'SpaceEcho', adds: true, space: [0, 0.25], parameters: {},
    x: { param: 'rate', label: 'Delay time', min: 50, max: 800, unit: 'ms' },
    y: { param: 'intensity', label: 'Feedback', min: 0, max: 1 } },
  { id: 'springReverb', label: 'Spring reverb', group: 'reverb', effectType: 'SpringReverb', adds: true, space: [0.2, 0], parameters: { mix: 1 },
    x: { param: 'decay', label: 'Decay', min: 0.1, max: 1, lift: -7 },
    y: { param: 'level', label: 'Mix', min: 0.75, max: 1 } },

  // Freeze 2 takes grains of the live sound; scatter and spray reach the whole half second it keeps.
  { id: 'grainCloud', label: 'Grain cloud', group: 'cloud', effectType: 'GranularFreeze', adds: true, trim: -6, space: [0.15, 0.3], parameters: { freeze: 2, density: 20, scatter: 50, spray: 100 },
    x: { param: 'grainSize', label: 'Grain size', min: 50, max: 250, unit: 'ms' },
    y: { param: 'pitch', label: 'Pitch', min: -12, max: 12, unit: 'st' } },
  { id: 'vocoder', label: 'Vocoder', group: 'cloud', effectType: 'Vocoder', trim: -13, space: [0.4, 0.55], parameters: { source: 'self' },
    x: { param: 'carrierFreq', label: 'Carrier', min: 55, max: 440, curve: 'exp', unit: 'Hz' },
    y: { param: 'formantShift', label: 'Formant', min: 0.5, max: 2, unit: 'x' } },

  // Mutable Instruments Clouds, one program per playback mode: all wet, its own reverb off (Space is the room).
  // New programs go at the end of their kind here; saved slots and sets hold the id, never a place in this list.
  { id: 'cloudsGranular', label: 'Granular cloud', group: 'cloud', effectType: 'Clouds', adds: true, space: [0.1, 0.3],
    parameters: { ...CLOUDS_BASE, playbackMode: 0, density: 0.8 },
    x: { param: 'position', label: 'Position', min: 0, max: 1 },
    y: { param: 'size', label: 'Grain size', min: 0.2, max: 1 } },
  { id: 'cloudsStretch', label: 'Time stretch', group: 'cloud', effectType: 'Clouds', adds: true, trim: 6, space: [0.1, 0.3],
    parameters: { ...CLOUDS_BASE, playbackMode: 1 },
    x: { param: 'position', label: 'Position', min: 0, max: 1 },
    y: { param: 'pitch', label: 'Pitch', min: -12, max: 12, unit: 'st' } },
  { id: 'cloudsDelay', label: 'Looping delay', group: 'cloud', effectType: 'Clouds', adds: true, trim: 6, space: [0.1, 0.3],
    parameters: { ...CLOUDS_BASE, playbackMode: 2 },
    x: { param: 'position', label: 'Delay time', min: 0, max: 1 },
    y: { param: 'feedback', label: 'Feedback', min: 0, max: 0.7 } },
  { id: 'cloudsSpectral', label: 'Spectral cloud', group: 'cloud', effectType: 'Clouds', adds: true, space: [0.1, 0.3],
    parameters: { ...CLOUDS_BASE, playbackMode: 3 },
    // Not Position: on a live sound it changes nothing that can be measured in this mode.
    x: { param: 'pitch', label: 'Pitch', min: -12, max: 12, unit: 'st' },
    y: { param: 'texture', label: 'Texture', min: 0.3, max: 1 } },

  // Mutable Instruments Warps. Level 1 is the drive of the carrier input, or the pitch of the internal
  // oscillator when one is on; in the hidden frequency shifter Algorithm is the shift and Level 1 the feedback.
  // Set on music at -22 dB, the level of a song. A fold of 0.04 is already a clear one; from 0.2 up nothing of the music is left in it.
  { id: 'warpsFolder', label: 'Wave folder', group: 'dirt', effectType: 'Warps', hiss: true, trim: -13, space: [0.35, 0.45], soften: 5000,
    parameters: { algorithm: 0.125, carrierShape: 0 },
    x: { param: 'timbre', label: 'Fold', min: 0.04, max: 0.15 },
    y: { param: 'level1', label: 'Drive', min: 0.3, max: 0.8, lift: -2 } },
  { id: 'warpsCrossModulator', label: 'Cross modulator', group: 'dirt', effectType: 'Warps', trim: 3, space: [0.35, 0.45], soften: 9000,
    parameters: { algorithm: 0.25, carrierShape: 1 },
    x: { param: 'level1', label: 'Oscillator pitch', min: 0, max: 1 },
    y: { param: 'timbre', label: 'Timbre', min: 0, max: 1, lift: -10 } },
  { id: 'warpsVocoder', label: 'Robot vocoder', group: 'cloud', effectType: 'Warps', hiss: true, trim: -15, space: [0.35, 0.45], soften: 9000,
    // The voice input full open, and no higher or further than this: beyond it the bands miss the music.
    parameters: { algorithm: 0.95, carrierShape: 1, level2: 1 },
    x: { param: 'level1', label: 'Oscillator pitch', min: 0, max: 0.5 },
    y: { param: 'timbre', label: 'Formant', min: 0.3, max: 0.7 } },
  { id: 'warpsShifter', label: 'Warped shifter', group: 'dirt', effectType: 'Warps', space: [0.35, 0.45], soften: 9000,
    parameters: { frequencyShifter: 1 },
    x: { param: 'algorithm', label: 'Shift', min: 0.3, max: 0.7 },
    y: { param: 'level1', label: 'Feedback', min: 0, max: 0.7 } },

  // ---- 2026-12-26, "the kaoss pad has very little effects": thoughts/shared/research/kaoss-gap-2026-12-26.md ----
  // Filters. A band pass keeps a slice of the music, so it is lifted; the isolator's middle is the mids alone.
  { id: 'bandPass', label: 'Band pass filter', group: 'filter', effectType: 'Filter', trim: 3, space: [0.45, 0.4], parameters: { type: 'bandpass', rolloff: -12 },
    x: { ...CUTOFF, min: 100, max: 5000, lift: 5 },
    y: { param: 'Q', label: 'Width', min: 0.7, max: 4, lift: 8 } },
  { id: 'steepLowPass', label: 'Steep low pass filter', group: 'filter', effectType: 'Filter', space: [0.45, 0.4], parameters: { type: 'lowpass', rolloff: -48 },
    x: { ...CUTOFF, min: 80, max: 8000 },
    y: { param: 'Q', label: 'Resonance', min: 0.7, max: 4, lift: -6 } },
  { id: 'isolator', label: 'Isolator', group: 'filter', effectType: 'EQ3', space: [0.4, 0.4], parameters: {},
    x: { param: 'low', label: 'Bass', min: -40, max: 3, unit: 'dB' },
    y: { param: 'high', label: 'Treble', min: -40, max: 3, unit: 'dB' } },
  { id: 'lowPassDelay', label: 'Low pass with delay', group: 'filter', effectType: 'Filter', space: [0.2, 0.4], parameters: { type: 'lowpass', rolloff: -24, Q: 3 },
    then: { effectType: 'SpaceEcho', wet: 0.4, parameters: { intensity: 0.5 } },
    x: echoTime('then.rate'),
    y: { ...CUTOFF, min: 100, max: 8000 } },
  { id: 'highPassDelay', label: 'High pass with delay', group: 'filter', effectType: 'Filter', space: [0.2, 0.4], parameters: { type: 'highpass', rolloff: -24, Q: 3 },
    then: { effectType: 'SpaceEcho', wet: 0.4, parameters: { intensity: 0.5 } },
    x: echoTime('then.rate'),
    y: { ...CUTOFF, min: 80, max: 1600 } },
  { id: 'lowPassReverb', label: 'Low pass with reverb', group: 'filter', effectType: 'Filter', space: [0.3, 0.1], parameters: { type: 'lowpass', rolloff: -24, Q: 3 },
    then: { effectType: 'DragonflyHall', wet: 0.3, parameters: {} },
    x: { param: 'then.decay', label: 'Reverb length', min: 10, max: 100, unit: '%' },
    y: { ...CUTOFF, min: 100, max: 8000 } },
  { id: 'highPassReverb', label: 'High pass with reverb', group: 'filter', effectType: 'Filter', space: [0.3, 0.1], parameters: { type: 'highpass', rolloff: -24, Q: 3 },
    then: { effectType: 'DragonflyHall', wet: 0.3, parameters: {} },
    x: { param: 'then.decay', label: 'Reverb length', min: 10, max: 100, unit: '%' },
    y: { ...CUTOFF, min: 80, max: 1600 } },

  // Motion: the speed is a length in beats, so every sweep and chop lands on the song's tempo.
  // The sweep runs in Hz, not in octaves: wider or higher than this it stands above the music most of the turn.
  { id: 'sweepLowPass', label: 'Sweeping low pass', group: 'motion', effectType: 'AutoFilter', space: [0.4, 0.4], parameters: { filterType: 'lowpass', octaves: 4 },
    x: turn(SWEEP, 'Sweep length'),
    y: { param: 'baseFrequency', label: 'Lowest', min: 80, max: 250, curve: 'exp', unit: 'Hz' } },
  { id: 'sweepHighPass', label: 'Sweeping high pass', group: 'motion', effectType: 'AutoFilter', trim: 3, space: [0.4, 0.4], parameters: { filterType: 'highpass', octaves: 3 },
    x: turn(SWEEP, 'Sweep length'),
    y: { param: 'baseFrequency', label: 'Lowest', min: 60, max: 500, curve: 'exp', unit: 'Hz' } },
  { id: 'sweepBandPass', label: 'Sweeping band pass', group: 'motion', effectType: 'AutoFilter', trim: 9, space: [0.4, 0.4], parameters: { filterType: 'bandpass', octaves: 4 },
    x: turn(SWEEP, 'Sweep length'),
    y: { param: 'baseFrequency', label: 'Lowest', min: 120, max: 900, curve: 'exp', unit: 'Hz' } },
  { id: 'flanger', label: 'Flanger', group: 'motion', effectType: 'Flanger', space: [0.3, 0.4], parameters: { depth: 80, delay: 3, mix: 50 },
    x: { param: 'rate', label: 'Sweep length', min: 0, max: 0, beats: SWEEP, per: 'Hz' },
    y: { param: 'feedback', label: 'Feedback', min: 0, max: 85, unit: '%' } },
  // The flanger with its sweep stopped: the hand is the sweep.
  { id: 'jet', label: 'Jet', group: 'motion', effectType: 'Flanger', trim: -3, space: [0.3, 0.4], parameters: { rate: 0.01, depth: 0, mix: 50 },
    x: { param: 'delay', label: 'Delay', min: 0.3, max: 10, curve: 'exp', unit: 'ms', lift: 3.5 },
    y: { param: 'feedback', label: 'Feedback', min: 0, max: 80, unit: '%', lift: -4 } },
  { id: 'phaser', label: 'Phaser', group: 'motion', effectType: 'Phaser', wet: 0.5, trim: -2, space: [0.3, 0.4], parameters: { octaves: 3, baseFrequency: 400 },
    x: turn(SWEEP, 'Sweep length'),
    y: { param: 'Q', label: 'Resonance', min: 1, max: 5 } },
  { id: 'handPhaser', label: 'Hand phaser', group: 'motion', effectType: 'Phaser', wet: 0.5, trim: -1.5, space: [0.3, 0.4], parameters: { frequency: 0, octaves: 0 },
    x: { param: 'baseFrequency', label: 'Frequency', min: 150, max: 6000, curve: 'exp', unit: 'Hz' },
    y: { param: 'Q', label: 'Resonance', min: 1, max: 5 } },
  { id: 'autoPan', label: 'Auto pan', group: 'motion', effectType: 'AutoPanner', space: [0.3, 0.4], parameters: {},
    x: turn(CHOP),
    y: { param: 'depth', label: 'Width', min: 0.7, max: 1 } },
  { id: 'slicer', label: 'Slicer', group: 'motion', effectType: 'Pulsator', space: [0.5, 0.45], soften: 9000, parameters: { waveform: 2, stereoPhase: 0, mix: 1 },
    x: { param: 'rate', label: 'Slice length', min: 0, max: 0, beats: CHOP, per: 'Hz' },
    y: { param: 'depth', label: 'Depth', min: 0.6, max: 0.9 } },
  // Two choruses at two speeds: one alone is hardly told from the plain music.
  { id: 'chorus', label: 'Chorus', group: 'motion', effectType: 'Chorus', wet: 0.5, trim: 2, space: [0.25, 0.4], parameters: { delayTime: 7 },
    then: { effectType: 'Chorus', wet: 0.5, parameters: { frequency: 0.7, delayTime: 12, depth: 0.7 } },
    x: { param: 'frequency', label: 'Speed', min: 0.3, max: 6, curve: 'exp', unit: 'Hz' },
    y: { param: 'depth', label: 'Depth', min: 0.2, max: 0.8 } },
  { id: 'rotary', label: 'Rotary speaker', group: 'motion', effectType: 'Leslie', space: [0.25, 0.4], parameters: {},
    x: { param: 'speed', label: 'Speed', min: 0, max: 1 },
    y: { param: 'hornDepth', label: 'Depth', min: 0.5, max: 1 } },

  // Dirt.
  { id: 'overdrive', label: 'Overdrive', group: 'dirt', effectType: 'Overdrive', trim: -12, space: [0.3, 0.4], soften: 9000, parameters: { mix: 100 },
    x: { param: 'tone', label: 'Tone', min: 0, max: 100, unit: '%' },
    y: { param: 'drive', label: 'Drive', min: 30, max: 100, unit: '%' } },
  { id: 'pitchShifter', label: 'Pitch shifter', group: 'dirt', effectType: 'PitchShift', trim: -1, space: [0.3, 0.4], parameters: {},
    x: { param: 'pitch', label: 'Pitch', min: -12, max: 12, unit: 'st' },
    y: { param: 'wet', label: 'Mix', min: 50, max: 100, unit: '%' } },
  // The id is that of the compressor it replaced (owner, 2026-12-29), so a saved slot opens this one. A slicer switches the
  // music off and on from the touch; this one presses it down on the song's own beat and lets it swell back.
  { id: 'squeeze', label: 'Pumping compressor', group: 'motion', worklet: 'xy-pad-pump', trim: 2, space: [0.2, 0.3], parameters: {},
    x: { param: 'beats', label: 'Pump length', min: 0, max: 0, beats: [1, 0.5, 0.25] },
    y: { param: 'depth', label: 'Depth', min: 14, max: 36, unit: 'dB' } },

  // Echoes on the beat, on the dub echo's tape. They lie over the music, all wet. Feedback ends where the repeats are still
  // apart: above that they pile up into the music's own sound, and the corner needs so much taken off that nobody hears them.
  { id: 'beatDelay', label: 'Beat delay', group: 'echo', effectType: 'SpaceEcho', adds: true, trim: 3.9, space: [0, 0.25], parameters: {},
    x: { ...echoTime(), lift: -7.4 },
    y: { param: 'intensity', label: 'Feedback', min: 0, max: 0.5, lift: -4 } },
  { id: 'reverseDelay', label: 'Reverse delay', group: 'echo', effectType: 'ReverseDelay', adds: true, trim: -2, space: [0, 0.25], parameters: { mix: 1 },
    x: { param: 'time', label: 'Delay time', min: 0, max: 0, beats: [0.5, 1, 2], per: 'ms', lift: -2.5 },
    y: { param: 'feedback', label: 'Feedback', min: 0, max: 0.4, lift: -5 } },
  { id: 'singleEcho', label: 'Single echo', group: 'echo', effectType: 'SpaceEcho', adds: true, trim: 1, space: [0, 0.3], parameters: { intensity: 0 },
    then: { effectType: 'Filter', parameters: { type: 'highpass', rolloff: -12 } },
    x: echoTime(),
    y: { param: 'then.frequency', label: 'Low cut', min: 40, max: 1000, curve: 'exp', unit: 'Hz', lift: 5 } },
  { id: 'brokenEcho', label: 'Broken echo', group: 'echo', effectType: 'SpaceEcho', adds: true, trim: 4.2, space: [0, 0.3], soften: 6000, parameters: {},
    then: { effectType: 'BitCrusher', parameters: { bits: 6 } },
    x: { ...echoTime(), lift: -7.7 },
    y: { param: 'intensity', label: 'Feedback', min: 0, max: 0.5, lift: -4.7 } },
  // Mostly reverb and no repeat on the beat: a repeat that falls on the next beat adds to the music's level before it is heard.
  { id: 'delayReverb', label: 'Delay into reverb', group: 'echo', effectType: 'SpaceEcho', adds: true, trim: 6, space: [0, 0], parameters: {},
    then: { effectType: 'MVerb', wet: 0.85, parameters: { mix: 1 } },
    x: { ...echoTime(), beats: ECHO.slice(0, -1), lift: -4.3 },
    y: { param: 'intensity', label: 'Feedback', min: 0, max: 0.3, lift: -2.9 } },

  // Reverbs, all wet over the music.
  { id: 'hallReverb', label: 'Hall reverb', group: 'reverb', effectType: 'DragonflyHall', adds: true, trim: 3, space: [0.1, 0], parameters: {},
    x: { param: 'decay', label: 'Decay', min: 10, max: 100, unit: '%', lift: -2 },
    y: { param: 'level', label: 'Mix', min: 0.7, max: 1 } },
  { id: 'plateReverb', label: 'Plate reverb', group: 'reverb', effectType: 'DragonflyPlate', adds: true, trim: -0.5, space: [0.2, 0], parameters: {},
    x: { param: 'decay', label: 'Decay', min: 10, max: 100, unit: '%', lift: -1 },
    y: { param: 'level', label: 'Mix', min: 0.7, max: 1 } },
  { id: 'shimmerReverb', label: 'Shimmer reverb', group: 'reverb', effectType: 'ShimmerReverb', adds: true, trim: -4.5, space: [0.1, 0], parameters: {},
    // Without shimmer the whole tank is heard; the octave shift loses 4 to 5 dB of it in its grains and the damping.
    x: { param: 'shimmer', label: 'Shimmer', min: 0, max: 100, unit: '%', lift: 4 },
    y: { param: 'decay', label: 'Decay', min: 20, max: 95, unit: '%', lift: -2.5 } },

  // Looper moves. The loop is the last beats before the touch, as in the first five programs.
  { id: 'slicePicker', label: 'Slice picker', group: 'loop', looper: 'loop', space: [0.4, 0.45], parameters: { dir: 1 },
    x: { param: 'slice', label: 'Slices back', min: 8, max: 1, whole: true },
    y: { param: 'beats', label: 'Length', min: 0, max: 0, beats: [0.75, 0.5, 0.25, 0.125] } },
  { id: 'breakLoop', label: 'Break loop', group: 'loop', looper: 'loop', space: [0.4, 0.5], parameters: { dir: 1 },
    x: { param: 'beats', label: 'Length', min: 0, max: 0, beats: LONG },
    y: { param: 'brake', label: 'Brake', min: 0.3, max: 0.95 } },
  // Backward through the last bar, faster and faster: three times the spin up time at the top speed.
  { id: 'rewind', label: 'Rewind', group: 'loop', looper: 'loop', space: [0.3, 0.45], soften: 9000, parameters: { dir: -1, beats: 4 },
    x: { param: 'glide', label: 'Spin up time', min: 1.5, max: 0.05, unit: 's' },
    y: { param: 'speed', label: 'Top speed', min: 1.5, max: 4, unit: 'x' } },
  { id: 'grainShifter', label: 'Grain shifter', group: 'loop', looper: 'grain', space: [0.4, 0.45], parameters: {},
    x: { param: 'beats', label: 'New grain every', min: 0, max: 0, beats: [2, 1, 0.5, 0.25] },
    y: { param: 'grain', label: 'Grain length', min: 0, max: 0, beats: [0.25, 0.125, 0.0625, 0.03125] } },

  // The pad's own sweep on a filter's cutoff: shapes with an edge, which the sweeping filters above lack.
  { id: 'jaggedLowPass', label: 'Jagged low pass', group: 'motion', effectType: 'Filter', space: [0.4, 0.4], parameters: { type: 'lowpass', rolloff: -24, Q: 4 },
    lfo: { shape: 'saw', octaves: 4 },
    x: lfoTurn(CHOP, 'Fall length'),
    y: { ...CUTOFF, label: 'Middle', min: 300, max: 2500 } },
  { id: 'jaggedHighPass', label: 'Jagged high pass', group: 'motion', effectType: 'Filter', space: [0.4, 0.4], parameters: { type: 'highpass', rolloff: -24, Q: 3 },
    lfo: { shape: 'saw', octaves: 4 },
    x: lfoTurn(CHOP, 'Fall length'),
    y: { ...CUTOFF, label: 'Middle', min: 150, max: 1200 } },
  { id: 'switchingLowPass', label: 'Switching low pass', group: 'motion', effectType: 'Filter', space: [0.4, 0.4], parameters: { type: 'lowpass', rolloff: -24, Q: 3 },
    lfo: { shape: 'square', octaves: 3 },
    x: lfoTurn(CHOP, 'Switch length'),
    y: { ...CUTOFF, label: 'Middle', min: 300, max: 2500 } },
  { id: 'randomLowPass', label: 'Random low pass', group: 'motion', effectType: 'Filter', space: [0.4, 0.4], parameters: { type: 'lowpass', rolloff: -24, Q: 3 },
    lfo: { shape: 'random', octaves: 4 },
    x: lfoTurn(STEPS, 'Step length'),
    y: { ...CUTOFF, label: 'Middle', min: 300, max: 2500 } },
  { id: 'randomHighPass', label: 'Random high pass', group: 'motion', effectType: 'Filter', space: [0.4, 0.4], parameters: { type: 'highpass', rolloff: -24, Q: 3 },
    // Three octaves and a lower middle: a step can last a beat, and above 2 kHz a beat of drums is silence.
    lfo: { shape: 'random', octaves: 3 },
    x: lfoTurn(STEPS, 'Step length'),
    y: { ...CUTOFF, label: 'Middle', min: 150, max: 700 } },
  { id: 'steppingLowPass', label: 'Stepping low pass', group: 'motion', effectType: 'Filter', space: [0.4, 0.4], parameters: { type: 'lowpass', rolloff: -24, Q: 3 },
    lfo: { shape: 'step', octaves: 4 },
    x: lfoTurn([8, 4, 2, 1], 'Stair length'),
    y: { ...CUTOFF, label: 'Middle', min: 300, max: 2500 } },
  { id: 'steppingBandPass', label: 'Stepping band pass', group: 'motion', effectType: 'Filter', trim: 9, space: [0.4, 0.4], parameters: { type: 'bandpass', rolloff: -12, Q: 2 },
    lfo: { shape: 'step', octaves: 4 },
    x: lfoTurn([8, 4, 2, 1], 'Stair length'),
    y: { ...CUTOFF, label: 'Middle', min: 300, max: 2500 } },

  // Sample banks (the strip records them). A bank program plays the banks in place of their plain playback
  // while it is touched, over the music. Names from the published program list of the unit; the sound is ours.
  { id: 'bankEnd', label: 'Bank end point', group: 'bank', worklet: 'xy-bank-player', adds: true, space: [0.2, 0.3], parameters: { kind: 'end' },
    x: { param: 'end', label: 'End point', min: 1, max: 16, whole: true, names: Array.from({ length: 16 }, (_, i) => `${i + 1}/16`) },
    y: LEVEL },
  { id: 'bankRoll', label: 'Bank roll', group: 'bank', worklet: 'xy-bank-player', adds: true, space: [0.2, 0.3], parameters: { kind: 'roll' },
    x: { param: 'roll', label: 'Roll length', min: 0, max: 0, beats: SHORT, per: 's' },
    y: { param: 'speed', label: 'Pitch', min: 1, max: 2, unit: 'x' } },
  { id: 'bankReverse', label: 'Bank forward and reverse', group: 'bank', worklet: 'xy-bank-player', adds: true, space: [0.2, 0.3], parameters: { kind: 'reverse' },
    x: { param: 'dir', label: 'Direction', min: 0, max: 1, whole: true, names: ['Reverse', 'Forward'] },
    y: { param: 'speed', label: 'Speed', min: 0.5, max: 2, curve: 'exp', unit: 'x' } },
  { id: 'bankFast', label: 'Bank fast', group: 'bank', worklet: 'xy-bank-player', adds: true, space: [0.2, 0.3], parameters: { kind: 'fast' },
    x: { param: 'speed', label: 'Speed', min: 1, max: 4, unit: 'x' },
    y: LEVEL },
  { id: 'bankDelay', label: 'Bank with delay', group: 'bank', worklet: 'xy-bank-player', adds: true, trim: -5, space: [0, 0.25], parameters: { kind: 'delay' },
    x: { param: 'delay', label: 'Delay time', min: 0, max: 0, beats: ECHO, per: 's' },
    y: { param: 'feedback', label: 'Feedback', min: 0, max: 0.8, lift: -9.5 } },
  { id: 'bankStretch', label: 'Bank time stretch', group: 'bank', worklet: 'xy-bank-player', adds: true, space: [0.2, 0.3], parameters: { kind: 'stretch' },
    x: { param: 'stretch', label: 'Length', min: 0.5, max: 2, curve: 'exp', unit: 'x' },
    y: { param: 'pitch', label: 'Pitch', min: 0.5, max: 2, curve: 'exp', unit: 'x' } },
  { id: 'bankGrain', label: 'Bank grain', group: 'bank', worklet: 'xy-bank-player', adds: true, trim: -3, space: [0.25, 0.35], parameters: { kind: 'grain' },
    x: { param: 'position', label: 'Place', min: 0, max: 100, unit: '%' },
    y: { param: 'grain', label: 'Grain length', min: 0.02, max: 0.25, curve: 'exp', unit: 's' } },
  { id: 'crossRoll', label: 'Cross fade with roll', group: 'bank', worklet: 'xy-bank-player', adds: true, space: [0.2, 0.3], parameters: { kind: 'crossRoll' },
    x: BANK,
    y: { param: 'roll', label: 'Roll length', min: 0, max: 0, beats: [1, 0.5, 0.25, 0.125], per: 's' } },
  { id: 'crossStretch', label: 'Cross fade with time stretch', group: 'bank', worklet: 'xy-bank-player', adds: true, space: [0.2, 0.3], parameters: { kind: 'crossStretch' },
    x: BANK,
    y: { param: 'stretch', label: 'Length', min: 0.5, max: 2, curve: 'exp', unit: 'x' } },
  { id: 'crossLowPass', label: 'Cross fade with low pass', group: 'bank', worklet: 'xy-bank-player', adds: true, space: [0.2, 0.3], parameters: { kind: 'crossLowPass' },
    x: BANK,
    y: { param: 'cutoff', label: 'Cutoff', min: 200, max: 16000, curve: 'exp', unit: 'Hz' } },
  { id: 'crossHighPass', label: 'Cross fade with high pass', group: 'bank', worklet: 'xy-bank-player', adds: true, space: [0.2, 0.3], parameters: { kind: 'crossHighPass' },
    x: BANK,
    y: { param: 'cutoff', label: 'Cutoff', min: 40, max: 6000, curve: 'exp', unit: 'Hz' } },

  // Pad synths: they sound with nothing coming in, from the touch to the release, over the music.
  // Trims: each one near -16 LUFS over the pad, measured 2026-12-27 (padSynthsAreEvenlyLoud.test.ts). The resonator is
  // short strikes: its peaks, not its loudness, set its trim.
  { id: 'sawBass', label: 'Saw bass', group: 'synth', worklet: 'xy-pad-synth', adds: true, trim: -3, space: [0.15, 0.2], parameters: { kind: 'saw', root: rootOf(1), gain: 0.85 },
    x: pitch(1),
    y: { param: 'cutoff', label: 'Cutoff', min: 150, max: 6000, curve: 'exp', unit: 'Hz' } },
  { id: 'squareBass', label: 'Square bass', group: 'synth', worklet: 'xy-pad-synth', adds: true, trim: -3.5, space: [0.15, 0.2], parameters: { kind: 'square', root: rootOf(1) },
    x: pitch(1),
    y: { param: 'width', label: 'Pulse width', min: 0.5, max: 0.08 } },
  { id: 'pumpNoise', label: 'Pump noise', group: 'synth', worklet: 'xy-pad-synth', adds: true, trim: 5, space: [0.2, 0.3], parameters: { kind: 'pump' },
    // The band of noise widens with its frequency: 3 dB an octave, taken back here. -3 dB in the middle.
    x: { param: 'tone', label: 'Colour', min: 200, max: 8000, curve: 'exp', unit: 'Hz', lift: -16 },
    y: { param: 'depth', label: 'Pump depth', min: 0.3, max: 1 } },
  { id: 'loFiSynth', label: 'Lo-fi synth', group: 'synth', worklet: 'xy-pad-synth', adds: true, trim: -2.5, space: [0.25, 0.3], parameters: { kind: 'lofi', root: rootOf(2) },
    x: pitch(2),
    y: { param: 'hold', label: 'Sample rate', min: 12000, max: 700, curve: 'exp', unit: 'Hz' } },
  { id: 'metallicSynth', label: 'Metallic synth', group: 'synth', worklet: 'xy-pad-synth', adds: true, trim: -5, space: [0.3, 0.4], parameters: { kind: 'metal', root: rootOf(3) },
    x: pitch(3),
    y: { param: 'index', label: 'Metal', min: 0.3, max: 6 } },
  { id: 'sirenSynth', label: 'Siren', group: 'synth', worklet: 'xy-pad-synth', adds: true, trim: -5, space: [0.45, 0.4], parameters: { kind: 'siren', root: rootOf(4) },
    x: pitch(4),
    y: SYNTH_TURN },
  { id: 'sineSweepSynth', label: 'Sine sweep synth', group: 'synth', worklet: 'xy-pad-synth', adds: true, trim: -4, space: [0.25, 0.3], parameters: { kind: 'sineLfo', root: rootOf(2) },
    x: pitch(2),
    y: SYNTH_TURN },
  { id: 'squareSweepSynth', label: 'Square sweep synth', group: 'synth', worklet: 'xy-pad-synth', adds: true, trim: -2, space: [0.3, 0.3], parameters: { kind: 'squareLfo', root: rootOf(2) },
    x: pitch(2),
    y: SYNTH_TURN },
  { id: 'resonatorSynth', label: 'Resonator', group: 'synth', worklet: 'xy-pad-synth', adds: true, trim: 4, space: [0.3, 0.4], parameters: { kind: 'resonator', root: rootOf(2) },
    x: pitch(2),
    y: { param: 'decay', label: 'Ring', min: 0.9, max: 0.997 } },
  // The looper replaces the music with its last beats; the synth plays over them. A trim would turn the music down too: `gain`.
  { id: 'synthLooper', label: 'Synth with looper', group: 'synth', looper: 'loop', worklet: 'xy-pad-synth', space: [0.3, 0.4], parameters: { kind: 'saw', root: rootOf(2), cutoff: 2500, dir: 1, gain: 0.5 },
    x: pitch(2),
    y: { param: 'beats', label: 'Loop length', min: 0, max: 0, beats: LONG } },

  // A looper with an effect behind it (`then` on a looper program): X is the loop length as on the Korg looper
  // programs, Y moves the effect.
  { id: 'loopLowPass', label: 'Loop with low pass', group: 'loop', looper: 'loop', space: [0.3, 0.4], parameters: { dir: 1 },
    then: { effectType: 'Filter', parameters: { type: 'lowpass', rolloff: -24, Q: 3 } },
    x: { param: 'beats', label: 'Length', min: 0, max: 0, beats: LONG },
    y: { ...CUTOFF, param: 'then.frequency', min: 100, max: 8000 } },
  { id: 'loopHighPass', label: 'Loop with high pass', group: 'loop', looper: 'loop', space: [0.3, 0.4], parameters: { dir: 1 },
    then: { effectType: 'Filter', parameters: { type: 'highpass', rolloff: -24, Q: 3 } },
    x: { param: 'beats', label: 'Length', min: 0, max: 0, beats: LONG },
    y: { ...CUTOFF, param: 'then.frequency', min: 80, max: 1600 } },
  { id: 'loopFlanger', label: 'Loop with flanger', group: 'loop', looper: 'loop', space: [0.3, 0.4], parameters: { dir: 1 },
    then: { effectType: 'Flanger', parameters: { depth: 80, delay: 3, mix: 50 } },
    x: { param: 'beats', label: 'Length', min: 0, max: 0, beats: LONG },
    y: { param: 'then.feedback', label: 'Feedback', min: 0, max: 85, unit: '%' } },
  { id: 'loopPitch', label: 'Loop with pitch shifter', group: 'loop', looper: 'loop', trim: -1.5, space: [0.3, 0.4], parameters: { dir: 1 },
    then: { effectType: 'PitchShift', parameters: {} },
    x: { param: 'beats', label: 'Length', min: 0, max: 0, beats: LONG },
    y: { param: 'then.pitch', label: 'Pitch', min: -12, max: 12, unit: 'st' } },
  // Never fully wet, as on the bit crusher.
  { id: 'loopCrusher', label: 'Loop with bit crusher', group: 'loop', looper: 'loop', space: [0.3, 0.35], soften: 7000, parameters: { dir: 1 },
    then: { effectType: 'BitCrusher', wet: 0.7, parameters: {} },
    x: { param: 'beats', label: 'Length', min: 0, max: 0, beats: LONG },
    y: { param: 'then.bits', label: 'Bits', min: 4, max: 3 } },
  // The grain shifter with a fixed effect behind it: both axes stay the grain shifter's. The cutoff and the bits are ours, Korg's list names none.
  { id: 'grainHighPass', label: 'Grain shifter with high pass', group: 'loop', looper: 'grain', space: [0.4, 0.45],
    parameters: {}, then: { effectType: 'Filter', parameters: { type: 'highpass', rolloff: -24, Q: 3, frequency: 300 } },
    x: { param: 'beats', label: 'New grain every', min: 0, max: 0, beats: [2, 1, 0.5, 0.25] },
    y: { param: 'grain', label: 'Grain length', min: 0, max: 0, beats: [0.25, 0.125, 0.0625, 0.03125] } },
  { id: 'grainCrusher', label: 'Grain shifter with bit crusher', group: 'loop', looper: 'grain', trim: -3, space: [0.4, 0.4], soften: 7000,
    parameters: {}, then: { effectType: 'BitCrusher', wet: 0.7, parameters: { bits: 6 } },
    x: { param: 'beats', label: 'New grain every', min: 0, max: 0, beats: [2, 1, 0.5, 0.25] },
    y: { param: 'grain', label: 'Grain length', min: 0, max: 0, beats: [0.25, 0.125, 0.0625, 0.03125] } },

  // More pairs. The echo behind a flanger or a phaser repeats every dotted eighth (padNodes): both axes stay the first effect's.
  { id: 'bandPassDelay', label: 'Band pass with delay', group: 'filter', effectType: 'Filter', trim: 10, space: [0.2, 0.4], parameters: { type: 'bandpass', rolloff: -12, Q: 1.5 },
    then: { effectType: 'SpaceEcho', wet: 0.4, parameters: { intensity: 0.5 } },
    x: echoTime('then.rate'),
    y: { ...CUTOFF, min: 100, max: 5000 } },
  { id: 'bandPassReverb', label: 'Band pass with reverb', group: 'filter', effectType: 'Filter', trim: 10, space: [0.3, 0.1], parameters: { type: 'bandpass', rolloff: -12, Q: 1.5 },
    then: { effectType: 'DragonflyHall', wet: 0.3, parameters: {} },
    x: { param: 'then.decay', label: 'Reverb length', min: 10, max: 100, unit: '%' },
    y: { ...CUTOFF, min: 100, max: 5000 } },
  { id: 'flangerDelay', label: 'Flanger with delay', group: 'motion', effectType: 'Flanger', trim: 4, space: [0.1, 0.4], parameters: { depth: 80, delay: 3, mix: 50 },
    then: { effectType: 'SpaceEcho', wet: 0.5, parameters: { intensity: 0.5 } },
    x: { param: 'rate', label: 'Sweep length', min: 0, max: 0, beats: SWEEP, per: 'Hz' },
    y: { param: 'feedback', label: 'Feedback', min: 0, max: 85, unit: '%' } },
  { id: 'phaserDelay', label: 'Phaser with delay', group: 'motion', effectType: 'Phaser', wet: 0.5, trim: 2, space: [0.1, 0.4], parameters: { octaves: 3, baseFrequency: 400 },
    then: { effectType: 'SpaceEcho', wet: 0.5, parameters: { intensity: 0.5 } },
    x: turn(SWEEP, 'Sweep length'),
    y: { param: 'Q', label: 'Resonance', min: 1, max: 5 } },
  { id: 'pitchHighPass', label: 'Pitch shifter with high pass', group: 'dirt', effectType: 'PitchShift', space: [0.3, 0.4], parameters: {},
    then: { effectType: 'Filter', parameters: { type: 'highpass', rolloff: -24, Q: 3 } },
    x: { param: 'pitch', label: 'Pitch', min: -12, max: 12, unit: 'st' },
    y: { ...CUTOFF, param: 'then.frequency', min: 80, max: 1000 } },
];

/** Values in a pad sweep's wave: one for saw and square (a turn), sixteen for random, eight stairs for step. */
export const PAD_LFO_STEPS: Record<PadLfoShape, number> = { saw: 1, square: 2, random: 16, step: 8 };

/** The sweep's place, -1..1, at `turn` (0..1) through its wave. Random is the same sixteen values every time. */
export function padLfoAt(shape: PadLfoShape, turn: number): number {
  const u = turn - Math.floor(turn);
  if (shape === 'saw') return 1 - 2 * u;
  if (shape === 'square') return u < 0.5 ? 1 : -1;
  const step = Math.floor(u * PAD_LFO_STEPS[shape]);
  if (shape === 'step') return -1 + (2 * step) / (PAD_LFO_STEPS.step - 1);
  const dice = Math.sin((step + 1) * 12.9898) * 43758.5453;
  return 2 * (dice - Math.floor(dice)) - 1;
}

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
  if (axis.whole) return Math.round(axis.min + (axis.max - axis.min) * u);
  return axis.min + (axis.max - axis.min) * u;
}

function axisPlaces(axes: PadAxes, x: number, y: number): { fx: number; fy: number } {
  return {
    fx: axes === 'swap' ? y : axes === 'flipX' || axes === 'flipBoth' ? 1 - x : x,
    fy: axes === 'swap' ? x : axes === 'flipY' || axes === 'flipBoth' ? 1 - y : y,
  };
}

/** The two axis values as the hand set them, to show: without the loudness (`trim`, `lift`) that padValues adds. */
export function padReadings(program: PadProgram, axes: PadAxes, x: number, y: number): Record<string, number> {
  const { fx, fy } = axisPlaces(axes, x, y);
  return { [program.x.param]: axisValue(program.x, fx), [program.y.param]: axisValue(program.y, fy) };
}

/** The parameter values a slot gets for a pad position (x left to right, y bottom to top, both 0..1). */
export function padValues(program: PadProgram, axes: PadAxes, x: number, y: number): Record<string, number> {
  const { fx, fy } = axisPlaces(axes, x, y);
  const values = padReadings(program, axes, x, y);
  const dB = (program.trim ?? 0) + (program.x.lift ?? 0) * clamp01(fx) + (program.y.lift ?? 0) * clamp01(fy);
  if (dB) values.level = (values.level ?? 1) * Math.pow(10, dB / 20);
  return values;
}

/** What an effect is given for an axis value: a length in beats becomes a time or a speed at the tempo. */
export function beatsTo(axis: PadAxis, value: number, bpm: number): number {
  if (!axis.beats || !axis.per) return value;
  const seconds = (value * 60) / (bpm > 0 ? bpm : 120);
  return axis.per === 'Hz' ? 1 / seconds : axis.per === 'ms' ? seconds * 1000 : seconds;
}

export function formatAxis(axis: PadAxis, value: number): string {
  if (axis.beats) return BEAT_LABELS[value] ?? String(value);
  if (axis.whole) return axis.names?.[value - axis.min] ?? String(value);
  const digits = Math.abs(value) >= 100 ? 0 : Math.abs(value) >= 10 ? 1 : 2;
  return `${value.toFixed(digits)}${axis.unit ? ` ${axis.unit}` : ''}`;
}

/** "Cutoff 1200 Hz, Resonance 4.2" for the readout beside the pointer. */
export function padReadout(slot: PadSlot, x: number, y: number): string {
  const program = getPadProgram(slot.program);
  if (!program) return '';
  const v = padReadings(program, slot.axes, x, y);
  return `${program.x.label} ${formatAxis(program.x, v[program.x.param])}, ${program.y.label} ${formatAxis(program.y, v[program.y.param])}`;
}

/** "Cutoff 155 Hz": what a slot does at a place along one direction of the pad (0..1 from left, or from the bottom). */
export function padZoneText(slot: PadSlot, along: 'x' | 'y', t: number): string {
  const program = getPadProgram(slot.program);
  if (!program) return '';
  const axis = (along === 'x') !== (slot.axes === 'swap') ? program.x : program.y;
  return `${axis.label} ${formatAxis(axis, padReadings(program, slot.axes, t, t)[axis.param])}`;
}

/** What the beat looper is told for a set of values at a tempo. */
export function looperSettings(program: PadProgram, values: Record<string, number>, bpm: number):
  { mode: NonNullable<PadProgram['looper']>; seconds: number; dir: number; speed: number; glide: number; slice: number; brake: number; grain: number } {
  // A field is the hand's, or the program's fixed one.
  const get = (key: string, rest: number): number => values[key] ?? Number(program.parameters[key] ?? rest);
  const seconds = (beats: number): number => (beats * 60) / (bpm > 0 ? bpm : 120);
  return {
    mode: program.looper ?? 'loop',
    seconds: seconds(get('beats', 1)),
    dir: get('dir', 1),
    speed: get('speed', 1),
    glide: get('glide', 0),
    slice: get('slice', 1),
    brake: get('brake', 0),
    grain: seconds(get('grain', 0.125)),
  };
}
