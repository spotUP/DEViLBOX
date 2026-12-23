/**
 * Plays the lanes of instrument effect knobs. A lane value goes through the same live update as a turn of the knob,
 * with the stored effect left as it is; when playback stops the stored effect is sent again.
 */
import type { EffectConfig, InstrumentConfig } from '@typedefs/instrument';
import type { getToneEngine } from '../ToneEngine';
import {
  findInstrumentFx, instrumentFxDefs, instrumentFxDefsOfType, instrumentFxRest, instrumentFxValue, parseInstrumentFxParam,
} from './InstrumentFxAutomationParams';

type Engine = Pick<ReturnType<typeof getToneEngine>, 'updateInstrumentEffectParams'>;

/** Values held by lanes, per effect id. */
const holds = new Map<string, { engine: Engine; values: Map<string, number> }>();

function withValues(effect: EffectConfig, values: Iterable<[string, number]>): EffectConfig {
  const { wet = effect.wet, ...parameters } = Object.fromEntries(values) as Record<string, number>;
  return { ...effect, wet, parameters: { ...effect.parameters, ...parameters } };
}

/** Hold an effect knob at a 0-1 lane value. An effect that is gone plays nothing. */
export function holdInstrumentFxLane(engine: Engine, instruments: readonly InstrumentConfig[], parameter: string, value: number): void {
  const parsed = parseInstrumentFxParam(parameter);
  const effect = parsed && findInstrumentFx(instruments, parsed.effectId)?.effect;
  const def = effect && instrumentFxDefs(effect).find((d) => d.key === parsed.key);
  if (!effect || !def) return;
  const hold = holds.get(effect.id) ?? { engine, values: new Map<string, number>() };
  holds.set(effect.id, hold);
  hold.values.set(def.key, instrumentFxValue(def, value));
  engine.updateInstrumentEffectParams(effect.id, withValues(effect, hold.values));
}

/** An edit of the stored effect while its lanes play: the knobs the edit did not move stay on their lanes. */
export function overHeldLanes(stored: EffectConfig, edited: EffectConfig): EffectConfig {
  const values = holds.get(stored.id)?.values;
  if (!values) return edited;
  const moved = (key: string): boolean => (key === 'wet' ? stored.wet !== edited.wet : stored.parameters[key] !== edited.parameters[key]);
  return withValues(edited, [...values].filter(([key]) => !moved(key)));
}

/** Playback stopped: each effect gets its stored knobs back. */
export function releaseInstrumentFxLanes(instruments: readonly InstrumentConfig[]): void {
  for (const [effectId, { engine, values }] of holds) {
    const effect = findInstrumentFx(instruments, effectId)?.effect;
    if (!effect) continue;
    // The live update skips keys the config does not name: a knob the song stored nothing for is sent at its rest.
    const rest = instrumentFxDefsOfType(effect.type).flatMap((def): Array<[string, number]> => {
      const value = def.key !== 'wet' && values.has(def.key) ? instrumentFxRest(effect.type, def) : null;
      return value === null ? [] : [[def.key, value]];
    });
    engine.updateInstrumentEffectParams(effectId, { ...effect, parameters: { ...Object.fromEntries(rest), ...effect.parameters } });
  }
  holds.clear();
}
