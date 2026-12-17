/**
 * A song with no decoded grid opens in the scope view and says why.
 *
 * Owner 2026-12-18 loaded skyfox2.cus after the UADE scan grid was emptied
 * (no guessed notes, SCAN_GRID_REASON): "it looks and plays like normal no
 * notice". The reason reached the song (TrackerSong.gridUnmatchedReason) but
 * applyEditorMode dropped it, so the scope view never printed it.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { render, cleanup } from '@testing-library/react';
import { Sc68Visualizer } from '../Sc68Visualizer';
import { useFormatStore } from '@/stores/useFormatStore';

const REASON = 'No pattern decoder for this format yet: UADE plays the file, the grid stays empty instead of notes guessed from the Paula output.';

describe('scope view notice', () => {
  afterEach(() => cleanup());

  it('a scan song opens in the scope view with its reason printed', () => {
    useFormatStore.getState().applyEditorMode({ gridEstimated: true, gridUnmatchedReason: REASON });
    expect(useFormatStore.getState().editorMode).toBe('sc68');
    const { getByRole } = render(<Sc68Visualizer />);
    expect(getByRole('note').textContent).toBe(REASON);
  });

  it('a song with a decoded grid carries no reason', () => {
    useFormatStore.getState().applyEditorMode({ gridEstimated: true, gridUnmatchedReason: REASON });
    useFormatStore.getState().applyEditorMode({});
    expect(useFormatStore.getState().gridUnmatchedReason).toBeNull();
  });
});
