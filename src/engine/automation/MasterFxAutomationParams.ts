/**
 * Master effect parameters that the Global automation lane (channelIndex -1)
 * can drive, addressed as `masterFx.<effectId>.<paramKey>`.
 *
 * Lane values are 0-1. Each definition maps that range onto the effect's own
 * parameter range (the same ranges its editor knobs use), linear or log.
 * `wet` is the effect's mix (EffectConfig.wet, 0-100), not a DSP parameter.
 *
 * Native filters and every native EQ the master chain offers (plan
 * master-fx-automation-lanes.md). Keys are the ones the effect's editor sends
 * through applyEffectParametersDiff, so the lane drives the node the same way.
 * Not here: Fil4EQ (its bands are stored, but no lanes are defined for them).
 */

import { EQ8_FREQ_RANGES } from '@/constants/eqPresets';
import { A3630_PARAMS } from '@engine/lemus/a3630';
import { HOSTED_AMPS, HOSTED_AMP_TYPES } from '@/constants/hostedAmps';
import { PEDALS, PEDAL_TYPES, type Pedal } from '@engine/effects/pedals';

export interface MasterFxParamDef {
  key: string;
  label: string;
  min: number;
  max: number;
  scale: 'linear' | 'log';
  unit: string;
}

const MIX: MasterFxParamDef = { key: 'wet', label: 'Mix', min: 0, max: 100, scale: 'linear', unit: '%' };

function eqBand(n: number): MasterFxParamDef[] {
  return [
    { key: `b${n}Freq`, label: `Band ${n} Frequency`, min: 20, max: 20000, scale: 'log', unit: 'Hz' },
    { key: `b${n}Gain`, label: `Band ${n} Gain`, min: -18, max: 18, scale: 'linear', unit: 'dB' },
    { key: `b${n}Q`, label: `Band ${n} Q`, min: 0.1, max: 10, scale: 'log', unit: '' },
  ];
}

const lin = (key: string, label: string, min: number, max: number, unit: string): MasterFxParamDef =>
  ({ key, label, min, max, scale: 'linear', unit });
const log = (key: string, label: string, min: number, max: number, unit: string): MasterFxParamDef =>
  ({ key, label, min, max, scale: 'log', unit });

function hzLabel(hz: number): string {
  return hz >= 1000 ? `${+(hz / 1000).toFixed(2)} kHz` : `${hz} Hz`;
}

/** Peak band with explicit keys, e.g. peak2Freq / peak2Gain / peak2Q. */
function peakBand(n: number, gain: number): MasterFxParamDef[] {
  return [
    log(`peak${n}Freq`, `Peak ${n} Frequency`, 20, 20000, 'Hz'),
    lin(`peak${n}Gain`, `Peak ${n} Gain`, -gain, gain, 'dB'),
    log(`peak${n}Q`, `Peak ${n} Q`, 0.1, 10, ''),
  ];
}

/** Center frequencies of the 12-Band EQ (EQ12BandEffect defaults). */
const EQ12_FREQS = [30, 80, 160, 400, 800, 1500, 3000, 5000, 8000, 12000, 14000, 18000];
/** ISO centers of the 31-Band Graphic EQ (GEQ31_ISO_FREQS). */
const GEQ31_FREQS = [20, 25, 31.5, 40, 50, 63, 80, 100, 125, 160, 200, 250, 315, 400, 500, 630, 800,
  1000, 1250, 1600, 2000, 2500, 3150, 4000, 5000, 6300, 8000, 10000, 12500, 16000, 20000];

