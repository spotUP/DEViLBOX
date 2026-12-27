/**
 * Drum characters of the 303 songs (tools/build-303-demo-songs.ts): one effect chain per drum lane, so the kick, the
 * snare, the hats and the percussion each have their own sound. A spec picks one in `drums.character`.
 * Effect names and parameters are those of src/engine/registry/effects/tonejs.ts; all are plain Web Audio nodes.
 * Every chain ends in a Compressor (the glue, per lane): its look-ahead is the same on all lanes, so they stay together.
 */
import type { EffectConfig } from '../src/types/instrument';

export type DrumLane = 'kick' | 'snare' | 'hats' | 'perc';
export type DrumVoice = DrumLane | 'snareWet' | 'percWet';
export const DRUM_LANE_KEYS: DrumLane[] = ['kick', 'snare', 'hats', 'perc'];
export const DRUM_VOICE_NAMES: Record<DrumVoice, string> = { kick: 'Kick', snare: 'Snare', hats: 'Hats', perc: 'Percussion', snareWet: 'Snare wet', percWet: 'Percussion wet' };

/** [effect type, wet 0 to 100, parameters]; `beats` becomes `time` in seconds at the song's tempo. */
type Fx = [string, number, Record<string, number | string>];
const sat = (drive: number, tone: number): Fx => ['TapeSaturation', 100, { drive, tone }];
const dist = (drive: number, wet = 100): Fx => ['Distortion', wet, { drive, oversample: '2x' }];
const cheb = (order: number, wet: number): Fx => ['Chebyshev', wet, { order, oversample: '2x' }];
const eq = (low: number, mid: number, high: number, lowFrequency: number, highFrequency: number): Fx => ['EQ3', 100, { low, mid, high, lowFrequency, highFrequency }];
const hp = (frequency: number): Fx => ['Filter', 100, { type: 'highpass', frequency, rolloff: -12, Q: 1, gain: 0 }];
const verb = (decay: number, wet: number, preDelay = 0.01): Fx => ['Reverb', wet, { decay, preDelay }];
const echo = (beats: number, feedback: number, wet: number): Fx => ['FeedbackDelay', wet, { beats, feedback }];
const ping = (beats: number, feedback: number, wet: number): Fx => ['PingPongDelay', wet, { beats, feedback }];
const pan = (frequency: number, depth: number): Fx => ['AutoPanner', 100, { frequency, depth }];
const comp = (threshold: number, ratio: number, attack: number, release: number): Fx => ['Compressor', 100, { threshold, ratio, attack, release, knee: 6 }];
const crush = (bits: number, wet = 100): Fx => ['BitCrusher', wet, { bits }];
const lp = (frequency: number): Fx => ['Filter', 100, { type: 'lowpass', frequency, rolloff: -12, Q: 1, gain: 0 }];
/** Mid lift into the next effect: how hard a level-dependent shaper (Chebyshev, BitCrusher) is hit. EQ3 is three peaking bands in series, so 1 kHz rises by about twice `dB` and the range under 60 Hz does not rise. */
const push = (dB: number): Fx => ['EQ3', 100, { low: dB, mid: dB, high: dB, lowFrequency: 250, highFrequency: 3500 }];
/**
 * A level step as an insert, dB. The registry has no plain gain effect, so a high shelf from 10 Hz up stands in.
 * shortcut: not flat under about 40 Hz (measured in tools/303-lane-measure.ts, `shelf`), replace when the app gets a gain effect.
 */
const gain = (dB: number): Fx => ['Filter', 100, { type: 'highshelf', frequency: 10, rolloff: -12, Q: 1, gain: dB }];
const tape = (wow: number, flutter: number, saturation: number, toneShift: number): Fx => ['TapeDegradation', 100, { wow, flutter, hiss: 0, dropouts: 0, saturation, toneShift }];

