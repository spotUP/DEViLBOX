/**
 * ?silver-look: Silver (day), Silver Night and night with instrument colour drawn over the real app,
 * so the owner can judge them in the tracker, mixer, synth editors and DJ view before they join the theme list.
 *
 * One source per thing: the tokens are DB303_SILVER and NIGHT_TOKENS, the lamp is lightRig, the metal is the
 * DB303 flake tile with the room's one pool of light. The window is the room: the pool and the shade are
 * `background-attachment: fixed`, so every surface shows its own part of the same light with no measuring.
 * shortcut: a surface inside a transformed ancestor gets its own pool (fixed falls back to scroll there);
 * measure with roomLight.measureRoom if such a surface shows a second hot spot.
 *
 * The owner's stored theme is not touched: the store's persistence goes to memory for this page load.
 */
import React from 'react';
import { createRoot } from 'react-dom/client';
import { createJSONStorage } from 'zustand/middleware';
import { modernTheme, showExclusiveTheme, useThemeStore, type Theme, type ThemeColors } from '@stores/useThemeStore';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { instrumentColor, washOn } from '@stores/instrumentCategoryColors';
import { contrastRatio } from '@components/ui/controlColor';
import { setKnobFace } from '@components/controls/knobFace';
import { capPaint, DB303_CAP_STOPS, DB303_SILVER, Db303KnobFace, Db303SilverDefs, FLAKE_IMAGE, SILVER_LAMP_OFF, SILVER_LAMP_ON, SILVER_POOL, SILVER_SHADE } from './Db303SilverLook';
import type { CapStops } from './Db303SilverLook';
import { lightRig, nightDrawnCss, NightPaints, nightPaintVars, NIGHT_DISPLAY, NIGHT_FLAKE_VEIL_LAYER, NIGHT_LAMP_OFF, NIGHT_LAMP_ON, NIGHT_POOL, NIGHT_TOKENS, NIGHT_UNLIT, POOL_PEAK, type LightRig } from './hardwareLight';
import { SILVER_THEME_ID, type SilverLight } from './mobileMockFlag';
import { SILVER_DISPLAY } from './SilverComponentMocks';

export { SILVER_THEME_ID };

/**
 * The pattern grid and the scopes are the 303's display window (the select-button window of the reference drawings,
 * SILVER_DISPLAY): opaque window rows, the window's own print, the beat row 9 % darker by day and 7 % lighter by night.
 */
const LCD_DAY = SILVER_DISPLAY.day;
const LCD_NIGHT = SILVER_DISPLAY.night;

const DAY_TRACKER = {
  trackerRowEven: LCD_DAY.window,
  trackerRowOdd: LCD_DAY.window,
  trackerRowHighlight: '#abb2a9',
  trackerRowCurrent: '#9aa298',
  trackerRowCursor: '#c81e16',
  trackerBorder: LCD_DAY.windowShade,
  cellNote: LCD_DAY.print,
  cellInstrument: LCD_DAY.instrument,
  cellVolume: LCD_DAY.volume,
  cellEffect: LCD_DAY.effect,
  cellAccent: LCD_DAY.print,
  cellSlide: '#38383c',
  cellEmpty: '#8b938a',
  playbackCursor: '#c81e16',
  currentRowText: LCD_DAY.print,
  accentGlow: 'rgba(200, 30, 22, 0.25)',
} satisfies Partial<ThemeColors>;

/**
 * Coloured print on the metal by day: the 303's own accent tokens are lamp and cap colours (1.8 to 3.9:1 as text
 * on the paint), so the whole-app look prints them darker. Each reads at 4.5:1 or more on every surface (test).
 */
const DAY_PRINT = {
  accent: '#820f0b',
  accentSecondary: DAY_TRACKER.cellInstrument,
  accentHighlight: DAY_TRACKER.cellEffect,
  warning: '#503a00',
  error: DAY_TRACKER.cellAccent,
  success: DAY_TRACKER.cellVolume,
} satisfies Partial<ThemeColors>;

const nightTracker = (rig: LightRig) => ({
  trackerRowEven: LCD_NIGHT.window,
  trackerRowOdd: LCD_NIGHT.window,
  trackerRowHighlight: '#1b1b1d',
  trackerRowCurrent: '#2a2a2d',
  trackerRowCursor: '#ff5a4a',
  trackerBorder: '#000000',
  cellNote: LCD_NIGHT.display,
  cellInstrument: LCD_NIGHT.instrument,
  cellVolume: LCD_NIGHT.volume,
  cellEffect: LCD_NIGHT.effect,
  cellAccent: '#ff9d5c',
  cellSlide: rig['--hwl-ink-dim'],
  cellEmpty: '#46464b',
  playbackCursor: '#ff5a4a',
  currentRowText: LCD_NIGHT.display,
  accentGlow: 'rgba(255, 90, 74, 0.25)',
}) satisfies Partial<ThemeColors>;

const kebab = (key: string): string => key.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);

/** Token map (`--color-bg-secondary`) to theme keys (`bgSecondary`). Canvas painters need 6-digit hex, so the rig's custom properties are resolved and `#000` is spelled out. */
function tokenColors(tokens: Record<string, string>, rig: LightRig | null): Partial<ThemeColors> {
  const colors: Record<string, string> = {};
  for (const [name, raw] of Object.entries(tokens)) {
    const value = raw.replace(/var\((--hwl-[\w-]+)\)/, (_, property: keyof LightRig) => rig?.[property] ?? '');
    colors[name.slice('--color-'.length).replace(/-(\w)/g, (_, letter: string) => letter.toUpperCase())] = /^#\w{3}$/.test(value) ? `#${[...value.slice(1)].map((digit) => digit + digit).join('')}` : value;
  }
  return colors;
}

