import { describe, expect, it } from 'vitest';
import { useThemeStore } from '../useThemeStore';

// THEME-FONTS-LOST (owner 2026-12-17): every format look must put its bitmap face on the chrome and grid font variables.
describe('format look fonts reach the document', () => {
  const root = () => document.documentElement;
  it.each([
    ['mod', 'PT2', 'panelBevel'],
    ['xm', 'IbmVga8x16', 'pixelFont'],
    ['tfmx', 'TopazUnicode', 'pixelFont'],
    ['nsf', 'PressStart2P', 'pixelFont'],
  ])('%s draws in %s in every theme mode', (format, face, treatment) => {
    const store = useThemeStore.getState();
    store.setFormatThemesEnabled(true);
    store.setActiveFormat([format]);
    for (const mode of ['original', 'dark', 'light'] as const) {
      store.setThemeMode(mode);
      expect(root().getAttribute('data-format-treatments')).toContain(treatment);
      for (const v of ['--theme-font-mono', '--theme-font-code', '--theme-font-sans']) {
        expect(root().style.getPropertyValue(v), `${format} ${mode} ${v}`).toContain(`'${face}'`);
      }
    }
    store.setActiveFormat(null);
    store.setThemeMode('original');
  });

  // Owner 2026-12-17: Amiga formats with no font of their own draw in PT2; a format with its own font keeps it; non-Amiga formats do not take PT2.
  it.each([
    ['custommade', 'PT2'],
    ['bendaglish', 'PT2'],
    ['robhubbard', 'PT2'],
    ['tfmx', 'TopazUnicode'],
  ])('Amiga format %s draws in %s', (format, face) => {
    const store = useThemeStore.getState();
    store.setFormatThemesEnabled(true);
    store.setActiveFormat([format]);
    for (const v of ['--theme-font-mono', '--theme-font-code', '--theme-font-sans']) {
      expect(root().style.getPropertyValue(v), `${format} ${v}`).toContain(`'${face}'`);
    }
    store.setActiveFormat(null);
  });

  it('a non-Amiga format (sid) does not take the PT2 font', () => {
    const store = useThemeStore.getState();
    store.setFormatThemesEnabled(true);
    store.setActiveFormat(['sid']);
    for (const v of ['--theme-font-mono', '--theme-font-code', '--theme-font-sans']) {
      expect(root().style.getPropertyValue(v), v).not.toContain("'PT2'");
    }
    store.setActiveFormat(null);
  });
});
