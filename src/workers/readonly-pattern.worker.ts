/**
 * ReadOnly Pattern Render Worker — OffscreenCanvas rendering for DJ decks (WebGL2, else Canvas2D).
 * What it draws is in readonlyPatternView.ts.
 */
import { startPatternRenderer } from './patternRenderer';
import { createReadOnlyPatternView, type ReadOnlyPatternMsg } from './readonlyPatternView';

const view = createReadOnlyPatternView<OffscreenCanvas>(startPatternRenderer);

self.onmessage = (e: MessageEvent<ReadOnlyPatternMsg<OffscreenCanvas>>) => {
  view.handle(e.data);
  if (e.data.type === 'init') (self as unknown as Worker).postMessage({ type: 'ready' });
};
