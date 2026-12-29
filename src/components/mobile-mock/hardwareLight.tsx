/**
 * The light rig for drawn hardware panels (mock round, design note:
 * thoughts/shared/design/hardware-light/2026-12-20-light-rig.md).
 *
 * A panel at night: the paint is near black and one fixed lamp above the middle of the room (LAMP_X) puts light on the edges that
 * face it (case ridges, bezels, cap edges, key edges) and a pool on the casing grain. A second, dimmer lamp
 * at the lower right (the fill, 40 degrees further round the colour wheel) lifts the far edges. The light
 * colour is the one input: `lightRig(colour)` turns it into CSS custom properties and `<HardwareLight>` puts
 * them, the night paint rules and the gradient paints around any panel.
 *
 * The colour comes from the tracker's instrument colour (stores/instrumentCategoryColors). That hex is
 * fitted for text on pattern rows, so only its hue is used here; lightness and chroma are the rig's own,
 * which keeps deep blue as bright as amber and keeps the ink readable for every hue.
 *
 * Cost: custom properties and static paint only. No filter, no blend mode, no animation, no transition,
 * no script per frame or on scroll; a new colour is one style write on the wrapper.
 *
 * One room: the pool and the unlit falloff are painted in the coordinates of the room (roomLight.ts), so the
 * parts of one instrument, and several instruments inside one `.hwl-room`, share one lamp. The wrapper measures
 * the room on mount, on resize and when a section is swapped. A panel keeps its own light colour and takes a
 * soft spill of its neighbours' colours at the edges that face them (`spill`).
 *
 * shortcut: the night paint reaches the silver DB303 and the Eurorack parts through selectors on their
 * hardcoded paint values, so neither file is touched in the mock round. A real adoption gives those parts
 * paint variables with their daylight values as defaults (see the design note).
 */
import React, { useId, useLayoutEffect, useRef, useState } from 'react';
import { COLOUR_CATEGORIES, lchToHex, linearToLab, parse, themeCategoryColors, type ColourCategory } from '@stores/instrumentCategoryColors';
import { useThemeStore } from '@stores/useThemeStore';
import { TouchButton } from './mockParts';
import { keyEdge } from './Db303SilverLook';
import { measureRoom, roomEllipse } from './roomLight';

/** The widest chroma at this lightness and hue that sRGB can show. */
const fit = (L: number, C: number, hue: number): string => {
  for (let c = C; c > 0; c -= 0.01) { const hex = lchToHex(L, c, hue); if (hex) return hex; }
  return lchToHex(L, 0, hue) ?? '#ffffff';
};
const triplet = (hex: string): string => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(' ');

export type LightRig = Record<'--hwl-key' | '--hwl-rim' | '--hwl-ink' | '--hwl-ink-dim' | '--hwl-wash-rgb' | '--hwl-fill-rgb', string>;

/**
 * The rig's custom properties for one light colour; null (or a grey) is the neutral night: cool blue-white.
 * key = the lamp as seen (swatches), rim = an edge facing the lamp, wash = the lamp on a matt surface,
 * fill = the second lamp, ink = print and pointers.
 */
export function lightRig(color: string | null): LightRig {
  const [, a, b] = color ? linearToLab(parse(color).rgb) : [0, 0, 0];
  const neutral = Math.hypot(a, b) < 0.02;
  const hue = neutral ? 250 : (Math.atan2(b, a) * 180) / Math.PI;
  return {
    '--hwl-key': neutral ? fit(0.9, 0.04, hue) : fit(0.8, 0.17, hue),
    '--hwl-rim': neutral ? fit(0.97, 0.02, hue) : fit(0.93, 0.08, hue),
    '--hwl-ink': neutral ? fit(0.94, 0.012, hue) : fit(0.94, 0.03, hue),
    '--hwl-ink-dim': neutral ? fit(0.83, 0.02, hue) : fit(0.83, 0.05, hue),
    '--hwl-wash-rgb': triplet(neutral ? fit(0.72, 0.07, hue) : fit(0.66, 0.22, hue)),
    '--hwl-fill-rgb': triplet(neutral ? fit(0.5, 0.05, hue + 40) : fit(0.52, 0.13, hue + 40)),
  };
}