interface Character {
  /** What it is, for the report and the instrument list. */
  mood: string;
  chains: Record<DrumVoice, Fx[]>;
  /** Where the hats and the percussion sit, the channel's pan, -100 left to 100 right; kick and snare stay in the middle. */
  pan: { hats: number; perc: number };
  /** The dirty profiles only. The insert chain of the mixer group every drum lane plays into: the shared drum bus. */
  bus?: Fx[];
  /** The dirty profiles only. Send A's return chain and how much of each lane goes there (0 to 1): distortion beside the drums. */
  parallel?: { chain: Fx[]; send: Record<DrumLane, number> };
}

export const DRUM_CHARACTERS: Record<string, Character> = {
  chicago808: {
    mood: 'dry Chicago box: tape weight, a small room on the snare, an eighth echo on the percussion',
    chains: {
      kick: [sat(35, 9000), eq(2, 0, -1, 90, 3000), comp(-22, 3, 0.02, 0.15)],
      snare: [sat(40, 10000), eq(0, 2, 1, 200, 4000), verb(0.5, 12, 0.003), comp(-24, 3, 0.005, 0.12)],
      hats: [hp(5000), sat(25, 12000), pan(0.2, 0.25), comp(-32, 2, 0.003, 0.08)],
      perc: [sat(30, 9000), echo(0.75, 0.25, 14), comp(-30, 2, 0.005, 0.12)],
      snareWet: [sat(40, 10000), eq(0, 2, 1, 200, 4000), verb(1.4, 34), comp(-24, 3, 0.005, 0.12)],
      percWet: [sat(30, 9000), echo(0.75, 0.5, 34), verb(1, 16), comp(-30, 2, 0.005, 0.12)],
    },
    pan: { hats: -12, perc: 25 },
  },
  london909: {
    mood: 'hard London 909: driven kick and snare, a short plate, thin gritty hats with a sixteenth bounce',
    chains: {
      kick: [dist(0.12, 70), eq(3, -1, 0, 80, 3000), comp(-24, 6, 0.01, 0.1)],
      snare: [dist(0.2, 80), eq(-1, 2, 2, 200, 4500), verb(1.1, 15, 0.005), comp(-26, 4, 0.004, 0.1)],
      hats: [hp(7000), dist(0.1, 50), ping(0.25, 0.12, 9), comp(-34, 2, 0.002, 0.06)],
      perc: [dist(0.18, 70), verb(0.7, 16), comp(-30, 3, 0.004, 0.1)],
      snareWet: [dist(0.2, 80), eq(-1, 2, 2, 200, 4500), verb(2.4, 36, 0.02), comp(-26, 4, 0.004, 0.1)],
      percWet: [dist(0.18, 70), ping(0.75, 0.4, 28), verb(1.2, 20), comp(-30, 3, 0.004, 0.1)],
    },
    pan: { hats: 10, perc: -20 },
  },
  warehouse: {
    mood: 'warehouse: hot tape on everything, a long concrete room on snare and percussion, hats drifting side to side',
    chains: {
      kick: [sat(60, 7000), eq(2, 0, -2, 85, 2500), comp(-26, 4, 0.02, 0.12)],
      snare: [sat(50, 9000), verb(2, 24, 0.02), comp(-26, 3, 0.006, 0.15)],
      hats: [hp(6000), sat(35, 11000), verb(0.9, 10), pan(0.13, 0.35), comp(-34, 2, 0.003, 0.08)],
      perc: [sat(40, 8000), verb(2, 26, 0.02), comp(-30, 3, 0.006, 0.15)],
      snareWet: [sat(50, 9000), verb(3.2, 46, 0.03), comp(-26, 3, 0.006, 0.15)],
      percWet: [sat(40, 8000), echo(0.5, 0.35, 22), verb(3, 40, 0.03), comp(-30, 3, 0.006, 0.15)],
    },
    pan: { hats: -8, perc: 18 },
  },
  dubby: {
    mood: 'dubby: dark round kick, dotted echoes on snare, hats and percussion',
    chains: {
      kick: [sat(45, 6000), eq(3, 0, -3, 70, 2500), comp(-24, 3, 0.02, 0.2)],
      snare: [sat(30, 8000), echo(0.75, 0.4, 14), verb(1.5, 14), comp(-26, 3, 0.006, 0.18)],
      hats: [hp(5500), sat(20, 9000), ping(0.75, 0.3, 13), comp(-34, 2, 0.003, 0.1)],
      perc: [echo(0.75, 0.5, 26), eq(0, 2, -2, 300, 3000), comp(-30, 2, 0.006, 0.18)],
      snareWet: [sat(30, 8000), echo(0.75, 0.62, 38), verb(2.2, 26), comp(-26, 3, 0.006, 0.18)],
      percWet: [echo(0.75, 0.68, 46), eq(0, 2, -3, 300, 2500), verb(1.8, 22), comp(-30, 2, 0.006, 0.18)],
    },
    pan: { hats: 15, perc: -28 },
  },
  distorted: {
    mood: 'distorted: clipped kick held down hard, fuzzed snare, hats and percussion with added overtones',
    chains: {
      kick: [dist(0.3, 85), eq(2, 1, 0, 90, 3000), comp(-22, 8, 0.005, 0.1)],
      snare: [dist(0.4), eq(0, 1, 2, 200, 4000), verb(0.8, 12), comp(-24, 6, 0.003, 0.1)],
      hats: [hp(7500), cheb(3, 35), dist(0.18, 60), comp(-32, 3, 0.002, 0.06)],
      perc: [cheb(3, 45), dist(0.25, 80), echo(0.5, 0.2, 10), comp(-28, 4, 0.003, 0.1)],
      snareWet: [dist(0.4), eq(0, 1, 2, 200, 4000), verb(1.8, 34), comp(-24, 6, 0.003, 0.1)],
      percWet: [cheb(3, 45), dist(0.25, 80), echo(0.5, 0.5, 30), verb(1, 16), comp(-28, 4, 0.003, 0.1)],
    },
    pan: { hats: -15, perc: 22 },
  },
  // The six profiles of the owner's guide (dirtyhousedrums.txt, Part 7). Each lane has one Compressor, the bus one and
  // the parallel return one, so the look-ahead is alike on every path and the parallel return does not comb the drums.
  // The grit rule (measured 2026-12-23, thoughts/spot/303-drums-report.md "Dirty drums, second pass"): the lanes and the
  // group carry a steady drive, and the parallel return carries the heavy dirt, because only its send follows the
  // sections. Its Chebyshev passes a quiet send nearly clean and breaks up a loud one, so a breakdown at dirt 0.2 is close
  // to clean and a peak at dirt 1 is not. `push` sets how far into that curve the send goes.
  rawChicago808: {
    mood: 'Raw Chicago 808: even harmonics and warm tape on the kick, a driven mid snare, 10-bit hats, a tape bus, a third-harmonic overdrive beside it',
    chains: {
      // Owner 2026-12-23: "a bit too dirty", "dirtier than most". Measured: the long TR-808 kick through tape 55 and Distortion 0.22 had the most
      // added 300 to 2000 Hz of the six kicks (+10.7 dB, middle of the others +5.8) and the flattest kit (group crest 6.7 dB, others 8.4 to 13.1).
      kick: [cheb(2, 20), hp(25), sat(40, 8000), dist(0.15, 35), eq(2, 0.5, -1, 80, 3000), comp(-20, 4, 0.02, 0.1)],
      snare: [sat(62, 10000), eq(-1, 3, 1, 250, 4000), dist(0.35, 70), comp(-22, 3, 0.01, 0.1)],
      hats: [crush(10), hp(6000), sat(45, 11000), comp(-28, 2, 0.005, 0.08)],
      perc: [sat(45, 8000), dist(0.12, 40), eq(-2, 2, 0, 300, 4000), comp(-26, 3, 0.01, 0.1)],
      snareWet: [sat(62, 10000), eq(-1, 3, 1, 250, 4000), dist(0.35, 70), verb(0.4, 14, 0.003), comp(-22, 3, 0.01, 0.1)],
      percWet: [sat(45, 8000), dist(0.12, 40), eq(-2, 2, 0, 300, 4000), echo(0.5, 0.25, 16), comp(-26, 3, 0.01, 0.1)],
    },
    pan: { hats: 12, perc: -18 },
    bus: [sat(18, 12000), comp(-18, 2.5, 0.03, 0.12)],
    parallel: { chain: [hp(120), push(1), cheb(3, 100), lp(6000), comp(-12, 3, 0.01, 0.1)], send: { kick: 0.45, snare: 0.5, hats: 0.35, perc: 0.45 } },
  },
  chicago909Acid: {
    mood: 'Chicago 909 Acid: a clipped kick that keeps its click, a bright driven snare, driven hats, an overdriven bus, a mid-band fuzz beside it',
    chains: {
      kick: [dist(0.32, 45), eq(1, 1.5, 0.5, 90, 2500), comp(-20, 4, 0.02, 0.08)],
      snare: [sat(62, 11000), eq(-2, 2, 3, 220, 5000), dist(0.45, 85), comp(-22, 3, 0.008, 0.1)],
      hats: [sat(55, 12000), hp(7000), dist(0.15, 40), eq(0, 0, 2, 300, 9000), comp(-28, 2, 0.004, 0.07)],
      perc: [dist(0.45), eq(-2, 2, 1, 300, 4500), comp(-26, 3, 0.008, 0.1)],
      snareWet: [sat(62, 11000), eq(-2, 2, 3, 220, 5000), dist(0.45, 85), verb(0.6, 16, 0.004), comp(-22, 3, 0.008, 0.1)],
      percWet: [dist(0.45), eq(-2, 2, 1, 300, 4500), ping(0.75, 0.3, 18), comp(-26, 3, 0.008, 0.1)],
    },
    pan: { hats: -14, perc: 20 },
    bus: [dist(0.24, 45), eq(1, 0, 1, 100, 6000), comp(-16, 3, 0.03, 0.1)],
    parallel: { chain: [hp(150), push(4.5), cheb(3, 100), dist(0.4), eq(-6, 3, -3, 250, 4000), comp(-12, 3, 0.005, 0.08)], send: { kick: 0.55, snare: 0.8, hats: 0.55, perc: 0.65 } },
  },
  dirtyWarehouse: {
    mood: 'Dirty Warehouse: a dark tape kick, a boxy clipped snare, 8-bit hats, a hard compressed tape bus, and a room that is overdriven beside it',
    chains: {
      kick: [sat(72, 5000), dist(0.38, 70), eq(3, 0, -2.5, 70, 2500), hp(30), comp(-18, 5, 0.025, 0.12)],
      snare: [dist(0.65), eq(-3, 4, -1, 300, 3500), comp(-22, 4, 0.01, 0.12)],
      hats: [crush(8), hp(4000), lp(9000), comp(-28, 3, 0.005, 0.08)],
      perc: [crush(10), sat(62, 6000), comp(-26, 3, 0.01, 0.1)],
      snareWet: [dist(0.65), eq(-3, 4, -1, 300, 3500), verb(1.2, 22, 0.01), comp(-22, 4, 0.01, 0.12)],
      percWet: [crush(10), sat(62, 6000), echo(0.75, 0.4, 22), comp(-26, 3, 0.01, 0.1)],
    },
    pan: { hats: 18, perc: -24 },
    bus: [sat(40, 8000), eq(1, 0, -2, 100, 5000), comp(-20, 4, 0.02, 0.15)],
    parallel: { chain: [hp(100), verb(1.2, 45, 0.01), push(2.5), cheb(3, 100), lp(4000), comp(-14, 4, 0.005, 0.1)], send: { kick: 0.45, snare: 0.6, hats: 0.4, perc: 0.55 } },
  },
  hardAcidTechno: {
    mood: 'Hard Acid Techno: a twice clipped kick with its low end held, odd harmonics on snare and percussion, 8-bit clipped hats, a clipped bus, a fifth-order fuzz beside it',
    chains: {
      kick: [dist(0.55, 70), cheb(3, 25), eq(1, 2, 0, 80, 2000), hp(32), dist(0.3, 80), comp(-16, 5, 0.012, 0.06)],
      snare: [dist(0.75), eq(-4, 3, 2, 250, 4500), cheb(3, 38), comp(-20, 4, 0.006, 0.08)],
      hats: [dist(0.6), hp(6000), crush(8, 55), comp(-26, 3, 0.003, 0.06)],
      perc: [dist(0.7), cheb(5, 32), eq(-3, 3, 0, 300, 4000), comp(-24, 4, 0.006, 0.08)],
      snareWet: [dist(0.75), eq(-4, 3, 2, 250, 4500), cheb(3, 38), verb(0.3, 12, 0.002), comp(-20, 4, 0.006, 0.08)],
      percWet: [dist(0.7), cheb(5, 32), eq(-3, 3, 0, 300, 4000), echo(0.25, 0.35, 15), comp(-24, 4, 0.006, 0.08)],
    },
    pan: { hats: -20, perc: 26 },
    bus: [dist(0.33, 80), comp(-14, 4, 0.02, 0.08)],
    parallel: { chain: [hp(200), push(5), cheb(5, 100), dist(0.4), comp(-12, 4, 0.004, 0.08)], send: { kick: 0.45, snare: 0.75, hats: 0.55, perc: 0.7 } },
  },
  lofiHouse: {
    mood: 'Lo-Fi House: every lane through 7 to 10 bits and a low-pass, as an old sampler, one wobbling warm tape for the whole kit, a 5-bit copy beside it',
    chains: {
      kick: [crush(10), lp(5000), sat(52, 4000), comp(-20, 3, 0.03, 0.15)],
      snare: [crush(8), lp(7000), eq(-1, 2, -1, 250, 4000), comp(-22, 3, 0.012, 0.12)],
      // Owner 2026-12-23, "Right all the way": 1500 to 14000 Hz. With 3000 to 8000 the hats were "very silent".
      hats: [crush(7), hp(1500), lp(14000), comp(-28, 2, 0.006, 0.08)],
      perc: [crush(8), lp(6000), sat(48, 6000), comp(-26, 3, 0.012, 0.1)],
      snareWet: [crush(8), lp(7000), eq(-1, 2, -1, 250, 4000), verb(0.8, 18, 0.006), comp(-22, 3, 0.012, 0.12)],
      percWet: [crush(8), lp(6000), sat(48, 6000), echo(0.5, 0.3, 18), comp(-26, 3, 0.012, 0.1)],
    },
    pan: { hats: 10, perc: -14 },
    bus: [tape(20, 15, 50, 40), comp(-18, 2.5, 0.03, 0.2)],
    // No sample rate reducer in the app: 5 bits stand in. A send under half a step (a breakdown) is silent, so it gates itself.
    parallel: { chain: [hp(80), crush(5), lp(3500), comp(-12, 3, 0.01, 0.12)], send: { kick: 0.3, snare: 0.6, hats: 0.5, perc: 0.6 } },
  },
  raw909Jam: {
    mood: 'Raw 909 Jam: nearly bare lanes with a little tape, one overdriven mixer bus, a bright third-harmonic fuzz beside it',
    chains: {
      kick: [sat(38, 10000), dist(0.2), comp(-20, 3, 0.03, 0.1)],
      snare: [sat(42, 12000), eq(0, 1, 2, 220, 5000), comp(-22, 3, 0.01, 0.1)],
      hats: [sat(32, 14000), hp(6500), comp(-28, 2, 0.005, 0.07)],
      perc: [sat(42, 10000), comp(-26, 3, 0.01, 0.1)],
      snareWet: [sat(42, 12000), eq(0, 1, 2, 220, 5000), verb(0.5, 10, 0.003), comp(-22, 3, 0.01, 0.1)],
      percWet: [sat(42, 10000), echo(0.5, 0.2, 12), comp(-26, 3, 0.01, 0.1)],
    },
    pan: { hats: 16, perc: -20 },
    bus: [dist(0.4, 85), eq(1, 0, 1, 100, 6000), comp(-14, 3.5, 0.03, 0.1)],
    parallel: { chain: [hp(100), push(2.5), cheb(3, 100), dist(0.3), eq(-3, 0, 3, 250, 5000), comp(-12, 3, 0.01, 0.1)], send: { kick: 0.4, snare: 0.55, hats: 0.4, perc: 0.5 } },
  },
};

