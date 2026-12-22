import { describe, it, expect } from 'vitest';
import { useUIStore } from '@stores/useUIStore';

/** Owner 2026-12-22: the TFMX pattern pool "needs to be collapsed by default"; the choice is then remembered. */
describe('the TFMX pattern pool', () => {
  it('starts folded and remembers being opened', () => {
    expect(useUIStore.getState().tfmxPoolCollapsed).toBe(true);
    useUIStore.getState().toggleTfmxPoolCollapsed();
    const saved = useUIStore.persist.getOptions().partialize!(useUIStore.getState()) as { tfmxPoolCollapsed: boolean };
    expect(saved.tfmxPoolCollapsed).toBe(false);
    useUIStore.getState().toggleTfmxPoolCollapsed();
  });
});
