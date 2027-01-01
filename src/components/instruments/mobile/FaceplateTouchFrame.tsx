/**
 * A drawn faceplate on a phone or tablet: the whole panel scaled to the width, zoom buttons, and panning by
 * dragging inside the frame (the page itself never scrolls sideways). No redesign of the panel. Off a touch
 * screen it renders the children and nothing else.
 *
 * The window of a desktop plugin (`pluginWindow`, HardwareUIWrapper) is 900 px wide and more: fitted to 390 px
 * nothing on it can be read or hit. It opens enlarged (each window at its own scale) at its top left, with a Move button: on, a finger moves the
 * picture and turns nothing; off, a finger turns the knobs and the picture stays. The keys under the editor give
 * their room to it until Keys is pressed. Scale, place and Move are kept per synth for the session.
 */
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Button } from '@components/ui/Button';
import { useResponsiveSafe } from '@/contexts/ResponsiveContext';
import { faceplateZoom, instrumentTouchLayout } from './instrumentTouchLayout';
import { pictureNativeWidth, pictureOpenZoom, rememberPicture, rememberedPicture, setPictureKeys, showPluginPicture, usePictureKeys } from './pluginPicture';

interface FrameProps {
  children: React.ReactNode;
  /** The key the view of a desktop plugin's window is remembered under; left out for every other panel. */
  pluginWindow?: string;
  /** Scale of the plugin's own pixels its window opens at (HardwareUIWrapper declares one per window). */
  openScale?: number;
}

const BUTTON = 'min-h-[44px] shrink-0 font-normal';
const ON = 'bg-accent-primary text-text-inverse';

