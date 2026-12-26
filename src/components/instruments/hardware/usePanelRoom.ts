/**
 * usePanelRoom.ts - the widest a drawn panel may be so that its whole height fits the room its editor gives it.
 * The room is the editor's scrolling area (PANEL_ROOM). Without one the panel keeps its width-only fit. Follows every resize of the room and of what stands beside the panel in it.
 */
import { useLayoutEffect, useState, type RefObject } from 'react';

const PANEL_ROOM = '[data-panel-room], [data-hardware-popout], .synth-editor-content';

const paddingBottom = (el: Element): number => parseFloat(getComputedStyle(el).paddingBottom) || 0;

/**
 * The widest a pixel picture of `pixels` columns may be inside `room` with every pixel the same size. A room under `least`
 * gets the picture at the room's own size, down to half of `least`: a whole picture beats even pixels.
 */
export function wholePixelWidth(room: number | undefined, pixels: number, least: number): number {
  if (room !== undefined && room < least) return Math.max(least / 2, room);
  const dpr = window.devicePixelRatio || 1;
  return Math.max(least, (Math.floor(((room ?? least) * dpr) / pixels) * pixels) / dpr);
}

/** `aspect` = width / height of the panel. Returns CSS pixels, or undefined when there is no room to measure. */
export function usePanelRoomWidth(ref: RefObject<Element | null>, aspect: number): number | undefined {
  const [width, setWidth] = useState<number>();
  useLayoutEffect(() => {
    const el = ref.current;
    const room = el?.closest<HTMLElement>(PANEL_ROOM);
    if (!el || !room || typeof ResizeObserver === 'undefined') return;
    const measure = () => {
      const top = el.getBoundingClientRect().top - room.getBoundingClientRect().top + room.scrollTop;
      let height = room.clientHeight - top - paddingBottom(room);
      for (let host = el.parentElement; host && host !== room; host = host.parentElement) height -= paddingBottom(host);
      setWidth(height > 0 ? Math.floor(height * aspect) : undefined);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(room);
    // What stands above the panel (a notice, the modulation panel) moves it without resizing the room
    for (const child of room.children) observer.observe(child);
    return () => observer.disconnect();
  }, [ref, aspect]);
  return width;
}