/** The theme for one panel light. `color` is the lamp of the instrument-colour night; null is the neutral lamp. */
/**
 * The piano roll as the 303 keyboard beside its display: key column in the 303's key cap and black key colours, the
 * note grid on the display window, bars in the window's print with no drawn edge (edge = fill), playhead in lamp red.
 * shortcut: the canvas takes flat colours, so the caps have no gradient or cast shadow; upgrade when the key column becomes DOM.
 */
function pianoRollVars(night: boolean): Record<string, string> {
  const tracker = night ? null : DAY_TRACKER;
  const window = night ? LCD_NIGHT.window : LCD_DAY.window;
  const print = night ? LCD_NIGHT.display : LCD_DAY.print;
  const vars = {
    screen: window, row: window, 'row-sharp': tracker?.trackerRowHighlight ?? '#1b1b1d',
    grid: night ? '#1b1b1d' : '#abb2a9', 'grid-beat': night ? '#2a2a2d' : LCD_DAY.windowShade, 'grid-bar': night ? '#46464b' : '#8b938a',
    note: print, 'note-print': window, playhead: night ? '#ff5a4a' : '#c81e16',
    key: night ? '#26262c' : '#c9c9cf', 'key-sharp': night ? '#050506' : '#17171a',
    'key-print': night ? NIGHT_DISPLAY : '#232126', 'key-print-dim': night ? '#8d8d95' : '#55555c', 'key-print-sharp': night ? '#8d8d95' : '#c9c9cf',
  };
  return Object.fromEntries(Object.entries(vars).map(([name, value]) => [`--piano-roll-${name}`, value]));
}

export function silverTheme(light: SilverLight, color: string | null = null): Theme {
  const rig = light === 'day' ? null : lightRig(light === 'colour' ? color : null);
  return {
    ...modernTheme,
    id: `${SILVER_THEME_ID}${light}${light === 'colour' && color ? `-${color}` : ''}`,
    name: light === 'day' ? 'Silver' : 'Silver Night',
    colors: { ...modernTheme.colors, ...(rig ? { ...tokenColors(NIGHT_TOKENS, rig), ...nightTracker(rig) } : { ...tokenColors(DB303_SILVER as Record<string, string>, null), ...DAY_PRINT, ...DAY_TRACKER }) },
    // The scopes strip draws on the window with the window's print (its existing one-trace input).
    layers: { cssVars: { '--ft-scope-trace': rig ? LCD_NIGHT.display : LCD_DAY.print, ...pianoRollVars(rig !== null) } },
  };
}

const TEXT_KEYS = ['text', 'textSecondary', 'textMuted', 'accent', 'accentSecondary', 'accentHighlight', 'warning', 'error', 'success', 'cellNote', 'cellInstrument', 'cellVolume', 'cellEffect', 'cellAccent', 'cellSlide'] as const satisfies readonly (keyof ThemeColors)[];
const CELL_KEYS: readonly string[] = ['cellNote', 'cellInstrument', 'cellVolume', 'cellEffect', 'cellAccent', 'cellSlide'];
const METAL_KEYS = ['bg', 'bgSecondary', 'bgTertiary'] as const satisfies readonly (keyof ThemeColors)[];
const WINDOW_KEYS = ['trackerRowEven', 'trackerRowHighlight'] as const satisfies readonly (keyof ThemeColors)[];

/**
 * Contrast of each text token on each surface it prints on: the metal in its plain colour and under the pool's peak
 * (panel print only: pattern cells are never on the metal), and the display window (every token; no pool in the window).
 */
export function silverContrast(theme: Theme, rig: LightRig | null): { text: string; surface: string; ratio: number }[] {
  // The peaks of SILVER_POOL (white at .3) and NIGHT_POOL (the wash at POOL_PEAK).
  const peak = rig ? `rgba(${rig['--hwl-wash-rgb'].split(' ').join(',')},${POOL_PEAK})` : 'rgba(255,255,255,.3)';
  return [
    ...METAL_KEYS.flatMap((surfaceKey) => TEXT_KEYS.filter((textKey) => !CELL_KEYS.includes(textKey)).flatMap((textKey) => [
      { text: textKey, surface: surfaceKey, ratio: contrastRatio(theme.colors[textKey], theme.colors[surfaceKey]) },
      { text: textKey, surface: `${surfaceKey} under the pool`, ratio: contrastRatio(theme.colors[textKey], washOn(peak, theme.colors[surfaceKey])) },
    ])),
    ...WINDOW_KEYS.flatMap((surfaceKey) => TEXT_KEYS.map((textKey) => ({ text: textKey, surface: surfaceKey, ratio: contrastRatio(theme.colors[textKey], theme.colors[surfaceKey]) }))),
  ];
}

