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

interface Character {
  /** What it is, for the report and the instrument list. */
  mood: string;
  chains: Record<DrumVoice, Fx[]>;
  /** Where the hats and the percussion sit, the channel's pan, -100 left to 100 right; kick and snare stay in the middle. */
  pan: { hats: number; perc: number };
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
 * dB at the end of each chain (an EQ3 with the three bands alike) that puts the lane's peak back where the bare drum
 * machine had it, or lower when its RMS would rise more than 3 dB. Measured offline through the real drum machine
 * and effects, never computed. A voice without a number has no chain built: the builder refuses it.
 */
export const DRUM_TRIM: Record<string, Record<Kit, Record<DrumVoice, number>>> = {
  chicago808: {
    TR909: { kick: -9.9, snare: -12.8, hats: -17.7, perc: -13.1, snareWet: -12.1, percWet: -13 },
    TR808: { kick: -1.6, snare: 3.7, hats: -5, perc: 1.3, snareWet: 4.4, percWet: 2.7 },
  },
  london909: {
    TR909: { kick: -12.6, snare: -17, hats: -16.5, perc: -16.3, snareWet: -17.1, percWet: -17.3 },
    TR808: { kick: -4.7, snare: -1, hats: -5.1, perc: -3, snareWet: -1, percWet: -2.8 },
  },
  warehouse: {
    TR909: { kick: -8.6, snare: -11.8, hats: -16.9, perc: -14.8, snareWet: -11.5, percWet: -13.9 },
    TR808: { kick: 0.4, snare: 4.6, hats: -4.5, perc: -0.6, snareWet: 5, percWet: 0.9 },
  },
  dubby: {
    TR909: { kick: -9, snare: -12.9, hats: -18.2, perc: -13.9, snareWet: -12, percWet: -13.2 },
    TR808: { kick: -1.2, snare: 3.3, hats: -4.9, perc: 1.6, snareWet: 4.7, percWet: 3.5 },
  },
  distorted: {
    TR909: { kick: -13.2, snare: -19.5, hats: -19.2, perc: -17.9, snareWet: -19.4, percWet: -18.3 },
    TR808: { kick: -3.2, snare: -3.3, hats: -7, perc: -3.8, snareWet: -3.3, percWet: -4 },
  },
};

/** The chain of one drum voice as the app's effect list; delay times follow the tempo. */
export function drumChain(character: string, voice: DrumVoice, bpm: number, kit: Kit, trim = DRUM_TRIM[character]?.[kit]?.[voice]): EffectConfig[] {
  if (trim === undefined) throw new Error(`drum character ${character} has no measured trim for ${kit} ${voice}`);
  const out: Fx = ['EQ3', 100, { low: trim, mid: trim, high: trim, lowFrequency: 250, highFrequency: 3500 }];
  return [...DRUM_CHARACTERS[character].chains[voice], out].map(([type, wet, { beats, ...parameters }], n) => ({
    id: `${voice}-${n + 1}`, category: 'tonejs', type, enabled: true, wet,
    parameters: beats === undefined ? parameters : { time: Math.round(Number(beats) * 60000 / bpm) / 1000, ...parameters },
  } as EffectConfig));
}
