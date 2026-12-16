/**
 * EQ presets for the master-FX EQ effects. A preset is one frequency-response
 * curve (shelves and bells); each EQ type samples that curve at its own band
 * layout. The result is a band list ({ param, value }[]) which is also the
 * keyframe payload shape for master FX automation (bands[]).
 */

import type { Fil4Params } from '@/engine/effects/Fil4EqEffect';

export type EqFilterShape = 'lowShelf' | 'highShelf' | 'bell';
export interface EqCurveFilter { shape: EqFilterShape; freq: number; gain: number; q?: number }
export interface EqPreset {
  id: string;
  label: string;
  filters: EqCurveFilter[];
  /** High-pass / low-pass corner for EQs that have them (EQ8Band). */
  hp?: number;
  lp?: number;
  /** An exact third-octave curve: dB at each GEQ31_FREQS band. Other EQ types read it by interpolation. */
  curve?: number[];
}
export interface EqBandValue { param: string; value: number }

/** EQ8Band frequency ranges: the clamps in eq8-wasm/EQ8BandWASM.cpp (eq8_set_*). A wider UI range is a dead zone. */
export const EQ8_FREQ_RANGES = {
  hpFreq: [20, 1000], lpFreq: [1000, 20000], lowShelfFreq: [20, 500], highShelfFreq: [2000, 20000],
  peak1Freq: [100, 2000], peak2Freq: [200, 5000], peak3Freq: [500, 10000], peak4Freq: [1000, 18000],
} as const satisfies Record<string, readonly [number, number]>;

export const GEQ31_FREQS = [20, 25, 31.5, 40, 50, 63, 80, 100, 125, 160, 200, 250, 315, 400, 500, 630, 800, 1000, 1250, 1600,
  2000, 2500, 3150, 4000, 5000, 6300, 8000, 10000, 12500, 16000, 20000];

/**
 * Curves for Amiga / Paula sources (8-bit samples, ~28 kHz mixing with imaging
 * above it, hard-panned channels). Shared rules of all eight: weight goes to
 * 50-125 Hz, never to 20-40 Hz (rumble and DC from 8-bit loops eat headroom);
 * 200-500 Hz mud is cut before anything is boosted; 5-20 kHz rolls off gently
 * (brittle zero-order-hold images); the 630 Hz-2 kHz midrange stays, so chip
 * leads do not go dark. hp 30 is the gentle rumble filter for EQs that have one.
 * An EQ does not restore 8-bit information; it shapes what is there.
 */
const amiga = (id: string, label: string, curve: number[]): EqPreset => ({ id, label, hp: 30, filters: [], curve });

