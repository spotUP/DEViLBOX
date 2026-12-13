/**
 * KLYS-SIDEBAR-SCROLL (owner 2026-12-14): the order strip left of the klystrack pattern editor scrolled like crazy
 * during playback. klystrack's tracker position is the song ROW (projectKlysSong: one patternOrder entry per row),
 * and the sidebar ran a smooth scrollIntoView on every position change: an animation restarted at row rate that also
 * scrolled the ancestors. The sidebar now sets the list's own scrollTop to the nearest position, at once.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, cleanup, act } from '@testing-library/react';
import { useTrackerStore } from '@stores/useTrackerStore';
import { PatternOrderSidebar, nearestScrollTop } from '@components/arrangement/PatternOrderSidebar';

describe('order sidebar follows the playing position', () => {
  afterEach(() => { cleanup(); vi.restoreAllMocks(); });

  it('scrolls the least distance that shows the item, and not at all when it is visible', () => {
    expect(nearestScrollTop(0, 100, 40, 20)).toBe(0);
    expect(nearestScrollTop(0, 100, 100, 20)).toBe(20);
    expect(nearestScrollTop(200, 100, 150, 20)).toBe(150);
  });

  it('never starts a smooth scrollIntoView when the position advances row by row', () => {
    const spy = vi.fn();
    Element.prototype.scrollIntoView = spy;
    useTrackerStore.setState({ patternOrder: Array.from({ length: 64 }, (_, r) => r >> 4), currentPositionIndex: 0 });
    render(<PatternOrderSidebar />);
    for (let r = 1; r < 20; r++) act(() => { useTrackerStore.setState({ currentPositionIndex: r }); });
    expect(spy).not.toHaveBeenCalled();
  });
});
