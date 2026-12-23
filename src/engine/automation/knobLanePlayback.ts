/**
 * Plays the lanes of panel knobs (layoutLanes.ts) on every synth that is not a Tone.js one.
 *
 * A lane value goes through the same live update as an edit in the panel (`routeEngineUpdate`), with the stored
 * instrument left as it is. All lanes held on an instrument are in each update, because most synths take a whole block.
 */
import { routeEngineUpdate, useInstrumentStore } from '@/stores/useInstrumentStore';
import { knobLane, readAt, replacedAt, withShownKnobs, type KnobLane } from '@/lib/automation/layoutLanes';
import type { InstrumentConfig } from '@typedefs/instrument';
import type { getToneEngine } from '../ToneEngine';

type Engine = ReturnType<typeof getToneEngine>;
type Voice = { readVoice?: () => Promise<Uint8Array | null>; setVcedParam?: (parameter: number, value: number) => void };

interface Hold {
  engine: Engine;
  lane: KnobLane;
  value: number;
  stored: InstrumentConfig;
  instances: readonly unknown[];
}

const holds = new Map<number, Map<string, Hold>>();
/** The voice each DX7 played before its lanes: a bank voice's values are in the synth only, never in the config. */
const dx7Voices = new Map<object, Promise<Uint8Array | null>>();

function send(engine: Engine, instrument: InstrumentConfig, lane: KnobLane): void {
  const [root] = lane.path;
  if (root === 'volume') {
    engine.setInstrumentVolume(instrument.id, instrument.synthType, instrument.volume);
    return;
  }
  // The update sends what differs from `before`: this one knob, whatever the synth held.
  const before = replacedAt(instrument, lane.path, undefined) as InstrumentConfig;
  const block = (instrument as unknown as Record<string, unknown>)[root];
  routeEngineUpdate(engine, instrument.id, instrument, { [root]: block } as Partial<InstrumentConfig>, before);
}

const isDx7Voice = (stored: InstrumentConfig, lane: KnobLane): boolean => stored.synthType === 'DX7' && lane.path[1] === 'vced';

/** Hold a panel knob of an instrument at a 0-1 lane value, on each of its live instances. */
export function holdKnobLane(engine: Engine, stored: InstrumentConfig, id: string, value: number): void {
  const lane = knobLane(stored, id);
  if (!lane) return;
  const held = holds.get(stored.id) ?? new Map<string, Hold>();
  holds.set(stored.id, held);
  const instances = engine.instancesOf(stored.id);
  const last = held.get(id);
  if (last && last.value === value && last.stored === stored
    && last.instances.length === instances.length && instances.every((instance, i) => instance === last.instances[i])) return;
  if (isDx7Voice(stored, lane)) {
    for (const instance of instances as unknown as Array<object & Voice>) {
      if (instance.readVoice && !dx7Voices.has(instance)) dx7Voices.set(instance, instance.readVoice());
    }
  }
  held.set(id, { engine, lane, value, stored, instances: [...instances] });
  let next: unknown = stored;
  for (const hold of held.values()) {
    next = replacedAt(next, hold.lane.path, hold.lane.min + hold.value * (hold.lane.max - hold.lane.min));
  }
  send(engine, next as InstrumentConfig, lane);
}

/** Playback stopped: each instrument gets its stored knobs back. */
export function releaseKnobLanes(): void {
  for (const [instrumentId, held] of holds) {
    const stored = useInstrumentStore.getState().instruments.find((i) => i.id === instrumentId);
    if (!stored) continue;
    const back = withShownKnobs(stored, held.keys());
    for (const { engine, lane } of held.values()) {
      if (!isDx7Voice(stored, lane) || readAt(stored, lane.path) !== undefined) {
        send(engine, back, lane);
        continue;
      }
      const parameter = Number(lane.path[2]);
      for (const instance of engine.instancesOf(instrumentId) as unknown as Array<object & Voice>) {
        void dx7Voices.get(instance)?.then((voice) => { if (voice) instance.setVcedParam?.(parameter, voice[parameter]); });
      }
    }
  }
  holds.clear();
  dx7Voices.clear();
}
