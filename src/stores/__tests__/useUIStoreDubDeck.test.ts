/**
 * Dub deck collapse (dubDeckHidden) and density (dubDeckDensity) live in
 * useUIStore next to showInstrumentPanel. Density persists through partialize;
 * the handle state does not: every page load starts at the handle (owner
 * 2026-12-06, "dub deck should be collapsed by default").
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

  it('starts at the handle with normal density', () => {
    const fresh = persistOptions().merge({}, { ...useUIStore.getState(), dubDeckHidden: true });
    expect(fresh.dubDeckHidden).toBe(true);
    expect(useUIStore.getState().dubDeckDensity).toBe('normal');
  });

  it('setDubDeckHidden / setDubDeckDensity change the flags', () => {
    useUIStore.getState().setDubDeckHidden(true);
    useUIStore.getState().setDubDeckDensity('compact');
    expect(useUIStore.getState().dubDeckHidden).toBe(true);
    expect(useUIStore.getState().dubDeckDensity).toBe('compact');
  });

  it('persists density but never the handle state', () => {
    useUIStore.getState().setDubDeckDensity('compact');
    const saved = persistOptions().partialize(useUIStore.getState());
    expect('dubDeckHidden' in saved).toBe(false);
    expect(saved.dubDeckDensity).toBe('compact');
    expect('showInstrumentPanel' in saved).toBe(true);
  });

  it('an older save that holds dubDeckHidden=false still loads at the handle', () => {
    const merged = persistOptions().merge(
      { showInstrumentPanel: false, dubDeckHidden: false }, { ...useUIStore.getState(), dubDeckHidden: true });
    expect(merged.dubDeckHidden).toBe(true);
    expect(merged.dubDeckDensity).toBe('normal');
    expect(merged.showInstrumentPanel).toBe(false);
  });

  it('the login cloud pull does not overwrite local UI settings with the older server copy', () => {
    useUIStore.getState().setDubDeckDensity('compact');
    applySettings({ ui: { state: { showInstrumentPanel: true }, version: 2 } });
    expect(JSON.parse(localStorage.getItem(KEY) ?? '{}').state?.dubDeckDensity).toBe('compact');
    localStorage.removeItem(KEY);
    applySettings({ ui: { state: { dubDeckDensity: 'normal' }, version: 2 } });
    expect(JSON.parse(localStorage.getItem(KEY) ?? '{}').state?.dubDeckDensity).toBe('normal');
  });
});
