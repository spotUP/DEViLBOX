import type { EffectConfig, InstrumentConfig } from '@typedefs/instrument';
import { getToneEngine } from '@engine/ToneEngine';

/**
 * Loads a full DB303 preset into an instrument: the synth config, and the effect chain when the preset names one
 * (an empty list clears it). One path for the editor and the popped-out faceplate.
 */
export async function applyTB303Preset(
  instrument: Pick<InstrumentConfig, 'id' | 'tb303'>,
  preset: Record<string, unknown>,
  change: (updates: Partial<InstrumentConfig>) => void,
): Promise<void> {
  if (preset.tb303) change({ tb303: { ...instrument.tb303, ...(preset.tb303 as Record<string, unknown>) } as InstrumentConfig['tb303'] });
  if (preset.effects === undefined) return;
  const effects = (preset.effects as Array<Record<string, unknown>>).map((fx, i) => ({
    ...fx,
    id: (fx.id as string) || `tb303-fx-${Date.now()}-${i}`,
  })) as EffectConfig[];
  change({ effects });
  try {
    await getToneEngine().rebuildInstrumentEffects(instrument.id, effects);
  } catch {
    // Engine not initialized yet
  }
}
