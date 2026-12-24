import { describe, it, expect, vi } from 'vitest';

// DEADCTL-UNSETTABLE-STATE: settings no control could reach were deleted. A save that still holds them loads.
describe('saves holding deleted settings', () => {
  it('settings store: the other values load and the deleted setters are gone', async () => {
    localStorage.setItem('devilbox-settings', JSON.stringify({
      state: { asidDeviceAddress: 3, webusbStereo: true, masterTuning: 432 }, version: 16,
    }));
    vi.resetModules();
    const { useSettingsStore } = await import('../useSettingsStore');
    expect(useSettingsStore.getState().masterTuning).toBe(432);
    expect(useSettingsStore.getState()).not.toHaveProperty('setAsidDeviceAddress');
    expect(useSettingsStore.getState()).not.toHaveProperty('setWebusbStereo');
  });

  it('workbench store: a saved grid size does not stop the load', async () => {
    vi.resetModules();
    const first = (await import('../useWorkbenchStore')).useWorkbenchStore;
    const { name, version } = first.persist.getOptions();
    localStorage.setItem(name!, JSON.stringify({ state: { gridSize: 40, snapToGrid: true }, version }));
    vi.resetModules();
    const { useWorkbenchStore } = await import('../useWorkbenchStore');
    expect(useWorkbenchStore.getState().snapToGrid).toBe(true);
    expect(useWorkbenchStore.getState()).not.toHaveProperty('setGridSize');
  });
});
