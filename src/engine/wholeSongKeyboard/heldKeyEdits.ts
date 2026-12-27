/**
 * heldKeyEdits.ts - a held key follows its instrument. A panel knob, a MIDI controller and undo end in the
 * instrument store, so the key listens there; an automation lane leaves the store as it is and comes through
 * followEditedInstrument (routeEngineUpdate, the live update that all of them share).
 */
import type { InstrumentConfig } from '@/types/instrument';
import { getInstrumentStoreRefOrNull } from '@/stores/storeAccess';

type Values = Record<string, unknown>;

/** The numbers of `now` that differ from `before`. */
export const changedParams = (before: Values, now: Values): Values =>
  Object.fromEntries(Object.entries(now).filter(([param, value]) => typeof value === 'number' && value !== before[param]));

/** One for each held key that follows its instrument. */
const following = new Set<(instruments: InstrumentConfig[]) => void>();

/**
 * From now until the returned stop is called, sends every parameter that differs from what was sent before.
 * `sent`: what the key started with. `read`: the instrument's parameters now, null when it is no longer the key's.
 */
export function followEdits(sent: Values, read: (instruments: InstrumentConfig[]) => Values | null, send: (changed: Values) => void): () => void {
  const sync = (instruments: InstrumentConfig[]) => {
    const now = read(instruments);
    if (!now) return;
    const changed = changedParams(sent, now);
    sent = { ...sent, ...now };
    if (Object.keys(changed).length > 0) send(changed);
  };
  following.add(sync);
  const store = getInstrumentStoreRefOrNull();
  let seen = store?.getState().instruments;
  const unsubscribe = store?.subscribe(() => {
    const { instruments } = store.getState();
    if (instruments === seen) return;
    seen = instruments;
    sync(instruments);
  });
  if (seen) sync(seen);   // an edit made while the key's copy was being built
  return () => { following.delete(sync); unsubscribe?.(); };
}

/** An instrument as it must sound now, also when the store does not have it so (an automation lane). */
export function followEditedInstrument(inst: InstrumentConfig): void {
  if (following.size === 0) return;
  const stored = getInstrumentStoreRefOrNull()?.getState().instruments ?? [];
  const instruments = stored.map((i) => (i.id === inst.id ? inst : i));
  for (const sync of [...following]) sync(instruments);
}