export const EQ_PRESETS: EqPreset[] = [
  { id: 'flat', label: 'Flat', filters: [] },
  // Shelf and bell gains of 6-9 dB: smaller moves were inaudible on a full mix (owner test 2026-12-16).
  { id: 'bass-boost', label: 'Bass Boost', filters: [{ shape: 'lowShelf', freq: 150, gain: 8 }] },
  { id: 'sub-boost', label: 'Sub Boost', filters: [{ shape: 'lowShelf', freq: 90, gain: 9 }, { shape: 'bell', freq: 45, gain: 3, q: 1 }] },
  { id: 'warmth', label: 'Warmth', filters: [{ shape: 'lowShelf', freq: 200, gain: 7 }, { shape: 'highShelf', freq: 8000, gain: -4 }] },
  { id: 'presence', label: 'Presence', filters: [{ shape: 'bell', freq: 3000, gain: 6, q: 0.8 }] },
  { id: 'air', label: 'Air', filters: [{ shape: 'highShelf', freq: 8000, gain: 8 }] },
  { id: 'low-cut', label: 'Low Cut', hp: 100, filters: [{ shape: 'lowShelf', freq: 100, gain: -18 }] },
  // A real 300-3400 Hz telephone band: both sides down 24 dB, a mid bump for the honk.
  { id: 'telephone', label: 'Telephone', hp: 300, lp: 3400,
    filters: [{ shape: 'lowShelf', freq: 300, gain: -24 }, { shape: 'highShelf', freq: 3400, gain: -24 }, { shape: 'bell', freq: 1200, gain: 4, q: 0.7 }] },
  { id: 'smile', label: 'Smile', filters: [{ shape: 'lowShelf', freq: 100, gain: 7 }, { shape: 'highShelf', freq: 8000, gain: 7 }, { shape: 'bell', freq: 800, gain: -3, q: 0.5 }] },
  { id: 'mid-scoop', label: 'Mid Scoop', filters: [{ shape: 'bell', freq: 800, gain: -9, q: 0.7 }] },
  { id: 'loudness', label: 'Loudness', filters: [{ shape: 'lowShelf', freq: 120, gain: 8 }, { shape: 'highShelf', freq: 10000, gain: 6 }] },
  // Natural repair: a little 63-100 Hz body, 2-3 kHz edge and the top softened.
  amiga('amiga-restoration', 'Amiga Restoration', [-6, -5, -3, -1, 1, 2, 2, 2, 1, 0, -1, -1, -1, 0, 0, 0, 0, 0, 0, 0, -1, -1, -1, 0, 0, -1, -2, -2, -2, -3, -4]),
  // Thin MOD basslines: +5 dB at 80-100 Hz, low mids pulled so the boost stays tight.
  amiga('amiga-bass-boost', 'Amiga Bass Boost', [-8, -7, -5, -2, 2, 4, 5, 5, 4, 2, 0, -1, -2, -2, -1, 0, 0, 0, 0, 0, 0, 0, -1, -1, -2, -3, -4, -4, -5, -6, -7]),
  // Rave stabs and hoovers: kick weight plus 2-3 kHz bite.
  amiga('amiga-techno', 'Amiga Techno / Rave', [-7, -6, -4, -1, 1, 3, 4, 4, 2, 1, -1, -2, -2, -1, 0, 1, 1, 1, 1, 1, 2, 2, 2, 1, 0, -1, -2, -2, -3, -4, -5]),
  // Round low end, 400-500 Hz box cut, piano and organ presence at 1.25-2.5 kHz.
  amiga('amiga-house', 'Amiga House', [-8, -7, -5, -2, 1, 3, 4, 4, 3, 2, 1, 0, -1, -2, -2, -1, 0, 0, 1, 1, 1, 1, 0, 0, -1, -2, -2, -2, -3, -4, -5]),
  // Sampled breaks: 63-80 Hz sub line, snare crack at 1.6-3 kHz.
  amiga('amiga-breakbeat', 'Amiga Breakbeat / Jungle', [-7, -6, -4, -1, 2, 4, 4, 3, 2, 0, -1, -2, -2, -1, 0, 1, 1, 1, 1, 2, 2, 2, 2, 1, 0, -1, -2, -2, -3, -4, -5]),
  // Chip and game music: lows only tidied, the midrange left alone, a little lead presence.
  amiga('amiga-chiptune', 'Amiga Chiptune / Game Music', [-8, -7, -6, -4, -2, 0, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 0, -1, -2, -2, -2, -3, -4, -5]),
  // Warm and dark: broad 80-160 Hz warmth, the top rolled off like a worn cassette.
  amiga('amiga-warm-tape', 'Amiga Warm Tape', [-8, -7, -5, -3, -1, 1, 2, 2, 2, 2, 1, 0, -1, -1, 0, 0, 0, 0, 0, 0, -1, -1, -2, -2, -3, -4, -5, -5, -6, -7, -8]),
  // Muffled songs (LED filter on): 160-400 Hz veil cut, 1.6-3 kHz detail lifted.
  amiga('amiga-clarity', 'Amiga Crisp / Clarity', [-8, -7, -5, -3, -1, 0, 1, 1, 0, -1, -2, -2, -2, -1, 0, 1, 1, 1, 1, 2, 2, 2, 2, 1, 0, -1, -2, -2, -3, -4, -5]),
  // Paula's DC-blocker and 28 kHz playback still shape the ends, but kept gentle so club presets keep their 40 Hz weight and 10 kHz air.
  amiga('amiga-sub-air', 'Amiga Sub and Air', [-4, -2, 0, 1, 2, 2, 2, 1, 0, 0, -1, -1, -1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 0, -1]),
];