const wash = (alpha: number): string => `rgb(var(--hwl-wash-rgb)/${alpha})`;
const fill = (alpha: number): string => `rgb(var(--hwl-fill-rgb)/${alpha})`;

/**
 * The flake tile is drawn for the silver paint (base near 200). On the dark night casing the same white specks
 * lift about four times as far and read as dust, so a veil of the casing colour lies over the tile.
 * Before the veil the tile showed at full strength (veil 0).
 */
export const NIGHT_FLAKE_VEIL = 0.85;
/** The veil as a background layer; it goes directly above the flake tile. */
export const NIGHT_FLAKE_VEIL_LAYER = `linear-gradient(rgba(16,16,21,${NIGHT_FLAKE_VEIL}),rgba(16,16,21,${NIGHT_FLAKE_VEIL}))`;
/** How strong a neighbour's colour lies on the edge that faces it: a faint spill, not a wash (was 0.16 over 22%). */
export const SPILL_PEAK = 0.045;
const SPILL_REACH = 10;
const FLAKE = `${NIGHT_FLAKE_VEIL_LAYER},url("${new URL('./db303-flake.png', import.meta.url).href}") 0 0/160px 160px`;
/** The strongest the lamp gets on a matt surface; the contrast test reads it. */
export const POOL_PEAK = 0.26;
/** The lamp stands above the middle of the room (owner 2026-12-22: at 0.1 the right side was too dark). */
export const LAMP_X = 0.5;
/** The lamp on the casing: a pool at the top middle of the room. */
const POOL = roomEllipse(0.9, 1.3, LAMP_X, 0, `${wash(POOL_PEAK)} 0%,${wash(0.08)} 42%,${wash(0)} 72%`);
/** The least light on a plate in the beam (PLATE_POOL). */
export const PLATE_FLOOR = 0.2;
/**
 * The same lamp on a plate that stands in its beam (a synth card, a synth editor): the pool's place and peak, but it
 * falls to PLATE_FLOOR and never to black. It takes the place of POOL and UNLIT, so a plate is never brighter than POOL_PEAK.
 */
const PLATE_POOL = roomEllipse(0.9, 1.3, LAMP_X, 0, `${wash(POOL_PEAK)} 0%,${wash(PLATE_FLOOR)} 60%`);
/** Outside the pool the paint grain gets no light. */
const UNLIT = roomEllipse(0.95, 1.35, LAMP_X, 0, 'rgba(7,7,10,0) 0%,rgba(7,7,10,.35) 45%,rgba(7,7,10,.6) 80%');
/**
 * Edges are rounded, not cut: an edge that faces the lamp shows a soft streak, hottest and widest where it is
 * nearest the lamp, tapering to nothing along its length and across its width. No edge gets a line of one
 * brightness all the way round; shadows and far-side light are blurred, never stepped.
 */
const streak = (peak: number, hot = false): string => `${hot ? 'var(--hwl-rim) 0%,' : ''}${wash(peak)} ${hot ? 14 : 0}%,${wash(peak * 0.42)} 42%,${wash(peak * 0.1)} 74%,${wash(0)} 100%`;
/** A horizontal edge that faces up: lit from the lamp's place in the room, `h` px deep at its hottest. */
const ridgeTop = (h: number, peak: number, at = 'top', hot = false): string =>
  `radial-gradient(ellipse calc(var(--hwl-w,100%)*.8) 100% at calc(var(--hwl-w,100%)*${LAMP_X} - var(--hwl-ox,0px)) 0,${streak(peak, hot)}) ${at}/100% ${h}px no-repeat`;
