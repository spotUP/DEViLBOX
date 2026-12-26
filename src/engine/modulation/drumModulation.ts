/**
 * Macros and modulators on the drum synths that take a whole settings block. Their knobs are stored in panel units under
 * names their set() does not know (and some have no set()), so a 0-1 value sent by name is lost. Here the value goes
 * the way a panel edit goes: into a copy of the stored block, which the synth gets through applyConfig().
 */
import type { InstrumentConfig } from '@typedefs/instrument';
import type { knobValue, withLaneValue } from '@/midi/performance/parameterRouter';
import { soundsTheSame } from './modulationState';

const DRUM_BLOCKS: Readonly<Record<string, 'synare' | 'drumMachine' | 'parameters' | 'tr909'>> = {
  Synare: 'synare', DrumMachine: 'drumMachine', TR808: 'parameters', TR909: 'tr909',
};

/** `stored` is given only with a block that differs from the stored one for a while. */
type DrumSynth = { applyConfig(block: object, stored?: object): void };
/** The router's own functions, handed in by the caller: importing them here would widen the store import cycle. */
interface KnobRoutes { knobValue: typeof knobValue; withLaneValue: typeof withLaneValue }
interface Hold { stored: InstrumentConfig; turns: Map<string, number> }

/** What each instance is held at, away from its stored block. */
const holds = new WeakMap<object, Hold>();

const takesBlock = (instance: object): instance is DrumSynth => typeof (instance as Partial<DrumSynth>).applyConfig === 'function';

/** Hold knobs of a drum at 0-1 values. Returns the values that are no part of its block (the volume), or all for another synth. */
export function holdDrumParameters(instance: object, stored: InstrumentConfig, values: Array<[string, number]>, routes: KnobRoutes): Array<[string, number]> {
  const key = DRUM_BLOCKS[stored.synthType];
  const block = key && stored[key];
  if (!block || !takesBlock(instance)) return values;
  const inBlock = ([parameter, turn]: [string, number]): boolean => {
    const edited = routes.withLaneValue(parameter, stored, turn);
    return edited !== null && edited[key] !== block;
  };
  const taken = values.filter(inBlock);
  if (taken.length === 0) return values;

  let hold = holds.get(instance);
  // An edit gave the synth its plain block: the sums are sent afresh after it.
  if (!hold || !soundsTheSame(hold.stored, stored)) holds.set(instance, hold = { stored, turns: new Map() });
  hold.stored = stored;
  for (const [parameter, turn] of taken) hold.turns.set(parameter, turn);

  let live = stored;
  for (const [parameter, turn] of hold.turns) {
    const rest = routes.knobValue(parameter, stored);
    if (rest !== null && Math.abs(rest - turn) < 1e-6) continue; // at the knob: the stored value itself, not one rounded by the way back
    live = routes.withLaneValue(parameter, live, turn) ?? live;
  }
  instance.applyConfig(live[key] as object, block);
  return values.filter((value) => !taken.includes(value));
}

/** Playback stopped or jumped: the drum gets its stored block back. */
export function releaseDrumParameters(instance: object, stored: InstrumentConfig): void {
  const block = stored[DRUM_BLOCKS[stored.synthType]];
  if (holds.delete(instance) && block && takesBlock(instance)) instance.applyConfig(block);
}
