import { describe, it, expect, vi, beforeEach } from 'vitest';
import { formatThemeRegistry } from '../formatTheme';

// FORMAT-THEME-PICK-NOT-KEPT (owner 2026-12-21): a format theme picked in Settings was replaced at the
// next song load. Rule: the theme follows the song unless "Keep format theme" is on.
const [picked, song, song2] = Object.keys(formatThemeRegistry.formats);

async function freshStore(state?: Record<string, unknown>, version = 6) {
  localStorage.clear();
  if (state) localStorage.setItem('devilbox-theme', JSON.stringify({ state, version }));
  vi.resetModules();
  return (await import('../useThemeStore')).useThemeStore;
}

describe('Keep format theme', () => {
  beforeEach(() => localStorage.clear());

  it('off (default): the theme follows the song', async () => {
    const store = await freshStore();
    store.getState().pickFormatTheme([picked]);
    store.getState().setActiveFormat([song]);
    expect(store.getState().keepFormatTheme).toBe(false);
    expect(store.getState().activeFormatKeys).toEqual([song]);
  });

  it('on: the pick stays through song loads and a reload; switching off returns to the loaded song at once', async () => {
    let store = await freshStore();
    store.getState().setActiveFormat([song]);
    store.getState().pickFormatTheme([picked]);
    store.getState().setKeepFormatTheme(true);
    store.getState().setActiveFormat([song2]);
    expect(store.getState().activeFormatKeys).toEqual([picked]);

    vi.resetModules();
    store = (await import('../useThemeStore')).useThemeStore;
    store.getState().setActiveFormat([song2]);
    expect(store.getState().keepFormatTheme).toBe(true);
    expect(store.getState().activeFormatKeys).toEqual([picked]);

    store.getState().setKeepFormatTheme(false);
    expect(store.getState().activeFormatKeys).toEqual([song2]);
  });

  it('a version 5 save loads with the switch off and its format kept', async () => {
    const store = await freshStore({ currentThemeId: 'modern', formatThemesEnabled: true, activeFormatKeys: [song] }, 5);
    expect(store.getState().keepFormatTheme).toBe(false);
    expect(store.getState().activeFormatKeys).toEqual([song]);
    expect(store.getState().songFormatKeys).toEqual([song]);
  });
});
