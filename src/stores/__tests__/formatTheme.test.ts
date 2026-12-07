import { describe, it, expect } from 'vitest';
import {
  resolveTheme, activeFormatThemeKey, themeSnapshot, instrumentGraphColors, snapToPalette, formatThemeRegistry,
  type FormatThemeRegistry,
} from '../formatTheme';
import { modernTheme, type Theme, type ThemeColors } from '../useThemeStore';

// Test colours only: not palette data.
const filled = (fill: string): ThemeColors => ({
  ...modernTheme.colors,
  bg: fill, cellNote: fill, cellVolume: fill, trackerRowEven: fill, trackerRowOdd: fill, accent: fill,
});
const user: Theme = { id: 'user', name: 'User', colors: filled('#111111') };
const modern: Theme = { id: 'modern', name: 'Modern', colors: filled('#222222') };
const on = (keys: string[]) => ({ formatThemesEnabled: true, activeFormatKeys: keys });

const registry: FormatThemeRegistry = {
  platforms: {
    handheld: { roles: { rowBg: '#aaaaaa', note: '#bbbbbb' }, layers: { device: 'dmg', palette: ['#000000', '#ffffff'] } },
  },
  formats: {
    full: { platform: 'handheld', roles: { note: '#cccccc', volume: null }, layers: { treatments: ['strict'] } },
    plain: { fallback: 'user', platform: 'handheld', roles: { note: '#cccccc' } },
    reset: { fallback: 'modern', roles: { note: '#cccccc' } },
    caret: { roles: { cursorBg: '#dd0044', cursorText: '#010101', cursorRowText: '#020202', effectParam: '#3344ff' } },
  },
};

describe('resolveTheme', () => {
  it('ships a registry whose formats all name a platform, and returns the user theme itself for an unknown format', () => {
    for (const d of Object.values(formatThemeRegistry.formats)) expect(formatThemeRegistry.platforms[d.platform ?? '']).toBeDefined();
    expect(resolveTheme(user, modern, on(['no-such-format']))).toBe(user);
  });

  it('returns the user theme itself when off, when no song is loaded, and for an unknown format', () => {
    expect(resolveTheme(user, modern, { formatThemesEnabled: false, activeFormatKeys: ['full'] }, registry)).toBe(user);
    expect(resolveTheme(user, modern, { formatThemesEnabled: true, activeFormatKeys: null }, registry)).toBe(user);
    expect(resolveTheme(user, modern, on(['nope']), registry)).toBe(user);
  });

  it('layers format over platform over user theme', () => {
    const t = resolveTheme(user, modern, on(['nope', 'FULL']), registry);
    expect(t.id).toBe('user');
    expect(t.colors.cellNote).toBe('#cccccc');        // format
    expect(t.colors.trackerNote).toBe('#cccccc');
    expect(t.colors.trackerRowEven).toBe('#aaaaaa');  // platform
    expect(t.colors.trackerRowOdd).toBe('#aaaaaa');
    expect(t.colors.cellVolume).toBe('#111111');      // null role falls back to the user theme
    expect(t.colors.bg).toBe('#111111');
    expect(t.layers).toEqual({ device: 'dmg', palette: ['#000000', '#ffffff'], treatments: ['strict'] });
  });

  it('returns the user theme itself while the format is overridden, the format theme once cleared', () => {
    const kept = { ...on(['nope', 'FULL']), formatThemeOverrides: ['full'] };
    expect(resolveTheme(user, modern, kept, registry)).toBe(user);
    expect(resolveTheme(user, modern, { ...kept, formatThemeOverrides: ['plain'] }, registry).colors.cellNote).toBe('#cccccc');
    expect(resolveTheme(user, modern, { ...kept, formatThemeOverrides: [] }, registry).colors.cellNote).toBe('#cccccc');
    expect(activeFormatThemeKey(['nope', 'FULL'], registry)).toBe('full');
    expect(activeFormatThemeKey(['nope'], registry)).toBeUndefined();
    expect(activeFormatThemeKey(null, registry)).toBeUndefined();
  });

  it('honours the fallback override', () => {
    const plain = resolveTheme(user, modern, on(['plain']), registry);
    expect(plain.colors.trackerRowEven).toBe('#111111'); // platform skipped
    expect(plain.layers?.device).toBeUndefined();
    const reset = resolveTheme(user, modern, on(['reset']), registry);
    expect(reset.colors.bg).toBe('#222222');             // Modern, not the user theme
    expect(reset.colors.cellNote).toBe('#cccccc');
  });

  it('returns a stable object for the same inputs', () => {
    expect(resolveTheme(user, modern, on(['full']), registry)).toBe(resolveTheme(user, modern, on(['full']), registry));
  });
});

describe('themeSnapshot', () => {
  it('keeps the pre-format-theme mapping for a plain theme', () => {
    const s = themeSnapshot({ ...user, colors: { ...user.colors, textSecondary: '#333333', textMuted: '#444444', accentSecondary: '#555555', trackerRowHighlight: '#101010' } });
    expect(s.textNote).toBe('#333333');
    expect(s.lineNumber).toBe('#444444');
    expect(s.lineNumberHighlight).toBe('#555555');
    expect(s.rowSecondaryHighlight).toBe('#242424');
  });

  it('uses format roles and snaps derived shades to a strict palette', () => {
    const s = themeSnapshot(resolveTheme(user, modern, on(['full']), registry));
    expect(s.textNote).toBe('#cccccc');
    expect(s.bg).toBe('#aaaaaa');
    expect(s.rowSecondaryHighlight).toBe('#000000');
    expect(snapToPalette('#f0f0f0', ['#000000', '#ffffff'])).toBe('#ffffff');
    expect(snapToPalette('#f0f0f0', undefined)).toBe('#f0f0f0');
  });
});

describe('themeSnapshot cursor roles', () => {
  it('leaves them unset for a plain theme so the grid keeps accent, and carries a palette that has them', () => {
    const plain = themeSnapshot(user);
    expect([plain.cursorBg, plain.cursorText, plain.cursorRowText, plain.textEffectParam]).toEqual([undefined, undefined, undefined, undefined]);
    const s = themeSnapshot(resolveTheme(user, modern, on(['caret']), registry));
    expect([s.cursorBg, s.cursorText, s.cursorRowText, s.textEffectParam]).toEqual(['#dd0044', '#010101', '#020202', '#3344ff']);
  });
});

describe('instrumentGraphColors', () => {
  it('falls back to existing tokens and takes format overrides', () => {
    expect(instrumentGraphColors(user).line).toBe('#111111');
    expect(instrumentGraphColors({ ...user, colors: { ...user.colors, graphLine: '#dddddd' } }).line).toBe('#dddddd');
  });
});