const Frame: React.FC<FrameProps> = ({ children, pluginWindow, openScale = 1 }) => {
  const frameRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [natural, setNatural] = useState(0);
  const [frame, setFrame] = useState(0);
  /** Width of the plugin's own picture in its pixels; 0 until it is drawn. */
  const [native, setNative] = useState(0);
  const remembered = pluginWindow ? rememberedPicture(pluginWindow) : undefined;
  // null: a plugin window not opened before, enlarged as soon as its size is known
  const [chosenZoom, setChosenZoom] = useState<number | null>(pluginWindow ? remembered?.zoom ?? null : 1);
  const [move, setMove] = useState(remembered?.move ?? false);
  const keys = usePictureKeys();
  /** Height the frame of a plugin window may take; 0 = as high as its content. */
  const [room, setRoom] = useState(0);

  useLayoutEffect(() => {
    const frameEl = frameRef.current;
    const panelEl = panelRef.current;
    if (!frameEl || !panelEl) return;
    const measure = () => {
      // `zoom` scales the panel's box; the drawn width is read with it taken off.
      const prev = panelEl.style.zoom;
      // Without the zoom the content is smaller than the place scrolled to: the place is put back after it
      const left = frameEl.scrollLeft, top = frameEl.scrollTop;
      panelEl.style.zoom = '1';
      setNatural(panelEl.scrollWidth);
      panelEl.style.zoom = prev;
      frameEl.scrollLeft = left;
      frameEl.scrollTop = top;
      setFrame(frameEl.clientWidth);
      setNative(pictureNativeWidth(frameEl, panelEl));
      // The frame of a plugin window ends where the editor's own scrolling box ends: the picture moves inside the
      // frame, both ways, and the buttons above it stay on screen.
      if (pluginWindow) {
        // The outermost box that scrolls: the ones inside it are as high as their content
        let box: HTMLElement | null = null;
        for (let el = frameEl.parentElement; el; el = el.parentElement) {
          if (/(auto|scroll)/.test(getComputedStyle(el).overflowY) && el.clientHeight > 0) box = el;
        }
        if (box) setRoom(Math.max(160, Math.floor(box.getBoundingClientRect().bottom - frameEl.getBoundingClientRect().top)));
      }
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(frameEl);
    observer.observe(panelEl);
    if (!pluginWindow) return () => observer.disconnect();
    // The room of a plugin window is counted from where the frame starts. A line above it that comes or goes (the
    // editor's ROM line) moves the frame and changes the size of neither: the boxes around it are watched too.
    let box: HTMLElement | null = null;
    for (let el = frameEl.parentElement; el; el = el.parentElement) {
      observer.observe(el);
      if (/(auto|scroll)/.test(getComputedStyle(el).overflowY) && el.clientHeight > 0) box = el;
    }
    const comings = new MutationObserver(measure);
    if (box) comings.observe(box, { childList: true, subtree: true });
    return () => { observer.disconnect(); comings.disconnect(); };
  }, [pluginWindow, keys]);

  useEffect(() => (pluginWindow ? showPluginPicture() : undefined), [pluginWindow]);

  const openZoom = pluginWindow ? pictureOpenZoom(native, frame, openScale) : 1;
  const userZoom = chosenZoom ?? openZoom;
  // Four times the drawn size at most; for a plugin's window four times its own pixels (Surge at 1.6 is 4.7 frames wide)
  const most = pluginWindow && native > 0 && frame > 0 ? Math.max(4, (4 * native) / frame) : 4;
  const zoom = faceplateZoom(natural, frame, userZoom, most);

  // The place under the middle of the frame stays there when the scale changes
  const middle = useRef<{ x: number; y: number } | null>(null);
  const keepMiddle = (at?: { x: number; y: number }) => {
    const el = frameRef.current;
    if (!el || el.scrollWidth <= 0 || el.scrollHeight <= 0) return;
    middle.current = at ?? { x: (el.scrollLeft + el.clientWidth / 2) / el.scrollWidth, y: (el.scrollTop + el.clientHeight / 2) / el.scrollHeight };
  };
  const setZoom = (next: number, at?: { x: number; y: number }) => { wanted.current = null; keepMiddle(at); setChosenZoom(next); };
  useLayoutEffect(() => {
    const el = frameRef.current;
    if (!el || !middle.current) return;
    el.scrollLeft = middle.current.x * el.scrollWidth - el.clientWidth / 2;
    el.scrollTop = middle.current.y * el.scrollHeight - el.clientHeight / 2;
    middle.current = null;
  }, [zoom]);

  // The place of the session: set until the picture is large enough to be there, or a finger comes first
  const wanted = useRef(remembered ? { left: remembered.left, top: remembered.top } : null);
  useLayoutEffect(() => {
    const el = frameRef.current;
    if (!el || !wanted.current) return;
    el.scrollLeft = wanted.current.left;
    el.scrollTop = wanted.current.top;
    if (Math.abs(el.scrollLeft - wanted.current.left) < 2 && Math.abs(el.scrollTop - wanted.current.top) < 2) wanted.current = null;
  });
  const remember = () => {
    const el = frameRef.current;
    if (el && pluginWindow && !wanted.current && native > 0) rememberPicture(pluginWindow, { zoom: userZoom, left: el.scrollLeft, top: el.scrollTop, move });
  };
  useEffect(remember);
  useEffect(() => {
    const el = frameRef.current;
    const forget = () => { wanted.current = null; };
    el?.addEventListener('pointerdown', forget, true);
    return () => el?.removeEventListener('pointerdown', forget, true);
  }, []);

  // Move is on: the finger carries the picture, both ways at once. Left to the browser's own scrolling, a drag went
  // along one axis only (150 px left and 90 px up moved the picture 137 px left and not up at all).
  const carried = useRef<{ id: number; x: number; y: number; left: number; top: number; far: boolean } | null>(null);
  const carryStart = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    const el = frameRef.current;
    if (!el) return;
    wasDrag.current = false;
    carried.current = { id: e.pointerId, x: e.clientX, y: e.clientY, left: el.scrollLeft, top: el.scrollTop, far: false };
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };
  const carry = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    const el = frameRef.current;
    const from = carried.current;
    if (!el || !from || from.id !== e.pointerId) return;
    const dx = e.clientX - from.x, dy = e.clientY - from.y;
    if (Math.abs(dx) > 8 || Math.abs(dy) > 8) from.far = true;
    el.scrollLeft = from.left - dx;
    el.scrollTop = from.top - dy;
  };
  /** The release ended a drag: the click that follows it is no tap. */
  const wasDrag = useRef(false);
  const carryEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (!carried.current || carried.current.id !== e.pointerId) return;
    wasDrag.current = carried.current.far;
    carried.current = null;
  };

  /** Move is on and the whole picture is shown: a tap enlarges the place tapped. */
  const tapToEnlarge = (e: React.MouseEvent<HTMLDivElement>) => {
    const dragged = wasDrag.current;
    wasDrag.current = false;
    if (dragged || userZoom > 1 || openZoom <= 1) return;
    const box = e.currentTarget.getBoundingClientRect();
    if (box.width > 0 && box.height > 0) setZoom(openZoom, { x: (e.clientX - box.left) / box.width, y: (e.clientY - box.top) / box.height });
  };

  return (
    // A plugin window takes the whole width of an editor laid out in columns (a tablet, or a phone held sideways)
    <div data-faceplate-touch className={`min-w-0 min-h-0 max-h-full flex flex-col${pluginWindow ? ' [column-span:all]' : ''}`}>
      <div data-faceplate-buttons className="shrink-0 flex items-center gap-1 px-1 py-1 overflow-x-auto">
        <Button variant="default" size="sm" className={BUTTON} onClick={() => setZoom(Math.max(1, userZoom / 1.5))} disabled={userZoom <= 1}>Zoom out</Button>
        <Button variant="default" size="sm" className={BUTTON} onClick={() => setZoom(Math.min(Math.max(8, most), userZoom * 1.5))}>Zoom in</Button>
        <Button variant="default" size="sm" className={BUTTON} onClick={() => setZoom(1)} disabled={userZoom === 1}>Fit width</Button>
        {pluginWindow && <>
          <Button variant="default" size="sm" aria-pressed={move} className={`${BUTTON} ${move ? ON : ''}`} onClick={() => setMove(!move)}
            title={move ? 'A finger moves the picture. Press to turn the knobs again.' : 'A finger turns the knobs. Press to move the picture instead.'}
          >
            Move
          </Button>
          <Button variant="default" size="sm" aria-pressed={keys} className={`${BUTTON} ${keys ? ON : ''}`} onClick={() => setPictureKeys(!keys)}
            title="Shows the keys under the picture"
          >
            Keys
          </Button>
        </>}
      </div>
      <div ref={frameRef} data-faceplate-frame onScroll={remember} className="flex-1 min-h-0 max-w-full overflow-auto overscroll-contain"
        style={room > 0 ? { maxHeight: room } : undefined}
      >
        <div ref={panelRef} className="relative w-max min-w-full" style={{ zoom }}>
          {children}
          {/* Over the picture while Move is on: the finger carries the picture and the plugin gets nothing */}
          {pluginWindow && move && (
            <div data-faceplate-move className="absolute inset-0 z-10" style={{ touchAction: 'none' }} onClick={tapToEnlarge}
              // The plugins follow the pointer on the document (a move with a finger down is a drag to them)
              onPointerDown={carryStart} onPointerMove={carry} onPointerUp={carryEnd} onPointerCancel={carryEnd}
            />
          )}
        </div>
      </div>
    </div>
  );
};

export const FaceplateTouchFrame: React.FC<FrameProps> = ({ children, pluginWindow, openScale }) =>
  instrumentTouchLayout(useResponsiveSafe()).touch ? <Frame pluginWindow={pluginWindow} openScale={openScale}>{children}</Frame> : <>{children}</>;
