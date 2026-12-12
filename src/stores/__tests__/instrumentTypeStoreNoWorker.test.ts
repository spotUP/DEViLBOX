// Regression: classifyInstruments assumed a Worker global; in node (editability census via openSong)
// it threw `Worker is not defined` as an unhandled error and the census vitest exited 1.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { InstrumentConfig } from '@typedefs/instrument';
import { useInstrumentTypeStore } from '../useInstrumentTypeStore';

describe('instrument classifier without a Worker global', () => {
  const saved = (globalThis as { Worker?: unknown }).Worker;
  beforeEach(() => { delete (globalThis as { Worker?: unknown }).Worker; });
  afterEach(() => { if (saved !== undefined) (globalThis as { Worker?: unknown }).Worker = saved; });

  it('resolves deterministic synths and skips the CED paths instead of throwing', () => {
    const insts = [
      { id: 1, name: 'kick', synthType: 'TR909' },
      { id: 2, name: 'lead', synthType: 'Synth' },
    ] as unknown as InstrumentConfig[];
    expect(() => useInstrumentTypeStore.getState().classifyInstruments(insts)).not.toThrow();
    const s = useInstrumentTypeStore.getState();
    expect(s.results.get(1)?.instrumentType).toBe('percussion');
    expect(s.pendingIds.has(2)).toBe(false);
  });
});
