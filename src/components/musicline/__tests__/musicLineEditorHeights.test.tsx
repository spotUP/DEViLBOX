/**
 * The track table and the pattern editors share the height left under the toolbar.
 *
 * The toolbar, channel status and track table sat together in one block capped at 220px; the first two take
 * about 150px, so the track table showed a single row (owner, 2026-12-13: "some of them are hardly visible").
 * The table's height is then dragged from its bottom edge (2026-12-13, useUIStore.orderMatrixHeight).
 * jsdom has no layout: this asserts the flex rules and the style height, not measured pixels.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, cleanup, screen, act } from '@testing-library/react';

vi.mock('@/engine/musicline/MusicLineEngine', () => ({ MusicLineEngine: { hasInstance: () => false } }));
vi.mock('@engine/TrackerReplayer', () => ({ getTrackerReplayer: () => ({}) }));
vi.mock('@components/tracker/PatternEditorCanvas', () => ({ PatternEditorCanvas: () => null }));

import { useFormatStore, useUIStore } from '@stores';
import { MusicLineView } from '../MusicLineView';

describe('MusicLine editor heights', () => {
  afterEach(() => {
    cleanup();
    useUIStore.setState({ orderMatrixCollapsed: false, orderMatrixHeight: 200 });
  });

  it('gives the track table the shared dragged height and the rest to the patterns, all of it when collapsed', () => {
    useFormatStore.setState({ channelTrackTables: [[0, 1], [0, 1]] });
    useUIStore.setState({ orderMatrixHeight: 260 });
    const { container } = render(<MusicLineView />);
    const table = screen.getByTestId('musicline-track-table');
    const patterns = screen.getByTestId('musicline-patterns');
    const view = container.firstElementChild!;

    // Both are direct children of the scrolling column; no capped block sits in between.
    expect(table.parentElement).toBe(view);
    expect(patterns.parentElement).toBe(view);
    expect(view.className).toContain('overflow-y-auto');
    expect(container.innerHTML).not.toContain('max-height');

    // Owner 2026-12-13: the split is dragged from the matrix's bottom edge (useUIStore.orderMatrixHeight).
    expect(table.className).toContain('flex-shrink-0');
    expect(patterns.className).toMatch(/\bflex-1 min-h-\[140px\]/);
    expect((table.firstElementChild as HTMLElement).style.height).toBe('260px');
    expect(screen.getByRole('separator', { name: 'Resize TRACK TABLE' })).toBeTruthy();

    act(() => useUIStore.getState().toggleOrderMatrixCollapsed());
    expect(table.className).not.toContain('min-h-');
    expect(screen.queryByRole('separator')).toBeNull();
    expect(screen.getByTitle('Expand TRACK TABLE')).toBeTruthy();
  });
});
