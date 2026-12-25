/**
 * Extra factory presets per effect type, appended to each descriptor's own
 * `presets` by EffectRegistry.register(). Kept apart from the descriptor files
 * so the preset bank can grow without touching the effect wiring.
 *
 * Every key is a key of the effect's getDefaultParameters(), every number lies
 * inside the effect's editor knob range or ParameterDef range
 * (guarded by __tests__/effectPresetCoverage.test.ts).
 */
import type { EffectPreset } from '@typedefs/instrument';
import { EQ_PRESETS, EQ_PRESET_LAYOUTS, eqPresetBands } from '@constants/eqPresets';

type P = EffectPreset['params'];
const p = (name: string, params: P): EffectPreset => ({ name, params });

export const EXTRA_EFFECT_PRESETS: Record<string, EffectPreset[]> = {
  // ── Dynamics ──────────────────────────────────────────────────────────────
  Compressor: [
    p('Vocal Leveler', { threshold: -22, ratio: 3, attack: 0.005, release: 0.12, knee: 10 }),
    p('Drum Bus Smash', { threshold: -32, ratio: 10, attack: 0.002, release: 0.08, knee: 4 }),
    p('Dub Pump', { threshold: -28, ratio: 8, attack: 0.01, release: 0.35, knee: 6 }),
    p('Chiptune Tamer', { threshold: -14, ratio: 4, attack: 0.001, release: 0.05, knee: 2 }),
  ],
  AGC: [
    p('Broadcast Leveler', { target: -14, speed: 0.05, maxGain: 9 }),
    p('Loud Club', { target: -6, speed: 0.2, maxGain: 15 }),
    p('Gentle Rider', { target: -18, speed: 0.02, maxGain: 4 }),
    p('Aggressive Pump', { target: -3, speed: 0.9, maxGain: 24 }),
  ],
  BeatBreather: [
    p('Drum Punch', { transientBoost: 6, sustainBoost: -3, sensitivity: 0.6, attack: 3, release: 80 }),
    p('Room Bloom', { transientBoost: -4, sustainBoost: 8, sensitivity: 0.5, attack: 10, release: 400 }),
    p('Tight Techno Kick', { transientBoost: 9, sustainBoost: -8, sensitivity: 0.7, attack: 1, release: 50 }),
    p('Dub Breath', { transientBoost: -2, sustainBoost: 5, sensitivity: 0.4, attack: 20, release: 600 }),
  ],
  Clipper: [
    p('Mastering Safety', { inputGain: 0, ceiling: -0.3, softness: 0.6 }),
    p('Loud Techno', { inputGain: 9, ceiling: -0.5, softness: 0.3 }),
    p('Chiptune Square', { inputGain: 18, ceiling: -6, softness: 0 }),
    p('Gentle Round', { inputGain: 1, ceiling: -3, softness: 1 }),
  ],
  DeEsser: [
    p('Bright Hi-Hats', { frequency: 9000, bandwidth: 2, threshold: -22, ratio: 5, attack: 0.5, release: 40 }),
    p('Female Vocal', { frequency: 7500, bandwidth: 1.2, threshold: -20, ratio: 4 }),
    p('Male Vocal', { frequency: 5000, bandwidth: 1.2, threshold: -20, ratio: 4 }),
    p('Harsh Synth Tamer', { frequency: 3500, bandwidth: 3, threshold: -25, ratio: 6, attack: 2, release: 120 }),
  ],
  Ducka: [
    p('House Pump', { threshold: -22, drop: 0.6, release: 220 }),
    p('Subtle Breathing', { threshold: -12, drop: 0.15, release: 500 }),
    p('Dub Drop', { threshold: -25, drop: 0.85, release: 600 }),
    p('Gabber Stutter', { threshold: -30, drop: 1, release: 40 }),
  ],
  DynamicsProc: [
    p('Upward Glue', { lowerThresh: -45, upperThresh: -10, ratio: 3, attack: 15, release: 200, makeup: 2 }),
    p('Drum Bus', { lowerThresh: -40, upperThresh: -16, ratio: 6, attack: 5, release: 80, makeup: 4 }),
    p('Brick Squash', { lowerThresh: -60, upperThresh: -30, ratio: 20, attack: 0.5, release: 40, makeup: 12 }),
    p('Noise Floor Cleanup', { lowerThresh: -35, upperThresh: -6, ratio: 1.5, attack: 5, release: 150, makeup: 0 }),
  ],
  Expander: [
    p('Drum Tightener', { threshold: -28, ratio: 4, attack: 0.2, release: 60, range: -40, knee: 3 }),
    p('Hiss Remover', { threshold: -50, ratio: 2, attack: 2, release: 300, range: -20, knee: 8 }),
    p('Gated Snare', { threshold: -20, ratio: 10, attack: 0.1, release: 40, range: -80, knee: 0 }),
    p('Ambient Swell Control', { threshold: -40, ratio: 1.5, attack: 10, release: 800, range: -15, knee: 12 }),
  ],
  GOTTComp: [
    p('Hyper Compressed', { lowThresh: -40, midThresh: -40, highThresh: -40, lowRatio: 12, midRatio: 12, highRatio: 12, attack: 1, release: 40 }),
    p('Bass Heavy', { lowCross: 150, lowThresh: -24, midThresh: -14, highThresh: -12, lowRatio: 6, midRatio: 2, highRatio: 2 }),
    p('De-Harsh Top', { highCross: 5000, lowThresh: -10, midThresh: -14, highThresh: -28, lowRatio: 1.5, midRatio: 2, highRatio: 6 }),
    p('Dub Bus', { lowThresh: -20, midThresh: -18, highThresh: -15, lowRatio: 4, midRatio: 3, highRatio: 2, attack: 20, release: 250 }),
  ],
  Limiter: [
    p('Transparent Safety', { threshold: -0.5, ceiling: -1, attack: 5, release: 100, lookahead: 5, knee: 6 }),
    p('Club Loud', { threshold: -6, ceiling: -0.3, attack: 1, release: 40, lookahead: 5, knee: 2 }),
    p('Crushed Lo-Fi', { threshold: -18, ceiling: -3, attack: 0.1, release: 5, lookahead: 0, knee: 0 }),
    p('Pumping Dub', { threshold: -10, ceiling: -1, attack: 20, release: 400, lookahead: 2, knee: 4 }),
  ],
  Maximizer: [
    p('Transparent', { ceiling: -1, release: 200 }),
    p('Pumping', { ceiling: -0.3, release: 8 }),
    p('Lo-Fi Squash', { ceiling: -6, release: 5 }),
    p('Dub Breathing', { ceiling: -0.5, release: 300 }),
  ],
  MonoComp: [
    p('Bass Leveler', { threshold: -20, ratio: 5, attack: 20, release: 200, knee: 6, makeup: 4 }),
    p('Vocal Rider', { threshold: -14, ratio: 3, attack: 5, release: 120, knee: 8, makeup: 3 }),
    p('Dub Pump', { threshold: -26, ratio: 8, attack: 15, release: 400, knee: 4, makeup: 6 }),
    p('Kick Snap', { threshold: -18, ratio: 6, attack: 30, release: 60, knee: 2, makeup: 4 }),
  ],
  MultibandClipper: [
    p('Mastering Safety', { lowCeil: -1, midCeil: -1.5, highCeil: -2, softness: 0.7 }),
    p('Bass Glue', { lowCeil: -4, midCeil: -1, highCeil: -1, softness: 0.5 }),
    p('Lo-Fi Crunch', { lowCeil: -9, midCeil: -8, highCeil: -10, softness: 0.2 }),
    p('De-Harsh Top', { lowCeil: -1, midCeil: -2, highCeil: -7, softness: 0.6 }),
  ],
  MultibandComp: [
    p('Bass Tightener', { lowCrossover: 150, lowThreshold: -26, midThreshold: -10, highThreshold: -10, lowRatio: 6, midRatio: 1.5, highRatio: 1.5 }),
    p('De-Harsh', { highCrossover: 5000, lowThreshold: -8, midThreshold: -12, highThreshold: -26, lowRatio: 1.5, midRatio: 2, highRatio: 6 }),
    p('Loud Electronic', { lowThreshold: -28, midThreshold: -28, highThreshold: -28, lowRatio: 8, midRatio: 8, highRatio: 8, lowGain: 1.8, midGain: 1.8, highGain: 1.8 }),
    p('Dub Weight', { lowThreshold: -18, midThreshold: -16, highThreshold: -14, lowRatio: 4, midRatio: 2, highRatio: 2, lowGain: 1.6, highGain: 0.8 }),
  ],
  MultibandDynamics: [
    p('Drum Bus Shaper', { lowCompThresh: -16, midCompThresh: -14, highCompThresh: -12, ratio: 5, lowExpThresh: -40, midExpThresh: -42, highExpThresh: -45, attack: 5 }),
    p('Noise Cleanup', { lowExpThresh: -45, midExpThresh: -45, highExpThresh: -38, lowCompThresh: -6, midCompThresh: -6, highCompThresh: -6, ratio: 1.5 }),
    p('Loud Master', { lowCompThresh: -24, midCompThresh: -24, highCompThresh: -24, ratio: 10, attack: 1, release: 60 }),
    p('Gentle Dub', { lowCompThresh: -12, midCompThresh: -12, highCompThresh: -12, ratio: 3, release: 400 }),
  ],
  MultibandExpander: [
    p('Drum Bleed Cut', { lowThresh: -30, midThresh: -28, highThresh: -32, ratio: 6, range: -50, attack: 0.5, release: 80 }),
    p('Hiss Cleaner', { lowThresh: -60, midThresh: -55, highThresh: -40, ratio: 2, range: -25, release: 300 }),
    p('Hard Chop', { lowThresh: -20, midThresh: -20, highThresh: -20, ratio: 12, range: -80, attack: 0.1, release: 30 }),
    p('Ambient Clarity', { lowThresh: -45, midThresh: -45, highThresh: -45, ratio: 1.8, range: -15, release: 800 }),
  ],
  MultibandGate: [
    p('Drum Isolation', { lowThresh: -25, midThresh: -22, highThresh: -22, lowRange: -40, midRange: -40, highRange: -40, attack: 0.2, release: 80 }),
    p('Hum Killer', { lowThresh: -35, midThresh: -70, highThresh: -70, lowRange: -40, midRange: -10, highRange: -10 }),
    p('Hiss Gate', { lowThresh: -70, midThresh: -60, highThresh: -40, lowRange: -10, midRange: -15, highRange: -30, release: 400 }),
    p('Trance Chop', { lowThresh: -15, midThresh: -15, highThresh: -15, lowRange: -40, midRange: -40, highRange: -40, attack: 0.1, release: 20 }),
  ],
  MultibandLimiter: [
    p('Mastering Transparent', { lowCeil: -0.8, midCeil: -0.8, highCeil: -0.8, release: 100 }),
    p('Bass Control', { lowCeil: -3, midCeil: -1, highCeil: -1, lowGain: 1.2, release: 80 }),
    p('Club Loud', { lowCeil: -0.3, midCeil: -0.3, highCeil: -0.3, lowGain: 1.8, midGain: 1.8, highGain: 1.8, release: 25 }),
    p('Lo-Fi Squash', { lowCeil: -8, midCeil: -8, highCeil: -8, lowGain: 2.5, midGain: 2.5, highGain: 2.5, release: 10 }),
  ],
  NoiseGate: [
    p('Kick Gate', { threshold: -8, attack: 0.1, hold: 40, release: 60, range: 0, hpf: 60 }),
    p('Hiss Gate', { threshold: -10, attack: 1, hold: 100, release: 300, range: 10 }),
    p('Trance Gate Chop', { threshold: -4, attack: 0.1, hold: 0, release: 10, range: 0 }),
    p('Vocal Cleanup', { threshold: -7, attack: 2, hold: 120, release: 250, range: 3, hpf: 100 }),
  ],
  Panda: [
    p('Subtle Duck', { threshold: -10, factor: 0.15, release: 300 }),
    p('House Pump', { threshold: -22, factor: 0.6, release: 180 }),
    p('Dub Space Maker', { threshold: -25, factor: 0.7, release: 600 }),
    p('Hard Chop', { threshold: -35, factor: 1, release: 20 }),
  ],
  X42Comp: [
    p('Vocal Smooth', { threshold: -16, ratio: 3, attack: 8, release: 150, hold: 0, inputGain: 0 }),
    p('Drum Smash', { threshold: -30, ratio: 16, attack: 0.5, release: 50, hold: 10, inputGain: 6 }),
    p('Bass Leveler', { threshold: -22, ratio: 5, attack: 25, release: 250, hold: 20 }),
    p('Gentle Master', { threshold: -8, ratio: 1.5, attack: 30, release: 400 }),
  ],

  // ── Distortion ────────────────────────────────────────────────────────────
  Distortion: [
    p('Lo-Fi Crunch', { drive: 0.35, oversample: 'none' }),
    p('Metal Rhythm', { drive: 0.75, oversample: '4x' }),
    p('Dub Siren Grit', { drive: 0.45, oversample: '2x' }),
    p('Total Destruction', { drive: 1, oversample: '4x' }),
  ],
  BitCrusher: [
    p('Twelve-Bit Sampler', { bits: 12 }),
    p('Ten-Bit Warmth', { bits: 10 }),
    p('Three-Bit Crunch', { bits: 3 }),
    p('Two-Bit Noise', { bits: 2 }),
  ],
  Chebyshev: [
    p('Subtle Harmonics', { order: 3, oversample: 'none' }),
    p('Tube Glow', { order: 4, oversample: '2x' }),
    p('Chiptune Buzz', { order: 8, oversample: 'none' }),
    p('Metal Edge', { order: 30, oversample: '2x' }),
    p('Ring Chaos', { order: 60, oversample: '4x' }),
  ],
  TapeSaturation: [
    p('Cassette Lo-Fi', { drive: 60, tone: 4000 }),
    p('Dub Tape', { drive: 65, tone: 6500 }),
    p('Mastering Glue', { drive: 12, tone: 18000 }),
    p('Bright Overdriven', { drive: 85, tone: 16000 }),
  ],
  AutoSat: [
    p('Mastering Touch', { amount: 0.1, mix: 1 }),
    p('Parallel Warmth', { amount: 0.7, mix: 0.5 }),
    p('Lo-Fi Crush', { amount: 1, mix: 1 }),
    p('Subtle Blend', { amount: 0.4, mix: 0.3 }),
  ],
  CabinetSim: [
    p('Telephone Box', { brightness: 5 }),
    p('Scooped Metal', { brightness: 65 }),
    p('Fizzy Combo', { brightness: 95 }),
    p('Parallel Cabinet', { brightness: 50, mix: 50 }),
  ],
  DistortionShaper: [
    p('Tube Warmth', { inputGain: 1.5, point1x: -0.8, point1y: -0.6, point2x: 0.8, point2y: 0.6, postLpf: 14000 }),
    p('Fuzz Box', { inputGain: 3.5, point1x: -0.1, point1y: -0.7, point2x: 0.1, point2y: 0.7, outputGain: 0.6, postLpf: 8000 }),
    p('Lo-Fi Radio', { inputGain: 2, point1x: -0.4, point1y: -0.3, point2x: 0.4, point2y: 0.3, preLpf: 4000, postLpf: 3000 }),
    p('Square Wave Crush', { inputGain: 4, point1x: -0.02, point1y: -0.9, point2x: 0.02, point2y: 0.9, outputGain: 0.5 }),
    p('Parallel Grit', { inputGain: 2.5, point1x: -0.3, point1y: -0.5, point2x: 0.3, point2y: 0.5, mix: 0.4 }),
  ],
  Driva: [
    p('Dark Fuzz', { amount: 0.95, tone: -0.7 }),
    p('Bright Edge', { amount: 0.4, tone: 0.8 }),
    p('Warm Push', { amount: 0.3, tone: -0.4 }),
    p('Chiptune Crunch', { amount: 0.7, tone: 0.6 }),
  ],
  Exciter: [
    p('Vocal Air', { frequency: 6000, amount: 0.4, blend: 0.4, ceil: 18000 }),
    p('Bass Definition', { frequency: 800, amount: 0.5, blend: 0.5, ceil: 6000 }),
    p('Lo-Fi Sizzle', { frequency: 3000, amount: 0.8, blend: 0.7, ceil: 8000 }),
    p('Mastering Sheen', { frequency: 8000, amount: 0.2, blend: 0.25, ceil: 20000 }),
  ],
  Overdrive: [
    p('Edge of Breakup', { drive: 12, tone: 50, level: 65 }),
    p('Doom Sludge', { drive: 95, tone: 25, level: 40 }),
    p('Bright Lead', { drive: 70, tone: 80, level: 50 }),
    p('Parallel Grit', { drive: 60, tone: 55, level: 50, mix: 40 }),
  ],
  Satma: [
    p('Subtle Color', { distortion: 0.1, tone: 0.5 }),
    p('Dark Fuzz', { distortion: 0.8, tone: 0.15 }),
    p('Bright Crunch', { distortion: 0.45, tone: 0.9 }),
    p('Chiptune Grit', { distortion: 0.7, tone: 0.7 }),
  ],
  Saturator: [
    p('Mastering Glow', { drive: 0.15, blend: 0.2, postFreq: 18000 }),
    p('Tape Warmth', { drive: 0.4, blend: 0.5, postFreq: 12000 }),
    p('Lo-Fi Dirt', { drive: 0.8, blend: 0.9, preFreq: 6000, postFreq: 4000 }),
    p('Parallel Heat', { drive: 0.7, blend: 0.6, mix: 0.5 }),
  ],
  TubeAmp: [
    p('Jazz Clean', { drive: 8, bass: 60, mid: 45, treble: 40, presence: 35, master: 65, sag: 5 }),
    p('Blues Breakup', { drive: 35, bass: 50, mid: 65, treble: 50, presence: 50, master: 55, sag: 30 }),
    p('Scooped Metal', { drive: 95, bass: 75, mid: 20, treble: 70, presence: 75, master: 35, sag: 15 }),
    p('Doom Fuzz', { drive: 100, bass: 85, mid: 40, treble: 30, presence: 30, master: 40, sag: 70 }),
  ],

  // ── Filter / EQ ───────────────────────────────────────────────────────────
  Filter: [
    p('Muffled Club', { type: 'lowpass', frequency: 300, rolloff: -24, Q: 0.7, gain: 0 }),
    p('Resonant Peak', { type: 'lowpass', frequency: 1200, rolloff: -24, Q: 12, gain: 0 }),
    p('Thin Radio', { type: 'bandpass', frequency: 1000, rolloff: -12, Q: 6, gain: 0 }),
    p('Bass Cut', { type: 'highpass', frequency: 150, rolloff: -24, Q: 0.7, gain: 0 }),
    p('Air Lift', { type: 'highpass', frequency: 6000, rolloff: -12, Q: 0.5, gain: 0 }),
  ],
  DubFilter: [
    p('Sound System Sweep', { cutoff: 200, resonance: 75, gain: 1.4 }),
    p('Steppers Bass', { cutoff: 80, resonance: 50, gain: 1.6 }),
    p('Siren Scream', { cutoff: 1500, resonance: 92, gain: 1 }),
    p('Open Air', { cutoff: 6000, resonance: 10, gain: 1 }),
  ],
  AutoFilter: [
    p('Bass Wobble', { frequency: 4, baseFrequency: 80, octaves: 5, filterType: 'lowpass' }),
    p('Techno Ripple', { frequency: 2, baseFrequency: 400, octaves: 3, filterType: 'highpass' }),
    p('Ambient Breath', { frequency: 0.1, baseFrequency: 200, octaves: 5, filterType: 'lowpass' }),
    p('Chiptune Trill', { frequency: 12, baseFrequency: 500, octaves: 2, filterType: 'lowpass' }),
  ],
  AutoWah: [
    p('Bass Envelope', { baseFrequency: 60, octaves: 5, sensitivity: -15, Q: 7, gain: 3, follower: 0.1 }),
    p('Slow Bloom', { baseFrequency: 150, octaves: 3, sensitivity: -5, Q: 3, gain: 2, follower: 0.2 }),
    p('Talking Wah', { baseFrequency: 250, octaves: 4, sensitivity: -25, Q: 9, gain: 3, follower: 0.05 }),
    p('Disco Strut', { baseFrequency: 120, octaves: 5, sensitivity: -12, Q: 5, gain: 2, follower: 0.08 }),
  ],
  MoogFilter: [
    p('Warm Lowpass', { cutoff: 2500, resonance: 20, drive: 1.2 }),
    p('Dub Bass Rumble', { cutoff: 180, resonance: 45, drive: 2 }),
    p('Self Oscillation Edge', { cutoff: 1200, resonance: 98, drive: 1.5 }),
    p('Chiptune Smoother', { cutoff: 6000, resonance: 5, drive: 0.8 }),
  ],
  ParametricEQ: [
    p('Telephone', { b1Freq: 300, b1Gain: -6, b2Freq: 1000, b2Gain: 4, b2Q: 1, b4Freq: 4000, b4Gain: -6 }),
    p('Mud Cut', { b2Freq: 300, b2Gain: -4, b2Q: 1.4 }),
    p('Air and Sparkle', { b4Freq: 12000, b4Gain: 5, b4Q: 0.5, b3Freq: 5000, b3Gain: 2 }),
    p('Dark Dub', { b1Freq: 70, b1Gain: 5, b3Freq: 3000, b3Gain: -3, b4Freq: 8000, b4Gain: -6 }),
  ],
  EQ5Band: [
    p('Telephone', { lowShelfFreq: 400, lowShelfGain: -8, peak2Freq: 1500, peak2Gain: 4, highShelfFreq: 4000, highShelfGain: -8 }),
    p('Mud Cut', { peak1Freq: 300, peak1Gain: -4, peak1Q: 1.4 }),
    p('Vocal Presence', { peak2Freq: 1500, peak2Gain: 1, peak3Freq: 4000, peak3Gain: 4, highShelfGain: 2 }),
    p('Dark Dub', { lowShelfFreq: 80, lowShelfGain: 5, peak3Gain: -3, highShelfGain: -6 }),
  ],
  EQ8Band: [
    p('Telephone', { hpFreq: 400, lpFreq: 3500, peak2Freq: 1000, peak2Gain: 4 }),
    p('Mud Cut', { hpFreq: 30, peak1Freq: 300, peak1Gain: -4, peak1Q: 1.4 }),
    p('Chiptune Bright', { peak3Freq: 3000, peak3Gain: 3, highShelfGain: 4, lowShelfGain: -2 }),
    p('Dark Dub', { lowShelfFreq: 80, lowShelfGain: 5, peak4Gain: -4, lpFreq: 6000 }),
  ],
  EQ12Band: [
    p('Telephone', { gain_0: -8, gain_1: -8, gain_2: -6, gain_5: 3, gain_6: 4, gain_7: 3, gain_10: -8, gain_11: -8 }),
    p('Bright', { gain_8: 2, gain_9: 3, gain_10: 4, gain_11: 5 }),
    p('Mid Scoop Metal', { gain_0: 3, gain_1: 2, gain_4: -3, gain_5: -5, gain_6: -4, gain_9: 2, gain_10: 3 }),
    p('Dark Dub', { gain_0: 5, gain_1: 4, gain_2: 2, gain_8: -3, gain_9: -4, gain_10: -6, gain_11: -8 }),
  ],
  GEQ31: [
    p('Telephone', { band_0: -8, band_1: -8, band_2: -8, band_3: -8, band_4: -6, band_5: -4, band_16: 3, band_17: 4, band_18: 3, band_26: -6, band_27: -8, band_28: -8, band_29: -8, band_30: -8 }),
    p('Bass Boost', { band_0: 4, band_1: 5, band_2: 6, band_3: 5, band_4: 4, band_5: 2 }),
    p('Air Lift', { band_25: 2, band_26: 3, band_27: 4, band_28: 4, band_29: 5, band_30: 5 }),
    p('Dark Dub', { band_1: 4, band_2: 5, band_3: 4, band_22: -2, band_24: -4, band_26: -6, band_28: -8, band_30: -8 }),
  ],
  DynamicEQ: [
    p('De-Mud', { detectFreq: 300, processFreq: 300, detectQ: 1.5, processQ: 1.5, threshold: -22, maxGain: -6 }),
    p('Vocal Sibilance', { detectFreq: 7000, processFreq: 7000, detectQ: 2, processQ: 2, threshold: -25, maxGain: -8, attack: 1, release: 60 }),
    p('Bass Lift When Quiet', { detectFreq: 80, processFreq: 80, detectQ: 1, processQ: 0.8, threshold: -30, maxGain: 6, attack: 20, release: 300 }),
    p('Harsh Synth Tamer', { detectFreq: 3000, processFreq: 3000, detectQ: 2.5, processQ: 2, threshold: -20, maxGain: -9 }),
  ],
  ResonanceTamer: [
    p('Bright Polish', { amount: 0.3, character: 'bright' }),
    p('Heavy Warm', { amount: 0.8, character: 'warm' }),
  ],
  Kuiza: [
    p('Telephone', { low: -8, lowMid: 2, highMid: 4, high: -8 }),
    p('Loudness Smile', { low: 5, lowMid: -2, highMid: -1, high: 4 }),
    p('Dark Dub', { low: 4, lowMid: 1, highMid: -3, high: -6 }),
    p('Vocal Forward', { low: -2, lowMid: -1, highMid: 4, high: 2 }),
  ],
  ZamEQ2: [
    p('Telephone', { lowFreq: 400, lowGain: -8, lowBw: 1, highFreq: 3000, highGain: -8, highBw: 1 }),
    p('Warm Dub', { lowFreq: 120, lowGain: 4, highFreq: 6000, highGain: -4 }),
    p('Air', { highFreq: 12000, highGain: 4, highBw: 2 }),
    p('Mud Cut', { lowFreq: 300, lowGain: -4, lowBw: 2 }),
  ],
  BassEnhancer: [
    p('Sub Weight', { frequency: 50, amount: 0.7, drive: 0.1 }),
    p('Dub Rumble', { frequency: 70, amount: 0.85, drive: 0.4 }),
    p('Chiptune Body', { frequency: 150, amount: 0.5, drive: 0.5 }),
    p('Distorted Bass', { frequency: 200, amount: 0.8, drive: 1 }),
  ],

  // ── Modulation ────────────────────────────────────────────────────────────
  BiPhase: [
    p('Vintage Synth Phase', { rateA: 0.6, depthA: 0.6, rateB: 0.9, depthB: 0.5, feedback: 0.35, routing: 1 }),
    p('Deep Throb', { rateA: 0.1, depthA: 1, rateB: 0.15, depthB: 1, feedback: 0.8, routing: 0 }),
    p('Dub Swirl', { rateA: 0.25, depthA: 0.7, rateB: 3, depthB: 0.4, feedback: 0.6, routing: 0 }),
    p('Psychedelic Spin', { rateA: 4, depthA: 0.9, rateB: 6.5, depthB: 0.9, feedback: 0.9, routing: 1 }),
  ],
  Chorus: [
    p('Ensemble', { frequency: 1.2, delayTime: 7, depth: 0.5 }),
    p('Chiptune Detune', { frequency: 6, delayTime: 2.5, depth: 0.25 }),
    p('Ambient Drift', { frequency: 0.3, delayTime: 12, depth: 0.8 }),
    p('Seasick', { frequency: 8, delayTime: 15, depth: 1 }),
    p('Bass Chorus', { frequency: 0.6, delayTime: 3, depth: 0.35 }),
  ],
  Phaser: [
    p('Funk Guitar', { frequency: 0.8, octaves: 3, baseFrequency: 600, Q: 6 }),
    p('Dub Sweep', { frequency: 0.1, octaves: 6, baseFrequency: 300, Q: 10 }),
    p('Fast Warble', { frequency: 6, octaves: 2, baseFrequency: 900, Q: 4 }),
    p('Space Ship', { frequency: 2.5, octaves: 7, baseFrequency: 200, Q: 15 }),
  ],
  Tremolo: [
    p('Slow Throb', { frequency: 1.5, depth: 0.6 }),
    p('Eighth Note Chop', { frequency: 8, depth: 1 }),
    p('Stutter Gate', { frequency: 14, depth: 1 }),
    p('Chiptune Flutter', { frequency: 30, depth: 0.7 }),
  ],
  Vibrato: [
    p('Tape Wobble', { frequency: 1.2, depth: 0.2 }),
    p('Chiptune Vibrato', { frequency: 7, depth: 0.25 }),
    p('Seasick', { frequency: 2.5, depth: 0.6 }),
    p('Extreme Warble', { frequency: 12, depth: 0.9 }),
  ],
  AutoPanner: [
    p('Dub Drift', { frequency: 0.15, depth: 0.8 }),
    p('Techno Ping', { frequency: 2, depth: 1 }),
    p('Rotary Fast', { frequency: 8, depth: 0.9 }),
    p('Stereo Strobe', { frequency: 16, depth: 1 }),
  ],
  Leslie: [
    p('Gospel Organ', { speed: 1, hornRate: 6.5, drumRate: 5.5, hornDepth: 0.8, drumDepth: 0.6, doppler: 0.6, width: 0.9, acceleration: 0.6 }),
    p('Jazz Chorale', { speed: 0, hornRate: 0.9, drumRate: 0.8, hornDepth: 0.6, drumDepth: 0.4, doppler: 0.4, width: 0.7, acceleration: 0.3 }),
    p('Psychedelic Spin', { speed: 1, hornRate: 9, drumRate: 7.5, hornDepth: 1, drumDepth: 0.9, doppler: 0.9, width: 1, acceleration: 0.8 }),
    p('Dub Rotor', { speed: 0, hornRate: 2, drumRate: 1.5, hornDepth: 0.7, drumDepth: 0.5, doppler: 0.5, width: 0.8, acceleration: 0.2 }),
  ],
  CalfPhaser: [
    p('Funk Guitar', { rate: 1, depth: 0.6, stages: 4, feedback: 0.4, stereoPhase: 90 }),
    p('Negative Swirl', { rate: 0.4, depth: 0.8, stages: 8, feedback: -0.7, stereoPhase: 180 }),
    p('Fast Warble', { rate: 5, depth: 0.5, stages: 6, feedback: 0.2, stereoPhase: 45 }),
    p('Dub Space', { rate: 0.08, depth: 1, stages: 10, feedback: 0.85, stereoPhase: 270 }),
  ],
  Flanger: [
    p('Through Zero Jet', { rate: 0.15, depth: 100, delay: 0.5, feedback: 90, stereo: 90 }),
    p('Negative Hollow', { rate: 0.3, depth: 60, delay: 4, feedback: -70, stereo: 120 }),
    p('Chorus Flange', { rate: 0.8, depth: 40, delay: 12, feedback: 10, stereo: 180 }),
    p('Fast Robot', { rate: 6, depth: 50, delay: 2, feedback: 60, stereo: 0 }),
  ],
  JunoChorus: [
    p('Slow Ensemble', { mode: 2, rate: 0.2, depth: 70 }),
    p('Fast Vibrato', { mode: 1, rate: 4, depth: 60 }),
    p('Subtle Width', { mode: 1, rate: 0.3, depth: 20 }),
    p('Seasick', { mode: 3, rate: 2.5, depth: 100 }),
  ],
  MultiChorus: [
    p('Twelve String', { rate: 0.9, depth: 0.3, voices: 3, stereoPhase: 90 }),
    p('Ensemble Strings', { rate: 0.4, depth: 0.7, voices: 8, stereoPhase: 180 }),
    p('Detuned Chiptune', { rate: 2, depth: 0.25, voices: 2, stereoPhase: 60 }),
    p('Warble Wash', { rate: 3.5, depth: 1, voices: 6, stereoPhase: 270 }),
  ],
  Pulsator: [
    p('Slow Stereo Swirl', { rate: 0.3, depth: 0.7, waveform: 0, stereoPhase: 180 }),
    p('Sixteenth Gate', { rate: 16, depth: 1, waveform: 1, stereoPhase: 0 }),
    p('Dub Throb', { rate: 1.5, depth: 0.6, waveform: 0, stereoPhase: 90, offset: 0.2 }),
    p('Ping Pong Chop', { rate: 6, depth: 1, waveform: 1, stereoPhase: 180 }),
  ],
  RingMod: [
    p('Sci-Fi Voice', { frequency: 30, waveform: 0, mix: 60 }),
    p('Metallic Clang', { frequency: 1700, waveform: 1, mix: 50 }),
    p('Siren Sweep', { frequency: 600, waveform: 0, lfoRate: 4, lfoDepth: 80, mix: 50 }),
    p('Sub Tremor', { frequency: 20, waveform: 0, mix: 40 }),
  ],

  // ── Pitch / Voice ─────────────────────────────────────────────────────────
  PitchShift: [
    p('Fourth Down', { pitch: -5, windowSize: 0.1, delayTime: 0, feedback: 0 }),
    p('Octave Climb', { pitch: 12, windowSize: 0.03, delayTime: 0, feedback: 0.6 }),
    p('Thick Doubler', { pitch: -0.1, windowSize: 0.06, delayTime: 0.01, feedback: 0 }),
    p('Dub Spiral Down', { pitch: -7, windowSize: 0.2, delayTime: 0, feedback: 0.7 }),
  ],
  FrequencyShifter: [
    p('Slow Phasing', { frequency: 1 }),
    p('Downward Drift', { frequency: -15 }),
    p('Clangorous Metal', { frequency: 450 }),
    p('Alien Radio', { frequency: -200 }),
    p('Sci-Fi Chaos', { frequency: 900 }),
  ],
  AutoTune: [
    p('Light Touch', { strength: 30, speed: 25 }),
    p('Pop Polish', { strength: 90, speed: 80 }),
    p('Slow Glide', { strength: 70, speed: 20 }),
    p('Robotic Snap', { strength: 100, speed: 95 }),
  ],

  // ── Delay ─────────────────────────────────────────────────────────────────
  PingPongDelay: [
    p('Techno Eighth', { time: 0.19, feedback: 0.45 }),
    p('Ambient Tail', { time: 0.8, feedback: 0.8 }),
    p('Slapback Stereo', { time: 0.06, feedback: 0.1 }),
  ],
  SpaceyDelayer: [
    p('Slapback Echo', { firstTap: 80, tapSize: 40, feedback: 15, multiTap: 1, tapeFilter: 0 }),
    p('Ambient Cloud', { firstTap: 400, tapSize: 600, feedback: 80, multiTap: 1, tapeFilter: 1 }),
    p('Techno Pulse', { firstTap: 200, tapSize: 100, feedback: 45, multiTap: 1, tapeFilter: 0 }),
  ],
  AmbientDelay: [
    p('Chiptune Echo', { time: 150, feedback: 40, taps: 2, filterType: 'lowpass', filterFreq: 6000, filterQ: 1, modRate: 0, modDepth: 0, stereoSpread: 60, diffusion: 5 }),
    p('Techno Tunnel', { time: 375, feedback: 65, taps: 3, filterType: 'lowpass', filterFreq: 1200, filterQ: 3, modRate: 5, modDepth: 5, stereoSpread: 70, diffusion: 30 }),
    p('Shoegaze Wall', { time: 900, feedback: 88, taps: 3, filterType: 'lowpass', filterFreq: 3000, filterQ: 0.8, modRate: 50, modDepth: 45, stereoSpread: 100, diffusion: 80 }),
  ],
  ArtisticDelay: [
    p('Dotted Eighth', { timeL: 375, timeR: 375, feedback: 0.45, pan: 0.5, lpf: 8000, hpf: 100 }),
    p('Dub Tape Wobble', { timeL: 600, timeR: 450, feedback: 0.7, pan: 0.3, lpf: 2500, hpf: 150 }),
    p('Telephone Echo', { timeL: 250, timeR: 260, feedback: 0.4, pan: 0.5, lpf: 3000, hpf: 800 }),
    p('Ambient Wide', { timeL: 1200, timeR: 1600, feedback: 0.75, pan: 0.8, lpf: 6000, hpf: 300 }),
  ],
  Della: [
    p('Slapback', { time: 80, feedback: 0.1, volume: 0.8 }),
    p('Dub Echo', { time: 500, feedback: 0.75, volume: 0.6 }),
    p('Runaway Feedback', { time: 800, feedback: 0.92, volume: 0.5 }),
    p('Chiptune Blip', { time: 120, feedback: 0.45, volume: 0.7 }),
  ],
  ReverseDelay: [
    p('Swell', { time: 300, feedback: 0.3 }),
    p('Ghost Vocal', { time: 750, feedback: 0.45 }),
    p('Ambient Rewind', { time: 1500, feedback: 0.7 }),
    p('Glitch Flip', { time: 100, feedback: 0.1 }),
  ],
  SlapbackDelay: [
    p('Fifties Vocal', { time: 100, feedback: 0.1, tone: 3500 }),
    p('Dub Snare Slap', { time: 150, feedback: 0.4, tone: 2000 }),
    p('Doubler', { time: 15, feedback: 0, tone: 9000 }),
    p('Lo-Fi Radio Slap', { time: 90, feedback: 0.3, tone: 1200 }),
    p('Metal Room Slap', { time: 45, feedback: 0.15, tone: 7000 }),
  ],
  VintageDelay: [
    p('Roots Dub', { time: 500, feedback: 0.7, cutoff: 1800, drive: 0.4 }),
    p('Broken Tape', { time: 300, feedback: 0.8, cutoff: 900, drive: 0.9 }),
    p('Bright Bucket Brigade', { time: 250, feedback: 0.45, cutoff: 5000, drive: 0.2 }),
    p('Spaghetti Western', { time: 700, feedback: 0.35, cutoff: 2500, drive: 0.3 }),
  ],
  ZamDelay: [
    p('Techno Dub Chord', { time: 375, feedback: 0.65, lpf: 3000, hpf: 400 }),
    p('Thin Echo', { time: 300, feedback: 0.4, lpf: 6000, hpf: 1200 }),
    p('Long Ambient', { time: 1500, feedback: 0.8, lpf: 5000, hpf: 150 }),
    p('Slapback', { time: 90, feedback: 0.1, lpf: 10000, hpf: 80 }),
  ],
  Masha: [
    p('Gabber Roll', { time: 15, active: 1, volume: 1 }),
    p('Breakbeat Repeat', { time: 180, active: 1, volume: 1 }),
    p('Half Bar Loop', { time: 500, active: 1, volume: 0.9 }),
    p('Glitch Blend', { time: 60, active: 1, volume: 1, passthrough: 0.5 }),
  ],

  // ── Reverb ────────────────────────────────────────────────────────────────
  // No descriptor: EffectFactory builds these; the picker reads them through
  // EffectRegistry.getPresets(). Plate knobs run 0..1 (predelay 1 = 250 ms on
  // MadProfessorPlate, 100 ms on DattorroPlate).
  MadProfessorPlate: [
    p('Studio Plate', { decay: 0.7, size: 0.65, damping: 0.6, density: 0.8, predelay: 0.12, hpfHz: 180, lpfHz: 7000 }),
    p('Vocal Plate', { decay: 0.6, size: 0.55, damping: 0.5, density: 0.85, predelay: 0.32, hpfHz: 250, lpfHz: 9000 }),
    p('Snare Crack', { decay: 0.45, size: 0.4, damping: 0.4, density: 0.9, predelay: 0.04, hpfHz: 350, lpfHz: 11000 }),
    p('Dub Spring Plate', { decay: 0.85, size: 0.75, damping: 0.85, density: 0.6, predelay: 0.4, hpfHz: 120, lpfHz: 3500 }),
    p('Eighties Gloss', { decay: 0.8, size: 0.8, damping: 0.25, density: 0.95, predelay: 0.08, hpfHz: 200, lpfHz: 14000 }),
    p('Dark Ambient Wash', { decay: 0.97, size: 1, damping: 0.9, density: 0.7, predelay: 0.6, hpfHz: 60, lpfHz: 2500 }),
    p('Chiptune Shimmer', { decay: 0.55, size: 0.45, damping: 0.15, density: 0.5, predelay: 0.02, hpfHz: 500, lpfHz: 16000 }),
    p('Metal Drum Room', { decay: 0.35, size: 0.3, damping: 0.55, density: 1, predelay: 0, hpfHz: 400, lpfHz: 8000 }),
  ],
  DattorroPlate: [
    p('Classic Plate', { predelay: 0.1, preFilter: 0.7, inputDiffusion: 0.75, decayDiffusion: 0.5, decay: 0.7, damping: 0.35 }),
    p('Bright Vocal', { predelay: 0.3, preFilter: 0.9, inputDiffusion: 0.7, decayDiffusion: 0.55, decay: 0.6, damping: 0.15 }),
    p('Tight Drums', { predelay: 0, preFilter: 0.8, inputDiffusion: 0.85, decayDiffusion: 0.7, decay: 0.35, damping: 0.45 }),
    p('Dub Tank', { predelay: 0.5, preFilter: 0.4, inputDiffusion: 0.6, decayDiffusion: 0.4, decay: 0.9, damping: 0.75 }),
    p('Endless Ambient', { predelay: 0.7, preFilter: 0.55, inputDiffusion: 0.8, decayDiffusion: 0.7, decay: 0.98, damping: 0.6 }),
    p('Grainy Lo-Fi', { predelay: 0.2, preFilter: 0.2, inputDiffusion: 0.3, decayDiffusion: 0.25, decay: 0.6, damping: 0.9 }),
    p('Metallic Echo', { predelay: 0.9, preFilter: 1, inputDiffusion: 0.1, decayDiffusion: 0.1, decay: 0.75, damping: 0 }),
    p('Techno Snap', { predelay: 0.05, preFilter: 0.85, inputDiffusion: 0.9, decayDiffusion: 0.6, decay: 0.5, damping: 0.3 }),
  ],
  JCReverb: [
    p('Tiny Booth', { roomSize: 0.1 }),
    p('Snare Room', { roomSize: 0.35 }),
    p('Chiptune Hall', { roomSize: 0.6 }),
    p('Ambient Wash', { roomSize: 0.95 }),
  ],
  DragonflyHall: [
    p('Concert Hall', { decay: 75, size: 1.8, earlyLevel: 50, predelay: 20, damping: 40, width: 100 }),
    p('Dark Hall', { decay: 80, size: 1.6, damping: 80, earlyLevel: 40, predelay: 25 }),
    p('Ambient Infinite', { decay: 95, size: 3, damping: 30, earlyLevel: 20, predelay: 40, width: 100 }),
    p('Dub Hall', { decay: 70, size: 1.2, damping: 65, earlyLevel: 45, predelay: 35 }),
  ],
  DragonflyPlate: [
    p('Vocal Plate', { decay: 55, damping: 45, brightness: 75, predelay: 20 }),
    p('Snare Plate', { decay: 40, damping: 35, brightness: 85, predelay: 5 }),
    p('Dub Plate', { decay: 80, damping: 70, brightness: 45, predelay: 30 }),
    p('Shimmering Ambient Plate', { decay: 95, damping: 20, brightness: 90, predelay: 40 }),
  ],
  DragonflyRoom: [
    p('Drum Room', { decay: 30, size: 0.6, earlyLevel: 85, predelay: 3, damping: 50 }),
    p('Vocal Booth', { decay: 15, size: 0.3, earlyLevel: 60, predelay: 2, damping: 70 }),
    p('Garage', { decay: 50, size: 1, earlyLevel: 70, predelay: 6, damping: 30 }),
    p('Dub Studio', { decay: 55, size: 1.2, earlyLevel: 50, predelay: 12, damping: 65 }),
  ],
  EarlyReflections: [
    p('Tiny Booth', { size: 0.1, damping: 0.7 }),
    p('Huge Space', { size: 5, damping: 0.1 }),
    p('Dark Room', { size: 0.8, damping: 0.9 }),
    p('Bright Slap', { size: 1.5, damping: 0 }),
  ],
  Roomy: [
    p('Booth', { time: 0.3, damping: 0.8 }),
    p('Dark Chamber', { time: 3, damping: 0.85 }),
    p('Infinite Wash', { time: 10, damping: 0.3 }),
    p('Bright Hall', { time: 4, damping: 0.1 }),
  ],
  ShimmerReverb: [
    p('Octave Down Haze', { decay: 80, shimmer: 50, pitch: -12, damping: 60, size: 85, predelay: 20, modRate: 15, modDepth: 25 }),
    p('Fifth Choir', { decay: 85, shimmer: 60, pitch: 7, damping: 40, size: 90, predelay: 50 }),
    p('Subtle Sparkle', { decay: 50, shimmer: 20, pitch: 12, damping: 50, size: 50, predelay: 10, modRate: 20, modDepth: 10 }),
  ],

  // ── Lo-Fi / Texture / Granular ────────────────────────────────────────────
  // No descriptor (see MadProfessorPlate). Values 0..100 except VinylNoise
  // speed (5.5 / 7.5 / 13 = 33 / 45 / 78 RPM) and ToneArm rpm (raw RPM).
  VinylNoise: [
    p('Fresh Pressing 33', { speed: 5.5, hiss: 20, dust: 15, age: 10, riaa: 30, stylusResonance: 25, wornStylus: 0, pinch: 10, innerGroove: 0, ghostEcho: 0, dropout: 0, warp: 0, eccentricity: 5 }),
    p('Crate Digger 45', { speed: 7.5, hiss: 45, dust: 60, age: 40, riaa: 50, stylusResonance: 45, wornStylus: 25, pinch: 30, innerGroove: 20, ghostEcho: 15, dropout: 5, warp: 8, eccentricity: 15 }),
    p('Lo-Fi Hip-Hop Crackle', { speed: 5.5, hiss: 35, dust: 75, age: 55, riaa: 60, stylusResonance: 40, wornStylus: 35, pinch: 25, innerGroove: 30, ghostEcho: 10, dropout: 0, warp: 15, eccentricity: 20 }),
    p('Dub Plate Wear', { speed: 5.5, hiss: 55, dust: 50, age: 60, riaa: 70, stylusResonance: 55, wornStylus: 50, pinch: 45, innerGroove: 40, ghostEcho: 45, dropout: 15, warp: 20, eccentricity: 25 }),
    p('Shellac 78', { speed: 13, hiss: 86, dust: 86, age: 86, riaa: 84, stylusResonance: 80, wornStylus: 84, pinch: 72, innerGroove: 76, ghostEcho: 58, dropout: 62, warp: 46, eccentricity: 52 }),
    p('Haunted Ballroom', { speed: 13, hiss: 70, dust: 65, age: 95, riaa: 90, stylusResonance: 70, wornStylus: 70, pinch: 60, innerGroove: 85, ghostEcho: 80, dropout: 40, warp: 60, eccentricity: 45 }),
    p('Warped Thrift Store', { speed: 5.5, hiss: 50, dust: 55, age: 50, riaa: 55, stylusResonance: 50, wornStylus: 40, pinch: 50, innerGroove: 35, ghostEcho: 25, dropout: 20, warp: 90, eccentricity: 85 }),
    p('Broken Turntable', { speed: 7.5, hiss: 90, dust: 100, age: 80, riaa: 75, stylusResonance: 90, wornStylus: 100, pinch: 90, innerGroove: 100, ghostEcho: 60, dropout: 100, warp: 70, eccentricity: 70 }),
  ],
  ToneArm: [
    p('Clean Deck 33', { rpm: 33.333, wow: 5, coil: 40, flutter: 5, riaa: 50, stylus: 15, hiss: 5, pops: 0 }),
    p('Club Deck 45', { rpm: 45, wow: 10, coil: 55, flutter: 10, riaa: 55, stylus: 25, hiss: 10, pops: 5 }),
    p('Dusty Sample Source', { rpm: 33.333, wow: 30, coil: 60, flutter: 25, riaa: 65, stylus: 45, hiss: 35, pops: 40 }),
    p('Gramophone 78', { rpm: 78, wow: 45, coil: 80, flutter: 40, riaa: 90, stylus: 80, hiss: 70, pops: 60 }),
    p('Seasick Wow', { rpm: 33.333, wow: 90, coil: 50, flutter: 60, riaa: 50, stylus: 30, hiss: 20, pops: 10 }),
    p('Dub Sound System', { rpm: 33.333, wow: 15, coil: 75, flutter: 10, riaa: 70, stylus: 35, hiss: 15, pops: 20 }),
    p('Worn Needle', { rpm: 45, wow: 20, coil: 65, flutter: 20, riaa: 60, stylus: 95, hiss: 50, pops: 55 }),
    p('Broadcast Transfer', { rpm: 33.333, wow: 3, coil: 30, flutter: 3, riaa: 40, stylus: 10, hiss: 25, pops: 2 }),
  ],
  Bitta: [
    p('Subtle', { crush: 14 }),
    p('Chiptune', { crush: 6 }),
    p('Two-Bit Noise', { crush: 2 }),
    p('One-Bit Crush', { crush: 1 }),
  ],
  TapeDegradation: [
    p('Cassette Dub', { wow: 40, flutter: 30, hiss: 35, dropouts: 5, saturation: 60, toneShift: 35 }),
    p('Vaporwave Warble', { wow: 90, flutter: 20, hiss: 20, dropouts: 0, saturation: 40, toneShift: 45 }),
    p('Answering Machine', { wow: 30, flutter: 60, hiss: 60, dropouts: 40, saturation: 70, toneShift: 20 }),
    p('Studio Tape', { wow: 5, flutter: 5, hiss: 3, dropouts: 0, saturation: 35, toneShift: 50 }),
  ],
  Vinyl: [
    p('Lo-Fi Hip Hop', { crackle: 0.4, noise: 0.25, rumble: 0.15, wear: 0.35, speed: 0.5 }),
    p('Dusty Shellac', { crackle: 0.8, noise: 0.5, rumble: 0.3, wear: 0.7, speed: 0.6 }),
    p('Subtle Warmth', { crackle: 0.05, noise: 0.1, rumble: 0.02, wear: 0.2, speed: 0.5 }),
    p('Warped Record', { crackle: 0.3, noise: 0.2, rumble: 0.4, wear: 0.6, speed: 0.1 }),
  ],
  GranularFreeze: [
    p('Frozen Drone', { freeze: 1, grainSize: 400, density: 40, scatter: 10, pitch: 0, spray: 10, shimmer: 0, stereoWidth: 100, feedback: 50, captureLen: 2000, attack: 80, release: 400 }),
    p('Octave Down Cloud', { freeze: 1, grainSize: 200, density: 25, pitch: -12, stereoWidth: 80, feedback: 30 }),
    p('Stutter Grains', { freeze: 1, grainSize: 10, density: 50, scatter: 100, spray: 100, stereoWidth: 100, captureLen: 100, attack: 1, release: 5 }),
    p('Live Texture', { freeze: 0, grainSize: 60, density: 15, scatter: 50, spray: 40, stereoWidth: 70 }),
  ],

  // ── Stereo / Spatial ──────────────────────────────────────────────────────
  StereoWidener: [
    p('Gentle Spread', { width: 0.2 }),
    p('Mono Safe', { width: 0.1 }),
    p('Mastering Width', { width: 0.45 }),
    p('Maximum Width', { width: 1 }),
  ],
  BinauralPanner: [
    p('Right', { azimuth: 90, elevation: 0, distance: 1 }),
    p('Overhead', { azimuth: 0, elevation: 80, distance: 1 }),
    p('Far Away', { azimuth: 30, elevation: 10, distance: 8 }),
    p('Below Left', { azimuth: -120, elevation: -45, distance: 1.5 }),
  ],
  HaasEnhancer: [
    p('Tight Width', { delay: 1, side: 0 }),
    p('Extreme', { delay: 40 }),
    p('Left Lean', { delay: 12, side: -0.6 }),
    p('Right Lean', { delay: 12, side: 0.6 }),
  ],
  MultiSpread: [
    p('Mono Safe', { bands: 4, spread: 0.2 }),
    p('Wide Pads', { bands: 8, spread: 0.85 }),
    p('Low Band Split', { bands: 3, spread: 0.5 }),
    p('Chiptune Stereo', { bands: 2, spread: 0.9 }),
  ],
  MultibandEnhancer: [
    p('Mono Bass Wide Top', { lowWidth: 0, midWidth: 1, highWidth: 1.5, topWidth: 2 }),
    p('Gentle Air', { lowWidth: 1, midWidth: 1, highWidth: 1.1, topWidth: 1.4, harmonics: 0.15 }),
    p('Narrow Mono Check', { lowWidth: 0.3, midWidth: 0.3, highWidth: 0.3, topWidth: 0.3 }),
    p('Exciting Wide', { lowWidth: 0.7, midWidth: 1.3, highWidth: 2, topWidth: 2.5, harmonics: 0.9 }),
  ],
  Vihda: [
    p('Mono', { width: 0 }),
    p('Wide', { width: 1.5 }),
    p('Extreme', { width: 3 }),
    p('Inverted Side', { width: 1, invert: 1 }),
  ],

  // ── Voice / Dynamics leftovers ────────────────────────────────────────────
  Vocoder: [
    p('Chiptune Talker', { bands: 8, filtersPerBand: 2, carrierType: 0, carrierFreq: 220, formantShift: 1, reactionTime: 10 }),
    p('Deep Android', { bands: 24, filtersPerBand: 4, carrierType: 0, carrierFreq: 55, formantShift: 0.6, reactionTime: 20 }),
    p('Chipmunk Choir', { bands: 24, filtersPerBand: 4, carrierType: 0, carrierFreq: 330, formantShift: 1.2, reactionTime: 30 }),
  ],
  TransientDesigner: [
    p('Drum Punch', { attack: 60, sustain: -20 }),
    p('Room Killer', { attack: 20, sustain: -80 }),
    p('Soft Attack Pad', { attack: -70, sustain: 40 }),
  ],

  // ── Buzzmachines (numeric parameter keys, ranges from ParameterDef) ───────
  ArguruDistortion: [
    p('Soft Clip', { '0': 400, '1': 8000, '2': 8000, '3': 900 }),
    p('Asymmetric Fuzz', { '0': 1200, '1': 300, '2': 3000, '3': 500 }),
    p('Chiptune Square', { '0': 2048, '1': 40, '2': 40, '3': 1400, '5': 1 }),
  ],
  ElakSVF: [
    p('Dark Lowpass', { '0': 150, '1': 512 }),
    p('Resonant Peak', { '0': 450, '1': 40000 }),
    p('Screaming Acid', { '0': 300, '1': 62000 }),
  ],
  ElakDist2: [
    p('Light Grit', { '0': 20, '1': 2000, '2': 1 }),
    p('Scattered Noise', { '0': 128, '1': 30000, '2': 2 }),
    p('Total Wreck', { '0': 254, '1': 65534, '2': 3 }),
  ],
  JeskolaDistortion: [
    p('Asymmetric Tube', { '0': 4000, '1': 12000, '2': 1500, '3': 6000, '4': 110 }),
    p('Hard Clip Metal', { '0': 200, '1': 1200, '2': 200, '3': 1200, '4': 127 }),
    p('Parallel Crunch', { '0': 800, '1': 3000, '2': 800, '3': 3000, '4': 60 }),
  ],
  GeonikOverdrive: [
    p('Warm Asymmetric', { '0': 62, '1': 100, '2': 80, '3': 60 }),
    p('Dark Doom', { '0': 94, '1': 30, '2': 50, '3': 40 }),
    p('Bright Lead', { '0': 80, '1': 44, '2': 128, '3': 120 }),
  ],
  GraueSoftSat: [
    p('Mastering Glow', { '0': 24000, '1': 200 }),
    p('Hard Knee Crunch', { '0': 3000, '1': 2048 }),
    p('Lo-Fi Squash', { '0': 800, '1': 1500 }),
  ],
  WhiteNoiseStereoDist: [
    p('Dark Fuzz', { '0': 70, '5': 400, '7': 20, '8': 70 }),
    p('Thin Radio', { '0': 50, '5': 600, '6': 300, '7': 0, '8': 80 }),
    p('Parallel Drive', { '0': 60, '7': 60, '8': 40 }),
  ],
  CyanPhaseNotch: [
    p('Hum Notch', { '1': 50, '3': 10, '5': 1, '6': 100, '8': 10 }),
    p('Slow Phase Sweep', { '0': 0, '10': 1, '11': 200, '12': 6000, '13': 400, '16': 300, '17': 300 }),
    p('Fast Jet Sweep', { '0': 0, '10': 1, '11': 500, '12': 12000, '13': 30000, '16': 800, '17': 800 }),
  ],
  FSMPhilta: [
    p('Dub Sweep', { '0': 60, '1': 180, '3': 8, '4': 120, '6': 30 }),
    p('Acid Squelch', { '0': 80, '1': 220, '3': 0, '4': 0, '6': 2 }),
    p('Techno Wobble', { '0': 100, '1': 160, '3': 90, '4': 200, '6': 5 }),
  ],
  JeskolaDelay: [
    p('Slapback', { '1': 1, '3': 20, '4': 40 }),
    p('Dub Echo', { '1': 3, '3': 110, '4': 70 }),
    p('Runaway Feedback', { '1': 6, '3': 126, '4': 60 }),
  ],
  JeskolaCrossDelay: [
    p('Wide Doubler', { '1': 1, '2': 2, '4': 10, '5': 50 }),
    p('Dub Ping Pong', { '1': 3, '2': 6, '4': 110, '5': 70 }),
    p('Ambient Smear', { '1': 5, '2': 7, '4': 120, '5': 60 }),
  ],
  JeskolaFreeverb: [
    p('Tight Room', { '0': 15, '1': 70, '5': 50 }),
    p('Ambient Hall', { '0': 110, '1': 30, '2': 20, '5': 90 }),
    p('Dark Dub Space', { '0': 90, '1': 110, '3': 30, '4': 70, '5': 80 }),
  ],
  FSMPanzerDelay: [
    p('Dub Filter Echo', { '4': 0, '5': 70, '6': 160, '7': 3, '8': 3, '12': 200 }),
    p('Ping Pong Bounce', { '7': 2, '8': 3, '12': 160, '13': 1 }),
    p('Thin Telephone Echo', { '4': 2, '5': 140, '6': 100, '12': 120 }),
  ],
  FSMChorus: [
    p('Slow Ensemble', { '1': 30, '2': 50, '3': 40 }),
    p('Flanger Jet', { '1': 3, '2': 20, '3': 60, '5': 120 }),
    p('Seasick Warble', { '1': 40, '2': 100, '3': 220, '5': 30 }),
  ],
  FSMChorus2: [
    p('Subtle Width', { '1': 40, '2': 30, '3': 1, '4': 200 }),
    p('Fat Strings', { '1': 150, '2': 50, '3': 6, '4': 240 }),
    p('Chiptune Detune', { '0': 20, '1': 60, '2': 140, '3': 2 }),
  ],
  WhiteNoiseWhiteChorus: [
    p('Three Voice Ensemble', { '0': 3, '3': 20, '4': 8, '9': 80 }),
    p('Flanger Sweep', { '0': 1, '2': 0, '3': 10, '4': 4, '8': 190 }),
    p('Wide Shimmer', { '0': 2, '3': 60, '4': 40, '6': 12, '7': 6, '9': 90 }),
  ],
  BigyoFrequencyShifter: [
    p('Slight Phasing', { '0': 300, '1': 1, '2': 2 }),
    p('Stereo Detune', { '0': 1500, '1': 1, '2': 2 }),
    p('Metallic Shift Down', { '0': 20000, '1': 2, '2': 2 }),
  ],
  GeonikCompressor: [
    p('Drum Bus', { '0': 70, '1': 60, '2': 30, '3': 300, '4': 20 }),
    p('Vocal Leveler', { '0': 80, '1': 30, '2': 50, '3': 1500, '4': 12 }),
    p('Dub Pump', { '0': 50, '1': 120, '2': 200, '3': 4000, '4': 30 }),
  ],
  LdSLimit: [
    p('Transparent Safety', { '1': 128, '2': 120, '3': 125, '4': 40 }),
    p('Club Loud', { '1': 128, '2': 70, '3': 128, '4': 12 }),
    p('Lo-Fi Squash', { '1': 128, '2': 30, '3': 128, '4': 4 }),
  ],
  OomekExciter: [
    p('Vocal Air', { '0': 40, '1': 160, '2': 200, '3': 50 }),
    p('Bass Definition', { '0': 90, '1': 30, '2': 60, '3': 80 }),
    p('Lo-Fi Sizzle', { '0': 200, '1': 100, '2': 90, '3': 180 }),
  ],
  DedaCodeStereoGain: [
    p('Left Only', { '0': 100, '1': 0, '2': 100 }),
    p('Right Only', { '0': 100, '1': 100, '2': 0 }),
    p('Plus Six Decibels', { '0': 200, '1': 100, '2': 100 }),
  ],
};

// The shared EQ curves (constants/eqPresets) are the factory presets of every EQ
// with a band layout, listed first; a hand preset of the same name gives way.
for (const type of Object.keys(EQ_PRESET_LAYOUTS)) {
  const curves = EQ_PRESETS.map((pr) =>
    p(pr.label, Object.fromEntries(eqPresetBands(type, pr.id).map((b) => [b.param, b.value]))));
  const names = new Set(curves.map((c) => c.name));
  EXTRA_EFFECT_PRESETS[type] = [...curves, ...(EXTRA_EFFECT_PRESETS[type] ?? []).filter((h) => !names.has(h.name))];
}