type Kit = 'TR909' | 'TR808';
/**
 * dB on the instrument volume (from -10) that brings each lane of each drum machine into its chain at one level:
 * kick and snare peak at -12 dBFS, hats and percussion at -18. The chains (drive, thresholds) are set for these levels.
 * From the bare peaks measured offline: see thoughts/spot/303-drums-report.md.
 */
export const DRUM_INPUT: Record<Kit, Record<DrumLane, number>> = {
  TR909: { kick: 5.6, snare: 7.7, hats: 10.5, perc: 8.4 },
  TR808: { kick: -3.2, snare: -8.1, hats: -2.3, perc: -7.5 },
};
/**
 * dB at the end of each chain, a flat level step (`gain`). Until 2026-12-27 it was an EQ3 with the three bands alike, which is
 * no level step: at -10 dB it cut 50 Hz by 1.7, 1 kHz by 15.2 and 10 kHz by 3.4 dB, so every lane lost or gained its mids.
 * Kick, snare and percussion hold the flat step that leaves the lane at the RMS it had with that EQ3 (the level the owner
 * tuned the songs at). Measured offline through the real drum machine and effects, never computed. A voice without a number has no chain built: the builder refuses it.
 * Hats, from 2026-12-23: the owner passed the hats of Tidal Lathe (Dirty), and
 * every profile and drum machine has its hats at that song's level against the kick: RMS 12.1 dB under the kick's at
 * cell volume 43, with the cell volume in front of the chain (tools/303-lane-measure.ts,
 * thoughts/shared/research/one-drum-instrument-2026-12-23.md). drumChain still ends in an EQ3, so its callers pass their own numbers.
 */
