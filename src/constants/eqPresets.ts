/**
 * EQ presets for the master-FX EQ effects. A preset is one frequency-response
 * curve (shelves and bells); each EQ type samples that curve at its own band
 * layout. The result is a band list ({ param, value }[]) which is also the
 * keyframe payload shape for master FX automation (bands[]).
 */

export type EqFilterShape = 'lowShelf' | 'highShelf' | 'bell';
export interface EqCurveFilter { shape: EqFilterShape; freq: number; gain: number; q?: number }
export interface EqPreset {
  id: string;
  label: string;
  filters: EqCurveFilter[];
  /** High-pass / low-pass corner for EQs that have them (EQ8Band). */
  hp?: number;
  lp?: number;
}
export interface EqBandValue { param: string; value: number }

export const EQ_PRESETS: EqPreset[] = [
  { id: 'flat', label: 'Flat', filters: [] },
  { id: 'bass-boost', label: 'Bass Boost', filters: [{ shape: 'lowShelf', freq: 120, gain: 6 }] },
  { id: 'sub-boost', label: 'Sub Boost', filters: [{ shape: 'lowShelf', freq: 60, gain: 8 }, { shape: 'bell', freq: 45, gain: 2, q: 1 }] },
  { id: 'warmth', label: 'Warmth', filters: [{ shape: 'lowShelf', freq: 200, gain: 3 }, { shape: 'highShelf', freq: 8000, gain: -2 }] },
  { id: 'presence', label: 'Presence', filters: [{ shape: 'bell', freq: 3500, gain: 4, q: 1 }] },
  { id: 'air', label: 'Air', filters: [{ shape: 'highShelf', freq: 10000, gain: 5 }] },
  { id: 'low-cut', label: 'Low Cut', hp: 80, filters: [{ shape: 'lowShelf', freq: 80, gain: -12 }] },
  { id: 'telephone', label: 'Telephone', hp: 300, lp: 3400,
    filters: [{ shape: 'lowShelf', freq: 300, gain: -18 }, { shape: 'highShelf', freq: 3400, gain: -18 }, { shape: 'bell', freq: 1000, gain: 3, q: 1 }] },
  { id: 'smile', label: 'Smile', filters: [{ shape: 'lowShelf', freq: 100, gain: 5 }, { shape: 'highShelf', freq: 8000, gain: 5 }, { shape: 'bell', freq: 800, gain: -2, q: 0.5 }] },
  { id: 'mid-scoop', label: 'Mid Scoop', filters: [{ shape: 'bell', freq: 800, gain: -6, q: 0.7 }] },
  { id: 'loudness', label: 'Loudness', filters: [{ shape: 'lowShelf', freq: 80, gain: 6 }, { shape: 'highShelf', freq: 10000, gain: 4 }] },
];

/** Response of the preset in dB at a frequency (log-frequency approximations of shelves and bells). */
export function eqPresetGainAt(preset: EqPreset, freq: number): number {
  let db = 0;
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

const GEQ31_FREQS = [20, 25, 31.5, 40, 50, 63, 80, 100, 125, 160, 200, 250, 315, 400, 500, 630, 800, 1000, 1250, 1600,
  2000, 2500, 3150, 4000, 5000, 6300, 8000, 10000, 12500, 16000, 20000];
const EQ12_FREQS = [30, 80, 160, 400, 800, 1500, 3000, 5000, 8000, 12000, 14000, 18000];

/** Band layout per effect type. DynamicEQ is left out: it is a single dynamic band, not a curve. */
export const EQ_PRESET_LAYOUTS: Record<string, BandSlot[]> = {
  GEQ31: gains('band_', GEQ31_FREQS, -12, 12),
  EQ12Band: gains('gain_', EQ12_FREQS, -36, 36),
  Kuiza: [
    { param: 'low', min: -18, max: 18, at: 120 }, { param: 'lowMid', min: -18, max: 18, at: 800 },
    { param: 'highMid', min: -18, max: 18, at: 3000 }, { param: 'high', min: -18, max: 18, at: 10000 },
  ],
  ZamEQ2: [
    { param: 'lowGain', min: -18, max: 18, at: 120 }, { param: 'highGain', min: -18, max: 18, at: 8000 },
  ],
  ParametricEQ: [100, 500, 2000, 8000].flatMap((f, i): BandSlot[] => [
    { param: `b${i + 1}Freq`, min: 20, max: 20000, fixed: () => f },
    { param: `b${i + 1}Gain`, min: -18, max: 18, at: f },
    { param: `b${i + 1}Q`, min: 0.1, max: 10, fixed: () => 0.7 },
  ]),
  EQ8Band: [
    { param: 'hpFreq', min: 20, max: 2000, fixed: (p) => p.hp ?? 20 },
    { param: 'lpFreq', min: 1000, max: 20000, fixed: (p) => p.lp ?? 20000 },
    { param: 'lowShelfGain', min: -36, max: 36, at: 60 },
    { param: 'highShelfGain', min: -36, max: 36, at: 12000 },
    ...[250, 1000, 3500, 8000].map((f, i): BandSlot => ({ param: `peak${i + 1}Gain`, min: -36, max: 36, at: f })),
  ],
  EQ3: [
    { param: 'low', min: -20, max: 20, at: 100 }, { param: 'mid', min: -20, max: 20, at: 1000 },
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
