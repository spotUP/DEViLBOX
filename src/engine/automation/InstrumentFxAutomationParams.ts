/**
 * Effect parameters of an instrument that a channel lane can drive, addressed as `instrumentFx.<effectId>.<key>`.
 * The effect's own id is the address, so moving effects around or removing one never puts a lane on another effect.
 *
 * instrumentFxParams.json is read off the effect editors by __tests__/instrumentFxParamTable.test.tsx: each knob
 * whose parameter has a live setter, with the knob's label, range and scale. Effects that have Global lanes on the
 * master chain use that table (MasterFxAutomationParams) here too.
 */
import type { EffectConfig, InstrumentConfig } from '@typedefs/instrument';
import { isEffectBpmSynced, SYNCABLE_EFFECT_PARAMS } from '../bpmSync';
import { getDefaultEffectParameters } from '../factories/effectDefaultParameters';
import { denormalizeMasterFx, getMasterFxParamDefs, type MasterFxParamDef } from './MasterFxAutomationParams';
import table from './instrumentFxParams.json';

export const INSTRUMENT_FX_PREFIX = 'instrumentFx.';

export interface InstrumentFxParamDef extends MasterFxParamDef {
  /** The knob moves in steps of this size. */
  step?: number;
  /** Where the knob stands when the song stored no value for it. */
  rest?: number;
}

/** Setters that render a new impulse response or rebuild a filter bank on every change: a lane would break the sound on each row. */
export const INSTRUMENT_FX_LEFT_OUT: Readonly<Record<string, readonly string[]>> = {
  Reverb: ['decay', 'preDelay'],
  JCReverb: ['roomSize'],
  Vocoder: ['bands', 'filtersPerBand'],
};

const TABLE = table as unknown as Record<string, InstrumentFxParamDef[] | undefined>;

export const instrumentFxParamId = (effectId: string, key: string): string => `${INSTRUMENT_FX_PREFIX}${effectId}.${key}`;

export function parseInstrumentFxParam(parameter: string): { effectId: string; key: string } | null {
  const m = /^instrumentFx\.(.+)\.([A-Za-z0-9_/]+)$/.exec(parameter);
  return m ? { effectId: m[1], key: m[2] } : null;
}

/** Every parameter of an effect type that can have a lane. */
export function instrumentFxDefsOfType(type: string): readonly InstrumentFxParamDef[] {
  const master = getMasterFxParamDefs(type);
  return master.length > 0 ? master : TABLE[type] ?? [];
}

/** The parameters of this effect that can have a lane now: one that follows the song tempo is not the knob's to move. */
export function instrumentFxDefs(effect: Pick<EffectConfig, 'type' | 'parameters'>): readonly InstrumentFxParamDef[] {
  const defs = instrumentFxDefsOfType(effect.type);
  if (!isEffectBpmSynced(effect.parameters)) return defs;
  const synced = SYNCABLE_EFFECT_PARAMS[effect.type] ?? [];
  return defs.filter((d) => !synced.some((s) => s.param === d.key));
}

/** The value of a knob the song stored nothing for. */
export function instrumentFxRest(type: string, def: InstrumentFxParamDef): number | null {
  const value = def.rest ?? getDefaultEffectParameters(type)[def.key];
  return typeof value === 'number' ? value : null;
}

/** Where the knob stands, in the units the effect stores. */
export function instrumentFxStored(effect: EffectConfig, def: InstrumentFxParamDef): number | null {
  const value = def.key === 'wet' ? effect.wet : effect.parameters[def.key];
  return typeof value === 'number' ? value : instrumentFxRest(effect.type, def);
}

/** The effect with this id, on whichever instrument holds it. */
export function findInstrumentFx(
  instruments: readonly InstrumentConfig[], effectId: string,
): { instrument: InstrumentConfig; effect: EffectConfig } | null {
  for (const instrument of instruments) {
    const effect = instrument.effects?.find((e) => e.id === effectId);
    if (effect) return { instrument, effect };
  }
  return null;
}

/** The effect parameter's value for a 0-1 lane value, on the knob's own steps. */
export function instrumentFxValue(def: InstrumentFxParamDef, normalized: number): number {
  const value = denormalizeMasterFx(def, normalized);
  return def.step ? def.min + Math.round((value - def.min) / def.step) * def.step : value;
}

/** Effect ids that a lane drives. */
export function instrumentFxWithLanes(curves: readonly { parameter: string; points: readonly unknown[] }[]): Set<string> {
  const ids = new Set<string>();
  for (const curve of curves) {
    const parsed = curve.points.length > 0 ? parseInstrumentFxParam(curve.parameter) : null;
    if (parsed) ids.add(parsed.effectId);
  }
  return ids;
}