export const DRUM_TRIM: Record<string, Record<Kit, Record<DrumVoice, number>>> = {
  chicago808: {
    TR909: { kick: -3.5, snare: -8.5, hats: -2.6, perc: -13.8, snareWet: -8.1, percWet: -13.8 },
    TR808: { kick: -0.6, snare: 3.5, hats: 3, perc: 1.6, snareWet: 4.1, percWet: 3.4 },
  },
  london909: {
    TR909: { kick: -3.8, snare: -9.7, hats: -0.8, perc: -15, snareWet: -9.7, percWet: -15.4 },
    TR808: { kick: -1.6, snare: -0.7, hats: 3.9, perc: -3.7, snareWet: -0.6, percWet: -3.5 },
  },
  warehouse: {
    TR909: { kick: -3, snare: -7.9, hats: -2.2, perc: -15.4, snareWet: -7.8, percWet: -14.7 },
    TR808: { kick: 0.1, snare: 4.4, hats: 3.5, perc: -0.7, snareWet: 4.7, percWet: 1.1 },
  },
  dubby: {
    TR909: { kick: -3, snare: -8.8, hats: -2.3, perc: -14.5, snareWet: -8.3, percWet: -13.8 },
    TR808: { kick: -0.4, snare: 3.3, hats: 3.3, perc: 2, snareWet: 4.7, percWet: 4.4 },
  },
  distorted: {
    TR909: { kick: -4.4, snare: -11.3, hats: -4.8, perc: -19.1, snareWet: -11.2, percWet: -19.3 },
    TR808: { kick: -1.1, snare: -2, hats: 1.1, perc: -4.7, snareWet: -2.2, percWet: -5 },
  },
  // The six dirty profiles (thoughts/spot/303-drums-report.md, "Dirty drums"), measured 2026-12-23 with the same rule.
  rawChicago808: {
    TR909: { kick: 0, snare: -5.5, hats: 2.8, perc: -5.9, snareWet: -5.3, percWet: -5.4 },
    TR808: { kick: -1.4, snare: -4.5, hats: 4.8, perc: 6.5, snareWet: -4.4, percWet: 6.5 },
  },
  chicago909Acid: {
    TR909: { kick: -1.8, snare: -11.8, hats: -1.2, perc: -16.3, snareWet: -11.6, percWet: -16.1 },
    TR808: { kick: -2.1, snare: -5.2, hats: 1.8, perc: 0.1, snareWet: -5.1, percWet: -0.4 },
  },
  dirtyWarehouse: {
    TR909: { kick: -2, snare: -10.1, hats: 1.3, perc: -11.8, snareWet: -9.9, percWet: -11.3 },
    TR808: { kick: -2.5, snare: -4.8, hats: 4.1, perc: 5.5, snareWet: -5.3, percWet: 5.7 },
  },
  hardAcidTechno: {
    TR909: { kick: -2.2, snare: -11.3, hats: -6.9, perc: -15.5, snareWet: -11.2, percWet: -15.4 },
    TR808: { kick: -2.3, snare: -4.5, hats: -3.5, perc: -2.4, snareWet: -5, percWet: -2.5 },
  },
  lofiHouse: {
    TR909: { kick: 1.4, snare: -9.5, hats: -0.3, perc: -13, snareWet: -9.3, percWet: -12.7 },
    TR808: { kick: 1.1, snare: 1.6, hats: 2.4, perc: 4.9, snareWet: 2, percWet: 5 },
  },
  raw909Jam: {
    TR909: { kick: -0.2, snare: -7.3, hats: 3.3, perc: -12.9, snareWet: -7.2, percWet: -12.7 },
    TR808: { kick: -0.1, snare: 0.7, hats: 5, perc: 4.2, snareWet: 0.9, percWet: 4.4 },
  },
};

