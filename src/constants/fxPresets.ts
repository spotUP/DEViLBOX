/**
 * fxPresets.ts — Unified effect preset library.
 *
 * Single source of truth for ALL effect presets in DEViLBOX.
 * Any preset can be used on any bus (master, channel insert, send return, instrument).
 * The UI filters by tags to suggest relevant presets for the context.
 *
 * Previously split across: masterFxPresets.ts, channelFxPresets.ts,
 * instrumentFxPresets.ts, sendBusPresets.ts — now merged here.
 */

import type { EffectConfig } from '@typedefs/instrument';
import { eqPresetBands } from './eqPresets';
import { presetChainFingerprint, type ChainEffect } from './presetChainFingerprint';

// ── Types ────────────────────────────────────────────────────────────────────

export type FxTag =
  | 'Clean' | 'Warm' | 'Loud' | 'Wide' | 'Vinyl' | 'Genre' | 'DJ' | 'Neural'
  | 'Bass' | 'Drums' | 'Leads' | 'Pads' | 'Vocals'
  | 'Lo-Fi' | 'Creative' | 'Space' | 'Dub' | 'Grit' | 'Modulation' | 'Ambient' | 'Texture'
  | 'Amp' | 'Guitar'
  | 'Reverb' | 'Delay' | 'Compression'
  // Dub sub-categories — used alongside 'Dub' so users can drill into a
  // specific dub flavour from the tag filter pills in the master FX dropdown.
  | 'Dub Echo' | 'Dub Reverb' | 'Dub Filter' | 'Dub Siren' | 'Dub Mod'
  | 'Amiga' | 'C64'
  // Precision mastering chains keyed on the song's drums (2026-09-29).
  | 'Modern';

export interface FxPreset {
  name: string;
  description: string;
  tags: FxTag[];
  effects: Omit<EffectConfig, 'id'>[];
  /** Per-preset output gain compensation in dB (measured with rich full-spectrum test tone).
   *  Applied as a final gain stage after all effects + individual effect compensation.
   *  Positive = boost (preset is quiet), negative = cut (preset is hot). */
  gainCompensationDb?: number;
  /** The Amiga curve (an EQ_PRESETS id) at the head of the chain, where the name and tag rules would pick one the description contradicts. */
  amigaCurve?: string;
}

// ── Presets ──────────────────────────────────────────────────────────────────

/** One GEQ31 set to an Amiga curve of EQ_PRESETS (the curve lives there, once). */
function amigaGeq31(eqPresetId: string): Omit<EffectConfig, 'id'> {
  const parameters = Object.fromEntries(eqPresetBands('GEQ31', eqPresetId).map((b) => [b.param, b.value]));
  return { category: 'wasm', type: 'GEQ31', enabled: true, wet: 100, parameters };
}

/** A master preset that is one GEQ31 set to an Amiga curve: the curve is the preset. */
function amigaEq(name: string, eqPresetId: string, description: string, tags: FxTag[], gainCompensationDb: number): FxPreset {
  return { name, description, tags, gainCompensationDb, effects: [amigaGeq31(eqPresetId)] };
}

/**
 * The Amiga curve a preset gets in front when the loaded song is 8-bit (owner
 * 2026-12-10: "it should apply to all 8-bit formats only"). Added at runtime by
 * withAmigaHead, never baked into the preset. First match wins: chip names,
 * then genre names, then the tags.
 */
const AMIGA_CURVE_RULES: [RegExp, string][] = [
  [/chip|arcade/i, 'amiga-chiptune'],
  [/\bhouse|garage/i, 'amiga-house'],
  [/techno|rave|hardstyle|club|big room|pump|dance floor|industrial|synthwave/i, 'amiga-techno'],
  [/drum|snare|break|jungle|hip hop/i, 'amiga-breakbeat'],
];
const AMIGA_CURVE_BY_TAG: [FxTag[], string][] = [
  [['C64'], 'amiga-chiptune'],
  [['Drums'], 'amiga-breakbeat'],
  [['Bass', 'Loud'], 'amiga-bass-boost'],
  [['Warm', 'Vinyl', 'Lo-Fi', 'Dub'], 'amiga-warm-tape'],
  [['Vocals', 'Leads', 'Amp', 'Guitar', 'Grit'], 'amiga-clarity'],
];

/** Clean, mastering, space, ambient, modulation, and chains no preset matches: the natural Paula repair. */
const DEFAULT_AMIGA_CURVE = 'amiga-restoration';

function amigaCurveFor(p: FxPreset): string {
  return p.amigaCurve
    ?? AMIGA_CURVE_RULES.find(([re]) => re.test(p.name))?.[1]
    ?? AMIGA_CURVE_BY_TAG.find(([tags]) => tags.some((t) => p.tags.includes(t)))?.[1]
    ?? DEFAULT_AMIGA_CURVE;
}

/** Id of the runtime Amiga head; it lives only in the built chain, never in the store. */
export const AMIGA_HEAD_ID = 'amiga-8bit-head';

type HeadChainEffect = ChainEffect & Pick<EffectConfig, 'selectedChannels' | 'channelRole'>;

let curveByChain: Map<string, string> | null = null;
let curveByTypes: Map<string, string> | null = null;
const typesKey = (effects: readonly ChainEffect[]): string => effects.map((e) => e.type).join('>');

/**
 * The Amiga curve for a master chain: the curve of the preset it is (exact
 * chain first, then the same effects with tweaked knobs, so a knob turn keeps
 * the curve), the default for a chain no preset matches, none for an empty
 * chain or one that already opens with a GEQ31 (an Amiga EQ preset, Auto FX
 * on Paula music).
 */
export function amigaCurveForChain(effects: readonly HeadChainEffect[]): string | null {
  const global = effects.filter((e) => !e.selectedChannels?.length && e.channelRole === undefined);
  if (global.length === 0 || global[0].type === 'GEQ31') return null;
  if (!curveByChain || !curveByTypes) {
    curveByChain = new Map();
    curveByTypes = new Map();
    for (const p of FX_PRESETS) {
      if (p.effects.length === 0 || p.effects[0].type === 'GEQ31') continue;
      const curve = amigaCurveFor(p);
      curveByChain.set(presetChainFingerprint(p.effects), curve);
      if (!curveByTypes.has(typesKey(p.effects))) curveByTypes.set(typesKey(p.effects), curve);
    }
  }
  return curveByChain.get(presetChainFingerprint(global)) ?? curveByTypes.get(typesKey(global)) ?? DEFAULT_AMIGA_CURVE;
}

/** `effects` with the Amiga curve in front when `eightBit`; a new array, the input untouched. */
export function withAmigaHead(effects: EffectConfig[], eightBit: boolean): EffectConfig[] {
  const curve = eightBit ? amigaCurveForChain(effects) : null;
  return curve ? [{ ...amigaGeq31(curve), id: AMIGA_HEAD_ID } as EffectConfig, ...effects] : effects;
}

/** Narrow notches on the mains frequency and its next four harmonics, after a high-pass that also takes out DC. */
function mainsHumPreset(mainsHz: 50 | 60): FxPreset {
  const filter = (type: string, frequency: number, rolloff: number, Q: number): Omit<EffectConfig, 'id'> =>
    ({ category: 'tonejs', type: 'Filter', enabled: true, wet: 100, parameters: { type, frequency, rolloff, Q, gain: 0 } });
  return {
    name: `Remove Mains Hum ${mainsHz} Hz`,
    description: `Narrow cuts at ${mainsHz} Hz and its harmonics + high-pass — for a voice recording that hums`,
    tags: ['Vocals', 'Clean'],
    effects: [filter('highpass', 70, -24, 0.1), ...[1, 2, 3, 4, 5].map((h) => filter('notch', mainsHz * h, -12, 20))],
  };
}

/** Repair chains for voice recordings; the drum pads offer the same ones (sampleFxPresets.ts). */
export const MICROPHONE_FX_PRESETS: FxPreset[] = [
  { name: 'Clean Microphone', description: 'High-pass + gentle gate — takes rumble and the noise between the words out of a voice recording', tags: ['Vocals', 'Clean'],
    effects: [
      { category: 'tonejs', type: 'Filter', enabled: true, wet: 100, parameters: { type: 'highpass', frequency: 70, rolloff: -24, Q: 0.1, gain: 0 } },
      // Range 10 % = the pauses go down 20 dB, not to silence; at -45 the gate cut a soft word start.
      { category: 'wasm', type: 'NoiseGate', enabled: true, wet: 100, parameters: { threshold: -50, attack: 0.5, hold: 80, release: 150, range: 10, hpf: 0 } },
    ] },
  mainsHumPreset(50),
  mainsHumPreset(60),
];

