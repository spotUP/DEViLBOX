/**
 * usePanelDrag.ts - the drag of a drawn knob or slider: the feel of the design-system Knob (components/controls/Knob.tsx).
 * While a pointer holds the control, the hand owns the value. The store answers a frame or more late, so a value it
 * sends back during the drag is old and must never reach the drag (owner 2026-12-26: "the knobs are hard to pull").
 */
import { useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type React from 'react';
import { wakeMaster } from '@engine/audio/masterIdle';
import { takeKnobInHand } from '@/midi/performance/parameterRouter';
import { KnobChooserContext } from '@components/controls/knobChoice';

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));
/** Screen pixels from 0 to 1, and before a drag picks its direction: both as in the design-system Knob. */
const FULL_TURN_PIXELS = 150;
const DIRECTION_PIXELS = 5;

export interface PanelDragOptions {
  /** The stored value, 0..1. */
  turn: number;
  onTurn: (turn: number) => void;
  defaultTurn?: number;
  /** One arrow key press; Shift moves ten when the control is not stepped. */
  keyStep: number;
  shiftStep?: number;
  paramKey?: string;
  /** A slider: the screen pixels its cap travels. It then moves up and down only, 1:1 with the pointer. */
  travel?: (element: Element) => number;
}

export function usePanelDrag({ turn, onTurn, defaultTurn, keyStep, shiftStep = keyStep, paramKey, travel }: PanelDragOptions) {
  /** Where the hand holds the control; null when the stored value is shown. */
  const [held, setHeld] = useState<number | null>(null);
  const turnRef = useRef(turn);
  const latest = useRef({ turn, onTurn });
  const drag = useRef<{ id: number; x: number; y: number; start: number; axis: 'x' | 'y' | null; pixels: number; letGo: () => void } | null>(null);
  const frame = useRef(0);
  const settling = useRef(0);
  useEffect(() => { latest.current = { turn, onTurn }; });
  useEffect(() => { if (!drag.current) turnRef.current = turn; }, [turn]);

  const flush = () => {
    if (!frame.current) return;
    cancelAnimationFrame(frame.current);
    frame.current = 0;
    latest.current.onTurn(turnRef.current);
  };
  const end = () => {
    const d = drag.current;
    if (!d) return;
    drag.current = null;
    flush();
    d.letGo();
    // The last write needs a frame to come back from the store; until then the control stays where the hand left it.
    settling.current = requestAnimationFrame(() => {
      settling.current = requestAnimationFrame(() => { turnRef.current = latest.current.turn; setHeld(null); });
    });
  };
  const endRef = useRef(end);
  useEffect(() => { endRef.current = end; });
  useEffect(() => () => { endRef.current(); cancelAnimationFrame(settling.current); }, []);

  // A panel asks for a knob (knobChoice.ts), as the design-system Knob answers it: marked, and a click chooses instead of turning.
  const chooser = useContext(KnobChooserContext);
  const choice = chooser && paramKey ? chooser.find(paramKey) : null;
  const choose = choice?.choose ?? null;
  const onPage = chooser?.onPage;
  const lane = choice?.parameter;
  useLayoutEffect(() => (onPage && lane ? onPage(lane) : undefined), [onPage, lane]);

  const write = (t: number) => { turnRef.current = clamp01(t); latest.current.onTurn(turnRef.current); };
  const reset = () => { if (defaultTurn !== undefined) write(defaultTurn); };

  const handlers = {
    onPointerDown: (e: React.PointerEvent) => {
      if (e.button > 0 || drag.current) return;
      e.preventDefault();
      wakeMaster();
      cancelAnimationFrame(settling.current);
      try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* a synthetic pointer has no capture */ }
      drag.current = {
        id: e.pointerId, x: e.clientX, y: e.clientY, start: turnRef.current,
        axis: travel ? 'y' : null, pixels: travel?.(e.currentTarget) || FULL_TURN_PIXELS,
        letGo: paramKey ? takeKnobInHand(paramKey) : () => {},
      };
    },
    onPointerMove: (e: React.PointerEvent) => {
      const d = drag.current;
      if (!d || e.pointerId !== d.id) return;
      const right = e.clientX - d.x;
      const up = d.y - e.clientY;
      if (!d.axis) {
        if (Math.max(Math.abs(right), Math.abs(up)) < DIRECTION_PIXELS) return;
        d.axis = Math.abs(right) > Math.abs(up) ? 'x' : 'y';
      }
      const next = clamp01(d.start + (d.axis === 'x' ? right : up) / d.pixels);
      if (next === turnRef.current) return;
      turnRef.current = next;
      setHeld(next);
      if (!frame.current) frame.current = requestAnimationFrame(() => { frame.current = 0; latest.current.onTurn(turnRef.current); });
    },
    onPointerUp: (e: React.PointerEvent) => { if (e.pointerId === drag.current?.id) end(); },
    onPointerCancel: (e: React.PointerEvent) => { if (e.pointerId === drag.current?.id) end(); },
    onLostPointerCapture: (e: React.PointerEvent) => { if (e.pointerId === drag.current?.id) end(); },
    onDoubleClick: reset,
    onContextMenu: (e: React.MouseEvent) => { e.preventDefault(); reset(); },
    onKeyDown: (e: React.KeyboardEvent) => {
      const step = e.shiftKey ? shiftStep : keyStep;
      if (e.key === 'ArrowUp' || e.key === 'ArrowRight') write(turnRef.current + step);
      else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') write(turnRef.current - step);
      else if (e.key === 'Home') write(0);
      else if (e.key === 'End') write(1);
      else return;
      e.preventDefault();
    },
  };
  if (choose && choice) {
    const marked = {
      ...handlers, 'data-choosable': '', 'aria-label': choice.label,
      onPointerDown: (e: React.PointerEvent) => { e.preventDefault(); choose(); },
      onKeyDown: (e: React.KeyboardEvent) => { if (e.key === 'Enter') { e.preventDefault(); choose(); } else handlers.onKeyDown(e); },
    };
    return { shown: clamp01(held ?? turn), handlers: marked as typeof handlers };
  }
  return { shown: clamp01(held ?? turn), handlers };
}
