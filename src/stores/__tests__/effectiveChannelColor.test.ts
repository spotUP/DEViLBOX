/** A channel's own colour wins; with Channel Role Colors off a role gives none; on, a role takes its fitted category colour. */
import { describe, it, expect } from 'vitest';
import { hardcoreThemes, modernTheme } from '../useThemeStore';
import { effectiveChannelColor, themeCategoryColors } from '../instrumentCategoryColors';

describe('effectiveChannelColor', () => {
  it('own colour wins over the role colour', () => {
    expect(effectiveChannelColor('#123456', 'bass', true, modernTheme)).toBe('#123456');
  });

  it('setting off: a role gives no colour', () => {
    expect(effectiveChannelColor(null, 'bass', false, modernTheme)).toBeUndefined();
  });

  it('setting on: a role takes the theme-fitted category colour, light themes included', () => {
    for (const theme of [modernTheme, ...hardcoreThemes]) {
      expect(effectiveChannelColor(undefined, 'bass', true, theme)).toBe(themeCategoryColors(theme).bass[0]);
      expect(effectiveChannelColor(undefined, 'percussion', true, theme)).toBe(themeCategoryColors(theme).percussion[0]);
      expect(effectiveChannelColor(undefined, 'skank', true, theme)).toBe(themeCategoryColors(theme).keys[0]);
    }
    expect(effectiveChannelColor(undefined, 'empty', true, modernTheme)).toBeUndefined();
    expect(effectiveChannelColor(undefined, null, true, modernTheme)).toBeUndefined();
  });
});
