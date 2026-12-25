/**
 * usePanelRoom.ts - the widest a drawn panel may be so that its whole height fits the room its editor gives it.
 * The room is the nearest ancestor marked `data-panel-room` (the editor's scrolling area). Without one the panel
 * keeps its width-only fit. Follows every resize of the room and of what stands beside the panel in it.
 */
import { useLayoutEffect, useState, type RefObject } from 'react';

const paddingBottom = (el: Element): number => parseFloat(getComputedStyle(el).paddingBottom) || 0;

/** `aspect` = width / height of the panel. Returns CSS pixels, or undefined when there is no room to measure. */
export function usePanelRoomWidth(ref: RefObject<Element | null>, aspect: number): number | undefined {
  const [width, setWidth] = useState<number>();
  useLayoutEffect(() => {
    const el = ref.current;
    const room = el?.closest<HTMLElement>('[data-panel-room]');
    if (!el || !room || typeof ResizeObserver === 'undefined') return;
    const measure = () => {
      const top = el.getBoundingClientRect().top - room.getBoundingClientRect().top + room.scrollTop;
      const host = el.parentElement;
      const height = room.clientHeight - top - paddingBottom(room) - (host && host !== room ? paddingBottom(host) : 0);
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
