/**
 * Which renderer draws a pattern grid worker's canvas: WebGL2, or Canvas2D when the
 * browser gives no WebGL2 (hardware acceleration off) or takes the context away for good.
 *
 * A canvas keeps its first context type for life, so one that already gave a WebGL2
 * context cannot turn 2D: the worker then asks the main thread for a fresh canvas
 * ('need-canvas', answered with a 'canvas' message, see swapWorkerCanvas).
 */
import { TrackerGLRenderer } from '../engine/renderer/TrackerGLRenderer';
import { TrackerCanvas2DRenderer } from '../engine/renderer/TrackerCanvas2DRenderer';
import { recoverLostContext } from './glContextRecovery';

export type PatternRenderer = TrackerGLRenderer | TrackerCanvas2DRenderer;

export interface PatternRendererHooks {
  /** Something shows through the grid (WebGL only). */
  translucent?: () => boolean;
  /** Take the renderer into use: size it and draw. Called again after every rebuild. */
  install: (renderer: PatternRenderer) => void;
  /** Neither renderer works, also not on a fresh canvas. */
  fail: (message: string) => void;
}

/** Starts drawing on `canvas`; the returned function takes the fresh canvas that 'need-canvas' asked for. */
export function startPatternRenderer(canvas: OffscreenCanvas, hooks: PatternRendererHooks): (fresh: OffscreenCanvas) => void {
  let glErr: unknown = null;
  const needCanvas = (err: unknown) => {
    glErr = err;
    console.warn('[patternRenderer] WebGL2 is gone, drawing with Canvas2D:', err);
    (self as unknown as Worker).postMessage({ type: 'need-canvas' });
  };
  const useGL = () => hooks.install(new TrackerGLRenderer(canvas, hooks.translucent?.() ?? false));
  const use2D = (target: OffscreenCanvas) => hooks.install(new TrackerCanvas2DRenderer(target));

  try {
    useGL();
    recoverLostContext(canvas, useGL, needCanvas);
  } catch (err) {
    // No WebGL2 at all leaves the canvas free for 2D; a context that failed later does not.
    try { use2D(canvas); } catch { needCanvas(err); }
  }

  return (fresh) => {
    try {
      use2D(fresh);
    } catch (err) {
      hooks.fail(`Renderer init failed — WebGL2: ${String(glErr)}; Canvas2D: ${String(err)}`);
    }
  };
}