const ROOT = 'html[data-silver-look]';
const SURFACES = ['body', '.bg-dark-bg', '.bg-dark-bgSecondary', '.bg-dark-bgTertiary'].map((surface) => `${ROOT} ${surface}`).join(',');
// Every other opaque surface that paints a background token: the hover and active fills, the FT2 classes (Settings),
// the index.css panel classes. Controls keep their drawn key. Translucent fills (`bg-dark-bg/50`) stay out: a veil
// over a lit surface must not add the light a second time.
const MORE_SURFACES = `${ROOT} :is(.bg-dark-bgHover,.bg-dark-bgActive,.bg-ft2-bg,.bg-ft2-panel,.bg-ft2-header,.bg-ft2-bgSecondary,.panel,.card,.ft2-toolbar,.tb303-knob-panel,.tb303-preset-menu,.tb303-save-dialog,.tb303-section-compact,.synth-editor-tabs,.synth-editor-viz-header):not(button,input,textarea,[data-ui])`;
// An inline `background: var(--color-bg…)` resets background-image, so the light is set !important there.
const INLINE_SURFACES = `${ROOT} :is([style*="background: var(--color-bg"],[style*="background-color: var(--color-bg"]):not(button,input,textarea,[data-ui])`;

/** Not keys: rows, menu entries, tabs, switches, text-like buttons and colour swatches (their inline colour is the content). */
const NOT_KEY = '.bg-transparent,.w-full,.text-left,[role=tab],[role=option],[role=menuitem],[role=switch],.toggle-switch,[data-ui=select],[style*=background]';
const BUTTON = `${ROOT} [data-ui=button]:not(.btn-ghost,${NOT_KEY})`;
/** Toolbar icon buttons, channel-header buttons and plain <button>s: the small key. */
const SMALL = `${ROOT} button:is(.btn-ghost,:not([data-ui])):not(${NOT_KEY})`;
const ON = ':is([aria-pressed=true],[aria-checked=true],.btn-on,.btn-selected)';
const TAB = `${ROOT} [role=tab]`;
// The drawn 303 face (Db303KnobFace) is its own picture: the cap-and-skirt paint is for the Knob's own svg only.
const KNOB = `${ROOT} .knob-body svg:not(.db303-face)`;
// The real DB303 instrument editor (JC303StyledKnobPanel).
const EDITOR = `${ROOT} .db303-editor`;
const NIGHT_PAINT_ID = 'silver-hwl';
/** The night knob cap: the lamp's rim and wash at the upper left, the fill lamp at the lower right. */
const NIGHT_CAP_STOPS: CapStops = [[0, 'var(--hwl-rim)'], [0.08, 'rgb(var(--hwl-wash-rgb)/.85)'], [0.24, '#1b1b20'], [0.6, '#0c0c0f'], [0.9, '#08080a'], [1, 'rgb(var(--hwl-fill-rgb)/.6)']];
/** The night key top: the day key's mild sheen in dark grey. The cap's rim and wash squeezed into a key's top 4px read as a curved, inflated edge. */
const NIGHT_KEY_STOPS: CapStops = [[0, '#2b2b31'], [0.5, '#202025']];
const DB303_SILVER_BASE = '#c6c6d2';
const FIELD = `${ROOT} :is(input:not([type]),input[type=text],input[type=number],input[type=search],textarea,.ft2-numeric-value)`;
/** A select is a flat 303 key, never a display window (the window is for the pattern grid and the visualizers). */
const SELECT = `${ROOT} [data-ui=select]`;
/** Pads and keys that paint themselves inline: dub move buttons, deck pads, drum pads, the DJ Sets panel keys. */
const PAD = `${ROOT} :is(.dub-move-button,[data-pad-grid]>button,button[data-pad-id],[data-dj-set-panel] button)`;
/** Every chip: the shared Badge, the instrument-list chips and the hand-written ones that carry `data-ui="badge"`. */
const CHIP = `${ROOT} :is([data-ui=badge],span.instrument-badge)`;
const PANEL = `${ROOT} :is(.bg-dark-bgSecondary,.bg-dark-bgTertiary):is(.border,.border-b,.border-t,.border-l,.border-r):not(button,input,textarea,[data-ui])`;

/**
 * The 303 hardware on the shared controls, one layer for the whole app: Button is a key, Toggle a key in a slot
 * with its lamp, Knob a cap on a skirt with a pointer, CustomSelect and text fields a display window, and a
 * bordered panel or toolbar a moulded step. Paint only: no filter, no transition, nothing on the knob's hot path.
 */
/**
 * No drawn edge on an active, selected or focused control, in any colour: no accent border, no ring, no outline. The
 * state shows the way the hardware shows it (key down, lamp lit, inverted print); keyboard focus is the key held down,
 * and on a control that is not a key a brighter face.
 */
function noDrawnEdgeCss(keyDown: string, smallDown: string): string {
  const accent = ['primary', 'secondary', 'highlight'].flatMap((name) => [`[class~="border-accent-${name}"]`, `[class*=" border-accent-${name}/"]`, `[class^="border-accent-${name}/"]`]).join(',');
  return `${ROOT} :is(${accent}),${ROOT} [class*="focus:border-accent"]:focus,${ROOT} [class*="focus-visible:border-accent"]:focus-visible{border-color:var(--color-border)!important}
${ROOT} [class*="ring-"]{--tw-ring-color:transparent!important;--tw-ring-offset-width:0px!important}
${ROOT} :is(:focus,:focus-visible){outline:none!important}
${ROOT} :focus-visible:not(button,input,textarea){filter:brightness(1.12)}
${BUTTON}:focus-visible{${keyDown}}
${SMALL}:focus-visible{${smallDown}}`;
}

