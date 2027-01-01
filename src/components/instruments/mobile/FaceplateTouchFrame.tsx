/**
 * A drawn faceplate on a phone or tablet: the whole panel scaled to the width, zoom buttons, and panning by
 * dragging inside the frame (the page itself never scrolls sideways). No redesign of the panel. Off a touch
 * screen it renders the children and nothing else.
 *
 * The window of a desktop plugin (`pluginWindow`, HardwareUIWrapper) is 900 px wide and more: fitted to 390 px
 * nothing on it can be read or hit. It opens enlarged (each window at its own scale) at its top left, with a Move button: on, a finger moves the
 * picture and turns nothing; off, a finger turns the knobs and the picture stays. Scale, place and Move are kept
 * per synth for the session.
 *
 * Two fingers on a plugin window always zoom and move it, whatever Move says: apart or together about the point
 * between them, and both fingers moved carry the picture (pinchedPicture). The plugin lets go of a knob when the
 * second finger lands (hardware/picturePointers). Before the zoom buttons a row steps through the panels of the
 * picture (pluginPanels): previous, the panel's name, which opens the list of all of them, and next. A step shows
 * the whole panel in the room the frame has, never under the scale the window opens at.
 *
 * The keys under the editor are there when a picture opens (without them it cannot be played); the Keys button
 * hides them for more room, and that choice holds for the session.
 */
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Button } from '@components/ui/Button';
import { CustomSelect } from '@components/common/CustomSelect';
import { useResponsiveSafe } from '@/contexts/ResponsiveContext';
import { faceplateZoom, instrumentTouchLayout } from './instrumentTouchLayout';
import {
  panelInView, panelView, pictureNativeWidth, pictureOpenZoom, pinchedPicture, rememberPicture, rememberedPicture, setPictureKeys, showPluginPicture,
  usePictureKeys, type PictureAt, type PictureFrame, type TwoFingers,
} from './pluginPicture';
import { panelsOfPicture, type PicturePanels } from './pluginPanels';

interface FrameProps {
  children: React.ReactNode;
  /** The key the view of a desktop plugin's window is remembered under; left out for every other panel. */
  pluginWindow?: string;
  /** Scale of the plugin's own pixels its window opens at (HardwareUIWrapper declares one per window). */
  openScale?: number;
  /** The panels of the window, for stepping through them */
  picture?: PicturePanels;
}

const BUTTON = 'min-h-[44px] shrink-0 font-normal';
const ON = 'bg-accent-primary text-text-inverse';

