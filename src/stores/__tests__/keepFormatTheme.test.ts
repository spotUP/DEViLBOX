import { describe, it, expect, vi, beforeEach } from 'vitest';
import { formatThemeRegistry } from '../formatTheme';

// FORMAT-THEME-PICK-NOT-KEPT (owner 2026-12-21): a format theme picked in Settings was replaced at the
// next song load. Rule: the theme follows the song unless one is named.
// SETTINGS-FORMAT-THEME-DOUBLED (owner 2026-12-24): three overlapping rows became the one Format theme select.
const [picked, song, song2] = Object.keys(formatThemeRegistry.formats);

async function freshStore(state?: Record<string, unknown>, version = 6) {
  localStorage.clear();
  if (state) localStorage.setItem('devilbox-theme', JSON.stringify({ state, version }));
  vi.resetModules();
  return (await import('../useThemeStore')).useThemeStore;
}

describe('Format theme choice', () => {
  beforeEach(() => localStorage.clear());

  it('follows the song by default', async () => {
    const store = await freshStore();
    store.getState().setActiveFormat([song]);
    expect((await import('../useThemeStore')).formatThemeChoice(store.getState())).toBe('song');
    expect(store.getState().activeFormatKeys).toEqual([song]);
  });

  it('a named theme stays through song loads and a reload; following again shows the loaded song at once', async () => {
    let store = await freshStore();
    store.getState().setActiveFormat([song]);
    store.getState().setFormatThemeChoice(picked);
    store.getState().setActiveFormat([song2]);
    expect(store.getState().activeFormatKeys).toEqual([picked]);

    vi.resetModules();
    const reloaded = await import('../useThemeStore');
    store = reloaded.useThemeStore;
    store.getState().setActiveFormat([song2]);
    expect(reloaded.formatThemeChoice(store.getState())).toBe(picked);
    expect(store.getState().activeFormatKeys).toEqual([picked]);

    store.getState().setFormatThemeChoice('song');
    expect(store.getState().activeFormatKeys).toEqual([song2]);
  });

  it('off shows the user theme for every song, also after a named theme', async () => {
    const store = await freshStore();
    const { modernTheme } = await import('../useThemeStore');
    store.getState().setFormatThemeChoice(picked);
    expect(store.getState().getCurrentTheme()).not.toBe(modernTheme);
    store.getState().setFormatThemeChoice('off');
    store.getState().setActiveFormat([song]);
    expect(store.getState().getCurrentTheme()).toBe(modernTheme);
    store.getState().setFormatThemeChoice('song');
    expect(store.getState().activeFormatKeys).toEqual([song]);
  });

  it.each([
    ['format themes on', { formatThemesEnabled: true, keepFormatTheme: false, activeFormatKeys: [song] }, 'song'],
    ['format themes off', { formatThemesEnabled: false, keepFormatTheme: false, activeFormatKeys: [song] }, 'off'],
    ['off with a kept theme', { formatThemesEnabled: false, keepFormatTheme: true, activeFormatKeys: [picked] }, 'off'],
    ['a kept theme', { formatThemesEnabled: true, keepFormatTheme: true, activeFormatKeys: [picked] }, picked],
    ['a kept "None"', { formatThemesEnabled: true, keepFormatTheme: true, activeFormatKeys: null }, 'off'],
  ])('a save of the old switches keeps its meaning: %s', async (_name, state, choice) => {
    const store = await freshStore({ currentThemeId: 'modern', songFormatKeys: [song], ...state });
    const { formatThemeChoice, modernTheme } = await import('../useThemeStore');
    store.getState().setActiveFormat([song2]);
    expect(formatThemeChoice(store.getState())).toBe(choice);
    if (choice === 'off') expect(store.getState().getCurrentTheme()).toBe(modernTheme);
    else expect(store.getState().activeFormatKeys).toEqual([choice === 'song' ? song2 : choice]);
  });

  it('a version 5 save follows the song and keeps its format', async () => {
    const store = await freshStore({ currentThemeId: 'modern', formatThemesEnabled: true, activeFormatKeys: [song] }, 5);
    expect(store.getState().keepFormatTheme).toBe(false);
    expect(store.getState().activeFormatKeys).toEqual([song]);
    expect(store.getState().songFormatKeys).toEqual([song]);
  });

  it('no format theme key collides with the two fixed choices', () => {
    expect(formatThemeRegistry.formats).not.toHaveProperty('song');
    expect(formatThemeRegistry.formats).not.toHaveProperty('off');
  });
});
