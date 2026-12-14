// Picking a SID instrument in the instrument list must make GoatTracker's keyboard jam (GTKeyboardHandler, DAW keys,
// sound designer: all read useGTUltraStore.currentInstrument) play that instrument, not slot 1 (the drum kit's kick).
import { describe, expect, it, vi } from 'vitest';
import { useInstrumentStore } from '@/stores/useInstrumentStore';
import { useGTUltraStore, gtInstrumentConfig, type GTInstrumentView } from '@/stores/useGTUltraStore';

// No audio here: selecting an instrument also warms its synth up.
vi.mock('@/engine/ToneEngine', () => ({ getToneEngine: () => ({ ensureInstrumentReady: () => {} }) }));

const view = (name: string): GTInstrumentView => ({
  ad: 0x09, sr: 0x00, vibdelay: 0, gatetimer: 2, firstwave: 0x81, name, wavePtr: 1, pulsePtr: 0, filterPtr: 0, speedPtr: 0,
} as GTInstrumentView);

describe('GoatTracker jam instrument follows the instrument list', () => {
  it('selecting instrument N in the list sets the GT jam instrument to N', async () => {
    const list = useInstrumentStore.getState();
    for (const id of [1, 2, 5]) if (!list.instruments.some((i) => i.id === id)) list.addInstrument(gtInstrumentConfig(id, view(`SID ${id}`)));
    expect(useGTUltraStore.getState().currentInstrument).toBe(1);
    for (const id of [5, 2]) {
      useInstrumentStore.getState().setCurrentInstrument(id);
      await new Promise((r) => setTimeout(r, 50));
      expect(useGTUltraStore.getState().currentInstrument).toBe(id);
    }
  });
});
