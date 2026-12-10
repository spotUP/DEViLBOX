import { describe, it, expect } from 'vitest';
import { activeFormatThemeKey, formatThemeRegistry } from '../formatTheme';
import { useTrackerStore } from '../useTrackerStore';
import { useFormatStore } from '../useFormatStore';

// Owner 2026-12-10: "i created a new pc engine song now and the theme was not switched". A preset song has no file, so its chip names the theme.
const card = (key: string | null) => formatThemeRegistry.formats[activeFormatThemeKey(key ? [key] : []) ?? '']?.platform;

describe('System-preset songs take their platform theme', () => {
  it('the PC Engine preset resolves to the pc-engine card', () => {
    useTrackerStore.getState().applySystemPreset('pce');
    expect(card(useFormatStore.getState().sourceThemeKey)).toBe('pc-engine');
  });

  it('the generic preset clears the key (user theme)', () => {
    useTrackerStore.getState().applySystemPreset('pce');
    useTrackerStore.getState().applySystemPreset('none');
    expect(useFormatStore.getState().sourceThemeKey).toBeNull();
  });
});
