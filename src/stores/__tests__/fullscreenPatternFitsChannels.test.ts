/**
 * Owner 2026-12-08: "the fullscreen pattern view should zoom to fit".
 * Entering fullscreen turns fit all channels on; leaving restores the user's
 * setting, so the manual zoom (trackerZoom) is back as it was.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { useUIStore } from '@stores/useUIStore';
import { useSettingsStore } from '@stores/useSettingsStore';

const fit = () => useSettingsStore.getState().fitAllChannelsTracker;

describe('fullscreen pattern view fits every channel', () => {
  beforeEach(() => {
    useUIStore.getState().setEditorFullscreen(false);
    useUIStore.getState().setTrackerZoom(140); // manual zoom: fit goes off
  });

  it('turns fit on while fullscreen and restores the manual zoom on exit', () => {
    expect(fit()).toBe(false);
    useUIStore.getState().toggleEditorFullscreen();
    expect(fit()).toBe(true);
    useUIStore.getState().toggleEditorFullscreen();
    expect(fit()).toBe(false);
    expect(useUIStore.getState().trackerZoom).toBe(140);
  });

  it('keeps fit on after exit when it was on before', () => {
    useSettingsStore.getState().setFitAllChannelsTracker(true);
    useUIStore.getState().setEditorFullscreen(true);
    useUIStore.getState().setEditorFullscreen(true); // repeat must not overwrite the saved value
    useUIStore.getState().setEditorFullscreen(false);
    expect(fit()).toBe(true);
  });

  it('a manual zoom inside fullscreen still wins until exit', () => {
    useUIStore.getState().setEditorFullscreen(true);
    useUIStore.getState().setTrackerZoom(80);
    expect(fit()).toBe(false);
    useUIStore.getState().setEditorFullscreen(false);
    expect(fit()).toBe(false);
    expect(useUIStore.getState().trackerZoom).toBe(80);
  });
});