export const FX_PRESETS: FxPreset[] = [
  // ═══ CLEAN ═══
  { name: 'Clean Master', amigaCurve: 'amiga-warm-tape', description: 'Gentle glue compression + tonal balance — transparent finishing', tags: ['Clean'], gainCompensationDb: 1.6,
    effects: [
      { category: 'tonejs', type: 'EQ3', enabled: true, wet: 100, parameters: { low: 1, mid: 0, high: 0.5 } },
      { category: 'tonejs', type: 'Compressor', enabled: true, wet: 100, parameters: { threshold: -18, ratio: 2.5, attack: 0.01, release: 0.2 } },
    ] },
  { name: 'Transparent', description: 'Barely-there bus compression — preserves full dynamics', tags: ['Clean'], gainCompensationDb: 1.8,
    effects: [
      { category: 'tonejs', type: 'Compressor', enabled: true, wet: 100, parameters: { threshold: -20, ratio: 2, attack: 0.03, release: 0.3 } },
    ] },
  { name: 'Balanced', amigaCurve: 'amiga-house', description: 'EQ sculpting + light compression + widening', tags: ['Clean', 'Wide'], gainCompensationDb: 2.5,
    effects: [
      { category: 'tonejs', type: 'EQ3', enabled: true, wet: 100, parameters: { low: 1.5, mid: -0.5, high: 1 } },
      { category: 'tonejs', type: 'Compressor', enabled: true, wet: 100, parameters: { threshold: -16, ratio: 2, attack: 0.015, release: 0.25 } },
      { category: 'tonejs', type: 'StereoWidener', enabled: true, wet: 100, parameters: { width: 0.55 } },
    ] },

  // ═══ WARM ═══
  { name: 'Analog Warmth', description: 'Tape saturation + compression — warm analog mix bus', tags: ['Warm'], gainCompensationDb: 1.2,
    effects: [
      { category: 'tonejs', type: 'TapeSaturation', enabled: true, wet: 30, parameters: { drive: 35, tone: 10000 } },
      { category: 'tonejs', type: 'Compressor', enabled: true, wet: 100, parameters: { threshold: -16, ratio: 3, attack: 0.01, release: 0.2 } },
      { category: 'tonejs', type: 'EQ3', enabled: true, wet: 100, parameters: { low: 1.5, mid: 0, high: -0.5 } },
    ] },
  { name: 'Tape Machine', description: 'Tape simulator for subtle wow, saturation, head-bump warmth', tags: ['Warm', 'Lo-Fi'], gainCompensationDb: 2.4,
    effects: [
      { category: 'wasm', type: 'TapeSimulator', enabled: true, wet: 40, parameters: { drive: 25, character: 35, bias: 45, shame: 15, hiss: 5, speed: 1 } },
      { category: 'tonejs', type: 'Compressor', enabled: true, wet: 100, parameters: { threshold: -18, ratio: 2.5, attack: 0.015, release: 0.25 } },
    ] },
  { name: 'Tube Console', description: 'Chebyshev harmonics + EQ — tube mixing desk vibe', tags: ['Warm'], gainCompensationDb: 1.5,
    effects: [
      { category: 'tonejs', type: 'Chebyshev', enabled: true, wet: 12, parameters: { order: 2 } },
      { category: 'tonejs', type: 'EQ3', enabled: true, wet: 100, parameters: { low: 2, mid: 0.5, high: -1 } },
      { category: 'tonejs', type: 'Compressor', enabled: true, wet: 100, parameters: { threshold: -15, ratio: 3, attack: 0.008, release: 0.18 } },
    ] },
  { name: 'Warm Bass', description: 'Tape saturation + gentle compression for bass', tags: ['Warm', 'Bass'], gainCompensationDb: 1.1, effects: [
      { category: 'tonejs', type: 'TapeSaturation', enabled: true, wet: 60, parameters: { drive: 40, tone: 8000 } },
      { category: 'tonejs', type: 'Compressor', enabled: true, wet: 100, parameters: { threshold: -20, ratio: 4, attack: 0.01, release: 0.15 } },
    ] },
  { name: 'Warm Overdrive', description: 'Tape saturation + filter — warm crunch without harshness', tags: ['Warm', 'Grit'], gainCompensationDb: -0.6,
    effects: [
      { category: 'tonejs', type: 'TapeSaturation', enabled: true, wet: 60, parameters: { drive: 55, tone: 9000 } },
      { category: 'tonejs', type: 'Filter', enabled: true, wet: 100, parameters: { frequency: 10000, type: 'lowpass', Q: 0.7 } },
    ] },
  { name: 'Tube Screamer Glow', description: 'TS-9 style — warm mid-push without harshness', tags: ['Warm', 'Neural'],
    effects: [
      { category: 'wasm', type: 'TS9Overdrive', enabled: true, wet: 40, parameters: { drive: 50, tone: 800, level: -16 } },
      { category: 'tonejs', type: 'EQ3', enabled: true, wet: 100, parameters: { low: 1, mid: 2, high: -1 } },
    ] },
  { name: 'Rotary Warmth', description: 'Leslie + tape saturation — organic analog warmth', tags: ['Warm', 'Modulation'],
    effects: [
      { category: 'wasm', type: 'Leslie', enabled: true, wet: 30, parameters: { speed: 0, hornRate: 6.8, drumRate: 5.9, hornDepth: 0.5, drumDepth: 0.3, doppler: 0.4, width: 0.7, acceleration: 0.5 } },
      { category: 'tonejs', type: 'TapeSaturation', enabled: true, wet: 25, parameters: { drive: 30, tone: 10000 } },
    ] },

  // ═══ LOUD ═══
  { name: 'Club Ready', amigaCurve: 'amiga-sub-air', description: 'Punchy compression with sub boost — dancefloor-ready', tags: ['Loud', 'DJ'], gainCompensationDb: -1.7,
    effects: [
      { category: 'tonejs', type: 'EQ3', enabled: true, wet: 100, parameters: { low: 8.5, mid: -0.5, high: 1.5, lowFrequency: 90, highFrequency: 5000 } },
      { category: 'tonejs', type: 'Compressor', enabled: true, wet: 100, parameters: { threshold: -22, ratio: 4, attack: 0.02, release: 0.12, knee: 6 } },
      { category: 'tonejs', type: 'TapeSaturation', enabled: true, wet: 18, parameters: { drive: 40, tone: 11000 } },
    ] },
  { name: 'Brick Wall', description: 'Hard limiting for maximum loudness', tags: ['Loud'], gainCompensationDb: 1.5,
    effects: [
      { category: 'tonejs', type: 'EQ3', enabled: true, wet: 100, parameters: { low: 2, mid: 0, high: 1 } },
      { category: 'tonejs', type: 'Compressor', enabled: true, wet: 100, parameters: { threshold: -24, ratio: 20, attack: 0.001, release: 0.05, knee: 0 } },
      { category: 'wasm', type: 'Limiter', enabled: true, wet: 100, parameters: { threshold: -3, ceiling: -0.3, attack: 1, release: 50, lookahead: 5, knee: 0 } },
    ] },
  { name: 'Pumping', description: 'Aggressive sidechain-style compression — obvious pump for EDM', tags: ['Loud', 'Genre'],
    effects: [
      { category: 'tonejs', type: 'EQ3', enabled: true, wet: 100, parameters: { low: 2.0, mid: -1.0, high: 0.5 } },
      { category: 'tonejs', type: 'Compressor', enabled: true, wet: 100, parameters: { threshold: -26, ratio: 10, attack: 0.005, release: 0.15, knee: 6 } },
      { category: 'tonejs', type: 'Distortion', enabled: true, wet: 10, parameters: { drive: 0.1 } },
    ] },
  { name: 'Big Muff Wall', description: 'Big Muff Pi fuzz — thick wall of sustain', tags: ['Loud', 'Grit'], gainCompensationDb: -6.2,
    effects: [
      { category: 'wasm', type: 'BigMuff', enabled: true, wet: 50, parameters: { input: 6, drive: 60, tone: 45, output: 100 } },
      { category: 'tonejs', type: 'Compressor', enabled: true, wet: 100, parameters: { threshold: -12, ratio: 6, attack: 0.005, release: 0.15 } },
    ] },
  { name: 'Swedish Chainsaw', description: 'HM-2 into a JCM800 with everything on max - the Gothenburg tone', tags: ['Loud', 'Grit', 'Guitar'], gainCompensationDb: -3.4,
    effects: [
      { category: 'wasm', type: 'SwedishChainsaw', enabled: true, wet: 100, parameters: { tight: 0, pedalGain: 100, ampGain: 100, bass: 100, middle: 100, treble: 100, volume: 50 } },
      { category: 'tonejs', type: 'Compressor', enabled: true, wet: 100, parameters: { threshold: -14, ratio: 4, attack: 0.003, release: 0.1 } },
    ] },
  // Chip song -> metal. The Chainsaw (everything max) runs on every channel
  // EXCEPT the drums (channelRole 'nonDrums', found by the classifier for
  // each song), so the kit stays clean and punchy as in a metal mix. It runs
  // TIGHT (700 Hz high-pass before the pedal) and in PARALLEL (wet 65 %): the
  // distorted wall carries the mids and top while the clean path keeps the
  // bass line's fundamental. Before it, the chip top above 12 kHz is rolled
  // off so square waves do not fizz; after it, a scooped metal EQ, drum-keyed
  // ducking so the kick punches through the wall, glue, punch, a small dry
  // room, a ceiling. Engines without per-channel outputs run it on the whole
  // mix.
  { name: 'Chip Metal', description: 'Makes chip songs metal: HM-2 everything-max wall on every channel but the drums, tight lows, scooped mids, kick punching through', tags: ['Loud', 'Grit', 'Guitar', 'Genre'], gainCompensationDb: -2.3,
    effects: [
      { category: 'wasm', type: 'EQ8Band', enabled: true, wet: 100, parameters: { hpFreq: 35, lpFreq: 12000, lowShelfFreq: 90, lowShelfGain: 0, peak1Freq: 250, peak1Gain: 0, peak1Q: 1, peak2Freq: 900, peak2Gain: 0, peak2Q: 1, peak3Freq: 3000, peak3Gain: 0, peak3Q: 1, peak4Freq: 8000, peak4Gain: -2, peak4Q: 1, highShelfFreq: 10000, highShelfGain: -3, mix: 1 } },
      { category: 'wasm', type: 'SwedishChainsaw', enabled: true, wet: 65, channelRole: 'nonDrums', parameters: { tight: 100, pedalGain: 100, ampGain: 100, bass: 100, middle: 100, treble: 100, volume: 50 } },
      { category: 'wasm', type: 'EQ8Band', enabled: true, wet: 100, parameters: { hpFreq: 30, lpFreq: 16000, lowShelfFreq: 90, lowShelfGain: 3, peak1Freq: 400, peak1Gain: -3, peak1Q: 1, peak2Freq: 900, peak2Gain: 0, peak2Q: 1, peak3Freq: 2500, peak3Gain: 1.5, peak3Q: 1.2, peak4Freq: 8000, peak4Gain: 0, peak4Q: 1, highShelfFreq: 9000, highShelfGain: -2, mix: 1 } },
      { category: 'tonejs', type: 'SidechainCompressor', enabled: true, wet: 100, parameters: { threshold: -12, ratio: 3, attack: 0.003, release: 0.12, knee: 6, sidechainGain: 100, scFreq: 150, scQ: 0.7, scFilterType: 'lowpass', sidechainSource: -2 } },
      { category: 'wasm', type: 'MultibandComp', enabled: true, wet: 100, parameters: { lowCrossover: 150, highCrossover: 4000, lowThreshold: -20, midThreshold: -22, highThreshold: -22, lowRatio: 3, midRatio: 2.5, highRatio: 2, lowGain: 1, midGain: 1, highGain: 1 } },
      { category: 'wasm', type: 'TransientDesigner', enabled: true, wet: 100, parameters: { attack: 0.3, sustain: -0.1, output: 1 } },
      { category: 'wasm', type: 'DragonflyRoom', enabled: true, wet: 10, parameters: { decay: 25, damping: 60, predelay: 5, width: 80, earlyLevel: 80, size: 0.5 } },
      { category: 'wasm', type: 'Maximizer', enabled: true, wet: 100, parameters: { ceiling: -1, release: 60, mix: 1 } },
    ] },

  // ═══ MODERN ═══
  // Precision mastering chains, in mastering order: correct (EQ) -> tame
  // resonance -> control boom dynamically -> duck on the drums (sidechain
  // keyed 'Drums (auto)', -2: the channel the classifier calls the kick/kit)
  // -> glue (multiband) -> punch -> air -> lows folded to mono -> ceiling.
  // No widening anywhere ([[feedback-amiga-stereo-gigs]]); the only width move
  // NARROWS. Levels provisional until the owner's listening pass.
  { name: 'Modern Precision', description: 'Surgical EQ, resonance control, drum-keyed ducking, multiband glue, mono lows, true-peak ceiling — clean modern master', tags: ['Modern', 'Clean'], gainCompensationDb: -4.8,
    effects: [
      { category: 'wasm', type: 'EQ8Band', enabled: true, wet: 100, parameters: { hpFreq: 30, lpFreq: 19000, lowShelfFreq: 90, lowShelfGain: 1, peak1Freq: 260, peak1Gain: -1.5, peak1Q: 1.1, peak2Freq: 900, peak2Gain: 0, peak2Q: 1, peak3Freq: 3400, peak3Gain: -1, peak3Q: 1.8, peak4Freq: 8000, peak4Gain: 0, peak4Q: 1, highShelfFreq: 11000, highShelfGain: 1.5, mix: 1 } },
      { category: 'wasm', type: 'ResonanceTamer', enabled: true, wet: 100, parameters: { amount: 0.35, character: 'transparent', mix: 1 } },
      { category: 'wasm', type: 'DynamicEQ', enabled: true, wet: 100, parameters: { detectFreq: 190, detectQ: 1.2, processFreq: 190, processQ: 1.2, threshold: -26, maxGain: -4, attack: 10, release: 120, mix: 1 } },
      { category: 'tonejs', type: 'SidechainCompressor', enabled: true, wet: 100, parameters: { threshold: -26, ratio: 3, attack: 0.004, release: 0.14, knee: 6, sidechainGain: 100, scFreq: 150, scQ: 0.7, scFilterType: 'lowpass', sidechainSource: -2 } },
      { category: 'wasm', type: 'MultibandComp', enabled: true, wet: 100, parameters: { lowCrossover: 150, highCrossover: 4500, lowThreshold: -22, midThreshold: -20, highThreshold: -24, lowRatio: 2.5, midRatio: 2, highRatio: 2, lowGain: 1, midGain: 1, highGain: 1 } },
      { category: 'wasm', type: 'TransientDesigner', enabled: true, wet: 100, parameters: { attack: 0.15, sustain: -0.05, output: 1 } },
      { category: 'wasm', type: 'Exciter', enabled: true, wet: 100, parameters: { frequency: 6000, amount: 0.25, blend: 0.4, ceil: 16000, mix: 1 } },
      { category: 'wasm', type: 'MultibandEnhancer', enabled: true, wet: 100, parameters: { lowCross: 150, midCross: 2000, highCross: 8000, lowWidth: 0, midWidth: 1, highWidth: 1, topWidth: 1, harmonics: 0.08, mix: 1 } },
      { category: 'wasm', type: 'Maximizer', enabled: true, wet: 100, parameters: { ceiling: -1, release: 60, mix: 1 } },
    ] },
  { name: 'Modern Club Pump', amigaCurve: 'amiga-sub-air', description: 'Kick-keyed pump, weighty sub, dense multiband, soft clip into the ceiling — loud modern club master', tags: ['Modern', 'Loud', 'DJ'], gainCompensationDb: -6.3,
    effects: [
      { category: 'wasm', type: 'EQ8Band', enabled: true, wet: 100, parameters: { hpFreq: 28, lpFreq: 19000, lowShelfFreq: 70, lowShelfGain: 5, peak1Freq: 300, peak1Gain: -2, peak1Q: 1, peak2Freq: 900, peak2Gain: 0, peak2Q: 1, peak3Freq: 3000, peak3Gain: -0.5, peak3Q: 1.5, peak4Freq: 8000, peak4Gain: 0, peak4Q: 1, highShelfFreq: 10000, highShelfGain: 2, mix: 1 } },
      { category: 'wasm', type: 'ResonanceTamer', enabled: true, wet: 100, parameters: { amount: 0.3, character: 'transparent', mix: 1 } },
      { category: 'tonejs', type: 'SidechainCompressor', enabled: true, wet: 100, parameters: { threshold: -30, ratio: 6, attack: 0.002, release: 0.18, knee: 3, sidechainGain: 100, scFreq: 150, scQ: 0.7, scFilterType: 'lowpass', sidechainSource: -2 } },
      { category: 'wasm', type: 'BassEnhancer', enabled: true, wet: 100, parameters: { frequency: 60, amount: 0.6, drive: 0.1, mix: 1 } },
      { category: 'wasm', type: 'MultibandComp', enabled: true, wet: 100, parameters: { lowCrossover: 140, highCrossover: 4000, lowThreshold: -24, midThreshold: -22, highThreshold: -24, lowRatio: 4, midRatio: 3, highRatio: 2.5, lowGain: 1, midGain: 1, highGain: 1 } },
      { category: 'wasm', type: 'TransientDesigner', enabled: true, wet: 100, parameters: { attack: 0.25, sustain: -0.1, output: 1 } },
      { category: 'wasm', type: 'Exciter', enabled: true, wet: 100, parameters: { frequency: 5000, amount: 0.3, blend: 0.45, ceil: 16000, mix: 1 } },
      { category: 'wasm', type: 'MultibandEnhancer', enabled: true, wet: 100, parameters: { lowCross: 140, midCross: 2000, highCross: 8000, lowWidth: 0, midWidth: 1, highWidth: 1, topWidth: 1, harmonics: 0.12, mix: 1 } },
      { category: 'wasm', type: 'Clipper', enabled: true, wet: 100, parameters: { inputGain: 1.5, ceiling: -1.5, softness: 0.6 } },
      { category: 'wasm', type: 'Maximizer', enabled: true, wet: 100, parameters: { ceiling: -0.8, release: 50, mix: 1 } },
    ] },
  { name: 'Modern Glue & Air', amigaCurve: 'amiga-sub-air', description: 'Gentle multiband glue, light drum-keyed breathing, silky top, mono lows — open, polished master', tags: ['Modern', 'Clean'], gainCompensationDb: -2.8,
    effects: [
      { category: 'wasm', type: 'EQ8Band', enabled: true, wet: 100, parameters: { hpFreq: 25, lpFreq: 20000, lowShelfFreq: 100, lowShelfGain: 0.5, peak1Freq: 240, peak1Gain: -1, peak1Q: 0.9, peak2Freq: 900, peak2Gain: 0, peak2Q: 1, peak3Freq: 3500, peak3Gain: -0.5, peak3Q: 1.5, peak4Freq: 8000, peak4Gain: 0, peak4Q: 1, highShelfFreq: 12000, highShelfGain: 2, mix: 1 } },
      { category: 'wasm', type: 'ResonanceTamer', enabled: true, wet: 100, parameters: { amount: 0.25, character: 'transparent', mix: 1 } },
      { category: 'tonejs', type: 'SidechainCompressor', enabled: true, wet: 100, parameters: { threshold: -24, ratio: 2, attack: 0.006, release: 0.1, knee: 8, sidechainGain: 100, scFreq: 150, scQ: 0.7, scFilterType: 'lowpass', sidechainSource: -2 } },
      { category: 'wasm', type: 'GOTTComp', enabled: true, wet: 100, parameters: { lowCross: 160, highCross: 5000, lowThresh: -20, midThresh: -20, highThresh: -22, lowRatio: 2, midRatio: 1.8, highRatio: 2, attack: 15, release: 150, mix: 0.7 } },
      { category: 'wasm', type: 'Exciter', enabled: true, wet: 100, parameters: { frequency: 8000, amount: 0.3, blend: 0.35, ceil: 18000, mix: 1 } },
      { category: 'wasm', type: 'MultibandEnhancer', enabled: true, wet: 100, parameters: { lowCross: 160, midCross: 2000, highCross: 8000, lowWidth: 0, midWidth: 1, highWidth: 1, topWidth: 1, harmonics: 0.05, mix: 1 } },
      { category: 'wasm', type: 'Maximizer', enabled: true, wet: 100, parameters: { ceiling: -1, release: 80, mix: 1 } },
    ] },
  { name: 'Modern Amiga Master', description: 'For Paula output: fuller lows, 8-bit harshness and aliasing tamed, hard-panned mids pulled toward mono, drum-keyed ducking', tags: ['Modern', 'Amiga'], gainCompensationDb: -6.4,
    effects: [
      { category: 'wasm', type: 'EQ8Band', enabled: true, wet: 100, parameters: { hpFreq: 35, lpFreq: 16000, lowShelfFreq: 90, lowShelfGain: 2.5, peak1Freq: 280, peak1Gain: -1, peak1Q: 1, peak2Freq: 900, peak2Gain: 0, peak2Q: 1, peak3Freq: 3500, peak3Gain: -1.5, peak3Q: 1.5, peak4Freq: 8000, peak4Gain: -4, peak4Q: 0.8, highShelfFreq: 10000, highShelfGain: -1, mix: 1 } },
      { category: 'wasm', type: 'ResonanceTamer', enabled: true, wet: 100, parameters: { amount: 0.45, character: 'warm', mix: 1 } },
      { category: 'wasm', type: 'BassEnhancer', enabled: true, wet: 100, parameters: { frequency: 80, amount: 0.3, drive: 0.05, mix: 1 } },
      { category: 'tonejs', type: 'SidechainCompressor', enabled: true, wet: 100, parameters: { threshold: -26, ratio: 3, attack: 0.004, release: 0.14, knee: 6, sidechainGain: 100, scFreq: 150, scQ: 0.7, scFilterType: 'lowpass', sidechainSource: -2 } },
      { category: 'wasm', type: 'MultibandComp', enabled: true, wet: 100, parameters: { lowCrossover: 150, highCrossover: 4000, lowThreshold: -22, midThreshold: -20, highThreshold: -24, lowRatio: 3, midRatio: 2, highRatio: 2.5, lowGain: 2, midGain: 2, highGain: 2 } },
      { category: 'wasm', type: 'TransientDesigner', enabled: true, wet: 100, parameters: { attack: 0.2, sustain: 0, output: 1 } },
      { category: 'wasm', type: 'MultibandEnhancer', enabled: true, wet: 100, parameters: { lowCross: 150, midCross: 2000, highCross: 8000, lowWidth: 0, midWidth: 0.8, highWidth: 0.9, topWidth: 1, harmonics: 0.12, mix: 1 } },
      { category: 'wasm', type: 'Maximizer', enabled: true, wet: 100, parameters: { ceiling: -1, release: 60, mix: 1 } },
    ] },

  // ═══ WIDE ═══
  { name: 'Stereo Wide', description: 'Subtle stereo widening + glue compression', tags: ['Wide'], gainCompensationDb: 9.5,
    effects: [
      { category: 'tonejs', type: 'StereoWidener', enabled: true, wet: 100, parameters: { width: 0.7 } },
      { category: 'tonejs', type: 'Compressor', enabled: true, wet: 100, parameters: { threshold: -24, ratio: 3, attack: 0.015, release: 0.25 } },
    ] },
  { name: 'Room Glue', description: 'Short plate reverb to glue the mix in a shared space', tags: ['Wide', 'Reverb'], gainCompensationDb: 0.8,
    effects: [
      { category: 'wasm', type: 'MVerb', enabled: true, wet: 15, parameters: { damping: 0.6, density: 0.5, bandwidth: 0.7, decay: 0.3, predelay: 0.0, size: 0.4, gain: 1.0, mix: 1, earlyMix: 0.7 } },
      { category: 'tonejs', type: 'Compressor', enabled: true, wet: 100, parameters: { threshold: -16, ratio: 2.5, attack: 0.01, release: 0.2 } },
    ] },
  { name: 'Immersive', description: 'Plate reverb + widener + chorus — large immersive soundstage', tags: ['Wide', 'Ambient'], gainCompensationDb: 1.5,
    effects: [
      { category: 'tonejs', type: 'Chorus', enabled: true, wet: 10, parameters: { frequency: 0.2, depth: 0.15 } },
      { category: 'wasm', type: 'MVerb', enabled: true, wet: 12, parameters: { damping: 0.5, density: 0.6, bandwidth: 0.6, decay: 0.4, predelay: 0.01, size: 0.6, gain: 1.0, mix: 1, earlyMix: 0.6 } },
      { category: 'tonejs', type: 'StereoWidener', enabled: true, wet: 100, parameters: { width: 0.6 } },
      { category: 'tonejs', type: 'Compressor', enabled: true, wet: 100, parameters: { threshold: -16, ratio: 2, attack: 0.02, release: 0.25 } },
    ] },
  { name: 'Leslie Cabinet', description: 'Rotary speaker — classic organ cabinet swirl', tags: ['Wide', 'Modulation', 'Creative'], gainCompensationDb: 0.8,
    effects: [
      { category: 'wasm', type: 'Leslie', enabled: true, wet: 60, parameters: { speed: 1.0, hornRate: 6.8, drumRate: 5.9, hornDepth: 0.7, drumDepth: 0.5, doppler: 0.6, width: 0.8, acceleration: 0.5 } },
    ] },
  { name: 'Hall Reverb', description: 'Large hall convolution reverb — lush ambient tail', tags: ['Wide', 'Reverb', 'Space'], gainCompensationDb: 0.5,
    effects: [
      { category: 'tonejs', type: 'Reverb', enabled: true, wet: 30, parameters: { decay: 5, preDelay: 0.04 } },
    ] },

  // ═══ VINYL / LO-FI ═══
  { name: 'Vinyl Press', description: 'ToneArm vinyl simulation — RIAA EQ, rolloff, crackle', tags: ['Vinyl', 'Lo-Fi'], gainCompensationDb: 1.9,
    effects: [
      { category: 'wasm', type: 'ToneArm', enabled: true, wet: 50, parameters: { wow: 8, coil: 40, flutter: 5, riaa: 80, stylus: 100, hiss: 10, pops: 8, rpm: 33.333 } },
      { category: 'tonejs', type: 'Compressor', enabled: true, wet: 100, parameters: { threshold: -16, ratio: 2.5, attack: 0.015, release: 0.25 } },
    ] },
  { name: 'Dusty Grooves', description: 'Vinyl noise + tape warmth — crate-digger character', tags: ['Vinyl', 'Lo-Fi'], gainCompensationDb: 1.6,
    effects: [
      { category: 'wasm', type: 'VinylNoise', enabled: true, wet: 25, parameters: { hiss: 30, dust: 40, age: 35, speed: 5.5, riaa: 45, stylusResonance: 40, wornStylus: 20, pinch: 25, innerGroove: 15, ghostEcho: 10, dropout: 5, warp: 5, eccentricity: 10 } },
      { category: 'tonejs', type: 'TapeSaturation', enabled: true, wet: 20, parameters: { drive: 30, tone: 9000 } },
      { category: 'tonejs', type: 'Compressor', enabled: true, wet: 100, parameters: { threshold: -18, ratio: 2.5, attack: 0.015, release: 0.25 } },
    ] },
  { name: 'Lo-Fi Master', description: 'Tape sim + vinyl + rolloff — nostalgic warmth', tags: ['Vinyl', 'Lo-Fi', 'Warm'], gainCompensationDb: 1.3,
    effects: [
      { category: 'wasm', type: 'TapeSimulator', enabled: true, wet: 30, parameters: { drive: 20, character: 30, bias: 40, shame: 12, hiss: 8, speed: 1 } },
      { category: 'wasm', type: 'ToneArm', enabled: true, wet: 20, parameters: { wow: 10, coil: 35, flutter: 8, riaa: 55, stylus: 20, hiss: 5, pops: 3, rpm: 33.333 } },
      { category: 'tonejs', type: 'Filter', enabled: true, wet: 100, parameters: { frequency: 12000, type: 'lowpass', Q: 0.5 } },
      { category: 'tonejs', type: 'Compressor', enabled: true, wet: 100, parameters: { threshold: -18, ratio: 2.5, attack: 0.02, release: 0.3 } },
    ] },
  { name: 'VHS Tape', description: 'Wobbly vibrato + bit reduction + rolloff — old VHS audio', tags: ['Lo-Fi', 'Texture'], gainCompensationDb: -5,
    effects: [
      { category: 'tonejs', type: 'BitCrusher', enabled: true, wet: 25, parameters: { bits: 12 } },
      { category: 'tonejs', type: 'Vibrato', enabled: true, wet: 30, parameters: { frequency: 4, depth: 0.08 } },
      { category: 'tonejs', type: 'Filter', enabled: true, wet: 100, parameters: { frequency: 6000, type: 'lowpass', Q: 0.5 } },
    ] },
  { name: 'Vinyl Record', description: 'Full vinyl simulation — crackle, dust, RIAA EQ', tags: ['Lo-Fi', 'Vinyl'],
    effects: [
      { category: 'wasm', type: 'VinylNoise', enabled: true, wet: 40, parameters: { hiss: 40, dust: 50, age: 40, speed: 5.5, riaa: 55, stylusResonance: 45, wornStylus: 30, pinch: 30, innerGroove: 20, ghostEcho: 15, dropout: 8, warp: 8, eccentricity: 15 } },
    ] },
  { name: 'Broken Sampler', description: 'Heavy bit-crush + distortion — 8-bit destruction', tags: ['Lo-Fi', 'Grit'], gainCompensationDb: -5.5,
    effects: [
      { category: 'tonejs', type: 'BitCrusher', enabled: true, wet: 55, parameters: { bits: 6 } },
      { category: 'tonejs', type: 'Distortion', enabled: true, wet: 30, parameters: { drive: 0.4 } },
      { category: 'tonejs', type: 'Filter', enabled: true, wet: 100, parameters: { frequency: 5000, type: 'lowpass', Q: 1.5 } },
    ] },
  { name: 'Cassette Dub', description: 'Tape sim + delay — dubbed-to-tape degradation', tags: ['Lo-Fi', 'Dub', 'Dub Echo'], gainCompensationDb: 1.4,
    effects: [
      { category: 'wasm', type: 'TapeSimulator', enabled: true, wet: 50, parameters: { drive: 35, character: 50, bias: 50, shame: 30, hiss: 25, speed: 0 } },
      { category: 'tonejs', type: 'FeedbackDelay', enabled: true, wet: 22, parameters: { time: 0.3, feedback: 0.3 } },
    ] },
  { name: 'Cassette Deck', description: 'BitCrush + vibrato + saturation — worn cassette tape', tags: ['Lo-Fi', 'Vinyl'], gainCompensationDb: -2.5,
    effects: [
      { category: 'tonejs', type: 'BitCrusher', enabled: true, wet: 20, parameters: { bits: 12 } },
      { category: 'tonejs', type: 'Vibrato', enabled: true, wet: 30, parameters: { frequency: 2, depth: 0.15, type: 'sine', maxDelay: 0.005 } },
      { category: 'tonejs', type: 'TapeSaturation', enabled: true, wet: 50, parameters: { drive: 40, tone: 9000 } },
    ] },
  { name: 'Lo-Fi Radio', description: 'Bit crusher + tremolo — old radio transmission', tags: ['Lo-Fi', 'DJ'], gainCompensationDb: -4.4,
    effects: [
      { category: 'tonejs', type: 'BitCrusher', enabled: true, wet: 60, parameters: { bits: 8 } },
      { category: 'tonejs', type: 'Tremolo', enabled: true, wet: 40, parameters: { frequency: 4, depth: 0.6, type: 'sine' } },
    ] },
  { name: 'Lo-Fi Drums', description: 'BitCrusher + tape for crunchy beats', tags: ['Lo-Fi', 'Drums'], gainCompensationDb: 0.5,
    effects: [
      { category: 'tonejs', type: 'BitCrusher', enabled: true, wet: 60, parameters: { bits: 10 } },
      { category: 'tonejs', type: 'TapeDegradation', enabled: true, wet: 40, parameters: { wow: 15, flutter: 10, hiss: 0, dropouts: 0, saturation: 30, toneShift: 40 } },
    ] },
  { name: 'Lo-Fi Tape', description: 'Worn cassette degradation on the bus', tags: ['Lo-Fi', 'Creative'], gainCompensationDb: 3.3,
    effects: [
      { category: 'tonejs', type: 'TapeDegradation', enabled: true, wet: 80, parameters: { wow: 35, flutter: 25, hiss: 20, dropouts: 5, saturation: 40, toneShift: 35 } },
    ] },
  { name: 'Turntable', description: 'ToneArm vinyl playback — wow, flutter, cartridge', tags: ['Lo-Fi', 'Vinyl'], gainCompensationDb: -0.9,
    effects: [
      { category: 'wasm', type: 'ToneArm', enabled: true, wet: 50, parameters: { wow: 25, coil: 55, flutter: 20, riaa: 60, stylus: 35, hiss: 15, pops: 12, rpm: 33.333 } },
    ] },

  // ═══ GENRE ═══
  { name: 'Techno', amigaCurve: 'amiga-sub-air', description: 'Hard-hitting sub boost + compression + grit', tags: ['Genre', 'DJ'], gainCompensationDb: -0.9,
    effects: [
      { category: 'tonejs', type: 'EQ3', enabled: true, wet: 100, parameters: { low: 8.0, mid: -1.0, high: 0.5, lowFrequency: 90, highFrequency: 5000 } },
      { category: 'tonejs', type: 'TapeSaturation', enabled: true, wet: 15, parameters: { drive: 40, tone: 11000 } },
      { category: 'tonejs', type: 'Compressor', enabled: true, wet: 100, parameters: { threshold: -22, ratio: 6, attack: 0.003, release: 0.1, knee: 6 } },
    ] },
  { name: 'House', description: 'Warm low-end + smooth tops + glue comp', tags: ['Genre', 'DJ'], gainCompensationDb: 1,
    effects: [
      { category: 'tonejs', type: 'EQ3', enabled: true, wet: 100, parameters: { low: 6, mid: 0.5, high: -5, lowFrequency: 100, highFrequency: 5000 } },
      { category: 'tonejs', type: 'Compressor', enabled: true, wet: 100, parameters: { threshold: -20, ratio: 3, attack: 0.008, release: 0.18 } },
      { category: 'tonejs', type: 'StereoWidener', enabled: true, wet: 100, parameters: { width: 0.5 } },
    ] },
  { name: 'Drum & Bass', description: 'Tight transients + sub weight + air', tags: ['Genre', 'DJ'], gainCompensationDb: 1.5,
    effects: [
      { category: 'tonejs', type: 'EQ3', enabled: true, wet: 100, parameters: { low: 7.0, mid: -0.5, high: 4.0, lowFrequency: 80, highFrequency: 6000 } },
      { category: 'tonejs', type: 'Compressor', enabled: true, wet: 100, parameters: { threshold: -16, ratio: 5, attack: 0.02, release: 0.08 } },
    ] },
  { name: 'Hip Hop', description: 'Fat low-end + warm saturation + controlled dynamics', tags: ['Genre'],
    effects: [
      { category: 'tonejs', type: 'EQ3', enabled: true, wet: 100, parameters: { low: 6.0, mid: 0.5, high: 0.0, lowFrequency: 100, highFrequency: 5000 } },
      { category: 'tonejs', type: 'TapeSaturation', enabled: true, wet: 20, parameters: { drive: 30, tone: 8000 } },
      { category: 'tonejs', type: 'Compressor', enabled: true, wet: 100, parameters: { threshold: -16, ratio: 3.5, attack: 0.01, release: 0.2 } },
    ] },
  { name: 'Dub / Reggae', amigaCurve: 'amiga-bass-boost', description: 'Heavy subs + warm mids + spring tank', tags: ['Genre', 'Dub'],
    effects: [
      { category: 'tonejs', type: 'EQ3', enabled: true, wet: 100, parameters: { low: 10.0, mid: -0.5, high: -0.5, lowFrequency: 70, highFrequency: 5000 } },
      { category: 'wasm', type: 'SpringReverb', enabled: true, wet: 18, parameters: { decay: 0.3, damping: 0.5, tension: 0.4, mix: 1, drip: 0.2, diffusion: 0.6 } },
      { category: 'tonejs', type: 'Compressor', enabled: true, wet: 100, parameters: { threshold: -18, ratio: 3, attack: 0.01, release: 0.25 } },
    ] },
  { name: 'Ambient', description: 'Spacious plate + gentle compression — ethereal', tags: ['Genre', 'Ambient', 'Wide'], gainCompensationDb: 1.4,
    effects: [
      { category: 'wasm', type: 'MVerb', enabled: true, wet: 20, parameters: { damping: 0.4, density: 0.7, bandwidth: 0.5, decay: 0.6, predelay: 0.04, size: 0.85, gain: 1.0, mix: 1, earlyMix: 0.4 } },
      { category: 'tonejs', type: 'StereoWidener', enabled: true, wet: 100, parameters: { width: 0.6 } },
      { category: 'tonejs', type: 'Compressor', enabled: true, wet: 100, parameters: { threshold: -20, ratio: 2, attack: 0.03, release: 0.4 } },
    ] },
  { name: 'Hardstyle', amigaCurve: 'amiga-sub-air', description: 'Maximum sub + hard limiting + grit', tags: ['Genre', 'Loud'], gainCompensationDb: -2,
    effects: [
      { category: 'tonejs', type: 'EQ3', enabled: true, wet: 100, parameters: { low: 13.0, mid: -0.5, high: 1.0, lowFrequency: 70, highFrequency: 5000 } },
      { category: 'tonejs', type: 'TapeSaturation', enabled: true, wet: 20, parameters: { drive: 50, tone: 12000 } },
      { category: 'tonejs', type: 'Compressor', enabled: true, wet: 100, parameters: { threshold: -22, ratio: 10, attack: 0.005, release: 0.08, knee: 6 } },
    ] },
  { name: 'Psychedelic', description: 'Leslie + phaser + reverb — 60s psychedelia', tags: ['Genre', 'Wide'],
    effects: [
      { category: 'wasm', type: 'Leslie', enabled: true, wet: 50, parameters: { speed: 1.0, hornRate: 6.8, drumRate: 5.9, hornDepth: 0.7, drumDepth: 0.5, doppler: 0.5, width: 0.8, acceleration: 0.5 } },
      { category: 'tonejs', type: 'Phaser', enabled: true, wet: 30, parameters: { frequency: 0.2, octaves: 4, stages: 8, Q: 4, baseFrequency: 300 } },
      { category: 'tonejs', type: 'Reverb', enabled: true, wet: 25, parameters: { decay: 3, preDelay: 0.02 } },
    ] },
  { name: 'Synthwave', description: 'Chorus + delay + compression — 80s retro', tags: ['Genre', 'Modulation'], gainCompensationDb: 1.5,
    effects: [
      { category: 'tonejs', type: 'Chorus', enabled: true, wet: 40, parameters: { frequency: 1.5, delayTime: 3.5, depth: 0.7 } },
      { category: 'tonejs', type: 'Delay', enabled: true, wet: 25, parameters: { time: 0.375, feedback: 0.3 } },
      { category: 'tonejs', type: 'Compressor', enabled: true, wet: 100, parameters: { threshold: -16, ratio: 3, attack: 0.01, release: 0.2 } },
    ] },
  { name: 'Shoegaze', description: 'Chorus + saturation + massive reverb — wall of sound', tags: ['Genre', 'Texture'], gainCompensationDb: 2,
    effects: [
      { category: 'tonejs', type: 'Chorus', enabled: true, wet: 40, parameters: { frequency: 0.8, depth: 0.7 } },
      { category: 'tonejs', type: 'TapeSaturation', enabled: true, wet: 40, parameters: { drive: 50, tone: 8000 } },
      { category: 'tonejs', type: 'Reverb', enabled: true, wet: 60, parameters: { decay: 7, preDelay: 0.04 } },
    ] },
  { name: 'Acid House', description: 'Auto-filter + distortion — 303-inspired', tags: ['Genre', 'DJ'], gainCompensationDb: -3.7,
    effects: [
      { category: 'tonejs', type: 'AutoFilter', enabled: true, wet: 70, parameters: { frequency: 1, baseFrequency: 300, octaves: 3, type: 'sawtooth', depth: 0.9 } },
      { category: 'tonejs', type: 'Distortion', enabled: true, wet: 30, parameters: { drive: 0.3 } },
    ] },
  { name: 'Garage / 2-Step', amigaCurve: 'amiga-chiptune', description: 'Tight compression + delay — punchy UK garage', tags: ['Genre', 'DJ'], gainCompensationDb: 1.1,
    effects: [
      { category: 'tonejs', type: 'Compressor', enabled: true, wet: 100, parameters: { threshold: -24, ratio: 5, attack: 0.01, release: 0.15, knee: 6 } },
      { category: 'tonejs', type: 'PingPongDelay', enabled: true, wet: 15, parameters: { time: 0.25, feedback: 0.2 } },
      { category: 'tonejs', type: 'EQ3', enabled: true, wet: 100, parameters: { low: 2.0, mid: -0.5, high: 1.5 } },
    ] },

  // ═══ DJ ═══
  { name: 'DJ Booth', description: 'Club-standard bus compression + EQ + tape warmth', tags: ['DJ', 'Clean'], gainCompensationDb: -1.4,
    effects: [
      { category: 'tonejs', type: 'EQ3', enabled: true, wet: 100, parameters: { low: 4, mid: 0, high: 1, lowFrequency: 120, highFrequency: 5000 } },
      { category: 'tonejs', type: 'TapeSaturation', enabled: true, wet: 15, parameters: { drive: 30, tone: 11000 } },
      { category: 'tonejs', type: 'Compressor', enabled: true, wet: 100, parameters: { threshold: -20, ratio: 3.5, attack: 0.005, release: 0.12, knee: 10 } },
    ] },
  { name: 'Big Room', description: 'Plate reverb + wide stereo + comp — festival main stage', tags: ['DJ', 'Wide'], gainCompensationDb: -0.9,
    effects: [
      // A big room: 2026-09-30 "big room fx preset does not sound like a big room at all".
      // It ran wet 12 with MVerb's own mix at 0.35 - about 4 % reverb, short decay.
      { category: 'wasm', type: 'MVerb', enabled: true, wet: 25, parameters: { damping: 0.5, density: 0.6, bandwidth: 0.7, decay: 0.6, predelay: 0.02, size: 0.8, gain: 1.0, mix: 1, earlyMix: 0.6 } },
      { category: 'tonejs', type: 'StereoWidener', enabled: true, wet: 100, parameters: { width: 0.6 } },
      { category: 'tonejs', type: 'Compressor', enabled: true, wet: 100, parameters: { threshold: -22, ratio: 4, attack: 0.005, release: 0.12, knee: 8 } },
      { category: 'tonejs', type: 'EQ3', enabled: true, wet: 100, parameters: { low: 2.0, mid: -0.5, high: 1.5 } },
    ] },
  { name: 'Vinyl DJ', description: 'ToneArm + warmth — vinyl turntable character', tags: ['DJ', 'Vinyl'], gainCompensationDb: 1.5,
    effects: [
      { category: 'wasm', type: 'ToneArm', enabled: true, wet: 30, parameters: { wow: 6, coil: 35, flutter: 4, riaa: 55, stylus: 20, hiss: 8, pops: 5, rpm: 33.333 } },
      { category: 'tonejs', type: 'TapeSaturation', enabled: true, wet: 15, parameters: { drive: 25, tone: 10000 } },
      { category: 'tonejs', type: 'Compressor', enabled: true, wet: 100, parameters: { threshold: -16, ratio: 3, attack: 0.01, release: 0.2 } },
    ] },
  { name: 'Echo Out', description: 'BPM-synced tape echo for transitions', tags: ['DJ', 'Delay'], gainCompensationDb: 5.6,
    effects: [
      { category: 'tonejs', type: 'RETapeEcho', enabled: true, wet: 75, parameters: { mode: 3, repeatRate: 0.5, intensity: 0.65, echoVolume: 0.8, wow: 0.15, flutter: 0.1, dirt: 0.1, inputBleed: 0.05, loopAmount: 0, playheadFilter: 1 } },
      { category: 'tonejs', type: 'Compressor', enabled: true, wet: 100, parameters: { threshold: -14, ratio: 3, attack: 0.008, release: 0.15 } },
    ] },
  { name: 'Warehouse Rave', description: 'Gritty tape + hard compression — raw warehouse', tags: ['DJ', 'Grit'], gainCompensationDb: 0.5,
    effects: [
      { category: 'wasm', type: 'TapeSimulator', enabled: true, wet: 35, parameters: { drive: 40, character: 45, bias: 40, shame: 20, hiss: 10, speed: 1 } },
      { category: 'tonejs', type: 'EQ3', enabled: true, wet: 100, parameters: { low: 2.0, mid: -1.0, high: 1.0 } },
      { category: 'tonejs', type: 'Compressor', enabled: true, wet: 100, parameters: { threshold: -24, ratio: 8, attack: 0.003, release: 0.1, knee: 6 } },
    ] },
  { name: 'Dub Echo', description: 'Ping-pong delay + reverb — classic dub bounce', tags: ['DJ', 'Dub', 'Dub Echo', 'Delay'],
    effects: [
      { category: 'tonejs', type: 'PingPongDelay', enabled: true, wet: 35, parameters: { time: 0.375, feedback: 0.4 } },
      { category: 'tonejs', type: 'JCReverb', enabled: true, wet: 20, parameters: { roomSize: 0.6 } },
    ] },
  { name: 'Filter Sweep', description: 'Auto-filter LFO — DJ build/breakdown tool', tags: ['DJ', 'Creative'], gainCompensationDb: -1.6,
    effects: [
      { category: 'tonejs', type: 'AutoFilter', enabled: true, wet: 80, parameters: { frequency: 0.5, baseFrequency: 200, octaves: 4, type: 'sine', depth: 0.8 } },
    ] },
  { name: 'Phaser Wash', description: 'Deep phaser sweep — psychedelic movement', tags: ['DJ', 'Modulation'], gainCompensationDb: -1.9,
    effects: [
      { category: 'tonejs', type: 'Phaser', enabled: true, wet: 60, parameters: { frequency: 0.3, octaves: 3, stages: 10, Q: 6, baseFrequency: 350 } },
    ] },
  { name: 'Auto-Pan', description: 'LFO panning — adds motion to static mixes', tags: ['DJ', 'Modulation'], gainCompensationDb: -0.6,
    effects: [
      { category: 'tonejs', type: 'AutoPanner', enabled: true, wet: 70, parameters: { frequency: 0.25, depth: 0.8, type: 'sine' } },
    ] },
  { name: 'Vibrato Wobble', description: 'Pitch wobble — tape warble / underwater', tags: ['DJ', 'Lo-Fi'], gainCompensationDb: -1.3,
    effects: [
      { category: 'tonejs', type: 'Vibrato', enabled: true, wet: 50, parameters: { frequency: 3, depth: 0.3, type: 'sine', maxDelay: 0.005 } },
    ] },
  { name: 'Frequency Shift', description: 'Subtle frequency shifting — metallic detuning', tags: ['DJ', 'Creative'], gainCompensationDb: 3,
    effects: [
      { category: 'tonejs', type: 'FrequencyShifter', enabled: true, wet: 70, parameters: { frequency: 5 } },
    ] },
  { name: 'Feedback Loop', description: 'Self-oscillating delay — chaotic dub siren', tags: ['DJ', 'Dub', 'Dub Siren', 'Creative'], gainCompensationDb: -1.6,
    effects: [
      { category: 'tonejs', type: 'FeedbackDelay', enabled: true, wet: 40, parameters: { time: 0.25, feedback: 0.7 } },
    ] },
  { name: 'Stone Phaser', description: 'Stone pedal — deep analog-modeled phase shifting', tags: ['DJ', 'Modulation'],
    effects: [
      { category: 'wasm', type: 'StonePhaser', enabled: true, wet: 60, parameters: {} },
    ] },
  { name: 'Vox Amp Crunch', description: 'Vox amplifier — British crunch for mix character', tags: ['DJ', 'Grit'], gainCompensationDb: 2.1,
    effects: [
      { category: 'wam', type: 'WAMVoxAmp', enabled: true, wet: 40, parameters: {} },
    ] },

  // ═══ SPACE ═══
  { name: 'Small Room', description: 'Tight early reflections — drums, percussion', tags: ['Space', 'Reverb'], gainCompensationDb: 1.4,
    effects: [
      { category: 'wasm', type: 'MVerb', enabled: true, wet: 30, parameters: { damping: 0.7, density: 0.4, bandwidth: 0.8, decay: 0.2, predelay: 0.0, size: 0.25, gain: 1.0, mix: 1, earlyMix: 0.8 } },
    ] },
  { name: 'Plate Shimmer', description: 'Lush plate reverb — pads and vocals', tags: ['Space', 'Reverb'], gainCompensationDb: 1.5,
    effects: [
      { category: 'wasm', type: 'MVerb', enabled: true, wet: 45, parameters: { damping: 0.3, density: 0.8, bandwidth: 0.6, decay: 0.75, predelay: 0.02, size: 0.9, gain: 1.0, mix: 1, earlyMix: 0.3 } },
    ] },
  { name: 'Cathedral', description: 'Massive reverb — epic, cavernous sound', tags: ['Space', 'Reverb'], gainCompensationDb: -1.5,
    effects: [
      { category: 'tonejs', type: 'JCReverb', enabled: true, wet: 65, parameters: { roomSize: 0.98 } },
      { category: 'tonejs', type: 'Delay', enabled: true, wet: 30, parameters: { time: 0.35, feedback: 0.65 } },
    ] },
  { name: 'Spring Tank', description: 'Classic dub spring reverb — metallic drip', tags: ['Space', 'Dub', 'Dub Reverb', 'Reverb'], gainCompensationDb: 1.8,
    effects: [
      { category: 'wasm', type: 'SpringReverb', enabled: true, wet: 50, parameters: { decay: 0.6, damping: 0.35, tension: 0.5, mix: 1, drip: 0.7, diffusion: 0.6 } },
    ] },
  { name: 'Ping Pong Hall', description: 'Stereo bouncing delay + reverb — big stereo', tags: ['Space', 'Delay', 'Wide'], gainCompensationDb: 1.2,
    effects: [
      { category: 'tonejs', type: 'PingPongDelay', enabled: true, wet: 30, parameters: { time: 0.3, feedback: 0.45, bpmSync: 1, syncDivision: '1/8' } },
      { category: 'tonejs', type: 'Reverb', enabled: true, wet: 35, parameters: { decay: 4, preDelay: 0.05 } },
    ] },
  { name: 'Shimmer Wash', description: 'Ethereal ascending reverb — *wave, ambient', tags: ['Space', 'Reverb', 'Ambient'], gainCompensationDb: 9.2,
    effects: [
      { category: 'wasm', type: 'ShimmerReverb', enabled: true, wet: 60, parameters: { decay: 80, shimmer: 60, pitch: 12, damping: 40, size: 75, predelay: 30, modRate: 25, modDepth: 15 } },
    ] },
  { name: 'Dark Plate', description: 'Dense, dark plate reverb — darkwave', tags: ['Space', 'Reverb'], gainCompensationDb: 2.6,
    effects: [
      { category: 'wasm', type: 'MVerb', enabled: true, wet: 50, parameters: { damping: 0.8, density: 0.7, bandwidth: 0.3, decay: 0.85, predelay: 0.02, size: 0.9, gain: 1.0, mix: 1, earlyMix: 0.3 } },
    ] },
  { name: 'Tight Room', description: 'Short natural room — drums, percussion', tags: ['Space', 'Reverb', 'Drums'], gainCompensationDb: 2,
    effects: [
      { category: 'wasm', type: 'MVerb', enabled: true, wet: 40, parameters: { damping: 0.6, density: 0.4, bandwidth: 0.7, decay: 0.3, predelay: 0.0, size: 0.3, gain: 1.0, mix: 1, earlyMix: 0.7 } },
    ] },
  { name: 'Spacey Delay', description: 'SpaceyDelayer multi-tap shimmer — celestial trails', tags: ['Space', 'Delay'], gainCompensationDb: 1.8,
    effects: [
      { category: 'tonejs', type: 'SpaceyDelayer', enabled: true, wet: 45, parameters: { firstTap: 400, tapSize: 150, feedback: 55, multiTap: 1, tapeFilter: 0 } },
      { category: 'wasm', type: 'MVerb', enabled: true, wet: 20, parameters: { damping: 0.3, density: 0.7, bandwidth: 0.5, decay: 0.6, predelay: 0.04, size: 0.7, gain: 1.0, mix: 1, earlyMix: 0.3 } },
    ] },

  // ═══ DUB ═══
  { name: 'Dub Siren Echo', description: 'Space Echo + spring — classic dub siren', tags: ['Dub', 'Dub Siren', 'Dub Echo', 'Delay'], gainCompensationDb: 2.5,
    effects: [
      { category: 'tonejs', type: 'SpaceEcho', enabled: true, wet: 50, parameters: { mode: 4, rate: 300, intensity: 0.65, echoVolume: 0.85, reverbVolume: 0.25, bpmSync: 1, syncDivision: '1/4' } },
      { category: 'wasm', type: 'SpringReverb', enabled: true, wet: 25, parameters: { decay: 0.5, damping: 0.4, tension: 0.45, mix: 1, drip: 0.6, diffusion: 0.7 } },
    ] },
  { name: 'King Tubby Filter', description: 'Resonant dub filter + echo — dramatic sweeps', tags: ['Dub', 'Dub Filter', 'Creative'],
    effects: [
      { category: 'tonejs', type: 'DubFilter', enabled: true, wet: 100, parameters: { cutoff: 30, resonance: 20, gain: 1.3 } },
      { category: 'tonejs', type: 'SpaceEcho', enabled: true, wet: 35, parameters: { mode: 4, rate: 375, intensity: 0.5, echoVolume: 0.7, reverbVolume: 0.15, bpmSync: 1, syncDivision: '1/8d' } },
    ] },
  { name: 'Phaser Dub', description: 'Bi-Phase swirl + tape echo — spacey modulation', tags: ['Dub', 'Dub Mod', 'Modulation'], gainCompensationDb: 3.6,
    effects: [
      { category: 'tonejs', type: 'BiPhase', enabled: true, wet: 35, parameters: { rateA: 0.3, depthA: 0.7, rateB: 3.0, depthB: 0.5, feedback: 0.4, routing: 0 } },
      { category: 'tonejs', type: 'SpaceEcho', enabled: true, wet: 40, parameters: { mode: 4, rate: 500, intensity: 0.6, echoVolume: 0.8, reverbVolume: 0.2, bpmSync: 1, syncDivision: '1/4' } },
    ] },
  { name: 'Tape Echo Wash', description: 'RE Tape Echo with wow/flutter — degraded repeats', tags: ['Dub', 'Dub Echo', 'Delay', 'Lo-Fi'], gainCompensationDb: 3.6,
    effects: [
      { category: 'tonejs', type: 'RETapeEcho', enabled: true, wet: 45, parameters: { mode: 3, repeatRate: 0.5, intensity: 0.6, echoVolume: 0.8, wow: 0.3, flutter: 0.2, dirt: 0.15, inputBleed: 0.05, loopAmount: 0, playheadFilter: 1 } },
    ] },
  { name: 'Dub Chamber', description: 'Spring reverb + tape echo — classic dub send', tags: ['Dub', 'Dub Reverb', 'Dub Echo', 'Reverb', 'Delay'], gainCompensationDb: 6.2,
    effects: [
      { category: 'wasm', type: 'SpringReverb', enabled: true, wet: 60, parameters: { decay: 0.65, damping: 0.45, tension: 0.5, mix: 1, drip: 0.5, diffusion: 0.65 } },
      { category: 'tonejs', type: 'SpaceEcho', enabled: true, wet: 40, parameters: { mode: 2, rate: 300, intensity: 0.5, echoVolume: 0.7, reverbVolume: 0.2, bass: 0.6, treble: 0.4 } },
    ] },
  { name: 'Aelapse Dub', description: 'Tape delay + spring reverb combo — the Aelapse dub machine', tags: ['Dub', 'Dub Echo', 'Dub Reverb', 'Delay', 'Creative'], gainCompensationDb: 1.5,
    effects: [
      { category: 'wasm', type: 'Aelapse', enabled: true, wet: 60, parameters: { delayActive: 100, delayDryWet: 50, delayTime: 27.0, delayFeedback: 45.8, delayCutLow: 44.3, delayCutHi: 24.6, delaySaturation: 30, delayDrift: 20, delayMode: 0, springsActive: 100, springsDryWet: 40, springsWidth: 70, springsLength: 60, springsDecay: 50, springsDamp: 40, springsShape: 50, springsTone: 50, springsScatter: 30, springsChaos: 20 } },
    ] },

  // ═══ DUB — MAD PROFESSOR (MVerb-tuned PCM-70 voicing) ═══
  { name: 'Mad Professor Studio', amigaCurve: 'amiga-chiptune', description: 'Classic PCM-70 dub plate — long dark tail, bass stays dry', tags: ['Dub', 'Dub Reverb', 'Reverb'], gainCompensationDb: 2.6,
    effects: [
      { category: 'wasm', type: 'MadProfessorPlate', enabled: true, wet: 45, parameters: { decay: 0.85, damping: 0.75, density: 0.80, predelay: 0.18, size: 0.70, hpfHz: 200, lpfHz: 5000 } },
    ] },
  { name: 'Mad Professor Cathedral', description: 'Gigantic dub cathedral — 7-second tail, warm shimmer-free top', tags: ['Dub', 'Dub Reverb', 'Reverb', 'Space'], gainCompensationDb: 2.2,
    effects: [
      { category: 'wasm', type: 'MadProfessorPlate', enabled: true, wet: 55, parameters: { decay: 1.0, damping: 0.5, density: 0.90, predelay: 0.30, size: 1.0, hpfHz: 180, lpfHz: 4500 } },
    ] },
  { name: 'Mad Professor + Tape', description: 'Dub plate fed by tape echo — full Scientist wash', tags: ['Dub', 'Dub Echo', 'Dub Reverb', 'Delay'], gainCompensationDb: 5.8,
    effects: [
      { category: 'tonejs', type: 'RETapeEcho', enabled: true, wet: 40, parameters: { mode: 3, repeatRate: 0.5, intensity: 0.55, echoVolume: 0.8, wow: 0.15, flutter: 0.1, dirt: 0.1, inputBleed: 0.05, loopAmount: 0, playheadFilter: 1 } },
      { category: 'wasm', type: 'MadProfessorPlate', enabled: true, wet: 35, parameters: { decay: 0.80, damping: 0.78, density: 0.75, predelay: 0.20, size: 0.65, hpfHz: 220, lpfHz: 5200 } },
    ] },

  // ═══ DUB — DATTORRO (metallic plate, PCM-70-ish) ═══
  { name: 'Dattorro Tubby', amigaCurve: 'amiga-sub-air', description: 'Short bright plate — tight dub stabs, King Tubby-style', tags: ['Dub', 'Dub Reverb', 'Reverb'], gainCompensationDb: 3,
    effects: [
      { category: 'wasm', type: 'DattorroPlate', enabled: true, wet: 35, parameters: { predelay: 0.08, preFilter: 0.55, inputDiffusion: 0.72, decayDiffusion: 0.45, decay: 0.70, damping: 0.25 } },
    ] },
  { name: 'Dattorro Infinite', description: 'Near-infinite tail — drone / pad sustainer', tags: ['Dub', 'Dub Reverb', 'Reverb', 'Space', 'Creative'], gainCompensationDb: 1.7,
    effects: [
      { category: 'wasm', type: 'DattorroPlate', enabled: true, wet: 60, parameters: { predelay: 0.20, preFilter: 0.80, inputDiffusion: 0.85, decayDiffusion: 0.65, decay: 0.98, damping: 0.20 } },
    ] },
  { name: 'Dattorro Steel', description: 'Metallic resonant plate — Scientist 70s signature', tags: ['Dub', 'Dub Reverb', 'Reverb'], gainCompensationDb: 3.3,
    effects: [
      { category: 'wasm', type: 'DattorroPlate', enabled: true, wet: 45, parameters: { predelay: 0.12, preFilter: 0.60, inputDiffusion: 0.78, decayDiffusion: 0.55, decay: 0.88, damping: 0.15 } },
    ] },
  { name: 'Dattorro + King Tubby', description: 'Dub filter screaming into metallic plate — live-dub throw', tags: ['Dub', 'Dub Filter', 'Dub Reverb', 'Reverb', 'Creative'], gainCompensationDb: 0.6,
    effects: [
      { category: 'tonejs', type: 'DubFilter', enabled: true, wet: 100, parameters: { cutoff: 40, resonance: 30, gain: 1.2 } },
      { category: 'wasm', type: 'DattorroPlate', enabled: true, wet: 50, parameters: { predelay: 0.10, preFilter: 0.65, inputDiffusion: 0.80, decayDiffusion: 0.60, decay: 0.90, damping: 0.20 } },
    ] },
  { name: 'Dattorro + Tape Wash', description: 'Tape echo feeding the Dattorro tank — full dub throw', tags: ['Dub', 'Dub Echo', 'Dub Reverb', 'Delay'], gainCompensationDb: 5.9,
    effects: [
      { category: 'tonejs', type: 'SpaceEcho', enabled: true, wet: 35, parameters: { mode: 4, rate: 375, intensity: 0.55, echoVolume: 0.8, reverbVolume: 0.15, bpmSync: 1, syncDivision: '1/4' } },
      { category: 'wasm', type: 'DattorroPlate', enabled: true, wet: 40, parameters: { predelay: 0.15, preFilter: 0.70, inputDiffusion: 0.78, decayDiffusion: 0.55, decay: 0.85, damping: 0.25 } },
    ] },

  // ═══ CHANNEL-ORIENTED ═══
  { name: 'Acid Bass', description: 'Filter + distortion for TB-303', tags: ['Bass', 'Grit'], gainCompensationDb: -4.5,
    effects: [
      { category: 'tonejs', type: 'Filter', enabled: true, wet: 100, parameters: { type: 'lowpass', frequency: 1200, rolloff: -24, Q: 8 } },
      { category: 'tonejs', type: 'Distortion', enabled: true, wet: 50, parameters: { drive: 0.6, oversample: '2x' } },
    ] },
  { name: 'Sub Bass', description: 'Low-pass filter + compressor for clean sub', tags: ['Bass'], gainCompensationDb: 2.4,
    effects: [
      { category: 'tonejs', type: 'Filter', enabled: true, wet: 100, parameters: { type: 'lowpass', frequency: 200, rolloff: -24, Q: 1 } },
      { category: 'tonejs', type: 'Compressor', enabled: true, wet: 100, parameters: { threshold: -15, ratio: 8, attack: 0.005, release: 0.1 } },
    ] },
  { name: 'Moog Acid', description: 'Moog ladder filter + Leslie — squelchy and swirling', tags: ['Bass', 'Grit', 'Texture'], gainCompensationDb: 3.1,
    effects: [
      { category: 'wasm', type: 'MoogFilter', enabled: true, wet: 100, parameters: { cutoff: 1500, resonance: 60, drive: 0.4, model: 0, filterMode: 0 } },
      { category: 'wasm', type: 'Leslie', enabled: true, wet: 30, parameters: { speed: 1.0, hornRate: 6.0, drumRate: 5.5, hornDepth: 0.5, drumDepth: 0.3, doppler: 0.4, width: 0.7, acceleration: 0.5 } },
    ] },
  { name: 'Acid Screamer', description: 'Moog filter + distortion — resonant acid squelch', tags: ['Bass', 'Grit'], gainCompensationDb: -1.3,
    effects: [
      { category: 'wasm', type: 'MoogFilter', enabled: true, wet: 100, parameters: { cutoff: 2000, resonance: 70, drive: 0.6, model: 0, filterMode: 0 } },
      { category: 'tonejs', type: 'Distortion', enabled: true, wet: 25, parameters: { drive: 0.3 } },
    ] },
  { name: 'Punchy Drums', amigaCurve: 'amiga-chiptune', description: 'Compression + EQ boost for attack', tags: ['Drums', 'Compression'],
    effects: [
      { category: 'tonejs', type: 'Compressor', enabled: true, wet: 100, parameters: { threshold: -24, ratio: 6, attack: 0.002, release: 0.08 } },
      { category: 'tonejs', type: 'EQ3', enabled: true, wet: 100, parameters: { low: 1.5, mid: -0.5, high: 2.0, lowFrequency: 200, highFrequency: 4000 } },
    ] },
  { name: 'Gated Snare', description: '80s gated reverb snare', tags: ['Drums', 'Reverb'], gainCompensationDb: 2.4,
    effects: [
      { category: 'tonejs', type: 'Reverb', enabled: true, wet: 70, parameters: { decay: 0.8, preDelay: 0 } },
      { category: 'tonejs', type: 'Compressor', enabled: true, wet: 100, parameters: { threshold: -35, ratio: 20, attack: 0.001, release: 0.05 } },
    ] },
  { name: 'Chorus Lead', description: 'Stereo chorus + width', tags: ['Leads', 'Modulation'], gainCompensationDb: 1.5,
    effects: [
      { category: 'tonejs', type: 'Chorus', enabled: true, wet: 50, parameters: { frequency: 1.5, delayTime: 3.5, depth: 0.7 } },
      { category: 'tonejs', type: 'StereoWidener', enabled: true, wet: 100, parameters: { width: 0.7 } },
    ] },
  { name: 'Phaser Lead', description: 'Classic phaser sweep', tags: ['Leads', 'Modulation'], gainCompensationDb: -2.3,
    effects: [
      { category: 'tonejs', type: 'Phaser', enabled: true, wet: 60, parameters: { frequency: 0.5, octaves: 3, baseFrequency: 1000 } },
    ] },
  { name: 'Shimmer Pad', description: 'Tape warmth + chorus for ethereal pads', tags: ['Pads', 'Ambient'], gainCompensationDb: -1,
    effects: [
      { category: 'tonejs', type: 'TapeSaturation', enabled: true, wet: 30, parameters: { drive: 25, tone: 10000 } },
      { category: 'tonejs', type: 'Chorus', enabled: true, wet: 40, parameters: { frequency: 0.3, delayTime: 5, depth: 0.8 } },
    ] },
  { name: 'Dark Pad', description: 'Low-pass filter + tape degradation', tags: ['Pads', 'Lo-Fi'], gainCompensationDb: 1.6,
    effects: [
      { category: 'tonejs', type: 'Filter', enabled: true, wet: 100, parameters: { type: 'lowpass', frequency: 3000, rolloff: -12, Q: 1 } },
      { category: 'tonejs', type: 'TapeDegradation', enabled: true, wet: 50, parameters: { wow: 25, flutter: 15, hiss: 10, dropouts: 0, saturation: 20, toneShift: 30 } },
    ] },
  { name: 'Clean Vocal', description: 'Compression + EQ for clean vocal chain', tags: ['Vocals', 'Clean'], gainCompensationDb: 1.9,
    effects: [
      { category: 'tonejs', type: 'Compressor', enabled: true, wet: 100, parameters: { threshold: -18, ratio: 3, attack: 0.01, release: 0.2 } },
      { category: 'tonejs', type: 'EQ3', enabled: true, wet: 100, parameters: { low: -2.0, mid: 1.5, high: 0.5, lowFrequency: 300, highFrequency: 5000 } },
    ] },
  ...MICROPHONE_FX_PRESETS,
  { name: 'Crystal Castles Vocal', description: 'BitCrush + tape — destroyed vocal', tags: ['Vocals', 'Lo-Fi', 'Creative'],
    effects: [
      { category: 'tonejs', type: 'BitCrusher', enabled: true, wet: 50, parameters: { bits: 8 } },
      { category: 'tonejs', type: 'TapeDegradation', enabled: true, wet: 40, parameters: { wow: 40, flutter: 30, hiss: 20, dropouts: 5, saturation: 25, toneShift: 25 } },
    ] },

  // ═══ MODULATION ═══
  { name: 'Thick Chorus', description: 'Deep chorus + widener — lush thickening', tags: ['Modulation', 'Wide'], gainCompensationDb: 0.8,
    effects: [
      { category: 'tonejs', type: 'Chorus', enabled: true, wet: 45, parameters: { frequency: 0.5, depth: 0.6 } },
      { category: 'tonejs', type: 'StereoWidener', enabled: true, wet: 100, parameters: { width: 0.6 } },
    ] },
  { name: 'Phaser Jet', description: 'Deep bi-phase sweep — classic jet phaser', tags: ['Modulation'], gainCompensationDb: 2.9,
    effects: [
      { category: 'tonejs', type: 'BiPhase', enabled: true, wet: 50, parameters: { rateA: 0.2, depthA: 0.8, rateB: 0.15, depthB: 0.9, feedback: 0.6, routing: 1 } },
    ] },
  { name: 'Tremolo Gate', description: 'Fast tremolo + auto-panner — rhythmic gating', tags: ['Modulation', 'Creative'], gainCompensationDb: -1.5,
    effects: [
      { category: 'tonejs', type: 'Tremolo', enabled: true, wet: 70, parameters: { frequency: 8, depth: 0.8 } },
      { category: 'tonejs', type: 'AutoPanner', enabled: true, wet: 40, parameters: { frequency: 2 } },
    ] },
  { name: 'Wah Sweep', description: 'Auto-wah + phaser — funky envelope filter', tags: ['Modulation', 'Creative'], gainCompensationDb: -2.6,
    effects: [
      { category: 'tonejs', type: 'AutoWah', enabled: true, wet: 65, parameters: { baseFrequency: 300, octaves: 4, sensitivity: -20, Q: 4 } },
      { category: 'tonejs', type: 'Phaser', enabled: true, wet: 20, parameters: { frequency: 0.5, octaves: 3, baseFrequency: 500, Q: 4 } },
    ] },

  // ═══ AMBIENT ═══
  { name: 'Ambient Space', description: 'Long reverb + ping-pong — infinite soundscape', tags: ['Ambient', 'Space'], gainCompensationDb: 1,
    effects: [
      { category: 'tonejs', type: 'Reverb', enabled: true, wet: 50, parameters: { decay: 6, preDelay: 0.06 } },
      { category: 'tonejs', type: 'PingPongDelay', enabled: true, wet: 30, parameters: { time: 0.4, feedback: 0.5, bpmSync: 1, syncDivision: '1/4d' } },
    ] },
  { name: 'Dreamy Haze', description: 'Chorus + reverb + LP filter — soft and floaty', tags: ['Ambient', 'Space'],
    effects: [
      { category: 'tonejs', type: 'Chorus', enabled: true, wet: 35, parameters: { frequency: 0.3, depth: 0.5 } },
      { category: 'tonejs', type: 'Reverb', enabled: true, wet: 55, parameters: { decay: 6, preDelay: 0.08 } },
      { category: 'tonejs', type: 'Filter', enabled: true, wet: 100, parameters: { frequency: 5000, type: 'lowpass', Q: 0.5 } },
    ] },
  { name: 'Underwater', description: 'Deep LP filter + chorus + reverb — submerged', tags: ['Ambient', 'Texture'],
    effects: [
      { category: 'tonejs', type: 'Filter', enabled: true, wet: 100, parameters: { frequency: 1200, type: 'lowpass', Q: 2 } },
      { category: 'tonejs', type: 'Chorus', enabled: true, wet: 40, parameters: { frequency: 0.4, depth: 0.6 } },
      { category: 'tonejs', type: 'Reverb', enabled: true, wet: 50, parameters: { decay: 4, preDelay: 0.03 } },
    ] },
  { name: 'Frozen', description: 'Plate + pitch shift + delay — glacial, crystalline', tags: ['Ambient', 'Texture'], gainCompensationDb: 1.3,
    effects: [
      { category: 'tonejs', type: 'PitchShift', enabled: true, wet: 20, parameters: { pitch: 12, windowSize: 0.1, delayTime: 0, feedback: 0.1 } },
      { category: 'wasm', type: 'MVerb', enabled: true, wet: 60, parameters: { damping: 0.2, density: 0.9, bandwidth: 0.4, decay: 0.9, predelay: 0.05, size: 1.0, gain: 1.0, mix: 1, earlyMix: 0.2 } },
      { category: 'tonejs', type: 'FeedbackDelay', enabled: true, wet: 25, parameters: { time: 0.5, feedback: 0.55 } },
    ] },
  { name: '*Wave Landscape', description: 'Shimmer + ambient delay — complete *wave bus', tags: ['Ambient', 'Genre'], gainCompensationDb: 3.8,
    effects: [
      { category: 'wasm', type: 'ShimmerReverb', enabled: true, wet: 60, parameters: { decay: 78, shimmer: 55, pitch: 12, damping: 45, size: 75, predelay: 25, modRate: 25, modDepth: 15 } },
      { category: 'tonejs', type: 'AmbientDelay', enabled: true, wet: 30, parameters: { time: 500, feedback: 40, taps: 2, filterType: 'lowpass', filterFreq: 2000, filterQ: 1.2, modRate: 20, modDepth: 10, stereoSpread: 60, diffusion: 30 } },
    ] },
  { name: 'Crystal Castles Void', description: 'Shimmer + tape degradation — noisy, ethereal', tags: ['Ambient', 'Lo-Fi', 'Genre'], gainCompensationDb: 4.3,
    effects: [
      { category: 'wasm', type: 'ShimmerReverb', enabled: true, wet: 30, parameters: { decay: 70, shimmer: 35, pitch: 12, damping: 50, size: 70, predelay: 10, modRate: 35, modDepth: 25 } },
      { category: 'tonejs', type: 'TapeDegradation', enabled: true, wet: 30, parameters: { wow: 40, flutter: 30, hiss: 25, dropouts: 10, saturation: 20, toneShift: 25 } },
    ] },

  // ═══ TEXTURE ═══
  { name: 'Radiowave', description: 'Bandpass + bit-crush + tremolo — AM radio', tags: ['Texture', 'Lo-Fi'], gainCompensationDb: 2.1,
    effects: [
      { category: 'tonejs', type: 'Filter', enabled: true, wet: 100, parameters: { frequency: 2000, type: 'bandpass', Q: 3 } },
      { category: 'tonejs', type: 'BitCrusher', enabled: true, wet: 20, parameters: { bits: 10 } },
      { category: 'tonejs', type: 'Tremolo', enabled: true, wet: 15, parameters: { frequency: 0.2, depth: 0.3 } },
    ] },
  { name: 'Haunted', description: 'Pitch shift down + spring + distortion — horror', tags: ['Texture', 'Creative'], gainCompensationDb: 0.9,
    effects: [
      { category: 'tonejs', type: 'PitchShift', enabled: true, wet: 30, parameters: { pitch: -5, windowSize: 0.08, delayTime: 0.05, feedback: 0.2 } },
      { category: 'wasm', type: 'SpringReverb', enabled: true, wet: 40, parameters: { decay: 0.7, damping: 0.3, tension: 0.6, mix: 1, drip: 0.8, diffusion: 0.5 } },
      { category: 'tonejs', type: 'Distortion', enabled: true, wet: 15, parameters: { drive: 0.2 } },
    ] },
  { name: 'Cosmic', description: 'Frequency shifter + delay + reverb — alien', tags: ['Texture', 'Creative'], gainCompensationDb: 1.2,
    effects: [
      // 7 Hz, not 50: the shifted copy beats against the dry at the shift rate - 50 Hz
      // was a rough flutter the owner heard as "microstutters" (2026-09-30); 7 Hz swirls.
      { category: 'tonejs', type: 'FrequencyShifter', enabled: true, wet: 35, parameters: { frequency: 7 } },
      { category: 'tonejs', type: 'PingPongDelay', enabled: true, wet: 35, parameters: { time: 0.3, feedback: 0.5 } },
      { category: 'tonejs', type: 'Reverb', enabled: true, wet: 40, parameters: { decay: 5, preDelay: 0.04 } },
    ] },
  { name: 'Rain Ambience', description: 'Tumult rain noise — subtle rain texture', tags: ['Texture', 'Ambient'],
    effects: [
      { category: 'wasm', type: 'Tumult', enabled: true, wet: 30, parameters: { noiseGain: -18, mix: 0.3, noiseMode: 0, sourceMode: 0, switchBranch: 0, duckThreshold: -25, duckAttack: 0, duckRelease: 20, followThreshold: -20, followAttack: 0, followRelease: 15, followAmount: 0.5, clipAmount: 0.3, hpEnable: 1, hpFreq: 400, hpQ: 0.7, peak1Enable: 0, peak1Type: 0, peak1Freq: 20, peak1Gain: 0, peak1Q: 0.7, peak2Enable: 0, peak2Freq: 600, peak2Gain: 0, peak2Q: 1, peak3Enable: 0, peak3Type: 1, peak3Freq: 2500, peak3Gain: 0, peak3Q: 1, lpEnable: 1, lpFreq: 6000, lpQ: 0.7, sampleIndex: 0, playerStart: 0, playerEnd: 1, playerFade: 0.01, playerGain: 0 } },
    ] },

  // ═══ GRIT ═══
  { name: 'Industrial', description: 'Harsh distortion + hard compression', tags: ['Grit', 'Loud'], gainCompensationDb: -2.2,
    effects: [
      { category: 'tonejs', type: 'Distortion', enabled: true, wet: 50, parameters: { drive: 0.65 } },
      { category: 'tonejs', type: 'Compressor', enabled: true, wet: 100, parameters: { threshold: -10, ratio: 8, attack: 0.001, release: 0.08 } },
      { category: 'tonejs', type: 'EQ3', enabled: true, wet: 100, parameters: { low: 1.5, mid: 1.0, high: 2.0 } },
    ] },
  { name: 'Fuzz Box', description: 'Thick fuzzy saturation — gritty warmth with bite', tags: ['Grit'], gainCompensationDb: 1.6,
    effects: [
      { category: 'tonejs', type: 'TapeSaturation', enabled: true, wet: 50, parameters: { drive: 55, tone: 6000 } },
      { category: 'tonejs', type: 'Filter', enabled: true, wet: 100, parameters: { frequency: 5500, type: 'lowpass', Q: 0.8 } },
      { category: 'tonejs', type: 'Compressor', enabled: true, wet: 100, parameters: { threshold: -14, ratio: 3, attack: 0.005, release: 0.12 } },
    ] },

  // ═══ CREATIVE ═══
  { name: 'Frozen Texture', description: 'Granular freeze — capture a moment', tags: ['Creative', 'Ambient'],
    effects: [
      { category: 'wasm', type: 'GranularFreeze', enabled: true, wet: 100, parameters: { freeze: 0, grainSize: 80, density: 12, scatter: 40, pitch: 0, spray: 25, shimmer: 15, stereoWidth: 70, feedback: 0, captureLen: 500, attack: 5, release: 40, thru: 1 } },
    ] },
  { name: 'Granular Cloud', description: 'Freeze moments into evolving textures', tags: ['Creative', 'Ambient'],
    effects: [
      { category: 'wasm', type: 'GranularFreeze', enabled: true, wet: 100, parameters: { freeze: 0, grainSize: 80, density: 12, scatter: 40, pitch: 0, spray: 25, shimmer: 20, stereoWidth: 70, feedback: 10, captureLen: 600, attack: 5, release: 40, thru: 0 } },
    ] },
  { name: 'Tape Delay Machine', description: 'Full tape delay with saturation, wow, flutter', tags: ['Creative', 'Delay', 'Lo-Fi'], gainCompensationDb: -2.6,
    effects: [
      { category: 'wasm', type: 'TapeDelay', enabled: true, wet: 50, parameters: { delayTime: 0.375, feedback: 0.5, mix: 0.75, toneFreq: 3000, drive: 0.3, wowRate: 0.5, wowDepth: 0.15, flutterRate: 5, flutterDepth: 0.1 } },
    ] },

  // ═══ COMPRESSION ═══
  { name: 'Parallel Crush', description: 'Heavy parallel compression — drums, full mix', tags: ['Compression', 'Drums'], gainCompensationDb: -0.5,
    effects: [
      { category: 'tonejs', type: 'Compressor', enabled: true, wet: 100, parameters: { threshold: -30, ratio: 20, attack: 0.003, release: 0.1 } },
    ] },
  { name: 'Glue Bus', description: 'Gentle bus compression — cohesion', tags: ['Compression', 'Clean'], gainCompensationDb: 1.7,
    effects: [
      { category: 'tonejs', type: 'Compressor', enabled: true, wet: 100, parameters: { threshold: -18, ratio: 4, attack: 0.01, release: 0.25 } },
    ] },

  // ═══ DELAY ═══
  { name: 'Ambient Echo', description: 'Filtered darkening delay — ambient, *wave', tags: ['Delay', 'Ambient'], gainCompensationDb: 2.5,
    effects: [
      { category: 'tonejs', type: 'AmbientDelay', enabled: true, wet: 60, parameters: { time: 375, feedback: 55, taps: 2, filterType: 'lowpass', filterFreq: 2500, filterQ: 1.5, modRate: 25, modDepth: 15, stereoSpread: 50, diffusion: 25 } },
    ] },
  { name: 'Tape Echo', description: 'Warm tape delay with wow/flutter — dub, lo-fi', tags: ['Delay', 'Dub', 'Dub Echo', 'Lo-Fi'], gainCompensationDb: 3.5,
    effects: [
      { category: 'wasm', type: 'RETapeEcho', enabled: true, wet: 60, parameters: { mode: 3, repeatRate: 0.45, intensity: 0.55, echoVolume: 0.8, wow: 0.15, flutter: 0.1, dirt: 0.2, inputBleed: 0, loopAmount: 0, playheadFilter: 1 } },
    ] },
  { name: 'Stereo Ping Pong', description: 'Bouncing L/R delay — wide stereo', tags: ['Delay', 'Wide'],
    effects: [
      { category: 'tonejs', type: 'PingPongDelay', enabled: true, wet: 60, parameters: { time: 0.25, feedback: 0.45 } },
    ] },
  { name: 'Space Echo', description: 'Roland RE-201 multi-head — psychedelic, dub', tags: ['Delay', 'Dub', 'Dub Echo', 'Space'], gainCompensationDb: 4.8,
    effects: [
      { category: 'tonejs', type: 'SpaceEcho', enabled: true, wet: 60, parameters: { mode: 3, rate: 350, intensity: 0.55, echoVolume: 0.8, reverbVolume: 0.3, bass: 0.5, treble: 0.6 } },
    ] },
  { name: 'RE-201 King Tubby', description: 'Full RE-201 model — warm tape + spring, all 3 heads', tags: ['Delay', 'Dub', 'Dub Echo', 'Dub Reverb', 'Space'], gainCompensationDb: 0.1,
    effects: [
      { category: 'wasm', type: 'RE201', enabled: true, wet: 55, parameters: { bass: 0.8, treble: 0.25, delayMode: 7, repeatRate: 0.25, intensity: 0.72, echoVolume: 0.9, reverbVolume: 0.55, inputLevel: 1.2 } },
    ] },
  { name: 'RE-201 Spring Only', description: 'RE-201 spring reverb tank — no delay, pure metal splash', tags: ['Reverb', 'Dub', 'Dub Reverb', 'Space'], gainCompensationDb: 5.6,
    effects: [
      { category: 'wasm', type: 'RE201', enabled: true, wet: 50, parameters: { delayMode: 0, reverbVolume: 0.8, bass: 0.5, treble: 0.6 } },
    ] },
  { name: 'RE-201 Runaway', amigaCurve: 'amiga-restoration', description: 'RE-201 near-runaway feedback — Lee Perry madness', tags: ['Delay', 'Dub', 'Dub Echo', 'Dub Siren', 'Creative'], gainCompensationDb: -16.6,
    effects: [
      { category: 'wasm', type: 'RE201', enabled: true, wet: 60, parameters: { bass: 0.75, treble: 0.4, delayMode: 10, repeatRate: 0.35, intensity: 0.82, echoVolume: 0.95, reverbVolume: 0.7, inputLevel: 1.8 } },
    ] },
  { name: 'Dub Plate Special', description: 'Tape delay with saturation — warm wobbling echoes', tags: ['Delay', 'Dub', 'Dub Echo', 'Lo-Fi'], gainCompensationDb: -4.2,
    effects: [
      { category: 'wasm', type: 'AnotherDelay', enabled: true, wet: 55, parameters: { delayTime: 500, feedback: 0.75, gain: 1.5, lowpass: 2800, highpass: 180, flutterFreq: 2.5, flutterDepth: 0.04, wowFreq: 0.2, wowDepth: 0.015, reverbEnabled: 1, roomSize: 0.65, damping: 0.4, width: 1 } },
    ] },
  { name: 'Midnight Dub Delay', description: 'Dark tape delay — deep filtering, heavy reverb wash', tags: ['Delay', 'Dub', 'Dub Echo', 'Dub Reverb'], gainCompensationDb: -1.3,
    effects: [
      { category: 'wasm', type: 'AnotherDelay', enabled: true, wet: 50, parameters: { delayTime: 600, feedback: 0.7, gain: 1.3, lowpass: 1800, highpass: 250, flutterFreq: 2, flutterDepth: 0.04, wowFreq: 0.1, wowDepth: 0.02, reverbEnabled: 1, roomSize: 0.7, damping: 0.25, width: 1 } },
    ] },
  { name: 'RE-201 + Dattorro', description: 'RE-201 tape echo into metallic plate — massive dub wash', tags: ['Delay', 'Reverb', 'Dub', 'Dub Echo', 'Dub Reverb', 'Creative'], gainCompensationDb: 4.9,
    effects: [
      { category: 'wasm', type: 'RE201', enabled: true, wet: 50, parameters: { bass: 0.7, treble: 0.3, delayMode: 7, repeatRate: 0.3, intensity: 0.65, echoVolume: 0.8, reverbVolume: 0.3, inputLevel: 1.1 } },
      { category: 'wasm', type: 'DattorroPlate', enabled: true, wet: 35, parameters: { predelay: 0.12, preFilter: 0.65, inputDiffusion: 0.78, decayDiffusion: 0.55, decay: 0.82, damping: 0.25 } },
    ] },

  // ═══ NEURAL ═══
  { name: 'Princeton Glow', description: 'Fender Princeton — shimmery tube warmth', tags: ['Neural', 'Warm', 'Amp'], gainCompensationDb: 4.4,
    effects: [
      { category: 'neural', type: 'Neural', enabled: true, wet: 25, neuralModelIndex: 14, parameters: { drive: 20, level: 100, presence: 50 } },
      { category: 'tonejs', type: 'Compressor', enabled: true, wet: 100, parameters: { threshold: -16, ratio: 2.5, attack: 0.015, release: 0.25 } },
    ] },
  { name: 'Blackstar Clean', description: 'Blackstar HT40 clean — British tube console', tags: ['Neural', 'Warm', 'Amp'], gainCompensationDb: 3.1,
    effects: [
      { category: 'neural', type: 'Neural', enabled: true, wet: 20, neuralModelIndex: 10, parameters: { drive: 15, level: 100, presence: 55 } },
      { category: 'tonejs', type: 'EQ3', enabled: true, wet: 100, parameters: { low: 1, mid: 0.5, high: 0.5 } },
      { category: 'tonejs', type: 'Compressor', enabled: true, wet: 100, parameters: { threshold: -16, ratio: 2.5, attack: 0.015, release: 0.25 } },
    ] },
  { name: 'Tube Screamer Glue', description: 'TS808 low gain — mid-hump saturation glue', tags: ['Neural', 'Warm'], gainCompensationDb: 3.3,
    effects: [
      { category: 'neural', type: 'Neural', enabled: true, wet: 18, neuralModelIndex: 6, parameters: { drive: 20, tone: 55, level: 100 } },
      { category: 'tonejs', type: 'Compressor', enabled: true, wet: 100, parameters: { threshold: -15, ratio: 3, attack: 0.01, release: 0.2 } },
    ] },
  { name: 'Sovtek Warmth', description: 'Sovtek 50 + tape — thick Russian tube harmonics', tags: ['Neural', 'Warm'], gainCompensationDb: 3.9, effects: [
      { category: 'neural', type: 'Neural', enabled: true, wet: 22, neuralModelIndex: 25, parameters: { drive: 35, level: 100, presence: 45 } },
      { category: 'wasm', type: 'TapeSimulator', enabled: true, wet: 20, parameters: { drive: 20, character: 30, bias: 45, shame: 10, hiss: 3, speed: 1 } },
      { category: 'tonejs', type: 'Compressor', enabled: true, wet: 100, parameters: { threshold: -16, ratio: 2.5, attack: 0.015, release: 0.25 } },
    ] },
  { name: 'Filmosound Master', description: 'Filmosound projector amp — unique vintage', tags: ['Neural', 'Vinyl'], gainCompensationDb: 3.9,
    effects: [
      { category: 'neural', type: 'Neural', enabled: true, wet: 30, neuralModelIndex: 29, parameters: { drive: 25, level: 100, presence: 40 } },
      { category: 'tonejs', type: 'EQ3', enabled: true, wet: 100, parameters: { low: 2, mid: 1, high: -1 } },
      { category: 'tonejs', type: 'Compressor', enabled: true, wet: 100, parameters: { threshold: -18, ratio: 2, attack: 0.02, release: 0.3 } },
    ] },

  // ═══ AMP ═══
  { name: 'Clean Fender', description: 'Princeton clean — sparkling tube shimmer', tags: ['Amp', 'Guitar'], gainCompensationDb: 2.6,
    effects: [
      { category: 'neural', type: 'Neural', enabled: true, wet: 80, neuralModelIndex: 14, parameters: { drive: 25, level: 85, presence: 55 } },
      { category: 'wasm', type: 'SpringReverb', enabled: true, wet: 25, parameters: { decay: 0.4, damping: 0.5, tension: 0.4, mix: 1, drip: 0.3, diffusion: 0.6 } },
    ] },
  { name: 'Crunch Marshall', description: 'Blackstar HT40 clean driven — British crunch', tags: ['Amp', 'Guitar'],
    effects: [
      { category: 'neural', type: 'Neural', enabled: true, wet: 80, neuralModelIndex: 10, parameters: { drive: 55, level: 75, presence: 50 } },
      { category: 'tonejs', type: 'EQ3', enabled: true, wet: 100, parameters: { low: 1.5, mid: 0.5, high: -0.5 } },
    ] },
  { name: 'High Gain Mesa', description: 'Splawn OD high gain — tight modern crunch', tags: ['Amp', 'Guitar', 'Loud'], gainCompensationDb: 3.5,
    effects: [
      { category: 'neural', type: 'Neural', enabled: true, wet: 80, neuralModelIndex: 12, parameters: { drive: 40, level: 75, presence: 45 } },
      { category: 'tonejs', type: 'Compressor', enabled: true, wet: 100, parameters: { threshold: -14, ratio: 4, attack: 0.003, release: 0.1 } },
    ] },
  { name: 'Dumble Lead', description: 'Dumble — smooth singing lead tones', tags: ['Amp', 'Guitar'], gainCompensationDb: -0.7,
    effects: [
      { category: 'neural', type: 'Neural', enabled: true, wet: 85, neuralModelIndex: 15, parameters: { drive: 65, level: 80, presence: 50 } },
      { category: 'tonejs', type: 'FeedbackDelay', enabled: true, wet: 20, parameters: { time: 0.35, feedback: 0.3 } },
      { category: 'wasm', type: 'MVerb', enabled: true, wet: 20, parameters: { damping: 0.4, density: 0.6, bandwidth: 0.6, decay: 0.4, predelay: 0.02, size: 0.5, gain: 1.0, mix: 1, earlyMix: 0.5 } },
    ] },
  { name: 'Sovtek Doom', description: 'Sovtek 50 + DOD — massive Russian tube doom', tags: ['Amp', 'Guitar', 'Loud'],
    effects: [
      { category: 'neural', type: 'Neural', enabled: true, wet: 85, neuralModelIndex: 27, parameters: { drive: 60, level: 85, presence: 40 } },
      { category: 'tonejs', type: 'EQ3', enabled: true, wet: 100, parameters: { low: 2.0, mid: 0.5, high: -1.0 } },
    ] },
  { name: 'BadCat Jazz', description: 'BadCat 50 clean — warm round jazz tones', tags: ['Amp', 'Guitar'], gainCompensationDb: 2.2,
    effects: [
      { category: 'neural', type: 'Neural', enabled: true, wet: 60, neuralModelIndex: 23, parameters: { drive: 10, level: 70, presence: 35 } },
      { category: 'tonejs', type: 'Chorus', enabled: true, wet: 15, parameters: { frequency: 0.3, depth: 0.2 } },
      { category: 'wasm', type: 'MVerb', enabled: true, wet: 30, parameters: { damping: 0.3, density: 0.7, bandwidth: 0.5, decay: 0.5, predelay: 0.03, size: 0.6, gain: 1.0, mix: 1, earlyMix: 0.4 } },
    ] },
  { name: 'El Coyote Blues', description: 'El Coyote crunch + spring + tremolo — desert blues', tags: ['Amp', 'Guitar'],
    effects: [
      { category: 'neural', type: 'Neural', enabled: true, wet: 80, neuralModelIndex: 31, parameters: { drive: 45, level: 85, presence: 50 } },
      { category: 'tonejs', type: 'Tremolo', enabled: true, wet: 25, parameters: { frequency: 4, depth: 0.4 } },
      { category: 'wasm', type: 'SpringReverb', enabled: true, wet: 25, parameters: { decay: 0.5, damping: 0.4, tension: 0.5, mix: 1, drip: 0.5, diffusion: 0.6 } },
    ] },

  // ═══ GUITAR ═══
  { name: 'ENGL Metal', description: 'ENGL E645 — tight European metal', tags: ['Guitar', 'Amp', 'Loud'], gainCompensationDb: 1.7,
    effects: [
      { category: 'neural', type: 'Neural', enabled: true, wet: 85, neuralModelIndex: 28, parameters: { drive: 55, level: 80, presence: 55 } },
      { category: 'tonejs', type: 'Compressor', enabled: true, wet: 100, parameters: { threshold: -14, ratio: 4, attack: 0.003, release: 0.1 } },
      { category: 'tonejs', type: 'EQ3', enabled: true, wet: 100, parameters: { low: 1.5, mid: 0.5, high: -0.5 } },
    ] },
  { name: 'TS9 + Spring', description: 'Tube Screamer + spring — blues/rock pedalboard', tags: ['Guitar'], gainCompensationDb: 1.6,
    effects: [
      { category: 'neural', type: 'Neural', enabled: true, wet: 70, neuralModelIndex: 0, parameters: { drive: 50, tone: 55, level: 85 } },
      { category: 'wasm', type: 'SpringReverb', enabled: true, wet: 30, parameters: { decay: 0.5, damping: 0.4, tension: 0.5, mix: 1, drip: 0.5, diffusion: 0.6 } },
    ] },
  { name: 'Big Muff Doom', description: 'Big Muff V6 + massive reverb — fuzzy doom', tags: ['Guitar', 'Loud'], gainCompensationDb: -1.2,
    effects: [
      // The Big Muff V6 capture is the pedal at Tone 3 (dark): measured 2026-09-30,
      // 2-8 kHz 9-17 dB down, lows +6 dB - "sounds like it's stuck in a jar".
      // Tone 90 / treble 70 / bass 40 gives the Muff's scooped shape back: lows
      // +3, 2 kHz scoop, 4-8 kHz within 3 dB.
      { category: 'neural', type: 'Neural', enabled: true, wet: 85, neuralModelIndex: 36, parameters: { drive: 70, tone: 90, treble: 70, bass: 40, level: 80 } },
      { category: 'tonejs', type: 'EQ3', enabled: true, wet: 100, parameters: { low: 2.0, mid: 0.5, high: -0.5 } },
      { category: 'tonejs', type: 'Reverb', enabled: true, wet: 35, parameters: { decay: 5, preDelay: 0.04 } },
    ] },
  { name: 'RAT + Delay', description: 'ProCo RAT + delay — aggressive post-punk', tags: ['Guitar', 'Grit'], gainCompensationDb: 1.1,
    effects: [
      { category: 'neural', type: 'Neural', enabled: true, wet: 80, neuralModelIndex: 4, parameters: { drive: 60, tone: 50, level: 80 } },
      { category: 'tonejs', type: 'FeedbackDelay', enabled: true, wet: 30, parameters: { time: 0.35, feedback: 0.45 } },
    ] },
  { name: 'Revv G3 Chug', description: 'Revv G3 — modern metal chug machine', tags: ['Guitar', 'Loud'], gainCompensationDb: 2.5,
    effects: [
      { category: 'neural', type: 'Neural', enabled: true, wet: 85, neuralModelIndex: 7, parameters: { drive: 70, tone: 55, level: 80 } },
      { category: 'tonejs', type: 'Compressor', enabled: true, wet: 100, parameters: { threshold: -10, ratio: 6, attack: 0.002, release: 0.08 } },
    ] },
  { name: 'Goat + Leslie', description: 'Goat fuzz + Leslie rotary — psychedelic swirl', tags: ['Guitar', 'Modulation'], gainCompensationDb: 1.5,
    effects: [
      { category: 'neural', type: 'Neural', enabled: true, wet: 75, neuralModelIndex: 33, parameters: { drive: 55, tone: 50, level: 85 } },
      { category: 'wasm', type: 'Leslie', enabled: true, wet: 45, parameters: { speed: 1.0, hornRate: 6.8, drumRate: 5.9, hornDepth: 0.7, drumDepth: 0.5, doppler: 0.6, width: 0.8, acceleration: 0.5 } },
    ] },
  { name: 'Aguilar Bass Grit', description: 'Aguilar Agro + compressor — punchy bass', tags: ['Guitar', 'Bass'], gainCompensationDb: 2.1,
    effects: [
      { category: 'neural', type: 'Neural', enabled: true, wet: 70, neuralModelIndex: 21, parameters: { drive: 45, tone: 55, level: 85 } },
      { category: 'tonejs', type: 'Compressor', enabled: true, wet: 100, parameters: { threshold: -14, ratio: 4, attack: 0.005, release: 0.12 } },
      { category: 'tonejs', type: 'EQ3', enabled: true, wet: 100, parameters: { low: 2.0, mid: 0.5, high: 0.0 } },
    ] },

  // ═══ RETRO HARDWARE — AMIGA CLUB ═══
  { name: 'Paula Punchline', description: 'Ultimate Amiga club preset — bass lift, tape warmth, punchy glue', tags: ['Amiga', 'Loud', 'Bass'], gainCompensationDb: -2.9,
    effects: [
      { category: 'tonejs', type: 'EQ3', enabled: true, wet: 100, parameters: { low: 9.0, mid: -1.0, high: 1.0, lowFrequency: 90, highFrequency: 6000 } },
      { category: 'tonejs', type: 'TapeSaturation', enabled: true, wet: 25, parameters: { drive: 35, tone: 10000 } },
      { category: 'tonejs', type: 'Compressor', enabled: true, wet: 100, parameters: { threshold: -20, ratio: 3, attack: 0.05, release: 0.1, knee: 6 } },
    ] },
  { name: 'Amiga Bass Cannon', amigaCurve: 'amiga-sub-air', description: 'Thunderous 8-bit bass — sub enhancement, saturation, heavy compression', tags: ['Amiga', 'Bass', 'Loud'], gainCompensationDb: -5.4,
    effects: [
      { category: 'wasm', type: 'BassEnhancer', enabled: true, wet: 100, parameters: { frequency: 80, amount: 0.7, drive: 0.3, mix: 0.6 } },
      { category: 'tonejs', type: 'TapeSaturation', enabled: true, wet: 70, parameters: { drive: 75, tone: 8000 } },
      { category: 'tonejs', type: 'Compressor', enabled: true, wet: 100, parameters: { threshold: -22, ratio: 6, attack: 0.08, release: 0.12, knee: 6 } },
      { category: 'tonejs', type: 'EQ3', enabled: true, wet: 100, parameters: { low: 10.0, mid: -0.5, high: -1.0, lowFrequency: 80, highFrequency: 5000 } },
    ] },
  { name: 'Tracker Dance Floor', description: 'ProTracker rave — aggressive compression, bass, hihat sizzle', tags: ['Amiga', 'DJ', 'Loud'], gainCompensationDb: -2,
    effects: [
      { category: 'tonejs', type: 'EQ3', enabled: true, wet: 100, parameters: { low: 10.0, mid: -0.5, high: -0.5, lowFrequency: 100, highFrequency: 8000 } },
      { category: 'wasm', type: 'Exciter', enabled: true, wet: 100, parameters: { frequency: 7500, amount: 0.6, blend: 0.5, ceil: 16000 } },
      { category: 'tonejs', type: 'Compressor', enabled: true, wet: 100, parameters: { threshold: -26, ratio: 8, attack: 0.04, release: 0.1, knee: 6 } },
      { category: 'tonejs', type: 'TapeSaturation', enabled: true, wet: 10, parameters: { drive: 30, tone: 10000 } },
    ] },
  { name: "Paula's Revenge", description: 'Maximum energy — exciter, bass boost, hard limiting, tape grit', tags: ['Amiga', 'Loud', 'Grit'], gainCompensationDb: -2.7,
    effects: [
      { category: 'wasm', type: 'BassEnhancer', enabled: true, wet: 100, parameters: { frequency: 90, amount: 0.85, drive: 0.4, mix: 0.7 } },
      { category: 'tonejs', type: 'EQ3', enabled: true, wet: 100, parameters: { low: 10.0, mid: 0.0, high: 0.0, lowFrequency: 100, highFrequency: 6000 } },
      { category: 'wasm', type: 'Exciter', enabled: true, wet: 100, parameters: { frequency: 7000, amount: 0.55, blend: 0.5, ceil: 16000 } },
      { category: 'tonejs', type: 'TapeSaturation', enabled: true, wet: 15, parameters: { drive: 35, tone: 9000 } },
      { category: 'tonejs', type: 'Compressor', enabled: true, wet: 100, parameters: { threshold: -16, ratio: 8, attack: 0.003, release: 0.1, knee: 6 } },
      { category: 'wasm', type: 'Limiter', enabled: true, wet: 100, parameters: { threshold: -2, ceiling: -0.3, attack: 1, release: 50, lookahead: 5, knee: 0 } },
    ] },
  { name: 'Amiga Tape Warmth', description: 'Vintage club warmth — tape sim, gentle compression, soft rolloff', tags: ['Amiga', 'Warm', 'Vinyl'], gainCompensationDb: 1.9,
    effects: [
      { category: 'wasm', type: 'TapeSimulator', enabled: true, wet: 40, parameters: { drive: 30, character: 40, bias: 50, shame: 15, hiss: 3, speed: 1 } },
      { category: 'tonejs', type: 'EQ3', enabled: true, wet: 100, parameters: { low: 2, mid: 0.5, high: -1.5 } },
      { category: 'tonejs', type: 'Compressor', enabled: true, wet: 100, parameters: { threshold: -18, ratio: 2.5, attack: 0.015, release: 0.25 } },
    ] },
  { name: 'Paula Dub Sirens', description: 'Amiga dub — space echo, spring tank, heavy subs', tags: ['Amiga', 'Dub', 'Dub Siren', 'Dub Echo', 'Bass'], gainCompensationDb: 2.1,
    effects: [
      { category: 'wasm', type: 'BassEnhancer', enabled: true, wet: 100, parameters: { frequency: 60, amount: 0.8, drive: 0.2, mix: 0.6 } },
      { category: 'tonejs', type: 'Compressor', enabled: true, wet: 100, parameters: { threshold: -16, ratio: 3.5, attack: 0.008, release: 0.18 } },
      // Echo repeats keep their bass (bass +8) and lose treble, and the sub EQ sits last so it lifts the repeats and the spring too.
      { category: 'tonejs', type: 'SpaceEcho', enabled: true, wet: 45, parameters: { mode: 4, rate: 300, intensity: 0.5, echoVolume: 0.7, reverbVolume: 0.2, bass: 8, treble: -8, bpmSync: 1, syncDivision: '1/4' } },
      { category: 'wasm', type: 'SpringReverb', enabled: true, wet: 35, parameters: { decay: 0.7, damping: 0.45, tension: 0.45, mix: 1, drip: 0.5, diffusion: 0.6 } },
      { category: 'tonejs', type: 'EQ3', enabled: true, wet: 100, parameters: { low: 12.0, mid: -3.0, high: -4.0, lowFrequency: 60, highFrequency: 5000 } },
    ] },
  { name: 'Amiga Multiband', amigaCurve: 'amiga-sub-air', description: 'Multiband control — tighten lows, scoop mids, open highs', tags: ['Amiga', 'Compression', 'Loud'], gainCompensationDb: -4.9,
    effects: [
      { category: 'wasm', type: 'MultibandComp', enabled: true, wet: 100, parameters: { lowCrossover: 200, highCrossover: 4000, lowThreshold: -18, midThreshold: -14, highThreshold: -12, lowRatio: 5, midRatio: 3, highRatio: 2.5, lowGain: 1.5, midGain: 0.7, highGain: 1.5 } },
      { category: 'tonejs', type: 'TapeSaturation', enabled: true, wet: 20, parameters: { drive: 30, tone: 12000 } },
    ] },

  // ═══ RETRO HARDWARE — AMIGA CHIPTUNE / EXOTIC ═══
  { name: 'Chipgold', description: 'Fat bass + harmonic sparkle — clean chip enhancement with sub weight', tags: ['Amiga', 'Clean', 'Bass'],
    effects: [
      { category: 'wasm', type: 'BassEnhancer', enabled: true, wet: 100, parameters: { frequency: 70, amount: 0.8, drive: 0.2, mix: 0.7 } },
      { category: 'tonejs', type: 'EQ3', enabled: true, wet: 100, parameters: { low: 7, mid: 1.5, high: 0.5, lowFrequency: 90, highFrequency: 5000 } },
      { category: 'wasm', type: 'Exciter', enabled: true, wet: 100, parameters: { frequency: 6000, amount: 0.5, blend: 0.45, ceil: 16000 } },
      { category: 'tonejs', type: 'Compressor', enabled: true, wet: 100, parameters: { threshold: -16, ratio: 2.5, attack: 0.015, release: 0.25 } },
      { category: 'wasm', type: 'MVerb', enabled: true, wet: 10, parameters: { damping: 0.5, density: 0.5, bandwidth: 0.7, decay: 0.25, predelay: 0.0, size: 0.35, gain: 1.0, mix: 1, earlyMix: 0.7 } },
    ] },
  { name: 'Paula Sings', amigaCurve: 'amiga-sub-air', description: '8-bit made gorgeous — fat low end, air restoration, tape warmth, space', tags: ['Amiga', 'Warm', 'Bass'], gainCompensationDb: -1.1,
    effects: [
      { category: 'wasm', type: 'BassEnhancer', enabled: true, wet: 100, parameters: { frequency: 85, amount: 0.5, drive: 0.2, mix: 0.45 } },
      { category: 'tonejs', type: 'EQ3', enabled: true, wet: 100, parameters: { low: 5.0, mid: 0.0, high: 6.0, lowFrequency: 120, highFrequency: 5000 } },
      { category: 'wasm', type: 'Exciter', enabled: true, wet: 100, parameters: { frequency: 5500, amount: 0.35, blend: 0.3, ceil: 16000 } },
      { category: 'tonejs', type: 'TapeSaturation', enabled: true, wet: 18, parameters: { drive: 20, tone: 12000 } },
      { category: 'tonejs', type: 'Compressor', enabled: true, wet: 100, parameters: { threshold: -18, ratio: 2.5, attack: 0.01, release: 0.2 } },
      { category: 'wasm', type: 'MVerb', enabled: true, wet: 15, parameters: { damping: 0.4, density: 0.6, bandwidth: 0.6, decay: 0.35, predelay: 0.015, size: 0.45, gain: 1.0, mix: 1, earlyMix: 0.6 } },
    ] },
  { name: 'Retro Arcade', description: 'Bass-heavy punchy chip — transient snap, mid-presence, energetic', tags: ['Amiga', 'Loud', 'Bass'], gainCompensationDb: -5.4,
    effects: [
      { category: 'tonejs', type: 'EQ3', enabled: true, wet: 100, parameters: { low: 12.0, mid: 0.0, high: 4.5, lowFrequency: 120, highFrequency: 3000 } },
      { category: 'wasm', type: 'TransientDesigner', enabled: true, wet: 100, parameters: { attack: 0.4, sustain: -0.15, output: 0.85 } },
      { category: 'tonejs', type: 'Compressor', enabled: true, wet: 100, parameters: { threshold: -16, ratio: 4, attack: 0.02, release: 0.1 } },
      { category: 'tonejs', type: 'TapeSaturation', enabled: true, wet: 10, parameters: { drive: 20, tone: 11000 } },
    ] },
  { name: 'Exotic Shimmer', description: 'Fat bottom + ethereal ascending reverb — TFMX/FC/Hippel ambient', tags: ['Amiga', 'Ambient', 'Bass'], gainCompensationDb: 3,
    effects: [
      { category: 'tonejs', type: 'EQ3', enabled: true, wet: 100, parameters: { low: 9.0, mid: 0.0, high: 0.5, lowFrequency: 150, highFrequency: 5000 } },
      { category: 'tonejs', type: 'Chorus', enabled: true, wet: 15, parameters: { frequency: 0.3, depth: 0.2 } },
      { category: 'tonejs', type: 'Compressor', enabled: true, wet: 100, parameters: { threshold: -18, ratio: 2, attack: 0.02, release: 0.3 } },
      { category: 'wasm', type: 'ShimmerReverb', enabled: true, wet: 40, parameters: { decay: 98, shimmer: 60, pitch: 12, damping: 40, size: 95, predelay: 20, modRate: 15, modDepth: 10 } },
    ] },

  // ═══ RETRO HARDWARE — AMIGA EQ (31-band curves for Paula sources) ═══
  // One graphic EQ each, the same curve on both channels, no limiter and no
  // widening: the curve is the preset. The make-up is minus the largest lift
  // the chain measures on third-octave noise (neighbouring bands add up: the
  // +5 dB sliders of Bass Boost measure +6.4 dB at 80 Hz), so the EQ gives
  // itself headroom and does not lean on a limiter.
  amigaEq('Amiga Restoration', 'amiga-restoration', 'Natural Paula repair: rumble out, a little 63-100 Hz body, harsh top softened', ['Amiga', 'Clean'], -2.5),
  amigaEq('Amiga Bass Boost', 'amiga-bass-boost', 'Weight for thin MOD basslines: 63-125 Hz up, low-mid mud down, hiss rolled off', ['Amiga', 'Bass'], -6.5),
  amigaEq('Amiga Techno / Rave', 'amiga-techno', 'Kick weight at 80-100 Hz and 2-3 kHz bite for stabs, mud cut, top tamed', ['Amiga', 'Genre'], -5),
  amigaEq('Amiga House', 'amiga-house', 'Round 80-125 Hz low end, boxy 400-500 Hz cut, piano and organ presence', ['Amiga', 'Genre'], -5),
  amigaEq('Amiga Breakbeat / Jungle', 'amiga-breakbeat', 'Sub line at 63-80 Hz and snare crack at 1.6-3 kHz for sampled breaks', ['Amiga', 'Genre'], -5),
  amigaEq('Amiga Chiptune / Game Music', 'amiga-chiptune', 'Chip and game music: lows tidied, midrange untouched, a little lead presence', ['Amiga', 'Clean'], -1.5),
  amigaEq('Amiga Warm Tape', 'amiga-warm-tape', 'Warm and dark: broad 80-160 Hz warmth, the top rolled off like a worn cassette', ['Amiga', 'Warm'], -3),
  amigaEq('Amiga Crisp / Clarity', 'amiga-clarity', 'Opens a muffled song: 160-400 Hz veil cut, 1.6-3 kHz detail lifted, top kept smooth', ['Amiga', 'Clean'], -3),

  // ═══ RETRO HARDWARE — C64 SID ═══
  { name: 'SID Shredder', description: 'SID as guitar lead — Mesa high gain, compression, spring reverb', tags: ['C64', 'Amp', 'Guitar'], gainCompensationDb: 1,
    effects: [
      { category: 'neural', type: 'Neural', enabled: true, wet: 45, neuralModelIndex: 12, parameters: { drive: 50, level: 80, presence: 55 } },
      { category: 'tonejs', type: 'Compressor', enabled: true, wet: 100, parameters: { threshold: -14, ratio: 4, attack: 0.003, release: 0.1 } },
      { category: 'wasm', type: 'SpringReverb', enabled: true, wet: 20, parameters: { decay: 0.45, damping: 0.4, tension: 0.5, mix: 1, drip: 0.4, diffusion: 0.6 } },
      { category: 'tonejs', type: 'EQ3', enabled: true, wet: 100, parameters: { low: 2.0, mid: 0.5, high: 0.5 } },
    ] },
  { name: 'SID Stadium', description: 'Epic SID — massive plate reverb, wide stereo, arena compression', tags: ['C64', 'Wide', 'Space'], gainCompensationDb: 0.9,
    effects: [
      { category: 'tonejs', type: 'EQ3', enabled: true, wet: 100, parameters: { low: 2.0, mid: 0.5, high: 1.5 } },
      { category: 'tonejs', type: 'Compressor', enabled: true, wet: 100, parameters: { threshold: -24, ratio: 3.5, attack: 0.008, release: 0.18, knee: 8 } },
      { category: 'wasm', type: 'MVerb', enabled: true, wet: 20, parameters: { damping: 0.35, density: 0.7, bandwidth: 0.6, decay: 0.55, predelay: 0.03, size: 0.8, gain: 1.0, mix: 1, earlyMix: 0.4 } },
      { category: 'tonejs', type: 'StereoWidener', enabled: true, wet: 100, parameters: { width: 0.65 } },
    ] },
  { name: 'SID Bass Machine', amigaCurve: 'amiga-bass-boost', description: 'SID bass made to pound — sub enhancement, saturation, tight compression', tags: ['C64', 'Bass', 'Loud'], gainCompensationDb: -3.4,
    effects: [
      { category: 'wasm', type: 'BassEnhancer', enabled: true, wet: 100, parameters: { frequency: 70, amount: 0.75, drive: 0.35, mix: 0.65 } },
      { category: 'tonejs', type: 'TapeSaturation', enabled: true, wet: 35, parameters: { drive: 45, tone: 7000 } },
      { category: 'tonejs', type: 'Compressor', enabled: true, wet: 100, parameters: { threshold: -22, ratio: 5, attack: 0.005, release: 0.1, knee: 6 } },
      { category: 'tonejs', type: 'EQ3', enabled: true, wet: 100, parameters: { low: 8.0, mid: 0.0, high: -0.5, lowFrequency: 70, highFrequency: 5000 } },
    ] },
  { name: 'SID Acid Trip', description: 'Psychedelic SID — phaser swirl, tape echo, plate reverb', tags: ['C64', 'Creative', 'Modulation'], gainCompensationDb: 2.1,
    effects: [
      { category: 'tonejs', type: 'BiPhase', enabled: true, wet: 30, parameters: { rateA: 0.25, depthA: 0.7, rateB: 2.5, depthB: 0.5, feedback: 0.45, routing: 0 } },
      { category: 'tonejs', type: 'SpaceEcho', enabled: true, wet: 30, parameters: { mode: 3, rate: 350, intensity: 0.5, echoVolume: 0.75, reverbVolume: 0.2, bpmSync: 1, syncDivision: '1/8' } },
      { category: 'wasm', type: 'MVerb', enabled: true, wet: 18, parameters: { damping: 0.35, density: 0.6, bandwidth: 0.5, decay: 0.5, predelay: 0.025, size: 0.65, gain: 1.0, mix: 1, earlyMix: 0.4 } },
      { category: 'tonejs', type: 'EQ3', enabled: true, wet: 100, parameters: { low: 2, mid: 0, high: 1 } },
    ] },
  { name: 'SID Raw Power', amigaCurve: 'amiga-bass-boost', description: 'Minimal SID authority — bass boost, hard compression, no frills', tags: ['C64', 'Loud', 'Compression'], gainCompensationDb: -1.8,
    effects: [
      { category: 'tonejs', type: 'EQ3', enabled: true, wet: 100, parameters: { low: 9.0, mid: 0.0, high: 0.5, lowFrequency: 100, highFrequency: 6000 } },
      { category: 'tonejs', type: 'Compressor', enabled: true, wet: 100, parameters: { threshold: -24, ratio: 8, attack: 0.02, release: 0.1, knee: 6 } },
      { category: 'tonejs', type: 'TapeSaturation', enabled: true, wet: 12, parameters: { drive: 30, tone: 11000 } },
    ] },
  { name: 'SID Crunch Box', description: 'Aggressive SID — Friedman BE-OD crunch, tight compression, presence', tags: ['C64', 'Grit', 'Amp'], gainCompensationDb: 2.2,
    effects: [
      { category: 'neural', type: 'Neural', enabled: true, wet: 35, neuralModelIndex: 9, parameters: { drive: 45, tone: 55, level: 100 } },
      { category: 'tonejs', type: 'EQ3', enabled: true, wet: 100, parameters: { low: 2.0, mid: 1.0, high: 1.5 } },
      { category: 'tonejs', type: 'Compressor', enabled: true, wet: 100, parameters: { threshold: -14, ratio: 4, attack: 0.004, release: 0.12 } },
    ] },
  { name: 'SID Neon Nights', description: 'Synthwave SID — chorus thickening, tube warmth, delay, wide stereo', tags: ['C64', 'Modulation', 'Wide'], gainCompensationDb: 3.2,
    effects: [
      { category: 'tonejs', type: 'Chorus', enabled: true, wet: 25, parameters: { frequency: 1.2, delayTime: 3.5, depth: 0.5 } },
      { category: 'tonejs', type: 'Chebyshev', enabled: true, wet: 8, parameters: { order: 2 } },
      { category: 'tonejs', type: 'Delay', enabled: true, wet: 20, parameters: { time: 0.375, feedback: 0.3 } },
      { category: 'tonejs', type: 'Compressor', enabled: true, wet: 100, parameters: { threshold: -16, ratio: 3, attack: 0.01, release: 0.2 } },
      { category: 'tonejs', type: 'StereoWidener', enabled: true, wet: 100, parameters: { width: 0.6 } },
    ] },
];