function controlCss(night: boolean, worn: boolean): string {
  const wash = (alpha: number): string => `rgb(var(--hwl-wash-rgb)/${alpha})`;
  const ink = night ? 'var(--hwl-ink)' : '#232126';
  // The 303 prints no red: a lit key keeps its print, the lamp and the key travel show the state.
  const lit = ink;
  // One key for every button, select and switch, with the knob cap's sheen as its top: a flat rubber cap with a thin edge, a small radius and one soft cast
  // shadow. No bevel, no highlight ring, no hard dark side.
  const cast = night ? '1px 2px 3px rgba(0,0,0,.6)' : '1px 2px 3px rgba(20,18,26,.35)';
  const cleanKey = night
    ? `border:0;border-radius:2px;background-color:#202025;background-image:${capPaint(NIGHT_KEY_STOPS)};box-shadow:inset 0 1px 0 ${wash(0.12)},0 0 0 1px #000,${cast}`
    : `border:0;border-radius:2px;background-color:#e2e2e5;background-image:${capPaint(DB303_CAP_STOPS)};box-shadow:inset 0 1px 0 #fff,0 0 0 1px #77787a,${cast}`;
  const cleanDown = night
    ? `background-image:linear-gradient(180deg,rgba(0,0,0,.4),rgba(0,0,0,0));box-shadow:inset 0 1px 2px rgba(0,0,0,.8),0 0 0 1px #000,${cast}`
    : `background-image:linear-gradient(180deg,#cdcdd1,#dcdce0);box-shadow:inset 0 1px 2px rgba(20,18,26,.35),0 0 0 1px #77787a,${cast}`;
  // Worn finish: each key's edges and corners are rubbed, with dirt in the seam and a rubbed halo on the panel right around it.
  const keyWear = (css: string): string => worn
    ? css.replace('background-image:', 'background-image:var(--silver-key-wear),').replace(cast, `${cast},0 0 0 2px ${night ? 'rgba(0,0,0,.7)' : 'rgba(48,38,26,.38)'},0 0 4px 2px ${night ? 'rgba(0,0,0,.5)' : 'rgba(66,60,58,.3)'}`)
    : css;
  const softKey = keyWear(cleanKey);
  const softDown = keyWear(cleanDown);
  const important = (css: string): string => css.split(';').map((part) => `${part}!important`).join(';');
  const image = (css: string): string => /background-image:([^;]+)/.exec(css)?.[1] ?? 'none';
  // The 303's lamp (LAMP_ON / LAMP_OFF) as a paint layer in the key's upper right corner: no element, no layout, no filter.
  const lampAt = 'circle at calc(100% - 4px) 4px';
  const lampOn = night
    ? `radial-gradient(${lampAt},#fff 0,#fff3ec .8px,#ff7a66 1.7px,#e0281c 2.3px,#5a0e0a 2.7px,rgba(255,60,40,.6) 2.9px,rgba(255,60,40,0) 8px)`
    : `radial-gradient(${lampAt},#fff 0,#ffd2c8 .7px,#f4554f 1.6px,#c2271f 2.3px,#7a1a16 2.7px,rgba(244,85,79,.5) 2.9px,rgba(244,85,79,0) 6px)`;
  const lampOff = night
    ? `radial-gradient(${lampAt},#5a2030 0,#2c0812 1.3px,#120306 2.3px,#000 2.7px,rgba(0,0,0,0) 2.9px)`
    : `radial-gradient(${lampAt},#b06a80 0,#6b1a3b 1.1px,#3a0a1c 2.3px,#2a1820 2.7px,rgba(42,24,32,0) 2.9px)`;
  // The thumb is a small key: the same face, with the edge only (a full key's cast shadow would leave the slot).
  const face = important(cleanKey.split(';').filter((part) => !part.startsWith('box-shadow')).join(';'));
  const thumbEdge = `box-shadow:inset 1px 1px 0 ${night ? wash(0.2) : '#fff'},inset 0 -1px 0 ${night ? '#000' : '#b2b2b6'},0 0 0 1px ${night ? '#000' : '#0e0e10'}!important`;
  const slot = night ? `background-color:#000!important;border-color:#000!important;box-shadow:inset 1px 2px 3px rgba(0,0,0,.9),0 1px 0 ${wash(0.2)}` : 'background-color:#38383b!important;border-color:#121214!important;box-shadow:inset 1px 2px 3px rgba(0,0,0,.6),0 1px 0 #f7f5fa';
  const window_ = night
    ? `color:${NIGHT_DISPLAY};background-color:${LCD_NIGHT.window};background-image:linear-gradient(180deg,${LCD_NIGHT.glassTop} 0,${LCD_NIGHT.window} 7px);border:1px solid #000;box-shadow:inset 2px 3px 4px rgba(0,0,0,.7),1px 1px 2px ${wash(0.32)};transform:none`
    : 'color:#121214;background-color:#bcc4ba;background-image:linear-gradient(180deg,#a3aba2 0,#bcc4ba 7px);border:1px solid #1c1c20;box-shadow:inset 2px 3px 4px rgba(0,0,0,.45),0 1px 0 #f7f5fa,0 -1px 0 #8f8c93;transform:none';
  const step = night
    ? `border-color:#000;box-shadow:inset 0 1px 0 ${wash(0.3)},inset 1px 0 0 ${wash(0.16)},inset 0 -1px 0 #000`
    : 'border-color:#85787d;box-shadow:inset 0 1px 0 #fff,inset 1px 0 0 rgba(240,239,244,.8),inset 0 -1px 0 rgba(52,44,88,.25),inset -1px 0 0 rgba(52,44,88,.16)';
  const chip = night
    ? 'color:var(--hwl-ink);background:#0c0c0f;border-color:#000;border-radius:1px;box-shadow:none'
    : 'color:#f4f4f6;background:#38383b;border-color:#38383b;border-radius:1px;box-shadow:none';
  const skirt = night
    ? `radial-gradient(circle closest-side,#0a0a0d 55%,#17171c 80%,${wash(0.3)} 92%,transparent 94%)`
    : 'radial-gradient(circle closest-side,#34343a 55%,#55555b 72%,#85858b 88%,#96969c 92%,transparent 94%)';
  return `${BUTTON}{${softKey};color:${ink};transition:none}
${BUTTON}:is([aria-pressed=true],[aria-selected=true],[aria-checked=true],.btn-primary,.bg-accent-primary){--color-text:${lit};color:${lit};${softDown}}
${SMALL}{${softKey};transition:none}
${SMALL}${ON}{--color-text:${lit};color:${lit};${softDown}}
:is(${BUTTON},${SMALL})${ON}{background-image:${lampOn},${image(softDown)}}
:is(${BUTTON},${SMALL})[aria-pressed=false]:not(.btn-primary){background-image:${lampOff},${image(softKey)}}
${ROOT} button:not(${NOT_KEY}):disabled{opacity:.55}
${noDrawnEdgeCss(softDown, softDown)}
/* A tab is the same key as every button: the knob cap top, pressed with its lamp lit when chosen. */
${TAB}{${softKey};color:${ink};transition:none}
${TAB}[aria-selected=true]{--color-text:${lit};color:${lit};${softDown};background-image:${lampOn},${image(softDown)}}
${ROOT} :is([class*="text-accent-primary"],[class*="text-accent-error"],[style*="color: var(--color-accent)"]){color:${ink}!important}
${ROOT} .knob-label{color:${ink}}
/* A chip is a printed block, the 303's reversed legend: flat, no hue, no wash. Its colours are inline or accent classes. */
${CHIP}{${important(chip)}}
${CHIP} *{color:inherit!important}
/* A drawn key has a frame and a cast shadow outside its box: footer keys need room for them. */
${ROOT} [data-pattern-footer] button:not(${NOT_KEY}){margin-inline:2px}
${FIELD}{${window_}}
${SELECT}{${softKey};color:${ink};transition:none}
${SELECT}:is(:focus-visible,[aria-expanded=true]){${softDown}}
/* Dub move buttons and deck pads carry inline calm-palette colours: the key replaces them, the lamp shows a live one. */
${PAD}{${important(softKey)};color:${ink}!important;transition:none}
${PAD}:is(.is-active,[aria-pressed=true]){${important(softDown)};background-image:${lampOn},${image(softDown)}!important}
/* Drum pad legends carry an inline pad colour; the DJ Sets panel is a 303 panel step with the shared cast. */
${ROOT} button[data-pad-id] span{color:${ink}!important}
${ROOT} [data-dj-set-panel]{border-radius:2px!important;${important(`${step},${cast}`)}}
${ROOT} .toggle-switch{${slot}}
${ROOT} .toggle-thumb{${face};${thumbEdge}}
${ROOT} .toggle-on{background-color:${night ? '#e0281c' : '#c2271f'}!important;box-shadow:inset 1px 2px 3px rgba(0,0,0,.5),0 0 6px 1px rgba(244,85,79,.55)}
${KNOB}{border-radius:50%;background:${skirt};box-shadow:${night ? '3px 4px 5px rgba(0,0,0,.8)' : '2px 3px 4px rgba(10,8,16,.45)'}}
${KNOB} path:first-of-type{stroke:${night ? wash(0.22) : 'rgba(18,18,20,.5)'}}
${KNOB} circle{fill:${night ? 'url(#silver-night-cap)' : 'url(#db303-cap)'};stroke:${night ? wash(0.6) : '#77787a'}}
${KNOB} line{stroke:${night ? 'var(--hwl-ink)' : '#121214'}}
${PANEL}{${step}}
/* Every shared Knob carries the drawn 303 face (Knob.tsx takes the registered face): its own drawing steps back. */
${ROOT} .knob-body:has(>.db303-face)>svg:not(.db303-face){opacity:0}
${night ? nightDrawnCss(`${ROOT} .db303-face`) : ''}
${ROOT} .knob-value{color:${ink}!important}
/* The shared Fader: a slot with a key cap at the value end of its fill (the fill colour is inline). */
${ROOT} [data-ui=fader-track]{${slot}}
${ROOT} [data-ui=fader-track]>div{background-color:transparent!important}
${ROOT} [data-ui=fader-track]>div::after{content:"";position:absolute;border-radius:1px;${face};${thumbEdge}}
${ROOT} [data-ui=fader-track]>div.right-0::after{left:-3px;right:-3px;top:-5px;height:10px}
${ROOT} [data-ui=fader-track]>div.top-0::after{top:-3px;bottom:-3px;right:-5px;width:10px}
/* The shared synth and effect panel (DOMSynthPanel and its siblings set a brand gradient inline): its sections are moulded steps. */
${ROOT} .synth-editor-container .backdrop-blur-sm{background-color:transparent!important;${step.replace(/;/g, '!important;')}!important}
${editorCss(night, softKey, softDown)}${worn ? `\n${wearCss(night)}` : ''}`;
}