/** A third-octave curve read at any frequency: straight lines between bands on a log-frequency axis. */
function curveAt(curve: number[], freq: number): number {
  const i = GEQ31_FREQS.findIndex((f) => f >= freq);
  if (i <= 0) return curve[i === 0 ? 0 : curve.length - 1];
  const t = Math.log(freq / GEQ31_FREQS[i - 1]) / Math.log(GEQ31_FREQS[i] / GEQ31_FREQS[i - 1]);
  return curve[i - 1] + t * (curve[i] - curve[i - 1]);
}

/** Response of the preset in dB at a frequency (log-frequency approximations of shelves and bells). */
export function eqPresetGainAt(preset: EqPreset, freq: number): number {
  let db = preset.curve ? curveAt(preset.curve, freq) : 0;
  for (const f of preset.filters) {
    const oct = Math.log2(freq / f.freq);
    if (f.shape === 'bell') {
      const sigma = 1 / (f.q ?? 1) / 1.2;
      db += f.gain * Math.exp(-((oct / sigma) ** 2));
    } else {
      const up = 1 / (1 + Math.exp(-2.5 * oct)); // 0 below corner, 1 above
      db += f.gain * (f.shape === 'lowShelf' ? 1 - up : up);
    }
  }
  return db;
}

/** One band of an EQ: the parameter it writes, its legal range, and where on the curve it is sampled. */
interface BandSlot { param: string; min: number; max: number; at?: number; fixed?: (p: EqPreset) => number }

const gains = (prefix: string, freqs: number[], min: number, max: number): BandSlot[] =>
  freqs.map((at, i) => ({ param: `${prefix}${i}`, min, max, at }));

const EQ12_FREQS = [30, 80, 160, 400, 800, 1500, 3000, 5000, 8000, 12000, 14000, 18000];

/** Band layout per effect type. Shelf-type bands sample the shelf plateau (80 Hz / 12 kHz), not the corner. DynamicEQ is left out: it is a single dynamic band, not a curve. */
export const EQ_PRESET_LAYOUTS: Record<string, BandSlot[]> = {
  GEQ31: gains('band_', GEQ31_FREQS, -12, 12),
  EQ12Band: gains('gain_', EQ12_FREQS, -36, 36),
  Kuiza: [
    { param: 'low', min: -18, max: 18, at: 80 }, { param: 'lowMid', min: -18, max: 18, at: 800 },
    { param: 'highMid', min: -18, max: 18, at: 3000 }, { param: 'high', min: -18, max: 18, at: 12000 },
  ],
  ZamEQ2: [
    { param: 'lowGain', min: -18, max: 18, at: 80 }, { param: 'highGain', min: -18, max: 18, at: 12000 },
  ],
  ParametricEQ: [60, 500, 2000, 8000].flatMap((f, i): BandSlot[] => [
    { param: `b${i + 1}Freq`, min: 20, max: 20000, fixed: () => f },
    { param: `b${i + 1}Gain`, min: -18, max: 18, at: f },
    { param: `b${i + 1}Q`, min: 0.1, max: 10, fixed: () => 0.7 },
  ]),
  EQ8Band: [
    { param: 'hpFreq', min: EQ8_FREQ_RANGES.hpFreq[0], max: EQ8_FREQ_RANGES.hpFreq[1], fixed: (p) => p.hp ?? 20 },
    { param: 'lpFreq', min: 1000, max: 20000, fixed: (p) => p.lp ?? 20000 },
    { param: 'lowShelfGain', min: -36, max: 36, at: 60 },
    { param: 'highShelfGain', min: -36, max: 36, at: 12000 },
    ...[250, 1000, 3500, 8000].map((f, i): BandSlot => ({ param: `peak${i + 1}Gain`, min: -36, max: 36, at: f })),
  ],
  EQ3: [
    { param: 'low', min: -20, max: 20, at: 80 }, { param: 'mid', min: -20, max: 20, at: 1000 },
    { param: 'high', min: -20, max: 20, at: 8000 },
  ],
};