const Frame: React.FC<FrameProps> = ({ children, pluginWindow, openScale = 1, picture }) => {
  const frameRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [natural, setNatural] = useState(0);
  const [frame, setFrame] = useState(0);
  /** Width of the plugin's own picture in its pixels; 0 until it is drawn. */
  const [native, setNative] = useState(0);
  /** Its height in the same pixels. */
  const [nativeHeight, setNativeHeight] = useState(0);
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
      const nativeWidth = pictureNativeWidth(frameEl, panelEl);
      setNative(nativeWidth);
      const canvas = panelEl.querySelector('canvas');
      setNativeHeight(canvas && canvas.width > 0 && nativeWidth > 0 ? Math.round((canvas.height * nativeWidth) / canvas.width) : 0);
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
  const setZoom = (next: number, at?: { x: number; y: number }) => { wanted.current = null; stepped.current = null; keepMiddle(at); setChosenZoom(next); };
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
    const forget = () => { wanted.current = null; stepped.current = null; };
    el?.addEventListener('pointerdown', forget, true);
    return () => el?.removeEventListener('pointerdown', forget, true);
  }, []);

  /** The finger that carries the picture while Move is on. */
  const carried = useRef<{ id: number; x: number; y: number; left: number; top: number; far: boolean } | null>(null);
  /** The release ended a drag: the click that follows it is no tap. */
  const wasDrag = useRef(false);
  // ── Panels of the picture, and two fingers ────────────────────────────────────────────────────────────────────
  const panels = useMemo(() => panelsOfPicture(picture, native, nativeHeight), [picture, native, nativeHeight]);
  const [panelIndex, setPanelIndex] = useState(0);
  /** The panel last stepped to: its name stays until the picture is moved by hand. */
  const stepped = useRef<number | null>(null);
  const limits = useRef({ userZoom, openZoom, most, natural, frame, native });
  useLayoutEffect(() => { limits.current = { userZoom, openZoom, most, natural, frame, native }; });

  /** The picture as it stands in the frame now, read from the screen. */
  const framed = useCallback((): PictureFrame | null => {
    const el = frameRef.current;
    const canvas = panelRef.current?.querySelector('canvas');
    const { native: nativeWidth } = limits.current;
    if (!el || !canvas || !(nativeWidth > 0) || el.clientWidth <= 0) return null;
    const box = el.getBoundingClientRect(), pic = canvas.getBoundingClientRect();
    const shown = Number(panelRef.current?.style.zoom) || 1;
    return {
      nativeWidth, frameWidth: el.clientWidth, frameHeight: el.clientHeight,
      offsetX: (pic.left - box.left - el.clientLeft + el.scrollLeft) / shown, offsetY: (pic.top - box.top - el.clientTop + el.scrollTop) / shown,
    };
  }, []);
  /** Scale and place at once, in one pass: the scale on the panel, then the place, then React is told. */
  const show = useCallback((view: PictureAt) => {
    const el = frameRef.current, panelEl = panelRef.current;
    if (!el || !panelEl) return;
    const { natural: drawn, frame: width, most: limit } = limits.current;
    wanted.current = null;
    middle.current = null;
    panelEl.style.zoom = String(faceplateZoom(drawn, width, view.zoom, limit));
    el.scrollLeft = view.left;
    el.scrollTop = view.top;
    setChosenZoom(view.zoom);
  }, []);
  const goToPanel = (index: number) => {
    const at = framed();
    if (!at || panels.length === 0) return;
    const to = ((index % panels.length) + panels.length) % panels.length;
    opened.current = true;
    stepped.current = to;
    setPanelIndex(to);
    show(panelView(panels[to], at, openZoom, Math.max(openZoom, most)));
  };
  // A window opens on its first panel, unless the session remembers where it was left
  const opened = useRef(!!remembered);
  const firstPanel = useRef(() => goToPanel(0));
  useLayoutEffect(() => { firstPanel.current = () => goToPanel(0); });
  useEffect(() => {
    if (opened.current || panels.length === 0 || !(frame > 0)) return;
    let tries = 0;
    let waiting = 0;
    const go = () => {
      if (opened.current) return;
      // the plugin has drawn and the canvas has its place
      const canvas = panelRef.current?.querySelector('canvas');
      if (canvas && canvas.getBoundingClientRect().width > 0 && framed()) firstPanel.current();
      else if (tries++ < 120) waiting = requestAnimationFrame(go);
    };
    waiting = requestAnimationFrame(go);
    return () => cancelAnimationFrame(waiting);
  }, [panels, frame, room, framed]);

  /** After a move by hand the name is that of the panel nearest the middle. */
  const nameThePanel = () => {
    const el = frameRef.current;
    const at = framed();
    if (!el || !at || panels.length === 0 || stepped.current !== null) return;
    const near = panelInView(panels, at, { zoom: limits.current.userZoom, left: el.scrollLeft, top: el.scrollTop });
    if (near >= 0) setPanelIndex((was) => (was === near ? was : near));
  };

  // Two fingers: the frame hears every finger on it, before the Move layer and the plugin
  useEffect(() => {
    const el = frameRef.current;
    if (!el || !pluginWindow) return;
    const down = new Map<number, { x: number; y: number }>();
    let began: { fingers: TwoFingers; from: PictureAt } | null = null;
    const fingers = (): TwoFingers => {
      const [a, b] = [...down.values()];
      const box = el.getBoundingClientRect();
      return { x: (a.x + b.x) / 2 - box.left - el.clientLeft, y: (a.y + b.y) / 2 - box.top - el.clientTop, apart: Math.hypot(a.x - b.x, a.y - b.y) };
    };
    const start = () => { began = down.size === 2 ? { fingers: fingers(), from: { zoom: limits.current.userZoom, left: el.scrollLeft, top: el.scrollTop } } : null; };
    const onDown = (e: PointerEvent) => {
      if (e.pointerType !== 'touch') return;
      down.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (down.size === 2) { stepped.current = null; carried.current = null; wasDrag.current = true; }
      start();
    };
    const onMove = (e: PointerEvent) => {
      if (!down.has(e.pointerId)) return;
      down.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (!began || down.size !== 2) return;
      e.preventDefault();
      // the limits of the picture's own scale: fitted to the width at least, `most` at most
      show(pinchedPicture(began.from, began.fingers, fingers(), 1, limits.current.most));
    };
    const onUp = (e: PointerEvent) => { if (down.delete(e.pointerId)) start(); };
    // Safari's own pinch of the page must not take the two fingers
    const own = (e: Event) => e.preventDefault();
    const twoTouches = (e: TouchEvent) => { if (e.touches.length > 1 && e.cancelable) e.preventDefault(); };
    el.addEventListener('pointerdown', onDown, true);
    el.addEventListener('pointermove', onMove, true);
    // a finger may be lifted outside the frame
    window.addEventListener('pointerup', onUp, true);
    window.addEventListener('pointercancel', onUp, true);
    for (const type of ['gesturestart', 'gesturechange', 'gestureend']) el.addEventListener(type, own, { passive: false });
    el.addEventListener('touchmove', twoTouches, { passive: false });
    return () => {
      el.removeEventListener('pointerdown', onDown, true);
      el.removeEventListener('pointermove', onMove, true);
      window.removeEventListener('pointerup', onUp, true);
      window.removeEventListener('pointercancel', onUp, true);
      for (const type of ['gesturestart', 'gesturechange', 'gestureend']) el.removeEventListener(type, own);
      el.removeEventListener('touchmove', twoTouches);
    };
  }, [pluginWindow, show]);

  // Move is on: the finger carries the picture, both ways at once. Left to the browser's own scrolling, a drag went
  // along one axis only (150 px left and 90 px up moved the picture 137 px left and not up at all).
  const carryStart = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    const el = frameRef.current;
    if (!el) return;
    wasDrag.current = false;
    stepped.current = null;
    carried.current = { id: e.pointerId, x: e.clientX, y: e.clientY, left: el.scrollLeft, top: el.scrollTop, far: false };
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };
  const carry = (e: React.PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    const el = frameRef.current;
    const from = carried.current;
    // two fingers down: they move the picture together (above), this one alone does not
    if (!el || !from || from.id !== e.pointerId) return;
    const dx = e.clientX - from.x, dy = e.clientY - from.y;
    if (Math.abs(dx) > 8 || Math.abs(dy) > 8) from.far = true;
    el.scrollLeft = from.left - dx;
    el.scrollTop = from.top - dy;
  };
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
      {/* One row where the screen is wide enough for both (a phone held sideways), two on an upright phone */}
      <div data-faceplate-rows className="shrink-0 flex flex-wrap items-center">
      {panels.length > 0 && (
        <div data-faceplate-panels className="flex-1 min-w-[15rem] flex items-center gap-1 pl-1 pr-1 pt-1 pb-0 min-[560px]:pb-1 min-[560px]:pr-0">
          <Button variant="default" size="sm" className={`${BUTTON} min-w-[44px] !px-0`} aria-label="Previous panel" onClick={() => goToPanel(panelIndex - 1)}><ChevronLeft size={18} /></Button>
          <CustomSelect className="min-h-[44px] min-w-0 flex-1 justify-between bg-dark-bgTertiary border border-dark-borderLight rounded text-text-primary text-[11px] font-normal" title="Panels of this picture" prefix="Panel"
            value={String(panelIndex)} onChange={(value) => goToPanel(Number(value))} options={panels.map((one, i) => ({ value: String(i), label: one.name }))} />
          <Button variant="default" size="sm" className={`${BUTTON} min-w-[44px] !px-0`} aria-label="Next panel" onClick={() => goToPanel(panelIndex + 1)}><ChevronRight size={18} /></Button>
        </div>
      )}
      <div data-faceplate-buttons className="shrink-0 max-w-full flex items-center gap-1 px-1 py-1 overflow-x-auto">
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
            title={keys ? 'The keys under the picture play it. Press to hide them for more room.' : 'Shows the keys under the picture'}
          >
            Keys
          </Button>
        </>}
      </div>
      </div>
      <div ref={frameRef} data-faceplate-frame onScroll={() => { remember(); nameThePanel(); }} className="flex-1 min-h-0 max-w-full overflow-auto overscroll-contain"
        // No pinch of the whole page from the strip beside the picture: two fingers there move the picture too
        style={{ ...(room > 0 ? { maxHeight: room } : null), ...(pluginWindow ? { touchAction: 'pan-x pan-y' } : null) }}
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

export const FaceplateTouchFrame: React.FC<FrameProps> = ({ children, pluginWindow, openScale, picture }) =>
  instrumentTouchLayout(useResponsiveSafe()).touch ? <Frame pluginWindow={pluginWindow} openScale={openScale} picture={picture}>{children}</Frame> : <>{children}</>;
