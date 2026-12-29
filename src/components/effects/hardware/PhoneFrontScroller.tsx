/**
 * A 19 inch front on a phone: at a height where its legends can be read, wider than the screen, moved sideways.
 * At the phone's width the whole strip is about 37 px high (BBE 362, Alesis 3630), which nobody can read or hit.
 *
 * One finger does two things on such a front, so the first movement decides which, and the control under the finger
 * hears nothing until then:
 *  - mostly sideways: the front moves, and no control is touched (a swipe never turns a knob by accident);
 *  - mostly up or down, or a tap: the touch goes on to the control under it, from where it began.
 * The two arrow buttons move the front a screen at a time, so the swipe is not the only way.
 */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Button } from '@components/ui/Button';

/** The front's height on a phone, in CSS pixels: its 2 mm legends come out at about 9 px. */
export const PHONE_FRONT_HEIGHT = 150;
/** How far the finger goes before the gesture is called a swipe or a turn. */
const DECIDE_PX = 8;

export const PhoneFrontScroller: React.FC<{ name: string; aspect: number; children: React.ReactNode }> = ({ name, aspect, children }) => {
  const scroller = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ left: false, right: true });
  const width = Math.round(PHONE_FRONT_HEIGHT * aspect);

  const measure = useCallback(() => {
    const el = scroller.current;
    if (el) setEdges({ left: el.scrollLeft > 1, right: el.scrollLeft + el.clientWidth < el.scrollWidth - 1 });
  }, []);
  useEffect(() => { measure(); }, [measure]);

  // The touch that is being judged, and the one handed on to the control (which must pass this very listener again).
  const held = useRef<{ id: number; x: number; y: number; from: number; target: EventTarget; decided: 'swipe' | 'control' | null } | null>(null);
  const handingOn = useRef(false);

  useEffect(() => {
    const el = scroller.current;
    if (!el) return undefined;
    const handOn = (h: NonNullable<typeof held.current>) => {
      h.decided = 'control';
      handingOn.current = true;
      // From where the finger came down: the control is grabbed at that point, not where the finger is by now.
      h.target.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, pointerId: h.id, pointerType: 'touch', isPrimary: true, clientX: h.x, clientY: h.y, button: 0, buttons: 1 }));
      handingOn.current = false;
    };
    const down = (e: PointerEvent) => {
      if (handingOn.current || e.pointerType !== 'touch') return; // a mouse turns and scrolls as everywhere
      e.stopPropagation();
      held.current = { id: e.pointerId, x: e.clientX, y: e.clientY, from: el.scrollLeft, target: e.target as EventTarget, decided: null };
    };
    const move = (e: PointerEvent) => {
      const h = held.current;
      if (!h || e.pointerId !== h.id) return;
      const dx = e.clientX - h.x, dy = e.clientY - h.y;
      if (!h.decided) {
        if (Math.abs(dx) >= DECIDE_PX && Math.abs(dx) > Math.abs(dy)) h.decided = 'swipe';
        else if (Math.abs(dy) >= DECIDE_PX) handOn(h);
        else { e.stopPropagation(); return; }
      }
      if (h.decided === 'swipe') { e.stopPropagation(); el.scrollLeft = h.from - dx; }
    };
    const up = (e: PointerEvent) => {
      const h = held.current;
      if (!h || e.pointerId !== h.id) return;
      held.current = null;
      if (h.decided === 'swipe') { e.stopPropagation(); return; }
      if (!h.decided && e.type === 'pointerup') handOn(h); // a tap: down and up at the control
    };
    // Capture, on the way down to the front: before the front's own listeners (on its canvas and on the document).
    el.addEventListener('pointerdown', down, true);
    window.addEventListener('pointermove', move, true);
    window.addEventListener('pointerup', up, true);
    window.addEventListener('pointercancel', up, true);
    return () => {
      el.removeEventListener('pointerdown', down, true);
      window.removeEventListener('pointermove', move, true);
      window.removeEventListener('pointerup', up, true);
      window.removeEventListener('pointercancel', up, true);
    };
  }, []);

  const step = (by: number) => scroller.current?.scrollBy({ left: by * scroller.current.clientWidth * 0.8, behavior: 'smooth' });

  return (
    <div data-phone-front="" className="w-full min-w-0">
      <div ref={scroller} onScroll={measure} data-phone-front-scroller=""
        role="group" aria-label={`${name} front panel, scrolls sideways`}
        className="w-full overflow-x-auto overflow-y-hidden scrollbar-hidden overscroll-x-contain"
        style={{ touchAction: 'none' }}
      >
        <div style={{ width, height: PHONE_FRONT_HEIGHT }}>{children}</div>
      </div>
      <div className="flex items-center gap-1 pt-1">
        <Button variant="ghost" size="sm" disabled={!edges.left} onClick={() => step(-1)} aria-label="Move the front to the left" className="h-11 w-11 !p-0 justify-center shrink-0">
          <ChevronLeft size={18} />
        </Button>
        <p className="flex-1 min-w-0 text-center text-[10px] text-text-muted">Swipe sideways to move the front. Drag up or down on a knob to turn it.</p>
        <Button variant="ghost" size="sm" disabled={!edges.right} onClick={() => step(1)} aria-label="Move the front to the right" className="h-11 w-11 !p-0 justify-center shrink-0">
          <ChevronRight size={18} />
        </Button>
      </div>
    </div>
  );
};
