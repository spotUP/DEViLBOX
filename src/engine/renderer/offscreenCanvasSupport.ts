import { isIOSDevice } from '@/midi/BluetoothMIDIManager';

/**
 * Whether a pattern grid can be drawn in a worker here. If not, the view draws it on the main thread in Canvas2D.
 *
 * iOS Safari has OffscreenCanvas, but WebGL2 on one in a worker hangs silently, so there is no error to catch.
 * An iPad names itself "Macintosh" by default (isIOSDevice looks for its touch points).
 *
 * PLATFORM CAPABILITY CHECK, NOT A LAYOUT SIGNAL. Nothing about sizing, density or touch targets may be derived
 * from it: use `isPhone` / `isCoarsePointer` from `src/hooks/useBreakpoint.ts` for those.
 */
export const canDrawGridInWorker = (): boolean =>
  !isIOSDevice() && 'transferControlToOffscreen' in HTMLCanvasElement.prototype;

let webgl2: boolean | undefined;
/** Whether this page gets WebGL2 at all. Without it (graphics acceleration off) every canvas frame is rastered and composited on the CPU. */
export function pageHasWebGL2(): boolean {
  if (webgl2 !== undefined) return webgl2;
  const gl = document.createElement('canvas').getContext('webgl2');
  gl?.getExtension('WEBGL_lose_context')?.loseContext(); // asked only: a page has few contexts
  return (webgl2 = !!gl);
}
