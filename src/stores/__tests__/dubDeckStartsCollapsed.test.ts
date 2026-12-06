/**
 * Owner 2026-12-06: the Dub Deck has one size (Full) and collapses to a thin
 * handle. The collapse flag is useDubStore.stripCollapsed; it starts true so
 * every page load starts at the handle.
 */
import { describe, it, expect } from 'vitest';
import { useDubStore } from '@stores/useDubStore';
import { useUIStore } from '@stores/useUIStore';

describe('Dub Deck collapse', () => {
  it('starts collapsed and toggles', () => {
    expect(useDubStore.getState().stripCollapsed).toBe(true);
    useDubStore.getState().setStripCollapsed(false);
    expect(useDubStore.getState().stripCollapsed).toBe(false);
    useDubStore.getState().setStripCollapsed(true);
  });

  it('the old size modes are gone from the UI store', () => {
    const s = useUIStore.getState() as unknown as Record<string, unknown>;
    expect('dubDeckDensity' in s).toBe(false);
    expect('dubDeckHidden' in s).toBe(false);
  });
});
