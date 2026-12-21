/**
 * SILVER-LOOK-NO-MASHUP: a Silver 303 look replaces the active retro / format theme, and a retro theme runs no
 * silver code. Both directions, on the real store and the real document.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useInstrumentColors } from '@hooks/useInstrumentColors';
import { formatThemeRegistry, resolveTheme } from '@stores/formatTheme';
import { formatThemeActive, hardcoreThemes, modernTheme, useThemeStore } from '@stores/useThemeStore';
import { getKnobFace } from '@components/controls/knobFace';
import { applySilverLook, silverTheme, startSilverLook } from '../silverAppLook';
import { capPaint, DB303_CAP_STOPS } from '../Db303SilverLook';

const root = document.documentElement;
const store = () => useThemeStore.getState();
const formatKey = Object.keys(formatThemeRegistry.formats).find((key) =>
  resolveTheme(modernTheme, modernTheme, { formatThemesEnabled: true, activeFormatKeys: [key] }).colors.bg !== modernTheme.colors.bg)!;
const retro = hardcoreThemes[0];
const silverStyle = () => [...document.head.querySelectorAll('style')].find((node) => node.textContent?.includes('html[data-silver-look]'))!;

describe('silver look and retro themes never mix', () => {
  beforeAll(() => {
    useThemeStore.setState({ formatThemesEnabled: true, defaultThemeOnly: false });
    startSilverLook('day');
  });

  it('a retro skin with a format theme loaded: the silver look replaces both', () => {
    store().setTheme(retro.id);
    store().setActiveFormat([formatKey]);
    // The mix to replace is really there first.
    expect(root.getAttribute('data-theme')).not.toBe(modernTheme.id);
    expect(store().getCurrentTheme().colors.bg).not.toBe(retro.colors.bg);
    expect(formatThemeActive(store())).toBe(true);

    for (const light of ['day', 'night'] as const) {
      applySilverLook(light);
      const silver = silverTheme(light);
      expect(store().getCurrentTheme().colors).toEqual(silver.colors);
      expect(store().hardcoreMode).toBe(false);
      expect(formatThemeActive(store())).toBe(false);
      expect(root.getAttribute('data-theme')).toBe(silver.id);
      expect(root.hasAttribute('data-format-device')).toBe(false);
      expect(root.hasAttribute('data-format-treatments')).toBe(false);
      expect(root.style.getPropertyValue('--color-bg')).toBe(silver.colors.bg);
    }
  });

  it('a song of another format or a dark / light switch under the silver look changes nothing', () => {
    applySilverLook('day');
    const silver = silverTheme('day');
    store().setActiveFormat(null);
    store().setActiveFormat([formatKey]);
    store().setThemeMode(store().themeMode === 'light' ? 'dark' : 'light');
    store().setFormatThemesEnabled(true);
    expect(store().getCurrentTheme().colors).toEqual(silver.colors);
    expect(root.getAttribute('data-theme')).toBe(silver.id);
    expect(root.hasAttribute('data-format-device')).toBe(false);
    expect(root.hasAttribute('data-format-treatments')).toBe(false);
    expect(root.style.getPropertyValue('--color-tracker-row-even')).toBe(silver.colors.trackerRowEven);
  });

  it('a retro theme picked under the silver look: no silver code is left on the page', () => {
    applySilverLook('night');
    expect(silverStyle().disabled).toBe(false);
    expect(root.hasAttribute('data-silver-look')).toBe(true);

    store().setTheme(retro.id);
    expect(silverStyle().disabled).toBe(true);
    expect(root.hasAttribute('data-silver-look')).toBe(false);
    expect(getKnobFace()).toBeNull();
    expect(root.getAttribute('data-theme')).not.toContain('silver');
    expect(root.style.getPropertyValue('--ft-scope-trace')).not.toBe(silverTheme('night').layers?.cssVars?.['--ft-scope-trace']);
    expect(formatThemeActive(store())).toBe(true);
    // The loaded format's theme is back on the retro skin, with no silver colour in it.
    const silverColors = new Set(Object.values(silverTheme('night').colors));
    const shown = store().getCurrentTheme();
    expect(shown.id).not.toContain('silver');
    expect(silverColors.has(shown.colors.trackerRowEven)).toBe(false);
    expect(silverColors.has(shown.colors.cellNote)).toBe(false);
  });

  it('night glass is neutral, the day window is unchanged, and the piano roll paints exist only under silver', () => {
    for (const light of ['night', 'colour'] as const) {
      const colors = silverTheme(light, '#ff5a00').colors;
      for (const key of ['trackerRowEven', 'trackerRowOdd', 'trackerRowHighlight', 'trackerRowCurrent', 'cellEmpty'] as const) {
        const [r, g, b] = [1, 3, 5].map((at) => parseInt(colors[key].slice(at, at + 2), 16));
        expect(Math.max(r, g, b) - Math.min(r, g, b), `${light} ${key} ${colors[key]}`).toBeLessThanOrEqual(5);
      }
    }
    expect(silverTheme('day').colors).toMatchObject({ trackerRowEven: '#bcc4ba', cellNote: '#1c2a1e', cellInstrument: '#5a2a00' });

    applySilverLook('night');
    expect(root.style.getPropertyValue('--piano-roll-screen')).toBe(silverTheme('night').colors.trackerRowEven);
    // No drawn edge on a focused or selected control.
    expect(silverStyle().textContent).toContain('outline:none!important');
    expect(silverStyle().textContent).not.toMatch(/outline:\d/);
    // A select is a key, not a display window.
    expect(silverStyle().textContent).not.toContain('textarea,[data-ui=select]');
    expect(silverStyle().textContent).toContain('[data-ui=select]{');
    // The toolbar number readouts are display windows.
    expect(silverStyle().textContent).toContain('textarea,.ft2-numeric-value){');
    // No red print: a lit key keeps its print, accent and error text take the print colour, the night display print is neutral.
    expect(silverStyle().textContent).not.toMatch(/#a3140e|#ffb39c/);
    expect(silverStyle().textContent).toContain('[style*="color: var(--color-accent)"]){color:');
    const [r, g, b] = [1, 3, 5].map((at) => parseInt(silverTheme('night').colors.cellNote.slice(at, at + 2), 16));
    expect(Math.max(r, g, b) - Math.min(r, g, b)).toBeLessThanOrEqual(5);
    expect(silverTheme('day').colors.cellAccent).toBe('#1c2a1e');
    expect(silverStyle().textContent).toContain('[data-pattern-footer] button:not(');
    // Synth editors take the look's print, not the synth's brand colour; under a retro theme the brand colour is back.
    expect(renderHook(() => useInstrumentColors('#ff8800')).result.current.accent).toBe(store().getCurrentTheme().colors.text);
    // Every Knob takes the drawn 303 face without a panel of its own; faders, synth panels and keys come from the sheet.
    expect(getKnobFace()).not.toBeNull();
    const sheet = silverStyle().textContent ?? '';
    for (const rule of ['.knob-body:has(>.db303-face)>svg:not(.db303-face){opacity:0}', '[data-ui=fader-track]>div::after{', '.synth-editor-container{']) expect(sheet).toContain(rule);
    // One flat key: every cast shadow in the control rules is the same soft one, and no key has a hard dark side or a wide radius.
    expect(sheet).not.toMatch(/2px 2px 0 1px #0e0e10|inset 1px 1px 1\.5px/);
    expect(sheet).toContain('[data-ui=select]{border:0;border-radius:2px;');
    // Drum pads and the DJ Sets panel take the same key and panel, only under the silver look.
    expect(sheet).toContain('button[data-pad-id],[data-dj-set-panel] button)');
    expect(sheet).toContain('html[data-silver-look] [data-dj-set-panel]{border-radius:2px!important;');
    // A night key is a flat dark face: the lamp's rim and wash belong to the round knob cap, on a key they read as a balloon.
    expect(sheet).toContain('background-image:linear-gradient(180deg,#26262b 0px,#202025 8px)');
    expect(sheet).not.toContain('linear-gradient(180deg,var(--hwl-rim)');
    // Chips are printed blocks in every light, over their inline colours.
    const chip = 'html[data-silver-look] :is([data-ui=badge],span.instrument-badge){color:';
    expect(sheet).toContain(`${chip}var(--hwl-ink)!important;background:#0c0c0f!important`);
    applySilverLook('day');
    expect(silverStyle().textContent).toContain(`background-image:${capPaint(DB303_CAP_STOPS)}`);
    expect(silverStyle().textContent).toContain(`${chip}#f4f4f6!important;background:#38383b!important`);
    // Tabs, selects, pads and toggle thumbs carry that same top.
    for (const surface of ['[role=tab]{', '[data-ui=select]{', 'button[data-pad-id],[data-dj-set-panel] button){', '.toggle-thumb{']) expect(silverStyle().textContent).toContain(`${surface}border:0`);
    // Leaving the look with no format loaded: a loaded format's look would own the editor colours instead.
    store().setActiveFormat([]);
    store().setTheme('modern');
    expect(renderHook(() => useInstrumentColors('#ff8800')).result.current.accent).toBe('#ff8800');
    expect(getKnobFace()).toBeNull();
    expect(root.style.getPropertyValue('--piano-roll-screen')).toBe('');
  });
});
