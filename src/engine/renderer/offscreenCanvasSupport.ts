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