const effectList = (list: Fx[], prefix: string, bpm: number): EffectConfig[] => list.map(([type, wet, { beats, ...parameters }], n) => ({
  id: `${prefix}-${n + 1}`, category: 'tonejs', type, enabled: true, wet,
  parameters: beats === undefined ? parameters : { time: Math.round(Number(beats) * 60000 / bpm) / 1000, ...parameters },
} as EffectConfig));

/** The chain of one drum voice on an instrument; delay times follow the tempo. Its trim is an EQ3, not a level step: the electro song's own trims were measured with it. */
export function drumChain(character: string, voice: DrumVoice, bpm: number, kit: Kit, trim = DRUM_TRIM[character]?.[kit]?.[voice]): EffectConfig[] {
  if (trim === undefined) throw new Error(`drum character ${character} has no measured trim for ${kit} ${voice}`);
  return effectList([...DRUM_CHARACTERS[character].chains[voice], ['EQ3', 100, { low: trim, mid: trim, high: trim, lowFrequency: 250, highFrequency: 3500 }]], voice, bpm);
}

/**
 * The chain of one drum voice on its mixer channel, for a song with one drum machine on all lanes: the lane's input
 * level first (DRUM_INPUT, which was the instrument volume while every lane had its own instrument), then the chain,
 * then the trim. The trim is a flat level step on every lane.
 * At most 8 effects: the mixer drops a ninth without a word (MAX_INSERT_EFFECTS in src/lib/mixer/mixerRouting.ts).
 */
