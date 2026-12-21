import { describe, expect, it, vi } from 'vitest';
import { useThemeStore, formatThemeActive } from '@stores/useThemeStore';
import { themePickerOptions, themePickerValue } from '@hooks/dialogs/useSettingsDialog';
import { silverLightOf } from '../mobileMockFlag';
import { silverTheme } from '../silverAppLook';

describe('silverLightOf', () => {
  it('reads the panel light back from every Silver 303 theme id', () => {
    expect(silverLightOf(silverTheme('day').id)).toBe('day');
    expect(silverLightOf(silverTheme('night').id)).toBe('night');
    expect(silverLightOf(silverTheme('colour', '#ff8800').id)).toBe('colour');
  });
  it('is null for every other theme', () => {
    expect(silverLightOf('modern')).toBeNull();
    expect(silverLightOf('silver-mock-dusk')).toBeNull();
  });
});

describe('a Silver 303 look picked in Settings', () => {
  it('comes back after a reload, and its surface rule reaches the Settings dialog and inline token fills', async () => {
    localStorage.setItem('devilbox-theme', JSON.stringify({ state: { ...useThemeStore.getState(), currentThemeId: silverTheme('night').id }, version: useThemeStore.persist.getOptions().version }));
    await useThemeStore.persist.rehydrate();
    await vi.waitFor(() => expect(document.documentElement.getAttribute('data-silver-look')).toBe('night'));
    expect(useThemeStore.getState().currentThemeId).toBe(silverTheme('night').id);
    const css = [...document.head.querySelectorAll('style')].find((node) => node.textContent?.includes('html[data-silver-look]'))!.textContent!;
    expect(css).toContain('.bg-ft2-bg,');
    expect(css).toContain('[style*="background: var(--color-bg"]');
    // No floating bar: the panel light is a Settings row.
    expect(document.body.textContent).not.toContain('Panel light');
  });
});

describe('the Settings Theme picker', () => {
  it('lists each Silver 303 light as its own theme after the app themes', () => {
    const labels = themePickerOptions([{ id: 'modern', name: 'Modern' }]).map((option) => option.label);
    expect(labels).toEqual(['Modern', 'Silver 303 Day', 'Silver 303 Night', 'Silver 303 Night Colour']);
  });
  it('maps every stored Silver id, the colour night with its lamp colour included, to its entry', () => {
    const values = themePickerOptions([]).map((option) => option.value);
    for (const id of [silverTheme('day').id, silverTheme('night').id, silverTheme('colour', '#ff8800').id]) {
      expect(values).toContain(themePickerValue({ currentThemeId: id, previousThemeId: 'modern', hardcoreMode: false }));
    }
    expect(themePickerValue({ currentThemeId: 'modern', previousThemeId: 'modern', hardcoreMode: false })).toBe('modern');
  });
  it('Format themes off: no format theme applies', () => {
    const state = { currentThemeId: 'modern', defaultThemeOnly: false };
    expect(formatThemeActive({ ...state, formatThemesEnabled: true })).toBe(true);
    expect(formatThemeActive({ ...state, formatThemesEnabled: false })).toBe(false);
  });
});
