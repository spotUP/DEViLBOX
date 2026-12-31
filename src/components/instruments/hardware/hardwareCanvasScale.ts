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

/**
 * How many pixels a plugin's view draws for one of its own: 1, or the density of the screen (2 at most) where the
 * picture is shown enlarged, in a FaceplateTouchFrame on a phone or tablet. At 1 an enlarged picture was a blown-up
 * bitmap: Surge at 1.6 on a screen of density 3 showed each drawn pixel on 4.8 screen pixels.
 *
 * The views draw at any scale from 1 to 4 (`_<name>_ui_init_scaled`); the canvas and both copies of the picture
 * grow with its square, so 2 is the limit: Odin2 at 3 would be 3600 x 2772, 40 MB a copy.
 */
export function pictureDensity(container: HTMLElement | null): number {
  if (!container?.closest('[data-faceplate-frame]')) return 1;
  return Math.min(2, Math.max(1, window.devicePixelRatio || 1));
}
