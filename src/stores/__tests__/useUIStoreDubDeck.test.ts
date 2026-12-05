/**
 * Dub deck collapse (dubDeckHidden) and density (dubDeckDensity) live in
 * useUIStore next to showInstrumentPanel and persist the same way: through the
 * store's partialize, and an older saved state without them keeps the defaults.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import '@stores';
import { useUIStore } from '@stores/useUIStore';
import { applySettings } from '@/hooks/useCloudSync';

const KEY = 'devilbox-ui-settings';

type PersistOptions = {
  partialize: (s: unknown) => Record<string, unknown>;
  merge: (persisted: unknown, current: unknown) => Record<string, unknown>;
};
const persistOptions = (): PersistOptions =>
  (useUIStore as unknown as { persist: { getOptions: () => PersistOptions } }).persist.getOptions();

describe('useUIStore dub deck flags', () => {
  beforeEach(() => {
    useUIStore.setState({ dubDeckHidden: false, dubDeckDensity: 'normal' });
  });

  it('defaults to shown and normal density', () => {
    const s = useUIStore.getState();
    expect(s.dubDeckHidden).toBe(false);
    expect(s.dubDeckDensity).toBe('normal');
  });

  it('setDubDeckHidden / setDubDeckDensity change the flags', () => {
    useUIStore.getState().setDubDeckHidden(true);
    useUIStore.getState().setDubDeckDensity('compact');
    expect(useUIStore.getState().dubDeckHidden).toBe(true);
    expect(useUIStore.getState().dubDeckDensity).toBe('compact');
  });

  it('persists both flags beside showInstrumentPanel', () => {
    useUIStore.getState().setDubDeckHidden(true);
    useUIStore.getState().setDubDeckDensity('compact');
    const saved = persistOptions().partialize(useUIStore.getState());
    expect(saved.dubDeckHidden).toBe(true);
    expect(saved.dubDeckDensity).toBe('compact');
    expect('showInstrumentPanel' in saved).toBe(true);
  });

  it('an older saved state without the flags keeps the defaults', () => {
    const merged = persistOptions().merge({ showInstrumentPanel: false }, useUIStore.getState());
    expect(merged.dubDeckHidden).toBe(false);
    expect(merged.dubDeckDensity).toBe('normal');
    expect(merged.showInstrumentPanel).toBe(false);
  });

  it('hidden=true survives a write to localStorage and a rehydrate', async () => {
    useUIStore.getState().setDubDeckHidden(true);
    expect(JSON.parse(localStorage.getItem(KEY) ?? '{}').state?.dubDeckHidden).toBe(true);
    useUIStore.setState({ dubDeckHidden: false }); // stands in for a fresh page; persist writes false
    localStorage.setItem(KEY, JSON.stringify({ state: { dubDeckHidden: true }, version: 2 }));
    await (useUIStore as unknown as { persist: { rehydrate: () => Promise<void> } }).persist.rehydrate();
    expect(useUIStore.getState().dubDeckHidden).toBe(true);
  });

  it('the login cloud pull does not overwrite local UI settings with the older server copy', () => {
    useUIStore.getState().setDubDeckHidden(true);
    applySettings({ ui: { state: { showInstrumentPanel: true }, version: 2 } });
    expect(JSON.parse(localStorage.getItem(KEY) ?? '{}').state?.dubDeckHidden).toBe(true);
    localStorage.removeItem(KEY);
    applySettings({ ui: { state: { dubDeckDensity: 'compact' }, version: 2 } });
    expect(JSON.parse(localStorage.getItem(KEY) ?? '{}').state?.dubDeckDensity).toBe('compact');
  });
});
