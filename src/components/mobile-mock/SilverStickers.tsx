/**
 * Acid smiley stickers a previous owner left on the machine: decoration of the worn Silver 303 looks. Rendered as the
 * last child of a positioned panel; it measures that panel's real layout and sticks one to three smileys on free area
 * only (silverStickerPlacement). Nothing renders outside the Silver 303 themes or with "Worn finish" off.
 * Decorative palette: the art's yellow, black and white live in the SVG files.
 */
import React, { useLayoutEffect, useRef, useState } from 'react';
import { useThemeStore } from '@stores/useThemeStore';
import { placeStickers, stickersOn, type Rect, type StickerSpot } from './silverStickerPlacement';

/** Loaded as pictures, so the ids inside one SVG never meet those of another on the page. Order is the art index. */
export const STICKER_ART = [
  new URL('./stickers/normal.svg', import.meta.url).href,
  new URL('./stickers/x-eyes.svg', import.meta.url).href,
  new URL('./stickers/tongue.svg', import.meta.url).href,
  new URL('./stickers/horns.svg', import.meta.url).href,
  new URL('./stickers/melted.svg', import.meta.url).href,
] as const;

/** Every 303 synth UI: each mounts <SilverStickers> under its id and always carries at least one sticker. */
export const STICKER_SURFACES_303 = {
  db303: 'instruments/controls/JC303StyledKnobPanel.tsx',
  'tb303-hardware': 'instruments/hardware/TB303Hardware.tsx',
  rebirth303: 'instruments/controls/ReBirth303Controls.tsx',
  bass303: 'instruments/controls/Bass303Controls.tsx',
  atek303: 'instruments/controls/Atek303Controls.tsx',
  minitone303: 'instruments/controls/MiniTone303Controls.tsx',
  'bass303-hardware': 'instruments/hardware/Bass303HardwareUI.tsx',
  'atek303-hardware': 'instruments/hardware/Atek303HardwareUI.tsx',
  'minitone303-hardware': 'instruments/hardware/MiniTone303HardwareUI.tsx',
} as const;
export type StickerSurface = keyof typeof STICKER_SURFACES_303;

/** The largest drawing (melted, drips included) fills this share of its 512 box; the picture is drawn that much larger than its spot. */
const ART_SHARE = 0.84;
/** Something this large is the panel's own face or a group of controls, not a control: its parts are measured instead. */
const FACE_SHARE = 0.5;
const SVG_SHAPES = 'rect,circle,ellipse,path,line,polyline,polygon,text,image,use';
const CONTROLS = 'button,input,select,textarea,canvas,img,video,a,label,[role],[tabindex],.knob-body';

/**
 * Night: the sticker is lit by the room lamp like the panel (its colours multiplied by the lamp wash), cut to its own
 * shape by a mask of the same picture. Day needs nothing.
 */
const CSS = `:is(html[data-silver-look=night],html[data-silver-look=colour]) .silver-sticker{background:rgb(var(--hwl-wash-rgb,150 150 160));-webkit-mask:var(--sticker-art) center/contain no-repeat;mask:var(--sticker-art) center/contain no-repeat;isolation:isolate}
:is(html[data-silver-look=night],html[data-silver-look=colour]) .silver-sticker img{mix-blend-mode:multiply;filter:brightness(.85)}`;

/** Everything on `surface` a sticker must not cover, in the surface's own px (inside its border, before any scale). */
function measureControls(surface: HTMLElement, skip: Element | null): { size: Rect; controls: Rect[] } {
  const frame = surface.getBoundingClientRect();
  const scale = surface.offsetWidth ? frame.width / surface.offsetWidth : 1;
  const size = { x: 0, y: 0, w: surface.clientWidth, h: surface.clientHeight };
  const face = size.w * size.h * FACE_SHARE;
  const controls: Rect[] = [];
  for (const node of surface.querySelectorAll('*')) {
    if (skip?.contains(node)) continue;
    const html = node instanceof HTMLElement;
    const control = html
      ? node.matches(CONTROLS) || node.childElementCount === 0 || [...node.childNodes].some((child) => child.nodeType === Node.TEXT_NODE && child.textContent?.trim()) || /auto|scroll/.test(getComputedStyle(node).overflow)
      : node.matches(SVG_SHAPES);
    if (!control) continue;
    const box = node.getBoundingClientRect();
    const rect = { x: (box.left - frame.left) / scale - surface.clientLeft, y: (box.top - frame.top) / scale - surface.clientTop, w: box.width / scale, h: box.height / scale };
    if (rect.w <= 0 || rect.h <= 0) continue;
    // A canvas is always drawn on; any other face-sized part is a backdrop.
    if (rect.w * rect.h > face && !node.matches('canvas,img,video')) continue;
    controls.push(rect);
  }
  return { size, controls };
}

export interface SilverStickersProps {
  /** The surface id: the fixed seed of its stickers. */
  surface: StickerSurface;
}

export const SilverStickers: React.FC<SilverStickersProps> = ({ surface }) => {
  const on = useThemeStore((s) => stickersOn(s.currentThemeId, s.silverWornFinish));
  const layer = useRef<HTMLDivElement>(null);
  const [spots, setSpots] = useState<StickerSpot[]>([]);

  useLayoutEffect(() => {
    const host = layer.current?.parentElement;
    if (!on || !host) return;
    let timer = 0;
    const measure = () => {
      const { size, controls } = measureControls(host, layer.current);
      const next = placeStickers(surface, size, controls, true);
      setSpots((previous) => (JSON.stringify(previous) === JSON.stringify(next) ? previous : next));
    };
    // Layout changes arrive in bursts (a knob drag rewrites its value text): measure once they stop.
    const later = () => { window.clearTimeout(timer); timer = window.setTimeout(measure, 150); };
    measure();
    const resize = new ResizeObserver(later);
    resize.observe(host);
    const mutation = new MutationObserver((records) => { if (records.some((record) => !layer.current?.contains(record.target))) later(); });
    mutation.observe(host, { childList: true, subtree: true });
    return () => { window.clearTimeout(timer); resize.disconnect(); mutation.disconnect(); };
  }, [on, surface]);

  if (!on) return null;
  return (
    <div ref={layer} aria-hidden data-silver-stickers={surface} style={{ position: 'absolute', inset: 0, margin: 0, pointerEvents: 'none', zIndex: 6 }}>
      <style>{CSS}</style>
      {spots.map((spot) => {
        const box = spot.size / ART_SHARE;
        const offset = (box - spot.size) / 2;
        return (
          <span
            key={`${spot.x}-${spot.y}`}
            className="silver-sticker"
            data-sticker-spot={`${spot.x},${spot.y},${spot.size}`}
            style={{ position: 'absolute', left: spot.x - offset, top: spot.y - offset, width: box, height: box, transform: `rotate(${spot.rotation}deg)`, ['--sticker-art' as string]: `url("${STICKER_ART[spot.art]}")` }}
          >
            <img src={STICKER_ART[spot.art]} alt="" draggable={false} style={{ display: 'block', width: '100%', height: '100%' }} />
          </span>
        );
      })}
    </div>
  );
};
