import { getToneEngine } from '@engine/ToneEngine';
import { useInstrumentStore } from '@stores/useInstrumentStore';

/** Puts the stored effect chain of an instrument in the audio graph: `updateInstrument` only stores the chain a preset brings. */
export async function rebuildStoredEffects(instrumentId: number): Promise<void> {
  const effects = useInstrumentStore.getState().instruments.find((i) => i.id === instrumentId)?.effects;
  if (!effects) return;
  try {
    await getToneEngine().rebuildInstrumentEffects(instrumentId, effects);
  } catch {
    // Engine not initialized yet: it builds the chain from the store when it starts the instrument
  }
}