export function hasEqPresets(effectType: string): boolean {
  return effectType in EQ_PRESET_LAYOUTS;
}

/** Every band of the effect for a preset, clamped to each parameter's range; [] for an unsupported type. */
export function eqPresetBands(effectType: string, presetId: string): EqBandValue[] {
  const layout = EQ_PRESET_LAYOUTS[effectType];
  const preset = EQ_PRESETS.find((p) => p.id === presetId);
  if (!layout || !preset) return [];
  return layout.map((s) => {
    const raw = s.fixed ? s.fixed(preset) : eqPresetGainAt(preset, s.at ?? 1000);
    return { param: s.param, value: Math.round(Math.min(s.max, Math.max(s.min, raw)) * 10) / 10 };
  });
}

export function eqPresetRange(effectType: string, param: string): { min: number; max: number } | undefined {
  return EQ_PRESET_LAYOUTS[effectType]?.find((s) => s.param === param);
}

/**
 * A preset as Fil4EQ parameters (Fil4EQ is driven by its own setters, not by a band list).
 * Shelf/bell presets map one to one (bells go to the four peaking bands in order);
 * a third-octave curve is sampled at shelves 60 Hz / 16 kHz and peaks 250, 1000, 3000, 6000 Hz.
 */
export function eqPresetFil4(presetId: string): Fil4Params | undefined {
  const preset = EQ_PRESETS.find((p) => p.id === presetId);
  if (!preset) return undefined;
  const r = (v: number) => Math.round(v * 10) / 10;
  const shelf = (freq: number, gain: number) => ({ enabled: gain !== 0, freq, gain: r(gain), q: 0.7 });
  const peak = (freq: number, gain: number, bw = 1.5) => ({ enabled: gain !== 0, freq, bw, gain: r(gain) });
  const params: Fil4Params = {
    hp: { enabled: preset.hp !== undefined, freq: preset.hp ?? 20, q: 0.7 },
    lp: { enabled: preset.lp !== undefined, freq: preset.lp ?? 20000, q: 0.7 },
    ls: shelf(80, 0),
    hs: shelf(8000, 0),
    p: [200, 500, 2000, 8000].map((f) => peak(f, 0, 1.0)),
    masterGain: 1,
  };
  if (preset.curve) {
    params.ls = shelf(80, eqPresetGainAt(preset, 60));
    params.hs = shelf(12000, eqPresetGainAt(preset, 16000));
    params.p = [250, 1000, 3000, 6000].map((f) => peak(f, eqPresetGainAt(preset, f)));
    return params;
  }
  let band = 0;
  for (const f of preset.filters) {
    if (f.shape === 'lowShelf') params.ls = shelf(f.freq, f.gain);
    else if (f.shape === 'highShelf') params.hs = shelf(f.freq, f.gain);
    else if (band < 4) params.p[band++] = peak(f.freq, f.gain, r(1.4427 / (f.q ?? 1)));
  }
  return params;
}

/** The EQ_PRESETS id whose Fil4EQ parameters equal these, or undefined. */
export function eqPresetOfFil4(params: Fil4Params): string | undefined {
  const same = (a: object, b: object) =>
    Object.entries(a).every(([k, v]) => (b as Record<string, unknown>)[k] === v);
  return EQ_PRESETS.find((p) => {
    const q = eqPresetFil4(p.id);
    return !!q && same(q.hp, params.hp) && same(q.lp, params.lp) && same(q.ls, params.ls) && same(q.hs, params.hs)
      && q.p.every((b, i) => !!params.p[i] && same(b, params.p[i])) && q.masterGain === params.masterGain;
  })?.id;
}
