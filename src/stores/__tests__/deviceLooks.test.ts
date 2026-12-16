import { describe, expect, it } from 'vitest';
import { formatThemeRegistry, resolveTheme } from '../formatTheme';
import { DEVICE_LOOKS } from '../deviceLooks';
import { themes } from '../useThemeStore';

describe('device looks', () => {
  const modern = themes.find((t) => t.id === 'modern')!;
  const on = (keys: string[]) => resolveTheme(modern, modern, { formatThemesEnabled: true, activeFormatKeys: keys }, formatThemeRegistry);

  it('gives a Game Boy song the Game Boy case, screen colours and font', () => {
    const gbs = on(['gbs']);
    expect(gbs.layers?.device).toBe('dmg');
    expect(gbs.colors.bg).toBe('#c4c4bc');
    expect(gbs.colors.bgTertiary).toBe('#d0d0c8'); // the case colour, fields one step off it (THEME-PANEL-FLOOR)
    expect(gbs.colors.trackerRowEven).toBe('#9bbc0f');
    expect(gbs.layers?.font?.url).toBe('/fonts/unscii-8.ttf');
  });

  it('leaves other formats without a device', () => {
    expect(on(['xm']).layers?.device).toBeUndefined();
    expect(on(['mod']).layers?.device).toBeUndefined();
  });
});

it('registers one look per device card', () => {
  const devices = Object.values(DEVICE_LOOKS.platforms).map((platform) => platform.layers?.device);
  expect(devices).toEqual(['dmg', 'cgb', 'wsw', 'lynx', 'gba', 'pkm']);
});
