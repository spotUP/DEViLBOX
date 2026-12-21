/**
 * The one source of colours for a canvas plot in a synth editor (scope, spectrum, filter curve, envelope, waveform).
 *
 * Outside the 303 looks every function returns the colour the plot passes in, so nothing changes there. Under a 303
 * look a plot is a display window like the pattern editor: the window, glass and sunk edge are CSS
 * (`silverVisualizerLook.ts`, on `canvas[data-lcd]`), and the canvas draws transparent with the window's print.
 * Several traces in one plot take the print tones of note, instrument, volume and effect, in that order.
 *
 * Read from the theme object, cached by theme id: cheap enough for a draw that runs every frame.
 * A plot that draws once also needs `useThemeRevision()` in its draw dependencies to repaint on a theme switch.
 */
import { SILVER_THEME_ID } from '@components/mobile-mock/mobileMockFlag';
import { resolveColor, withAlpha } from '@components/ui/controlColor';
import { useThemeStore, type Theme } from '@stores/useThemeStore';

export interface PlotDisplay {
  /** The display window. */
  window: string;
  /** Grid and axis lines: the window's beat-line tone. */
  grid: string;
  /** Print tones, in the pattern editor's order: note, instrument, volume, effect. */
  inks: readonly [string, string, string, string];
}

/** The display a theme gives its plots, or null when the theme has no display window (every theme but the 303 looks). */
export function plotDisplayOf(theme: Theme): PlotDisplay | null {
  if (!theme.id.startsWith(SILVER_THEME_ID)) return null;
  const vars: Readonly<Record<string, string | undefined>> = theme.layers?.cssVars ?? {};
  const c = theme.colors;
  return {
    window: c.trackerRowEven,
    grid: vars['--piano-roll-grid-beat'] ?? c.trackerBorder,
    inks: [vars['--ft-scope-trace'] ?? c.cellNote, c.cellInstrument, c.cellVolume, c.cellEffect],
  };
}

let cachedId: string | null = null;
let cached: PlotDisplay | null = null;

/** The display of the current theme, or null. */
export function plotDisplay(): PlotDisplay | null {
  const state = useThemeStore.getState();
  if (state.currentThemeId !== cachedId) {
    cachedId = state.currentThemeId;
    cached = cachedId.startsWith(SILVER_THEME_ID) ? plotDisplayOf(state.getCurrentTheme()) : null;
  }
  return cached;
}

/** The colour of a trace, bar, handle or label. `trace` numbers the traces of one plot from 0. */
export const plotInk = (color: string, trace = 0): string => plotDisplay()?.inks[trace % 4] ?? resolveColor(color);

/** A trace colour at an opacity: fills under a curve, ghost traces. */
export const plotInkAlpha = (color: string, alpha: number, trace = 0): string => withAlpha(plotInk(color, trace), alpha);

/** The colour of a grid or axis line. */
export const plotGrid = (color: string): string => plotDisplay()?.grid ?? resolveColor(color);

/** The opaque background colour, for a plot that must fill (trails, `alpha: false` contexts). */
export const plotWindow = (color: string): string => plotDisplay()?.window ?? resolveColor(color);

/**
 * Starts a frame: fills the plot with `background`, or under a 303 look clears it and marks the canvas as a display
 * window, so the window, glass and sunk edge of the CSS show through. Coordinates are in the context's current transform.
 */
export function clearPlot(ctx: CanvasRenderingContext2D, width: number, height: number, background: string): void {
  if (!plotDisplay()) {
    ctx.fillStyle = resolveColor(background);
    ctx.fillRect(0, 0, width, height);
    return;
  }
  ctx.clearRect(0, 0, width, height);
  if (!ctx.canvas.hasAttribute('data-lcd')) ctx.canvas.setAttribute('data-lcd', '');
}