/** A vertical edge that faces left: brightest at the lamp's height, fading down the room. */
const ridgeLeft = (w: number, peak: number, hot = false): string =>
  `radial-gradient(ellipse 100% calc(var(--hwl-h,100%)*.85) at 0 calc(var(--hwl-oy,0px)*-1),${streak(peak, hot)}) left/${w}px 100% no-repeat`;
/** The far edge takes the fill lamp, strongest at the lower right. */
const RIDGE_FAR = `radial-gradient(ellipse 100% 75% at 100% 100%,${fill(0.5)} 0%,${fill(0.16)} 50%,${fill(0)} 100%) right/3px 100% no-repeat`;
/** The soft top of a small raised block (tab head, section title). */
const BLOCK_TOP = `linear-gradient(180deg,${wash(0.26)},${wash(0.06)} 45%,${wash(0)}) top/100% 4px no-repeat`;
const KEY_EDGE = keyEdge('#000', '#000');
const KEY = `border:0;background-color:#131317;background-image:linear-gradient(168deg,${wash(0.34)} 0%,${wash(0.08)} 22%,rgba(0,0,0,0) 55%,${fill(0.16)} 100%);box-shadow:inset 1px 1px 1.5px ${wash(0.85)},inset 2px 2px 3px ${wash(0.18)},inset -1px -1px 2px ${fill(0.4)},${KEY_EDGE},2px 3px 2px rgba(0,0,0,.85),4px 6px 7px rgba(0,0,0,.55)`;
const KEY_DOWN = `background-image:linear-gradient(180deg,${wash(0.12)},rgba(0,0,0,0));box-shadow:inset 1px 2px 3px rgba(0,0,0,.8),inset -1px -1px 2px ${wash(0.4)},${KEY_EDGE}`;
const LAMP_OFF = `background:radial-gradient(circle at 36% 30%,#5a2030 0%,#2c0812 45%,#120306 100%);box-shadow:0 0 0 1px #000,1px 1px 1.5px .5px ${wash(0.3)}`;
/** A lit lamp is white hot in the middle with a red bloom, so it stays a lamp when the light itself is red. */
const LAMP_ON = 'background:radial-gradient(circle at 46% 42%,#fff 0%,#fff3ec 32%,#ff7a66 62%,#e0281c 100%);box-shadow:0 0 0 1px #5a0e0a,0 0 3px 1px rgba(255,225,210,.95),0 0 12px 5px rgba(255,60,40,.6)';
// The 303 prints no red text: the display print is neutral, red stays in the lamps.
const DISPLAY = '#ececf0';
export { KEY as NIGHT_KEY, KEY_DOWN as NIGHT_KEY_DOWN, DISPLAY as NIGHT_DISPLAY, LAMP_ON as NIGHT_LAMP_ON, LAMP_OFF as NIGHT_LAMP_OFF };
/** The night panel's tokens. Print is the rig's ink, so it takes the lamp's hue. */
export const NIGHT_TOKENS = {
  '--color-bg': '#101014',
  '--color-bg-secondary': '#16161b',
  '--color-bg-tertiary': '#1b1b21',
  '--color-bg-hover': '#23232a',
  '--color-bg-active': '#2b2b34',
  '--color-border': '#000',
  '--color-border-light': '#30303a',
  '--color-text': 'var(--hwl-ink)',
  '--color-text-secondary': 'var(--hwl-ink)',
  '--color-text-muted': 'var(--hwl-ink-dim)',
  '--color-text-inverse': '#0b0b0e',
  '--color-accent': '#ff5a4a',
  '--color-accent-secondary': '#ff9d5c',
  '--color-accent-highlight': '#8fc7ff',
  '--color-warning': '#ffd36b',
  '--color-error': '#ff7a70',
  '--color-success': '#7fe0a0',
} as const;
export { POOL as NIGHT_POOL, UNLIT as NIGHT_UNLIT, PLATE_POOL as NIGHT_PLATE_POOL };
/** Night paint for the drawn DB303 knob and switch SVG under scope selector `S`. */
export const nightDrawnCss = (S: string): string => `${S} [stroke="#121214"],${S} [stroke="#1c1c1e"]{stroke:var(--hwl-ink)}
${S} [fill="#121214"]{fill:var(--hwl-ink)}
${S} [fill="url(#db303-cap)"]{fill:var(--hwl-paint-cap)}
${S} [stroke="#77787a"]{stroke:#000}
${S} :is(path,circle)[stroke="#fff"]{stroke:var(--hwl-paint-rim)}
${S} line[stroke="#fff"]{stroke:var(--hwl-rim)}
${S} [fill="url(#db303-disc)"]{fill:var(--hwl-paint-disc)}
${S} [fill="url(#db303-skirt)"]{fill:var(--hwl-paint-skirt)}
${S} [fill="url(#db303-skirt-lamp)"]{fill:var(--hwl-paint-lamp)}
${S} [fill="url(#db303-chrome)"]{fill:var(--hwl-paint-dish)}
${S} [stroke="#8d8d93"]{stroke:#2c2c33}
${S} [fill="#dedee1"]{fill:#17171b}
${S} [fill="#55565b"]{fill:#000}
/* The bevel keeps its own turn-dependent brightness (it faces the lamp or not); only its strength drops. */
${S} path[fill^="rgb("]{fill-opacity:.5}`;
const P = '.hwl .db303s';
const S = '.hwl .db303s svg';
const E = '.hwl svg';