// ── Compatibility re-exports ────────────────────────────────────────────────

let _compatId = 0;
function withIds(effects: Omit<EffectConfig, 'id'>[]): EffectConfig[] {
  return effects.map(e => ({ ...e, id: `fxp-${_compatId++}` }) as EffectConfig);
}

/** @deprecated Use FxPreset and FX_PRESETS instead */
export type MasterFxPreset = { name: string; description: string; category: string; effects: Omit<EffectConfig, 'id'>[]; gainCompensationDb?: number };
/** @deprecated Use FX_PRESETS instead */
export const MASTER_FX_PRESETS: MasterFxPreset[] = FX_PRESETS.map(p => ({ name: p.name, description: p.description, category: p.tags[0], effects: p.effects, gainCompensationDb: p.gainCompensationDb }));

/** @deprecated */ export type InstrumentFxCategory = string;
/** @deprecated */ export type InstrumentFxPreset = { name: string; description: string; category: string; effects: Omit<EffectConfig, 'id'>[] };
/** @deprecated */ export const INSTRUMENT_FX_PRESETS: InstrumentFxPreset[] = FX_PRESETS.map(p => ({ name: p.name, description: p.description, category: p.tags[0], effects: p.effects }));

/** @deprecated */ export type ChannelFxPreset = { name: string; description: string; category: string; effects: EffectConfig[] };
/** @deprecated */ export const CHANNEL_FX_PRESETS: ChannelFxPreset[] = FX_PRESETS.map(p => ({ name: p.name, description: p.description, category: p.tags[0], effects: withIds(p.effects) }));

