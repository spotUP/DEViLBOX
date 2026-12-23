/**
 * The value under an automation lane, 0..1 on the lane's own scale: where the knob, fader or wheel stands now.
 * Null when the target has no value that can be read back (dub moves, the channel filter, keys of a whole-song
 * replayer, plug-in parameters): such a lane can only set its value, never add to it or scale it.
 */
import * as Tone from 'tone';
import { useAudioStore } from '@/stores/useAudioStore';
import { useInstrumentStore } from '@/stores/useInstrumentStore';
import { useMixerStore } from '@/stores/useMixerStore';
import { knobValue, readDubParameter } from '@/midi/performance/parameterRouter';
import { performanceRest } from '@/lib/automation/performanceLanes';
import { findMasterFxParamDef, normalizeMasterFx, parseMasterFxParam } from './MasterFxAutomationParams';
import { findInstrumentFx, instrumentFxDefs, instrumentFxStored, parseInstrumentFxParam } from './InstrumentFxAutomationParams';

const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));
/** The -40..0 dB span AutomationPlayer gives volume lanes. */
const fromDb = (db: number): number => clamp01((db + 40) / 40);

export function readLaneBase(parameter: string, channelIndex: number, instrumentId: number | null): number | null {
  const rest = performanceRest(parameter);
  if (rest !== null) return rest;

  const fxParam = parseMasterFxParam(parameter);
  if (fxParam) {
    const fx = useAudioStore.getState().masterEffects.find((e) => e.id === fxParam.effectId);
    const def = fx && findMasterFxParamDef(fx.type, fxParam.key);
    const value = fxParam.key === 'wet' ? fx?.wet : fx?.parameters[fxParam.key];
    return def && typeof value === 'number' ? clamp01(normalizeMasterFx(def, value)) : null;
  }

  const ownFx = parseInstrumentFxParam(parameter);
  if (ownFx) {
    const effect = findInstrumentFx(useInstrumentStore.getState().instruments, ownFx.effectId)?.effect;
    const def = effect && instrumentFxDefs(effect).find((d) => d.key === ownFx.key);
    const value = def ? instrumentFxStored(effect, def) : null;
    return def && value !== null ? clamp01(normalizeMasterFx(def, value)) : null;
  }

  if (parameter.startsWith('mixer.')) {
    const strip = useMixerStore.getState().channels[channelIndex];
    if (!strip) return null;
    switch (parameter) {
      case 'mixer.volume': return strip.volume > 0 ? fromDb(20 * Math.log10(strip.volume)) : 0;
      case 'mixer.pan': return clamp01((strip.pan + 1) / 2);
      default: return null;
    }
  }

  if (parameter === 'global.masterVolume') return fromDb(useAudioStore.getState().masterVolume);
  if (parameter === 'global.bpm') return clamp01((Tone.getTransport().bpm.value - 20) / (999 - 20));
  if (parameter.startsWith('dub.')) {
    const perChannel = parameter === 'dub.channelSend' && channelIndex >= 0;
    return parameter === 'dub.shapeSlot' ? null : readDubParameter(perChannel ? `${parameter}.ch${channelIndex}` : parameter);
  }

  const instrument = useInstrumentStore.getState().instruments.find((i) => i.id === instrumentId);
  return instrument ? knobValue(parameter, instrument) : null;
}