export function channelChain(character: string, voice: DrumVoice, bpm: number, kit: Kit, trim = DRUM_TRIM[character]?.[kit]?.[voice]): EffectConfig[] {
  if (trim === undefined) throw new Error(`drum character ${character} has no measured trim for ${kit} ${voice}`);
  const lane = voice.replace('Wet', '') as DrumLane;
  const list = [gain(DRUM_INPUT[kit][lane]), ...DRUM_CHARACTERS[character].chains[voice], gain(trim)];
  if (list.length > 8) throw new Error(`drum character ${character} ${voice}: ${list.length} effects, a mixer channel holds 8`);
  return effectList(list, voice, bpm);
}

/** Peak in dBFS of each bare lane at instrument volume -10, measured offline: places a lane of the other drum machine at the level of the song's own. */
const DRUM_BARE_PEAK: Record<Kit, Record<DrumLane, number>> = {
  TR909: { kick: -7.4, snare: -9.9, hats: -17, perc: -20.4 },
  TR808: { kick: -8.5, snare: -6.6, hats: -16.1, perc: -2.6 },
};

/** The trim of a voice that plays `kit` in a song of `songKit` (drums.kits); undefined when the voice has no measured trim. */
export function laneTrim(character: string, voice: DrumVoice, kit: Kit, songKit: Kit): number | undefined {
  const trim = DRUM_TRIM[character]?.[kit]?.[voice];
  const lane = voice.replace('Wet', '') as DrumLane;
  return trim === undefined || kit === songKit ? trim : Math.round(10 * (trim + DRUM_BARE_PEAK[songKit][lane] - DRUM_BARE_PEAK[kit][lane])) / 10;
}