/** @deprecated */ export type SendBusPreset = { name: string; description: string; category: string; effects: EffectConfig[] };
/** @deprecated */ export const SEND_BUS_PRESETS: SendBusPreset[] = FX_PRESETS.map(p => ({ name: p.name, description: p.description, category: p.tags[0], effects: withIds(p.effects) }));

// ── Utility functions ───────────────────────────────────────────────────────

export function getPresetsByTag(tag: FxTag): FxPreset[] { return FX_PRESETS.filter(p => p.tags.includes(tag)); }

export function getPresetsByCategory(): Record<string, FxPreset[]> {
  const g: Record<string, FxPreset[]> = {};
  for (const p of FX_PRESETS) { const c = p.tags[0]; if (!g[c]) g[c] = []; g[c].push(p); }
  return g;
}

/** @deprecated */ export function getChannelFxPresetsByCategory(): Record<string, ChannelFxPreset[]> {
  const g: Record<string, ChannelFxPreset[]> = {};
  for (const p of CHANNEL_FX_PRESETS) { if (!g[p.category]) g[p.category] = []; g[p.category].push(p); }
  return g;
}

/** @deprecated */ export function getSendBusPresetsByCategory(): Record<string, SendBusPreset[]> {
  const g: Record<string, SendBusPreset[]> = {};
  for (const p of SEND_BUS_PRESETS) { if (!g[p.category]) g[p.category] = []; g[p.category].push(p); }
  return g;
}

export function getAllTags(): FxTag[] {
  const tags = new Set<FxTag>();
  for (const p of FX_PRESETS) for (const t of p.tags) tags.add(t);
  return Array.from(tags);
}