const HARDWARE_LIGHT_CSS = `
.hwl-stage{background:#030304}
/* A neighbour's light colour on the edge that faces it. On the casing only: the room around and under a panel takes no light. */
.hwl-spill .db303-case::after{content:'';position:absolute;inset:0;border-radius:inherit;pointer-events:none;background:linear-gradient(90deg,var(--hwl-spill-l,transparent),transparent ${SPILL_REACH}%,transparent ${100 - SPILL_REACH}%,var(--hwl-spill-r,transparent))}
/* ---- the silver DB303 at night ---- */
${P}{${Object.entries(NIGHT_TOKENS).map(([name, value]) => `${name}:${value}`).join(';')};background-color:#030304;background-image:none}
${P} *{scrollbar-color:#2a2a32 transparent}
${P} .db303-case{background:${ridgeTop(4, 0.9, 'top', true)},${ridgeLeft(4, 0.8, true)},${RIDGE_FAR},${ridgeTop(5, 0.4, 'left 0 bottom 9px')},linear-gradient(180deg,#16161b 0,#0d0d11 4px,#060608 11px,#000 14px) bottom/100% 14px no-repeat,${POOL},${UNLIT},${FLAKE},#101015;
box-shadow:0 0 0 1px #000,7px 14px 18px rgba(0,0,0,.8)}
${P} .db303-top{border-bottom:2px solid #000;background:${ridgeTop(3, 0.6)},${ridgeLeft(3, 0.5)},${POOL},${UNLIT},${FLAKE},#131318;box-shadow:inset -2px 0 3px -1px ${fill(0.3)},0 3px 5px rgba(0,0,0,.7)}
${P} .db303-mid{border-bottom:2px solid #000;background:${ridgeTop(4, 0.75)},${ridgeLeft(3, 0.5)},${POOL},${UNLIT},${FLAKE},#101015;box-shadow:inset -2px 0 3px -1px ${fill(0.3)},0 3px 5px rgba(0,0,0,.7)}
${P} .db303-mid.db303-side{border-bottom:0;border-right:2px solid #000;box-shadow:3px 0 5px rgba(0,0,0,.7);background-attachment:scroll,scroll,local,local,local}
${P} .db303-kb{border:1px solid #000;background:${ridgeTop(3, 0.55)},${ridgeLeft(3, 0.45)},${POOL},${UNLIT},${FLAKE},#111116;background-attachment:scroll,scroll,local,local,local,local;box-shadow:0 0 0 1px #08080a,-1px -1px 2px 1px #000,1px 2px 3px ${fill(0.22)},inset -2px -2px 3px -1px ${fill(0.25)}}
${P} .db303-scroll{background:${POOL},${UNLIT},${FLAKE},#111116}
${P} .db303-scroll{background-attachment:local}
${P} .db303-groove{background:${POOL};box-shadow:inset 0 0 0 1px #000,inset 2px 2px 3px rgba(0,0,0,.6),inset -2px -2px 3px -1px ${fill(0.22)},-1px -1px 2px #000,1px 1px 2px ${wash(0.26)}}
${P} .db303-groove h2{background:${BLOCK_TOP},#050506;color:var(--hwl-ink)}
${P} .db303-plate{border-right-color:var(--hwl-ink-dim)}
${P} .db303-plate span{color:var(--hwl-ink)}
${P} .db303-plate span:first-child,${P} .db303-plate span:last-child{border-color:var(--hwl-ink)}
${P} .db303-scope{--color-accent:#ff6a55;border-color:#000;background-color:#140606;box-shadow:inset 2px 3px 5px rgba(0,0,0,.9),0 0 10px 1px rgba(255,70,50,.3),-1px -1px 2px #000,1px 1px 2px ${wash(0.32)}}
${P} button{${KEY};color:var(--hwl-ink)}
${P} button[aria-pressed=true],${P} button[aria-selected=true]{--color-text:${DISPLAY};color:${DISPLAY};${KEY_DOWN};transform:translate(1px,1px)}
${P} label button{--color-text:${DISPLAY};--color-text-secondary:${DISPLAY};--color-text-muted:${DISPLAY};color:${DISPLAY};background-color:#170807;background-image:linear-gradient(180deg,#0c0403 0,#170807 7px);border:1px solid #000;box-shadow:inset 2px 3px 4px rgba(0,0,0,.7),0 0 8px rgba(255,70,50,.24),-1px -1px 2px #000,1px 1px 2px ${wash(0.32)};transform:none}
${P} [role=tab],${P} [role=tab][aria-selected=true]{--color-text:var(--hwl-ink);color:var(--hwl-ink);background:${BLOCK_TOP},linear-gradient(#060607,#060607) top/100% calc(100% - 36px) no-repeat;box-shadow:none;transform:none}
${P} [role=tab][aria-selected=true]{--color-text:${DISPLAY};color:${DISPLAY}}
${P} [role=tab]::before,${P} .db303-led{${LAMP_OFF}}
${P} [role=tab][aria-selected=true]::before,${P} [aria-checked=true] .db303-led{${LAMP_ON}}
${P} [role=tab]::after,${P} .db303-key{${KEY}}
${P} [role=tab][aria-selected=true]::after,${P} [aria-checked=true] .db303-key{${KEY_DOWN}}
${P} .db303-dial>span{color:var(--hwl-ink)!important}
${P} .db303-dial>span[style*=background]{background:#000!important;color:${DISPLAY}!important;box-shadow:0 0 0 1px #000,1px 1px 2px 1px ${wash(0.28)}}
${nightDrawnCss(S)}
/* ---- Eurorack panel parts (ModulePanel, Jack, Led, PushButton, EurorackKnob) at night ---- */
${E} rect[fill="#dcdde0"]{fill:var(--hwl-paint-plate);stroke:var(--hwl-paint-rim)}
${E} [fill="#2a2b2f"]{fill:var(--hwl-ink)}
${E} [stroke="#2a2b2f"]{stroke:var(--hwl-ink)}
${E} circle[fill="#f3f1ec"]{fill:var(--hwl-paint-cap);stroke:var(--hwl-paint-rim)}
${E} circle[fill="#e7e4dc"]{fill:var(--hwl-paint-disc);stroke:#000}
${E} rect[fill="#26272b"]{fill:var(--hwl-ink)}
${E} circle[fill="#26272b"]{fill:#050506}
${E} circle[fill="#8d9096"],${E} circle[fill="#a9abb1"]{fill:var(--hwl-paint-cap);stroke:#000}
${E} rect[fill="#5f6166"]{fill:#000}
${E} polygon[fill="#b4b6bc"]{fill:var(--hwl-paint-cap);stroke:var(--hwl-paint-rim)}
${E} circle[fill="#8a8c92"]{fill:#17171b}
${E} circle[fill="#6d6f75"]{fill:#17171b;stroke:#000}
${E} circle[fill="#3a3b40"]{fill:#131317;stroke:var(--hwl-paint-rim)}
${E} circle[fill="#55575d"]{fill:#24242b}
/* A rack of plates is one casing surface: grain, one pool and one falloff for the whole rack, no light per plate. */
.hwl .hwl-rack{background:${POOL},${UNLIT},${FLAKE},#111116;background-attachment:local}
.hwl .hwl-rack rect[fill="#dcdde0"]{fill:transparent;stroke:#000}
`;

