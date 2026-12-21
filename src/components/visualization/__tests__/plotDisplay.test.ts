import { afterEach, describe, expect, it } from 'vitest';
import { silverTheme } from '@components/mobile-mock/silverAppLook';
import { SILVER_DISPLAY } from '@components/mobile-mock/SilverComponentMocks';
import { silverVisualizerCss } from '@components/mobile-mock/silverVisualizerLook';
import { useThemeStore } from '@stores/useThemeStore';
import { clearPlot, plotDisplay, plotDisplayOf, plotGrid, plotInk, plotInkAlpha, plotWindow } from '../plotDisplay';

const start = useThemeStore.getState().currentThemeId;
const startTheme = useThemeStore.getState().getCurrentTheme;
afterEach(() => useThemeStore.setState({ currentThemeId: start, getCurrentTheme: startTheme }));

/** Puts a theme in the store the way the 303 look does, without touching the page. */
function show(light: 'day' | 'night'): void {
  const theme = silverTheme(light);
  useThemeStore.setState({ currentThemeId: theme.id, getCurrentTheme: () => theme });
}

function fakeContext(): { ctx: CanvasRenderingContext2D; calls: string[]; attrs: Set<string> } {
  const calls: string[] = [];
  const attrs = new Set<string>();
  const ctx = {
    fillStyle: '',
    fillRect: () => calls.push('fill'),
    clearRect: () => calls.push('clear'),
    canvas: { hasAttribute: (n: string) => attrs.has(n), setAttribute: (n: string) => attrs.add(n) },
  } as unknown as CanvasRenderingContext2D;
  return { ctx, calls, attrs };
}

describe('plot display colours', () => {
  it('leaves every colour alone outside the 303 looks', () => {
    expect(start.startsWith('silver-mock-')).toBe(false);
    expect(plotDisplay()).toBeNull();
    expect(plotInk('#123456')).toBe('#123456');
    expect(plotInk('#123456', 2)).toBe('#123456');
    expect(plotGrid('#223344')).toBe('#223344');
    expect(plotWindow('#000000')).toBe('#000000');
    const { ctx, calls, attrs } = fakeContext();
    clearPlot(ctx, 10, 10, '#0a0a0a');
    expect(calls).toEqual(['fill']);
    expect(ctx.fillStyle).toBe('#0a0a0a');
    expect(attrs.has('data-lcd')).toBe(false);
  });

  it('gives the day display its window and the four print tones of the pattern editor', () => {
    const day = SILVER_DISPLAY.day;
    expect(plotDisplayOf(silverTheme('day'))).toMatchObject({ window: day.window, inks: [day.print, day.instrument, day.volume, day.effect] });
    show('day');
    expect(plotInk('#ffcc00')).toBe(day.print);
    expect(plotInk('#ffcc00', 1)).toBe(day.instrument);
    expect(plotInk('#ffcc00', 5)).toBe(day.instrument);
    expect(plotWindow('#000')).toBe(day.window);
    expect(plotGrid('#333')).not.toBe('#333');
    expect(plotInkAlpha('#ffcc00', 0.5)).toMatch(/^rgba\(28, ?42, ?30, ?0\.5\)$/);
  });

  it('gives the night display its print, and clears the canvas to show the window', () => {
    const night = SILVER_DISPLAY.night;
    show('night');
    expect(plotDisplay()?.inks).toEqual([night.display, night.instrument, night.volume, night.effect]);
    expect(plotDisplay()?.window).toBe(night.window);
    const { ctx, calls, attrs } = fakeContext();
    clearPlot(ctx, 10, 10, '#0a0a0a');
    expect(calls).toEqual(['clear']);
    expect(attrs.has('data-lcd')).toBe(true);
  });

  it('follows the theme back', () => {
    show('day');
    expect(plotDisplay()).not.toBeNull();
    useThemeStore.setState({ currentThemeId: start, getCurrentTheme: startTheme });
    expect(plotDisplay()).toBeNull();
  });
});

describe('silver visualizer window', () => {
  it.each([[false, SILVER_DISPLAY.day.window], [true, SILVER_DISPLAY.night.window]] as const)('night=%s paints the pattern editor window on a marked canvas', (night, window) => {
    const css = silverVisualizerCss(night);
    expect(css).toContain(`html[data-silver-look] :is(canvas,svg)[data-lcd]{background:${window} `);
    expect(css).toContain(night ? 'inset 2px 3px 5px #000' : 'inset 2px 3px 4px rgba(0,0,0,.45)');
    for (const rule of css.split('\n')) expect(rule.startsWith('html[data-silver-look]')).toBe(true);
    // Colours and shadows only: nothing may move or resize.
    expect(css).not.toMatch(/(^|[;{])(width|height|padding|margin|display|position|border(-width)?|inset|top|left):/);
  });
});