/**
 * dB of a dirty profile's drum group fader and of its parallel return fader: the whole kit at the RMS of the same song's
 * drums before 2026-12-23 at full dirt, lower when the peak would pass -1 dBFS. Measured on one test song per profile.
 * A mixer fader, not an EQ3 with all bands alike at the end of the chain: EQ3 is three peaking bands in series, so that
 * "trim" of -14 to -25 dB cut 1 kHz by more than twice the figure and the kick's low end by nothing, and removed the
 * harmonics the chains had added (owner 2026-12-23: "they dont sound distorted and gritty").
 * shortcut: one number per profile, right only for that song's lanes and levels; measure per song before a profile goes to more songs.
 */
// Third pass 2026-12-23: lane and bus trims of the six dirty profiles re-measured with tools/303-dirt-measure.ts.
// shortcut: one measured change per lane is applied to both kits and the wet voices, re-measure per kit if a profile is used on the other kit.
// Owner 2026-12-23 on Twin Solder (Dirty): the drums "are much louder than the rest". Measured over the whole songs on their own beats
// (tools/303-song-balance-measure.ts): its drum group was the loudest of the six (-15.2 dBFS RMS, others -15.8 to -23.6) and sat a
// median 6.8 dB over its 303 lines per section (others -2.9 to 3.7); the 303 lines were as loud as the others'. rawChicago808 -2.4 -> -5.9.
const DRUM_BUS_TRIM: Record<string, number> = { rawChicago808: -5.9, chicago909Acid: -5.4, dirtyWarehouse: -3.1, hardAcidTechno: -8.5, lofiHouse: -4.2, raw909Jam: -6.3 };

/** Volume 0 to 1 of the drum group and of the parallel return of a dirty profile. */
export function busFader(character: string, trim = DRUM_BUS_TRIM[character]): number {
  if (trim === undefined || trim > 0) throw new Error(`drum character ${character} has no measured bus trim of 0 dB or lower`);
  return Math.round(1000 * 10 ** (trim / 20)) / 1000;
}

/** The drum group chain or the parallel chain of a dirty profile as the app's effect list. */
export function busChain(character: string, which: 'bus' | 'parallel', bpm: number): EffectConfig[] {
  const list = which === 'bus' ? DRUM_CHARACTERS[character].bus : DRUM_CHARACTERS[character].parallel?.chain;
  if (!list) throw new Error(`drum character ${character} has no ${which} chain`);
  return effectList(list, `drum-${which}`, bpm);
}