const PAINTS = ['cap', 'rim', 'disc', 'skirt', 'lamp', 'dish', 'plate'] as const;
const stop = (offset: number, color: string, opacity = 1): React.ReactElement => <stop offset={offset} style={{ stopColor: color }} stopOpacity={opacity} />;
const RIM = 'var(--hwl-rim)';
const WASH = 'rgb(var(--hwl-wash-rgb))';
const FILL = 'rgb(var(--hwl-fill-rgb))';

/** The custom properties that point the night paint rules (nightDrawnCss) at the gradients of <NightPaints id>. */
export const nightPaintVars = (id: string): Record<string, string> => Object.fromEntries(PAINTS.map((p) => [`--hwl-paint-${p}`, `url(#${id}-${p})`]));

/** The gradient paints of the night parts. Their stops read the rig's custom properties, so mount them under the rig. */
export const NightPaints: React.FC<{ id: string }> = ({ id }) => (
  <svg width={0} height={0} aria-hidden className="absolute">
    <defs>
      {/* A dark moulded part: its edge toward the lamp is lit, its far edge takes the fill. */}
      <linearGradient id={`${id}-cap`} x1="0.5" y1="0.05" x2="0.5" y2="0.95">{stop(0, RIM)}{stop(0.08, WASH, 0.85)}{stop(0.24, '#1b1b20')}{stop(0.6, '#0c0c0f')}{stop(0.9, '#08080a')}{stop(1, FILL, 0.6)}</linearGradient>
      <linearGradient id={`${id}-rim`} x1="0.5" y1="0.05" x2="0.5" y2="0.95">{stop(0, RIM)}{stop(0.3, WASH, 0.7)}{stop(0.55, WASH, 0)}{stop(0.7, FILL, 0)}{stop(1, FILL, 0.7)}</linearGradient>
      <linearGradient id={`${id}-disc`} x1="0.5" y1="0.05" x2="0.5" y2="0.95">{stop(0, WASH, 0.4)}{stop(0.45, '#101014')}{stop(1, '#070709')}</linearGradient>
      <radialGradient id={`${id}-skirt`}>{stop(0.5, '#050506')}{stop(0.8, '#121216')}{stop(1, '#24242a')}</radialGradient>
      <linearGradient id={`${id}-lamp`} x1="0.5" y1="0" x2="0.5" y2="1">{stop(0, WASH, 0.75)}{stop(0.45, WASH, 0)}{stop(0.6, FILL, 0)}{stop(1, FILL, 0.45)}</linearGradient>
      <radialGradient id={`${id}-dish`} cx="0.5" cy="0.65" r="0.74">{stop(0, WASH, 0.28)}{stop(0.55, '#0c0c0f')}{stop(1, '#000')}</radialGradient>
      <linearGradient id={`${id}-plate`} x1="0.5" y1="0" x2="0.5" y2="1">{stop(0, WASH, 0.4)}{stop(0.14, WASH, 0.16)}{stop(0.42, '#121217')}{stop(0.75, '#09090c')}{stop(0.9, FILL, 0.1)}{stop(1, FILL, 0.3)}</linearGradient>
    </defs>
  </svg>
);

