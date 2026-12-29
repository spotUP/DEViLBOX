/**
 * Words for an automation lane where no instrument parameter list names it (dub moves, chip
 * registers, the song lane), and the number shown for a lane value.
 */
import { useInstrumentStore } from '@/stores/useInstrumentStore';
import { effectDisplayName } from '@constants/unifiedEffects';
import { findInstrumentFx, instrumentFxDefsOfType, parseInstrumentFxParam } from '@engine/automation/InstrumentFxAutomationParams';
import { laneSteps } from './laneSteps';
import { HYBRID_PARAMS } from '@/engine/amigahybrid/amigaHybridParams';
import { HYBRID_LANE } from './hybridKnobLane';

/** Dub lanes whose id says nothing to a reader; other dub.<moveId> lanes split the id. */
const DUB_LANE_NAMES: Record<string, string> = { channelSend: 'Send', shapeSlot: 'Shape' };

const words = (id: string): string => id.replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase());

/** 'dub.echoIntensity' -> 'Dub Echo Intensity', 'paula.0.volume' -> 'Paula 1 Volume', 'global.tempo' -> 'Global Tempo'. */
export function laneLabel(parameter: string): string {
  const fx = parseInstrumentFxParam(parameter);
  if (fx) {
    const effect = findInstrumentFx(useInstrumentStore.getState().instruments, fx.effectId)?.effect;
    return effect
      ? `${effectDisplayName(effect)}: ${instrumentFxDefsOfType(effect.type).find((d) => d.key === fx.key)?.label ?? words(fx.key)}`
      : `Effect Missing: ${words(fx.key)}`;
  }
  if (parameter.startsWith('dub.')) {
    const id = parameter.slice(4);
    return `Dub ${DUB_LANE_NAMES[id] ?? words(id)}`;
  }
  if (parameter.startsWith('pad.')) return `Effect Pad ${words(parameter.slice(4))}`;
  if (parameter.startsWith('macro.')) return words(parameter.slice('macro.'.length)).replace(/(\d+)$/, ' $1');
  // 'knob.<block>.<key>': the block is the synth's own name, which the lane's channel shows already.
  if (parameter.startsWith('knob.')) {
    const path = parameter.split('.').slice(1);
    return (path.length > 1 ? path.slice(1) : path).map(words).join(' ');
  }
  // A knob of an Amiga Hybrid patch has the name its patch table gives it; the track shows the engine already.
  if (parameter.startsWith(HYBRID_LANE)) {
    const key = parameter.slice(HYBRID_LANE.length);
    for (const defs of Object.values(HYBRID_PARAMS)) { const def = defs.find((d) => d.key === key && d.bit === undefined); if (def) return def.label; }
    return words(key);
  }
  if (parameter.startsWith('performance.')) return words(parameter.slice('performance.'.length));
  const parts = parameter.split('.');
  if (parts.length >= 3) {
    const [chip, ch, ...rest] = parts;
    return `${words(chip)} ${(parseInt(ch, 10) || 0) + 1} ${words(rest.join(' '))}`;
  }
  return parts.map(words).join(' ');
}

/** A lane value (0..1) as the header and the pointer tag show it: its step name, else 0 to 100. */
export function laneValueText(value: number, parameter: string): string {
  const steps = laneSteps(parameter);
  return steps ? steps[Math.round(Math.max(0, Math.min(1, value)) * (steps.length - 1))] : String(Math.round(value * 100));
}
