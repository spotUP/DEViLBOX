/**
 * Owner, 2026-10-07: "after loading sunvox and playing it the whole pattern
 * display is dead, even for all formats loaded after it". The SunVox loader set a
 * view mode of its own that a plain song never left. That mode is gone; a load
 * must still leave the view the user chose alone.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { useFormatStore } from '@/stores/useFormatStore';
import { useUIStore } from '@/stores/useUIStore';

describe('A plain song load and the tracker view mode', () => {
  beforeEach(() => {
    useUIStore.getState().setTrackerViewMode('tracker');
  });

  it('a user-chosen grid view is left alone by a classic load', () => {
    useUIStore.getState().setTrackerViewMode('grid');
    useFormatStore.getState().applyEditorMode({});
    expect(useUIStore.getState().trackerViewMode).toBe('grid');
  });
});
