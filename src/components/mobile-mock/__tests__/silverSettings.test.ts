import { describe, expect, it, vi } from 'vitest';
import { useThemeStore } from '@stores/useThemeStore';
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