/**
 * Puts a hardware panel under the rig: the light's custom properties, the night paint rules and the gradient
 * paints (their stops read the custom properties, so they live inside the wrapper). `color` is the
 * instrument's colour from the tracker's resolver, or null for the neutral night.
 */
export const HardwareLight: React.FC<{ color: string | null; on?: boolean; spill?: readonly [left: string | null, right: string | null]; className?: string; children: React.ReactNode }> = ({ color, on = true, spill, className = '', children }) => {
  const id = `hwl-${useId().replace(/:/g, '')}`;
  const ref = useRef<HTMLDivElement>(null);
  // Also in daylight (`on` false): the silver day look paints the same room-relative pool.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = (): void => measureRoom(el.closest<HTMLElement>('.hwl-room') ?? el);
    measure();
    const resized = new ResizeObserver(measure);
    resized.observe(el);
    // Child list only: the measurement writes style attributes, which must not call it again.
    const swapped = new MutationObserver(measure);
    swapped.observe(el, { childList: true, subtree: true });
    return () => { resized.disconnect(); swapped.disconnect(); };
  }, [on]);
  if (!on) return <div ref={ref} className={className}>{children}</div>;
  const spilled = (spill ?? []).map((c, i) => (c ? [`--hwl-spill-${i ? 'r' : 'l'}`, `rgb(${lightRig(c)['--hwl-wash-rgb']}/${SPILL_PEAK})`] : null)).filter((e) => e !== null);
  const style = { ...lightRig(color), ...nightPaintVars(id), ...Object.fromEntries(spilled) } as React.CSSProperties;
  return (
    <div ref={ref} className={`hwl${spill ? ' hwl-spill' : ''} ${className}`} style={style}>
      <style>{HARDWARE_LIGHT_CSS}</style>
      <NightPaints id={id} />
      {children}
    </div>
  );
};

