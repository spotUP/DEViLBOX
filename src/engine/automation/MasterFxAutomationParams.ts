/**
 * Master effect parameters that the Global automation lane (channelIndex -1)
 * can drive, addressed as `masterFx.<effectId>.<paramKey>`.
 *
 * Lane values are 0-1. Each definition maps that range onto the effect's own
 * parameter range (the same ranges its editor knobs use), linear or log.
 * `wet` is the effect's mix (EffectConfig.wet, 0-100), not a DSP parameter.
 *
 * Native filters and EQ only for now (plan master-fx-automation-lanes.md,
 * Phase 1). WAM plugins come in Phase 3.
 */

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

const DEFS: Record<string, MasterFxParamDef[]> = {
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
};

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
  const m = /^masterFx\.(.+)\.([A-Za-z0-9]+)$/.exec(param);
  if (!m || /^slot\d+$/.test(m[1])) return null;
  return { effectId: m[1], key: m[2] };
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