const DEFS: Record<string, MasterFxParamDef[]> = {
  AmigaSoundEnhancer: [lin('amount', 'Amount', 0, 40, '%'), MIX],
  EQ3: [
    lin('low', 'Low Gain', -20, 20, 'dB'),
    lin('mid', 'Mid Gain', -20, 20, 'dB'),
    lin('high', 'High Gain', -20, 20, 'dB'),
    log('lowFrequency', 'Low Crossover', 20, 1000, 'Hz'),
    log('highFrequency', 'High Crossover', 1000, 10000, 'Hz'),
    MIX,
  ],
  EQ5Band: [
    log('lowShelfFreq', 'Low Shelf Frequency', 20, 500, 'Hz'),
    lin('lowShelfGain', 'Low Shelf Gain', -18, 18, 'dB'),
    ...peakBand(1, 18), ...peakBand(2, 18), ...peakBand(3, 18),
    log('highShelfFreq', 'High Shelf Frequency', 1000, 18000, 'Hz'),
    lin('highShelfGain', 'High Shelf Gain', -18, 18, 'dB'),
    MIX,
  ],
  EQ8Band: [
    log('hpFreq', 'High Pass Frequency', ...EQ8_FREQ_RANGES.hpFreq, 'Hz'),
    log('lowShelfFreq', 'Low Shelf Frequency', ...EQ8_FREQ_RANGES.lowShelfFreq, 'Hz'),
    lin('lowShelfGain', 'Low Shelf Gain', -36, 36, 'dB'),
    ...([1, 2, 3, 4] as const).flatMap((n) => {
      const [freq, gain, q] = peakBand(n, 36);
      return [{ ...freq, min: EQ8_FREQ_RANGES[`peak${n}Freq`][0], max: EQ8_FREQ_RANGES[`peak${n}Freq`][1] }, gain, q];
    }),
    log('highShelfFreq', 'High Shelf Frequency', ...EQ8_FREQ_RANGES.highShelfFreq, 'Hz'),
    lin('highShelfGain', 'High Shelf Gain', -36, 36, 'dB'),
    log('lpFreq', 'Low Pass Frequency', ...EQ8_FREQ_RANGES.lpFreq, 'Hz'),
    MIX,
  ],
  EQ12Band: [
    ...EQ12_FREQS.flatMap((hz, i) => [
      lin(`gain_${i}`, `${hzLabel(hz)} Gain`, -36, 36, 'dB'),
      log(`q_${i}`, `${hzLabel(hz)} Q`, 0.1, 10, ''),
    ]),
    MIX,
  ],
  GEQ31: [...GEQ31_FREQS.map((hz, i) => lin(`band_${i}`, `${hzLabel(hz)} Gain`, -12, 12, 'dB')), MIX],
  ZamEQ2: [
    log('lowFreq', 'Low Frequency', 20, 2000, 'Hz'),
    lin('lowGain', 'Low Gain', -18, 18, 'dB'),
    log('lowBw', 'Low Bandwidth', 0.1, 6, 'octaves'),
    log('highFreq', 'High Frequency', 500, 16000, 'Hz'),
    lin('highGain', 'High Gain', -18, 18, 'dB'),
    log('highBw', 'High Bandwidth', 0.1, 6, 'octaves'),
    MIX,
  ],
  DynamicEQ: [
    log('detectFreq', 'Detect Frequency', 20, 20000, 'Hz'),
    log('detectQ', 'Detect Q', 0.1, 10, ''),
    log('processFreq', 'Process Frequency', 20, 20000, 'Hz'),
    log('processQ', 'Process Q', 0.1, 10, ''),
    lin('threshold', 'Threshold', -60, 0, 'dB'),
    lin('maxGain', 'Maximum Gain', -18, 18, 'dB'),
    log('attack', 'Attack', 0.1, 200, 'ms'),
    log('release', 'Release', 5, 2000, 'ms'),
    MIX,
  ],
  Kuiza: [
    lin('low', 'Low Gain', -18, 18, 'dB'),
    lin('lowMid', 'Low Mid Gain', -18, 18, 'dB'),
    lin('highMid', 'High Mid Gain', -18, 18, 'dB'),
    lin('high', 'High Gain', -18, 18, 'dB'),
    lin('gain', 'Output Gain', -12, 12, 'dB'),
    MIX,
  ],
  Filter: [
    { key: 'frequency', label: 'Frequency', min: 20, max: 20000, scale: 'log', unit: 'Hz' },
    { key: 'Q', label: 'Resonance', min: 0.1, max: 30, scale: 'log', unit: '' },
    { key: 'gain', label: 'Gain', min: -40, max: 40, scale: 'linear', unit: 'dB' },
    MIX,
  ],
  ParametricEQ: [...eqBand(1), ...eqBand(2), ...eqBand(3), ...eqBand(4), MIX],
  MoogFilter: [
    { key: 'cutoff', label: 'Cutoff', min: 20, max: 10000, scale: 'log', unit: 'Hz' },
    { key: 'resonance', label: 'Resonance', min: 0, max: 100, scale: 'linear', unit: '%' },
    { key: 'drive', label: 'Drive', min: 0.5, max: 2, scale: 'linear', unit: '' },
    MIX,
  ],
  DubFilter: [
    { key: 'cutoff', label: 'Cutoff', min: 20, max: 10000, scale: 'log', unit: 'Hz' },
    { key: 'resonance', label: 'Resonance', min: 0, max: 100, scale: 'linear', unit: '%' },
    { key: 'gain', label: 'Drive', min: 0.5, max: 2, scale: 'linear', unit: '' },
    MIX,
  ],
  // Mutable Instruments: the continuous controls (the switches and modes are not lanes).
  Clouds: [
    lin('position', 'Position', 0, 1, ''), lin('size', 'Size', 0, 1, ''), lin('pitch', 'Pitch', -24, 24, 'semitones'),
    lin('density', 'Density', 0, 1, ''), lin('texture', 'Texture', 0, 1, ''), lin('dryWet', 'Dry/Wet', 0, 1, ''),
    lin('stereoSpread', 'Stereo Spread', 0, 1, ''), lin('feedback', 'Feedback', 0, 1, ''), lin('reverb', 'Reverb', 0, 1, ''),
    MIX,
  ],
  Warps: [
    lin('algorithm', 'Algorithm', 0, 1, ''), lin('timbre', 'Timbre', 0, 1, ''),
    lin('level1', 'Level 1', 0, 1, ''), lin('level2', 'Level 2', 0, 1, ''),
    MIX,
  ],
  LemusBbe362: [
    lin('lo', 'Lo Contour', 1, 9, ''), lin('process', 'Process', 1, 9, ''), lin('input', 'Input', -12, 24, 'dB'),
    MIX,
  ],
  LemusRat: [
    lin('distortion', 'Distortion', 0, 10, ''), lin('filter', 'Filter', 0, 10, ''), lin('volume', 'Volume', 0, 10, ''),
    lin('input', 'Input', -12, 24, 'dB'),
    MIX,
  ],
  // The pedals: every knob; a switch is no lane.
  ...Object.fromEntries(PEDAL_TYPES.map((type) => [type, [
    ...(PEDALS[type] as Pedal).params.filter((p) => !p.step).map((p) => (p.log ? log : lin)(p.key, p.label, p.min, p.max, p.unit)), MIX,
  ]])),
  PitchFormant: [lin('pitch', 'Pitch', -12, 12, 'st'), lin('formant', 'Formant', -12, 12, 'st'), log('formantBase', 'Voice Pitch', 50, 500, 'Hz'), MIX],
  // The amps on our own site keep the plugins' parameter ids, a slash included.
  ...Object.fromEntries(HOSTED_AMP_TYPES.map((type) => [type, [...HOSTED_AMPS[type].params.filter((p) => !('step' in p)).map((p) => lin(p.key, p.label, p.min, p.max, '')), MIX]])),
  LemusA3630: [...A3630_PARAMS.filter((p) => !p.step).map((p) => lin(p.key, p.label, p.min, p.max, '')), MIX],
};

