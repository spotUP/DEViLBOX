/**
 * The window of a desktop plugin shown on a phone (FaceplateTouchFrame): what is remembered of it for the session,
 * and whether the keys under the editor give their room to it.
 */
import { useSyncExternalStore } from 'react';

export interface PictureView { zoom: number; left: number; top: number; move: boolean }
const views = new Map<string, PictureView>();
export const rememberedPicture = (key: string): PictureView | undefined => views.get(key);
export const rememberPicture = (key: string, view: PictureView): void => { views.set(key, view); };

/**
 * The zoom of the frame (1 = the whole panel fits the width) at which the plugin's pixels have `scale`. Each plugin
 * window declares its own scale (PLUGIN_WINDOWS, HardwareUIWrapper); `nativeWidth` is the width of its picture in
 * its own pixels, not of a canvas drawn finer for a dense screen (pictureNativeWidth).
 */
export function pictureOpenZoom(nativeWidth: number, frameWidth: number, scale: number): number {
  if (!(nativeWidth > 0) || !(frameWidth > 0) || !(scale > 0)) return 1;
  return Math.max(1, (scale * nativeWidth) / frameWidth);
}

/**
 * Width of the plugin's picture in its own pixels. hardwareCanvasScale notes it on the frame; a canvas drawn at the
 * density of the screen is that many times wider (DX7 on an iPhone: 2598 for a picture of 866).
 */
export function pictureNativeWidth(frame: HTMLElement, panel: HTMLElement): number {
  const noted = Number(frame.dataset.nativeWidth);
  return noted > 0 ? noted : panel.querySelector('canvas')?.width ?? 0;
}

let shown = 0;
/** On from the start: a picture without keys cannot be played (owner 2027-01-01). The choice holds for the session. */
let keysWanted = true;
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((listener) => listener());
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };

/** A picture came on screen; the returned function takes it off again. The keys stay as they were last chosen. */
export function showPluginPicture(): () => void {
  shown += 1;
  tell();
  return () => { shown -= 1; tell(); };
}
export const setPictureKeys = (wanted: boolean): void => { keysWanted = wanted; tell(); };
/** True while a plugin picture is on screen and its Keys button is off: the keys under the editor stay away. */
export const usePictureHidesKeys = (): boolean => useSyncExternalStore(subscribe, () => shown > 0 && !keysWanted, () => false);
export const usePictureKeys = (): boolean => useSyncExternalStore(subscribe, () => keysWanted, () => true);
/** True while a plugin picture is on screen: the keys under it are the low ones, the picture needs the height. */
export const usePictureShown = (): boolean => useSyncExternalStore(subscribe, () => shown > 0, () => false);

/** Two fingers on the picture: where the middle between them is, measured from the frame's top left, and how far apart they are. */
export interface TwoFingers { x: number; y: number; apart: number }
/** Scale of the frame (1 = fitted to the width) and the place scrolled to. */
export interface PictureAt { zoom: number; left: number; top: number }

/**
 * The view while two fingers move: the point of the picture that was between the fingers when the second one
 * landed stays between them. Apart or together zooms, moving both pans, at once. `least` and `most` are the
 * limits of the zoom buttons. The place may lie outside the picture; the frame's own scrolling limits it.
 */
export function pinchedPicture(from: PictureAt, began: TwoFingers, now: TwoFingers, least: number, most: number): PictureAt {
  const ratio = began.apart > 0 && now.apart > 0 ? now.apart / began.apart : 1;
  const zoom = Math.min(most, Math.max(least, from.zoom * ratio));
  const grown = zoom / from.zoom;
  return { zoom, left: (from.left + began.x) * grown - now.x, top: (from.top + began.y) * grown - now.y };
}

/** A rectangle of the picture in the plugin's own pixels. */
export interface PictureRect { x: number; y: number; w: number; h: number }
/** The picture as it is framed: its width in its own pixels, the frame's inner size, and where the canvas starts inside the scrolled content at zoom 1. */
export interface PictureFrame { nativeWidth: number; frameWidth: number; frameHeight: number; offsetX?: number; offsetY?: number }

/**
 * The view that shows one panel: scaled so the whole panel fits the frame, but never under `openZoom` (the scale
 * at which the knobs take a finger) and never over `most`. A panel that fits is put in the middle; one larger
 * than the frame at the usable scale starts at its top left.
 */
export function panelView(rect: PictureRect, at: PictureFrame, openZoom: number, most: number): PictureAt {
  const { nativeWidth, frameWidth, frameHeight } = at;
  if (!(nativeWidth > 0) || !(frameWidth > 0) || !(frameHeight > 0) || !(rect.w > 0) || !(rect.h > 0)) return { zoom: openZoom, left: 0, top: 0 };
  // at zoom 1 the picture is as wide as the frame: one of its pixels is frameWidth / nativeWidth on screen
  const unit = frameWidth / nativeWidth;
  const fits = Math.min(frameWidth / rect.w, frameHeight / rect.h) / unit;
  const zoom = Math.min(most, Math.max(openZoom, fits));
  const px = unit * zoom;
  const place = (start: number, size: number, room: number, offset: number) => Math.max(0, offset * zoom + start * px - Math.max(0, (room - size * px) / 2));
  return { zoom, left: place(rect.x, rect.w, frameWidth, at.offsetX ?? 0), top: place(rect.y, rect.h, frameHeight, at.offsetY ?? 0) };
}

/** Which panel is nearest the middle of the frame: its index, or -1 without panels. */
export function panelInView(rects: readonly PictureRect[], at: PictureFrame, view: PictureAt): number {
  if (!(at.nativeWidth > 0) || !(at.frameWidth > 0) || !(view.zoom > 0)) return -1;
  const px = (at.frameWidth / at.nativeWidth) * view.zoom;
  const x = (view.left + at.frameWidth / 2 - (at.offsetX ?? 0) * view.zoom) / px;
  const y = (view.top + at.frameHeight / 2 - (at.offsetY ?? 0) * view.zoom) / px;
  let best = -1;
  let least = Infinity;
  rects.forEach((r, i) => {
    const d = Math.hypot(Math.max(r.x - x, 0, x - (r.x + r.w)), Math.max(r.y - y, 0, y - (r.y + r.h)));
    if (d < least) { least = d; best = i; }
  });
  return best;
}
