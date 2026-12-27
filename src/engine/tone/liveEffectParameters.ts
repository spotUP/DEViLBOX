/** What a settings change or a tempo change sends to an effect that is playing; every holder of live effects uses these two. */
import type * as Tone from 'tone';
import type { EffectConfig } from '@typedefs/instrument';
import { computeSyncedValue, getEffectSyncDivision, isEffectBpmSynced, SYNCABLE_EFFECT_PARAMS } from '../bpmSync';
import { getDefaultEffectParameters } from '../factories/effectDefaultParameters';
import { applyBpmSyncedParam } from './EffectParameterEngine';

/** The parameters that differ, plus the time of the knob when Sync goes off: Sync moved the sound, not the setting. */
export function changedEffectParameters(prev: EffectConfig, next: EffectConfig): Record<string, number | string> {
  const changed: Record<string, number | string> = {};
  for (const [key, value] of Object.entries(next.parameters)) {
    if (prev.parameters[key] !== value) changed[key] = value;
  }
  if (isEffectBpmSynced(prev.parameters) && !isEffectBpmSynced(next.parameters)) {
    for (const { param } of SYNCABLE_EFFECT_PARAMS[next.type] ?? []) {
      const value = next.parameters[param] ?? getDefaultEffectParameters(next.type)[param];
      if (value !== undefined) changed[param] = value;
    }
  }
  return changed;
}

/** Set an effect with Sync on to this tempo; one with Sync off is left alone. */
export function followTempo(node: Tone.ToneAudioNode, config: EffectConfig, bpm: number): void {
  if (!config.parameters || !isEffectBpmSynced(config.parameters)) return;
  const division = getEffectSyncDivision(config.parameters);
  for (const { param, unit } of SYNCABLE_EFFECT_PARAMS[config.type] ?? []) {
    applyBpmSyncedParam(node, config.type, param, computeSyncedValue(bpm, division, unit));
  }
}