/** Every master effect type the Global lane can drive. */
export const MASTER_FX_AUTOMATABLE_TYPES: readonly string[] = Object.keys(DEFS);

/** Parameters of one effect type the lane can drive; empty when none. */
export function getMasterFxParamDefs(effectType: string): MasterFxParamDef[] {
  return DEFS[effectType] ?? [];
}

export function masterFxParamId(effectId: string, key: string): string {
  return `masterFx.${effectId}.${key}`;
}

/**
 * Split `masterFx.<effectId>.<key>`. Returns null for the older fixed
 * addresses (`masterFx.masterVolume`, `masterFx.limiterCeiling`,
 * `masterFx.slotN.*`) which keep their own routing.
 */
export function parseMasterFxParam(param: string): { effectId: string; key: string } | null {
  const m = /^masterFx\.(.+)\.([A-Za-z0-9_/]+)$/.exec(param);
  if (!m || /^slot\d+$/.test(m[1])) return null;
  return { effectId: m[1], key: m[2] };
}

/**
 * Picker address of a parameter whose effect is not in the chain yet:
 * `masterFxAdd.<effectType>.<key>`. Picking it adds the effect first, then the
 * curve gets the real `masterFx.<effectId>.<key>` address. Never stored.
 */
export function pendingMasterFxParamId(effectType: string, key: string): string {
  return `masterFxAdd.${effectType}.${key}`;
}

