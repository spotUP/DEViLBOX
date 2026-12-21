/**
 * The display window of a synth-editor plot under a 303 look: the same window, glass and sunk edge as the pattern
 * editor (`lcdCss` in silverAppLook.tsx; the numbers here are the same ones).
 *
 * A plot marks its canvas with `data-lcd` (`clearPlot` in visualization/plotDisplay.ts) and draws transparent with the
 * display's print. A canvas on its own becomes the window. Inside a `.viz-frame` the frame is the window (lcdCss paints
 * it), so the canvas stays clear, and the frame's reflection and vignette give way to the sunk edge.
 * No rule changes a size: colours, radius of the paint and shadows only.
 */
import { SILVER_DISPLAY } from './SilverComponentMocks';

const ROOT = 'html[data-silver-look]';
// Twice the attribute: wins over the editor's own `.db303-editor .viz-frame` rule wherever this CSS is placed.
const FRAME = `${ROOT}[data-silver-look] .viz-frame`;

export function silverVisualizerCss(night: boolean): string {
  const { day: DAY, night: NIGHT } = SILVER_DISPLAY;
  const window = night ? `${NIGHT.window} linear-gradient(180deg,${NIGHT.glassTop} 0,${NIGHT.window} 7px)` : `${DAY.window} linear-gradient(180deg,${DAY.windowShade} 0,${DAY.window} 7px)`;
  const edge = night ? '#000' : '#1c1c20';
  const sunk = night ? 'inset 2px 3px 5px #000' : 'inset 2px 3px 4px rgba(0,0,0,.45)';
  const lip = night ? '0 1px 0 rgb(var(--hwl-wash-rgb)/.3)' : '0 1px 0 #f7f5fa,0 -1px 0 #8f8c93';
  return `${ROOT} :is(canvas,svg)[data-lcd]{background:${window}!important;border-color:${edge}!important;border-radius:2px;box-shadow:inset 0 0 0 1px ${edge},${sunk},${lip}}
${FRAME}{background:${window};border-color:${edge};border-radius:2px;box-shadow:inset 0 0 0 1px ${edge},${sunk},${lip}}
${FRAME} :is(canvas,svg)[data-lcd]{background:none!important;border-color:transparent!important;box-shadow:none}
${FRAME} .viz-frame__glass{background:none}
${FRAME} .viz-frame__vignette{border-radius:2px;box-shadow:inset 0 0 0 1px ${edge},${sunk}}`;
}
