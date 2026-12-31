/**
 * How large a synth's own drawn editor (a canvas blitted from its WASM user interface) is shown.
 *
 * On the desktop the canvas fits the box it is given, by width and by height. On a phone or tablet the box sits in
 * a FaceplateTouchFrame, whose content has no height of its own: fitted by height there the canvas came out as
 * high as the "Loading" line, a 67 x 52 px picture of Odin2 (2026-12-30). In the frame the canvas fits the frame's
 * width; the frame's buttons zoom it and the frame scrolls it.
 */
export function hardwareCanvasScale(container: HTMLElement, nativeWidth: number, nativeHeight: number): number {
  if (nativeWidth <= 0 || nativeHeight <= 0) return 1;
  const frame = container.closest<HTMLElement>('[data-faceplate-frame]');
  // The frame's own width, not the box's: under the frame's zoom the box is narrower by that zoom.
  // The frame opens a plugin's window at a scale of the picture's own pixels: it reads their number here, the
  // canvas itself may be drawn finer.
  if (frame) frame.dataset.nativeWidth = String(nativeWidth);
  if (frame && frame.clientWidth > 0) return frame.clientWidth / nativeWidth;
  return Math.min(container.clientWidth / nativeWidth, container.clientHeight / nativeHeight);
}
