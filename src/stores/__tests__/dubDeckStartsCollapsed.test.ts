/**
 * Owner 2026-12-06: the Dub Deck has one size (Full) and collapses to a thin
 * handle. Since 2026-12-27 the deck is one of the bottom panels: open means
 * useUIStore.bottomPanel === 'dub'; it starts null so every page load starts closed.
 */
import { describe, it, expect } from 'vitest';
import { useUIStore } from '@stores/useUIStore';

describe('Dub Deck collapse', () => {
  it('starts collapsed and toggles', () => {
    expect(useUIStore.getState().bottomPanel).toBeNull();
    useUIStore.getState().toggleBottomPanel('dub');
    expect(useUIStore.getState().bottomPanel).toBe('dub');
    useUIStore.getState().toggleBottomPanel('dub');
    expect(useUIStore.getState().bottomPanel).toBeNull();
  });

  it('the old size modes are gone from the UI store', () => {
    const s = useUIStore.getState() as unknown as Record<string, unknown>;
    expect('dubDeckDensity' in s).toBe(false);
    expect('dubDeckHidden' in s).toBe(false);
  });
});
