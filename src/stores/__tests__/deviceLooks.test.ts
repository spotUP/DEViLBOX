import { describe, expect, it } from 'vitest';
import { formatThemeRegistry, resolveTheme } from '../formatTheme';
import { themes } from '../useThemeStore';

describe('device looks', () => {
  const modern = themes.find((t) => t.id === 'modern')!;
  const on = (keys: string[]) => resolveTheme(modern, modern, { formatThemesEnabled: true, activeFormatKeys: keys }, formatThemeRegistry);

  it('gives a Game Boy song the Game Boy case, screen colours and font', () => {
    const gbs = on(['gbs']);
    expect(gbs.layers?.device).toBe('dmg');
    expect(gbs.colors.bg).toBe('#c4c4bc');
    expect(gbs.colors.bgTertiary).toBe('#c4c4bc'); // strict: no derived shades
    expect(gbs.colors.trackerRowEven).toBe('#9bbc0f');
    expect(gbs.layers?.font?.url).toBe('/fonts/unscii-8.ttf');
  });

  it('leaves other formats without a device', () => {
    expect(on(['xm']).layers?.device).toBeUndefined();
    expect(on(['mod']).layers?.device).toBeUndefined();
  });
});