/**
 * The DB303 instrument editor as the 303 drawing (db303-silver-v7): flake case with moulded bands, the knobs drawn
 * by Db303KnobFace over the real Knob, switches as a tall key under its lamp, tabs as a printed block beside a lamp
 * and key, the scope as a dark window. Paint only: every control underneath is the real one.
 */
function editorCss(night: boolean, key: string, keyDown: string): string {
  const wash = (alpha: number): string => `rgb(var(--hwl-wash-rgb)/${alpha})`;
  // Toggle and the panel set their paint inline, so every declaration here has to win over a style attribute.
  const must = (css: string): string => css.split(';').filter(Boolean).map((part) => `${part}!important`).join(';');
  const ink = night ? 'var(--hwl-ink)' : '#121214';
  const block = night ? '#0c0c0f' : '#38383b';
  const frame = night ? '#000' : '#121214';
  const lampOn = must(night ? NIGHT_LAMP_ON : SILVER_LAMP_ON);
  const lampOff = must(night ? NIGHT_LAMP_OFF : SILVER_LAMP_OFF);
  const selected = night ? NIGHT_DISPLAY : '#ff9a4d';
  const tabBlock = `linear-gradient(${block},${block}) left/calc(100% - 46px) 100% no-repeat`;
  return `${EDITOR}{border:0!important;border-radius:5px!important;box-shadow:${night ? `inset 1px 1px 0 ${wash(0.35)},0 2px 0 #000,5px 8px 14px rgba(0,0,0,.8)` : 'inset 1px 1px 0 #fff,inset -1px -1px 0 #938b94,0 2px 0 #85787d,5px 8px 14px rgba(10,8,16,.4)'}!important}
${EDITOR} :is(.knob-label,.knob-value,label,[style*="uppercase"]){color:${ink}!important;font-weight:500!important}
${EDITOR} .text-xl{color:${ink};font-weight:300;font-style:normal;letter-spacing:0;padding-bottom:1px;border-bottom:4px double ${ink}}
${EDITOR} .h-\\[2px\\]{opacity:1;background:${night ? '#000' : '#938b94'};box-shadow:${night ? `0 1px 0 ${wash(0.3)}` : '0 -1px 0 rgba(255,255,255,.6),0 2px 0 #a39fac,0 4px 0 #a9a3ae,0 5.5px 0 #d9d8e0'}}
${EDITOR} .viz-frame{border:1px solid #0c0c0e;border-radius:2px;background-color:#1b1a1f;box-shadow:${night ? `inset 2px 3px 5px #000,1px 1px 1.5px ${wash(0.3)}` : 'inset 2px 3px 5px rgba(0,0,0,.8),0 1px 0 #f7f5fa,0 -1px 0 #8f8c93,-1px 0 0 #a09da4,1px 0 0 #ebe9ee'}}
${EDITOR} [role=tab]{position:relative;padding:3px 54px 3px 8px;border:0!important;border-radius:1px;color:#f4f4f6!important;background:${tabBlock}!important;box-shadow:inset 0 0 0 1.5px ${frame}!important;transform:none;transition:none}
${EDITOR} [role=tab]::before{content:"";position:absolute;right:31px;top:50%;width:8px;height:8px;margin-top:-4px;border-radius:50%;${lampOff}}
${EDITOR} [role=tab]::after{content:"";position:absolute;right:5px;top:50%;width:22px;height:12px;margin-top:-6px;${key}}
${EDITOR} [role=tab][aria-selected=true]{color:${selected}!important}
${EDITOR} [role=tab][aria-selected=true]::before{${lampOn}}
${EDITOR} [role=tab][aria-selected=true]::after{${keyDown}}
${EDITOR} [role=tab]>span.rounded-full{${lampOn}}
${EDITOR} [role=tab]>span.bg-dark-bgActive{${lampOff}}
${EDITOR} .toggle-switch{position:relative;overflow:visible;width:22px!important;height:24px!important;margin-top:6px;padding:0!important;border:0!important;border-radius:1px!important;transition:none!important;${must(key)}}
${EDITOR} .toggle-switch.toggle-on{${must(keyDown)}}
${EDITOR} .toggle-thumb{display:none}
${EDITOR} .toggle-switch::before{content:"";position:absolute;left:50%;top:-10px;width:8px;height:8px;margin-left:-4px;border-radius:50%;${lampOff}}
${EDITOR} .toggle-on::before{${lampOn}}`;
}

/**
 * Worn finish (Settings > Theme, `silverWornFinish`): wear drawn by SVG noise only, no picture files. Every tile has
 * a fixed seed and is rastered once by the browser as a background or mask image: the same marks on every render,
 * no animation, nothing on the knob's hot path. Wear follows the controls, where fingers rub (owner 2026-12-21): key
 * edges and the panel right around them, a ring at each knob skirt, the knob print on the side facing its knob.
 * Open panel, display windows, values, fields and key legends are not touched.
 */
const svgUrl = (body: string, size = ''): string =>
  `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' ${size}>${body}</svg>`)}")`;
/** Noise cut to patches: alpha = gain * noise + offset. `inside` keeps only the patches that fall on the drawn shape. */
const patches = (id: string, frequency: string, seed: number, gain: number, offset: number, inside = false): string =>
  `<filter id='${id}' x='0' y='0' width='100%' height='100%' color-interpolation-filters='sRGB'><feTurbulence type='fractalNoise' baseFrequency='${frequency}' numOctaves='2' seed='${seed}' stitchTiles='stitch'/><feColorMatrix values='0 0 0 0 1 0 0 0 0 1 0 0 0 0 1 ${gain} 0 0 0 ${offset}'${inside ? " result='n'/><feComposite in='SourceGraphic' in2='n' operator='in'" : ''}/></filter>`;
/** Patches of a ring: where the silver paint is rubbed off around a knob skirt. */
const RUB_MASK = svgUrl(`${patches('r', '0.045', 606, 8, -3.3)}<rect width='100%' height='100%' filter='url(#r)'/>`, "width='96' height='96'");
/** A key's rubbed edges and corners. No size of its own: it is drawn at the size of the key it paints. */
const keyWear = (night: boolean, seed: number): string => svgUrl(
  `${patches('k', '0.09 0.12', seed, 8, -3.7, true)}<g filter='url(#k)' fill='${night ? '#8a8a90' : '#3a2f24'}' opacity='${night ? 0.4 : 0.5}'><rect width='100%' height='100%' fill='none' stroke='${night ? '#8a8a90' : '#3a2f24'}' stroke-width='5'/><circle r='5'/><circle cx='100%' r='5'/><circle cy='100%' r='5'/><circle cx='100%' cy='100%' r='5'/></g>`);
const KEY_WEAR_SEEDS = [303, 808, 909] as const;
/** Print rubbed on the side that faces the knob below it. The chips keep 70 % of the ink (4.5:1 on the panel), so a worn legend still reads. */
const PRINT_MASK = svgUrl(`${patches('p', '0.13 0.19', 404, -9, 5)}<rect width='100%' height='56%' fill='#fff'/><rect y='55%' width='100%' height='45%' fill='#fff' opacity='.7'/><rect y='55%' width='100%' height='45%' filter='url(#p)'/>`);
/** Wear sits on and around the controls only; the open panel stays clean. */
function wearCss(night: boolean): string {
  const key = `${ROOT} :is(button,select,[role=tab],[role=button],.toggle-switch)`;
  const rubbed = night ? 'rgba(138,138,146,.5)' : 'rgba(66,60,58,.85)';
  // Text-only print over a knob: a label that wraps a control is not masked.
  const print = `${ROOT} .knob-label,${EDITOR} label:not(:has(*))`;
  return `${ROOT}{--silver-key-wear:${keyWear(night, KEY_WEAR_SEEDS[0])}}
${key}:nth-child(3n+2){--silver-key-wear:${keyWear(night, KEY_WEAR_SEEDS[1])}}
${key}:nth-child(3n){--silver-key-wear:${keyWear(night, KEY_WEAR_SEEDS[2])}}
/* Under the drawn knob face (a later positioned sibling): strongest at the skirt, fading outwards. */
${ROOT} .knob-body:has(>.db303-face)::before{content:"";position:absolute;inset:-8px;border-radius:50%;pointer-events:none;background:radial-gradient(circle closest-side,transparent 68%,${rubbed} 75%,transparent 100%);mask-image:${RUB_MASK};mask-size:100% 100%}
${ROOT} .knob-container:nth-child(3n+2) .knob-body::before{transform:rotate(128deg);mask-size:83% 121%}
${ROOT} .knob-container:nth-child(3n) .knob-body::before{transform:rotate(247deg);mask-size:131% 90%}
${print}{mask-image:${PRINT_MASK};mask-size:67px 100%}
${ROOT} .knob-container:nth-child(2n) .knob-label{mask-position:23px 0}`;
}

/** The display window frame (`.scm-lcd` of the reference drawings) on the pattern editor, the scopes strip and every visualizer frame. */
const LCD = `${ROOT} :is([data-pattern-editor],[data-track-scopes],[data-piano-roll],.viz-frame)`;
const LCD_GLASS = `${ROOT} :is([data-pattern-editor],[data-track-scopes])`;
function lcdCss(night: boolean): string {
  const window = night ? `${LCD_NIGHT.window} linear-gradient(180deg,${LCD_NIGHT.glassTop} 0,${LCD_NIGHT.window} 7px)` : `${LCD_DAY.window} linear-gradient(180deg,${LCD_DAY.windowShade} 0,${LCD_DAY.window} 7px)`;
  const edge = night ? '#000' : '#1c1c20';
  const sunk = night ? 'inset 2px 3px 5px #000' : 'inset 2px 3px 4px rgba(0,0,0,.45)';
  const lip = night ? '0 1px 0 rgb(var(--hwl-wash-rgb)/.3)' : '0 1px 0 #f7f5fa,0 -1px 0 #8f8c93';
  // The canvases are opaque: the sunk edge is drawn over them, not under.
  return `${LCD}{background:${window};border-radius:2px;box-shadow:inset 0 0 0 1px ${edge},${sunk},${lip}}
${LCD_GLASS}{position:relative}
${LCD_GLASS}::after{content:"";position:absolute;inset:0;z-index:30;pointer-events:none;border-radius:2px;box-shadow:inset 0 0 0 1px ${edge},${sunk}}`;
}

function lookCss(theme: Theme, rig: LightRig | null, worn: boolean): string {
  const vars = Object.entries(theme.colors)
    .filter((entry): entry is [string, string] => typeof entry[1] === 'string')
    .map(([key, value]) => `--color-${kebab(key)}:${value}!important`);
  // background-image only: each surface keeps its own background-color, so hover and active fills still work.
  const metal = rig
    ? `background-image:${NIGHT_POOL},${NIGHT_UNLIT},${NIGHT_FLAKE_VEIL_LAYER},${FLAKE_IMAGE};background-size:auto,auto,auto,160px 160px;background-attachment:fixed,fixed,scroll,scroll`
    : `background-image:${FLAKE_IMAGE},${SILVER_POOL},${SILVER_SHADE};background-size:160px 160px,auto,auto;background-attachment:scroll,fixed,fixed`;
  return `${ROOT}{${vars.join(';')};--color-tracker-cursor:${theme.colors.playbackCursor}!important;color-scheme:${rig ? 'dark' : 'light'}!important;${rig ? Object.entries({ ...rig, ...nightPaintVars(NIGHT_PAINT_ID) }).map(([name, value]) => `${name}:${value}`).join(';') : ''}}
${SURFACES},${MORE_SURFACES}{${metal}}
${INLINE_SURFACES}{${metal.replace(/;/g, '!important;')}!important}
${lcdCss(rig !== null)}
${EDITOR},${ROOT} .synth-editor-container{${metal.replace(/;/g, '!important;')}!important;background-color:${rig ? '#0c0c0f' : DB303_SILVER_BASE}!important}
${ROOT} .synth-editor-container{border-color:${rig ? '#000' : '#85787d'}!important}
${controlCss(rig !== null, worn)}`;
}

let current: Theme = silverTheme('day');
let currentLight: SilverLight = 'day';
let style: HTMLStyleElement | null = null;

/** The lamp colour of the instrument-colour night: the selected instrument's colour, null (neutral) without one. */
function instrumentLamp(): string | null {
  const { instruments, currentInstrumentId } = useInstrumentStore.getState();
  const inst = instruments.find((candidate) => candidate.id === currentInstrumentId);
  return inst ? instrumentColor(inst, silverTheme('night'))[0] : null;
}

export function applySilverLook(light: SilverLight): void {
  if (!style) return;
  currentLight = light;
  const color = light === 'colour' ? instrumentLamp() : null;
  current = silverTheme(light, color);
  style.textContent = lookCss(current, light === 'day' ? null : lightRig(color), useThemeStore.getState().silverWornFinish);
  style.disabled = false;
  document.documentElement.setAttribute('data-silver-look', light);
  // The store shows it alone: the format theme, device look, skin stylesheet and theme mode are off while it is current.
  // A new id per light and lamp: the pattern grid and the other canvas painters repaint on a theme id change.
  showExclusiveTheme(current);
}

/** The svg paints the look's stylesheet points at. The panel light itself is picked in Settings > Theme. */
const SilverDefs: React.FC = () => (
  <>
    {/* The knob cap gradient (url(#db303-cap)) lives in the 303 drawing's own defs. */}
    <Db303SilverDefs />
    {/* The night paints of the drawn knob face (nightDrawnCss reads them through --hwl-paint-*). */}
    <NightPaints id={NIGHT_PAINT_ID} />
    {/* The night cap: the lamp's rim and wash at the upper left, the fill lamp at the lower right (the mockup's cap paint). */}
    <svg width={0} height={0} aria-hidden className="absolute">
      <defs>
        <linearGradient id="silver-night-cap" x1="0.15" y1="0.1" x2="0.85" y2="0.95">
          {NIGHT_CAP_STOPS.map(([offset, color]) => <stop key={offset} offset={offset} style={{ stopColor: color }} />)}
        </linearGradient>
      </defs>
    </svg>
  </>
);

/** Show the look in `light` as the app theme (Settings > Theme). Mounts the stylesheet and paints once. */
export function showSilverLook(light: SilverLight): void {
  if (!style) {
    style = document.head.appendChild(document.createElement('style'));
    setKnobFace(Db303KnobFace);
    // Another theme picked in Settings shows as itself: the look goes off until it is picked again.
    useThemeStore.subscribe((state, previous) => {
      const on = state.currentThemeId.startsWith(SILVER_THEME_ID);
      if (on && state.silverWornFinish !== previous.silverWornFinish) applySilverLook(currentLight);
      if (style) style.disabled = !on;
      setKnobFace(on ? Db303KnobFace : null);
      document.documentElement.toggleAttribute('data-silver-look', on);
    });
    useInstrumentStore.subscribe((state, previous) => {
      if (currentLight === 'colour' && useThemeStore.getState().currentThemeId.startsWith(SILVER_THEME_ID) && state.currentInstrumentId !== previous.currentInstrumentId && instrumentLamp() !== null) applySilverLook('colour');
    });
    createRoot(document.body.appendChild(document.createElement('div'))).render(<SilverDefs />);
  }
  applySilverLook(light);
}

/** The ?silver-look dev flag: the look for this page load only, the stored theme stays as it was. */
export function startSilverLook(initial: SilverLight): void {
  if (style) return;
  const memory = new Map<string, string>();
  useThemeStore.persist.setOptions({ storage: createJSONStorage(() => ({ getItem: (name) => memory.get(name) ?? null, setItem: (name, value) => void memory.set(name, value), removeItem: (name) => void memory.delete(name) })) });
  showSilverLook(initial);
}
