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
let keysWanted = false;
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((listener) => listener());
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };

/** A picture came on screen; the returned function takes it off again. The keys start closed with each picture. */
export function showPluginPicture(): () => void {
  shown += 1;
  keysWanted = false;
  tell();
  return () => { shown -= 1; tell(); };
}
export const setPictureKeys = (wanted: boolean): void => { keysWanted = wanted; tell(); };
/** True while a plugin picture is on screen and its Keys button is off: the keys under the editor stay away. */
export const usePictureHidesKeys = (): boolean => useSyncExternalStore(subscribe, () => shown > 0 && !keysWanted, () => false);
export const usePictureKeys = (): boolean => useSyncExternalStore(subscribe, () => keysWanted, () => false);