export function parsePendingMasterFxParam(param: string): { effectType: string; key: string } | null {
  const m = /^masterFxAdd\.([A-Za-z0-9]+)\.([A-Za-z0-9_/]+)$/.exec(param);
  return m ? { effectType: m[1], key: m[2] } : null;
}

export function findMasterFxParamDef(effectType: string, key: string): MasterFxParamDef | undefined {
  return DEFS[effectType]?.find((d) => d.key === key);
}

/** 0-1 lane value to the effect's parameter value. */
export function denormalizeMasterFx(def: MasterFxParamDef, normalized: number): number {
  const v = Math.min(1, Math.max(0, normalized));
  if (def.scale === 'log' && def.min > 0) return def.min * Math.pow(def.max / def.min, v);
  return def.min + v * (def.max - def.min);
}

/** Effect parameter value to a 0-1 lane value (inverse of denormalizeMasterFx). */
export function normalizeMasterFx(def: MasterFxParamDef, value: number): number {
  const v = Math.min(def.max, Math.max(def.min, value));
  if (def.scale === 'log' && def.min > 0) return Math.log(v / def.min) / Math.log(def.max / def.min);
  return (v - def.min) / (def.max - def.min);
}

/**
 * True while lane playback values are being written back into the store
 * (stop / seek flush). Recording ignores store changes made under it, so a
 * lane's own value is never recorded back as a point while playback still
 * reports playing.
 */
export const masterFxLaneFlush = { active: false };

interface FxRef { id: string; type: string }

/**
 * Plan D6: a Global lane curve whose master effect left the chain (removed,
 * preset, Auto FX) moves to the first remaining effect of the same type. With
 * no such effect, or when that effect already has a curve for the parameter
 * in the same pattern, the curve stays as it is: it plays nothing and the
 * lane picker lists it as "Effect Missing".
 */
export function rebindMasterFxCurves(
  curves: ReadonlyArray<{ id: string; patternId: string; channelIndex: number; parameter: string }>,
  prev: ReadonlyArray<FxRef>,
  next: ReadonlyArray<FxRef>,
): Array<{ curveId: string; parameter: string }> {
  const out: Array<{ curveId: string; parameter: string }> = [];
  const taken = new Set(curves.map((c) => `${c.patternId}|${c.channelIndex}|${c.parameter}`));
  for (const c of curves) {
    const parsed = c.channelIndex === -1 ? parseMasterFxParam(c.parameter) : null;
    if (!parsed || next.some((e) => e.id === parsed.effectId)) continue;
    const type = prev.find((e) => e.id === parsed.effectId)?.type;
    const target = type && next.find((e) => e.type === type);
    if (!target) continue;
    const parameter = masterFxParamId(target.id, parsed.key);
    const key = `${c.patternId}|-1|${parameter}`;
    if (taken.has(key)) continue;
    taken.add(key);
    out.push({ curveId: c.id, parameter });
  }
  return out;
}

/** Global lane master effect parameters whose effect is not in the chain. */
export function missingMasterFxParams(
  curves: ReadonlyArray<{ channelIndex: number; parameter: string }>,
  effects: ReadonlyArray<FxRef>,
): string[] {
  const out = new Set<string>();
  for (const c of curves) {
    const parsed = c.channelIndex === -1 ? parseMasterFxParam(c.parameter) : null;
    if (parsed && !effects.some((e) => e.id === parsed.effectId)) out.add(c.parameter);
  }
  return [...out].sort();
}