/* ---- mock page only: which light is on ---- */

export type MockLight = 'neutral' | ColourCategory;
const MOCK_LIGHTS: readonly MockLight[] = ['neutral', ...COLOUR_CATEGORIES];

/**
 * The mock's light: `&look=night` is the neutral night, `&light=<category>` (bass, pad, kick...) the colour
 * the tracker gives that instrument category in the current theme. Page state only, nothing is stored.
 */
export function useMockLight(fixed?: MockLight): { night: boolean; setNight: (night: boolean) => void; light: MockLight; setLight: (light: MockLight) => void; color: string | null; colors: Record<ColourCategory, readonly string[]> } {
  const [night, setNight] = useState(() => fixed !== undefined || new URLSearchParams(window.location.search).get('look') === 'night');
  const [light, setLight] = useState<MockLight>(() => fixed ?? MOCK_LIGHTS.find((l) => l === new URLSearchParams(window.location.search).get('light')) ?? 'neutral');
  const colors = themeCategoryColors(useThemeStore((s) => s.getCurrentTheme()));
  return { night, setNight, light, setLight, color: light === 'neutral' ? null : colors[light][0], colors };
}

/** One row of lights to pick from: neutral and the twelve instrument categories, each with its lamp colour. */
export const LightPicker: React.FC<{ light: MockLight; colors: Record<ColourCategory, readonly string[]>; onChange: (light: MockLight) => void }> = ({ light, colors, onChange }) => (
  <div role="group" aria-label="Light colour" className="shrink-0 flex gap-1 px-2 py-1 overflow-x-auto [scrollbar-width:none] bg-dark-bgSecondary border-b border-dark-border">
    {MOCK_LIGHTS.map((name) => (
      <TouchButton key={name} latched={light === name} onClick={() => onChange(name)} className="shrink-0 !border-transparent">
        <span className="inline-block w-3 h-3 rounded-full mr-1.5" style={{ background: lightRig(name === 'neutral' ? null : colors[name][0])['--hwl-key'] }} />
        {name[0].toUpperCase() + name.slice(1)}
      </TouchButton>
    ))}
  </div>
);
