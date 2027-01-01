/**
 * replacePreset - a preset picked for an instrument takes the place of the sound before it, as one step of undo.
 *
 * The instrument store merges `parameters` key by key, so what the old sound had and the new one does not (a
 * modulation, a loaded patch file, a turned knob) has to be named to go away.
 */
import type { InstrumentConfig } from '@typedefs/instrument';
import { useHistoryStore } from '@stores/useHistoryStore';
import { useInstrumentStore } from '@stores/useInstrumentStore';

/** The instrument with every edit in it, also one that waits for its frame. */
const stored = (instrumentId: number) => {
  useInstrumentStore.getState().flushRealtimeEdits();
  return useInstrumentStore.getState().instruments.find((i) => i.id === instrumentId);
};

/** The parameters of a whole patch, with every other one the instrument holds cleared. */
export function wholePatchParameters(instrumentId: number, parameters: Record<string, unknown> = {}): Record<string, unknown> {
  const cleared = Object.keys(stored(instrumentId)?.parameters ?? {}).filter((key) => !(key in parameters));
  return { ...Object.fromEntries(cleared.map((key) => [key, undefined])), ...parameters };
}

/**
 * Opens one step of undo for an instrument. The returned function closes it: what the instrument holds then, against
 * what it held at the opening, is the step. Nothing changed, or a draft the store does not hold yet: no step.
 */
export function instrumentStep(instrumentId: number | undefined, describe: (name: string) => string): () => void {
  const before = instrumentId === undefined ? undefined : stored(instrumentId);
  return () => {
    const after = instrumentId === undefined ? undefined : stored(instrumentId);
    if (!before || !after || before === after) return;
    useHistoryStore.getState().pushKitAction(describe(after.name), { id: after.id, before: before as InstrumentConfig, after: after as InstrumentConfig });
  };
}

/** Runs `change` and makes what it did to the instrument one step of undo. A draft the store does not hold yet makes none. */
export function asPresetStep(instrumentId: number | undefined, change: () => void): void {
  const close = instrumentStep(instrumentId, (name) => `Preset ${name}`);
  change();
  close();
}
