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
import { useSettingsStore } from '@stores/useSettingsStore';
import { COLOUR_CATEGORIES, panelCategoryColors, washOn } from '@stores/instrumentCategoryColors';
import { instrumentColorTable, synthCardStyle } from '@hooks/useInstrumentCategoryColor';
import { contrastRatio } from '@components/ui/controlColor';
import { setKnobFace } from '@components/controls/knobFace';
import { TOUCH_TOGGLE } from '@components/controls/Toggle';
import { capPaint, DB303_CAP_STOPS, DB303_SILVER, Db303KnobFace, Db303SilverDefs, FLAKE_IMAGE, SILVER_LAMP_OFF, SILVER_LAMP_ON, SILVER_POOL, SILVER_SHADE } from './Db303SilverLook';
import type { CapStops } from './Db303SilverLook';
import { LAMP_X, lightRig, nightDrawnCss, NightPaints, nightPaintVars, NIGHT_DISPLAY, NIGHT_FLAKE_VEIL_LAYER, NIGHT_LAMP_OFF, NIGHT_LAMP_ON, NIGHT_PLATE_POOL, NIGHT_POOL, NIGHT_TOKENS, NIGHT_UNLIT, POOL_PEAK, type LightRig } from './hardwareLight';
import { SILVER_THEME_ID, type SilverLight } from './mobileMockFlag';
import { SILVER_DISPLAY } from './SilverComponentMocks';
import { EDITORS, nightEdge, silverPanelCss, silverPopupCss } from './silverPanelLook';
import { silverVisualizerCss } from './silverVisualizerLook';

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

/** The peak of the light pool as a wash: SILVER_POOL (white at .3) by day, NIGHT_POOL (the lamp's wash at POOL_PEAK) at night. */
const poolPeak = (rig: LightRig | null): string => (rig ? `rgba(${rig['--hwl-wash-rgb'].split(' ').join(',')},${POOL_PEAK})` : 'rgba(255,255,255,.3)');

const NIGHT_PRINT_KEYS = ['textMuted', 'accent', 'accentSecondary', 'accentHighlight', 'warning', 'error', 'success'] as const satisfies readonly (keyof ThemeColors)[];
/**
 * Coloured print on the metal at night: the lamp colours fall to 2.3:1 as text where the pool lights the metal, so
 * each is lifted toward white in 5 % steps until it reads at 4.5:1 on every metal surface, the pool's peak included.
 * Computed for the rig in use, so a coloured lamp gets print that reads under its own light.
 */
function nightPrint(colors: ThemeColors, rig: LightRig): ThemeColors {
  const peak = poolPeak(rig);
  const surfaces = [colors.bg, colors.bgSecondary, colors.bgTertiary].flatMap((surface) => [surface, washOn(peak, surface)]);
  const lifted = { ...colors };
  for (const key of NIGHT_PRINT_KEYS) {
    for (let step = 0; step <= 20; step++) {
      const print = step === 0 ? colors[key] : washOn(`rgba(255,255,255,${step / 20})`, colors[key]);
      lifted[key] = print;
      if (surfaces.every((surface) => contrastRatio(print, surface) >= 4.5)) break;
    }
  }
  return lifted;
}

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

/** The lamp's wash at the pool's peak on `surface`, mixed the way the browser does it (sRGB values). */
const litAtPeak = (surface: string, rig: LightRig): string =>
  `#${rig['--hwl-wash-rgb'].split(' ').map((v, i) => Math.round(Number(v) * POOL_PEAK + parseInt(surface.slice(1 + i * 2, 3 + i * 2), 16) * (1 - POOL_PEAK)).toString(16).padStart(2, '0')).join('')}`;
let brightestPlate: string | undefined;
/** The brightest plate any category's lamp makes: a synth's name can stand on every one of them (its card, an editor in another colour). */
function litPlatePeak(): string {
  if (!brightestPlate) {
    const night = silverTheme('night');
    const plates = Object.values(panelCategoryColors(night)).map(([color]) => litAtPeak(night.colors.bgTertiary, lightRig(color)));
    brightestPlate = plates.reduce((a, b) => (contrastRatio(a, '#000000') >= contrastRatio(b, '#000000') ? a : b));
  }
  return brightestPlate;
}

export function silverTheme(light: SilverLight, color: string | null = null): Theme {
  const rig = light === 'day' ? null : lightRig(light === 'colour' ? color : null);
  return {
    ...modernTheme,
    id: `${SILVER_THEME_ID}${light}${light === 'colour' && color ? `-${color}` : ''}`,
    name: light === 'day' ? 'Silver' : 'Silver Night',
    colors: { ...modernTheme.colors, ...(rig ? nightPrint({ ...modernTheme.colors, ...tokenColors(NIGHT_TOKENS, rig), ...nightTracker(rig) }, rig) : { ...tokenColors(DB303_SILVER as Record<string, string>, null), ...DAY_PRINT, ...DAY_TRACKER }) },
    ...(light === 'colour' ? { litPanel: litPlatePeak() } : {}),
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
  const peak = poolPeak(rig);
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

/** Not keys: rows, menu entries, tabs, switches, text-like buttons (see-through with no drawn edge; an outlined one is a key) and colour swatches (their inline colour is the content). */
const NOT_KEY = '.bg-transparent:is(:not(.border),.border-transparent),.w-full,.text-left,[role=tab],[role=option],[role=menuitem],[role=switch],.toggle-switch,.switch3way-option,[data-ui=select],[style*=background]';
// A declared button is a key at any width (Button fullWidth, dialog actions): `.w-full` only tells a plain row from a key.
const BUTTON = `${ROOT} [data-ui=button]:not(.btn-ghost,${NOT_KEY.replace('.w-full,', '')})`;
/** Toolbar icon buttons, channel-header buttons and plain <button>s: the small key. */
const SMALL = `${ROOT} button:is(.btn-ghost,:not([data-ui])):not(${NOT_KEY})`;
const ON = ':is([aria-pressed=true],[aria-checked=true],.btn-on,.btn-selected)';
/** A hand-written button shows "on" with an accent fill class only (a /5 or /10 tint is an idle wash): the same pressed key with its lamp lit. */
const FILLED = ':is([class~=bg-accent-primary],[class~=bg-accent-success],[class*=" bg-accent-primary/"],[class^="bg-accent-primary/"],[class*=" bg-deck-"]):not([class*=" bg-accent-primary/10"],[class*=" bg-accent-primary/5"])';
/** A key that paints itself inline and is no pad: hot cues, stem mute and solo. `data-led` keeps its inline colour as the lamp and the print. */
const KEY = `${ROOT} [data-ui=key]`;
const TAB = `${ROOT} [role=tab]`;
// The drawn 303 face (Db303KnobFace) is its own picture: the cap-and-skirt paint is for the Knob's own svg only.
const KNOB = `${ROOT} .knob-body svg:not(.db303-face)`;
// The real DB303 instrument editor (JC303StyledKnobPanel).
const EDITOR = `${ROOT} .db303-editor`;
const NIGHT_PAINT_ID = 'silver-hwl';
/** The slide switch: the cap's width over its height, its share of a checkbox slot, where the lamp sits in the open end (percent of the slot), and the focused cap [day, night]. */
export const SLIDE_CAP_ASPECT = '4/3';
export const SLIDE_CAP_SHARE = 46;
export const SLIDE_LAMP_OFF_AT = 79;
export const SLIDE_LAMP_ON_AT = 21;
export const SLIDE_FOCUS = ['#c2c2c9', '#62626d'] as const;
/** The night knob cap: the lamp's rim and wash at the top (the lamp is above the middle of the screen), the fill lamp at the bottom. */
const NIGHT_CAP_STOPS: CapStops = [[0, 'var(--hwl-rim)'], [0.08, 'rgb(var(--hwl-wash-rgb)/.85)'], [0.24, '#1b1b20'], [0.6, '#0c0c0f'], [0.9, '#08080a'], [1, 'rgb(var(--hwl-fill-rgb)/.6)']];
/** The night key top: the day key's mild sheen in dark grey. The cap's rim and wash squeezed into a key's top 4px read as a curved, inflated edge. */
const NIGHT_KEY_STOPS: CapStops = [[0, '#26262b'], [0.5, '#202025']];
const DB303_SILVER_BASE = '#c6c6d2';
const FIELD = `${ROOT} :is(input:not([type]),input[type=text],input[type=number],input[type=search],textarea,.ft2-numeric-value)`;
/** A select is a flat 303 key, never a display window (the window is for the pattern grid and the visualizers). */
const SELECT = `${ROOT} [data-ui=select]`;
/** Pads and keys that paint themselves inline: dub move buttons, deck pads, drum pads, the DJ Sets panel keys. */
const PAD = `${ROOT} :is(.dub-move-button,[data-pad-grid]>button,button[data-pad-id],[data-dj-set-panel] button)`;
/** Every chip: the shared Badge, the instrument-list chips and the hand-written ones that carry `data-ui="badge"`. */
const CHIP = `${ROOT} :is([data-ui=badge],span.instrument-badge)`;
/** Every disabled control: the native state, the ARIA state, the hook Knob and Toggle set, and the class hand-written controls carry while off. */
const DISABLED = `${ROOT} :is(:disabled,[aria-disabled=true],[data-disabled],.cursor-not-allowed):not(.opacity-0,[type=file])`;
/** A range input that travels sideways (the upright ones belong to drawn hardware panels with their own caps). */
const RANGE = `${ROOT} input[type=range]:not([orient],[style*=writing-mode],[style*=vertical])`;
const PANEL = `${ROOT} :is(.bg-dark-bgSecondary,.bg-dark-bgTertiary):is(.border,.border-b,.border-t,.border-l,.border-r):not(button,input,textarea,[data-ui])`;

/** The moulded step's lit and shaded edges, day and night. */
const PANEL_STEP = [
  'inset 0 1px 0 #fff,inset 1px 0 0 rgba(240,239,244,.8),inset 0 -1px 0 rgba(52,44,88,.25),inset -1px 0 0 rgba(52,44,88,.16)',
  `inset 0 1px 0 ${nightEdge(0.3)},inset 1px 0 0 ${nightEdge(0.16)},inset 0 -1px 0 #000`,
] as const;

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

/**
 * The most a wall that faces the lamp stands above its face, as a share of white. The strength of the room light comes
 * from the form (a wall of ROOM_BEVEL px on each side, light falling across the face, a dark wall on the far side),
 * never from a brighter edge: the owner had the edge light of the night themes halved (55a48567a6).
 */
export const KEY_SIDE_EDGE = 0.12;
/** The width of a control's side walls, in px. */
export const ROOM_BEVEL = 2;
/**
 * How far the light falls across a face: its two ends stand this far from the middle of the side map. The fall across
 * the whole face is what shows at normal size (the 2 px walls only show on zoom, owner check 2026-12-29); the raised
 * shade stays above 0.4, where the lit wall of the slide cap reaches KEY_SIDE_EDGE.
 */
export const ROOM_TILT = 0.35;
/**
 * How far the light falls across a knob (its two sides stand this far from the middle of the side map). A knob is a
 * drawing, so the room lays its light over it (hard light: the side that faces the lamp gains, the far side loses).
 * Seen in the page 2026-12-29: 0.15 does not show on the dark cap, 0.25 shows and stays calm.
 */
export const KNOB_TILT = 0.25;
/** What a wall that faces away from the lamp keeps of the lit colour: a raised part, and the deeper wall of a sunk one. */
export const ROOM_SHADE = { raised: 0.41, sunk: 0.25 } as const;
/** How much of its own colour the floor of a sunk part keeps; the rest is the room's light on it. */
export const ROOM_FLOOR = 0.75;
/**
 * The share of its lit colour that a point of a control shows. `map` is the room's side map at that point of the window
 * (1 at the left wall, 0.5 under the lamp, 0 at the right wall); `profile` is the control's own (1 on its left wall, 0 on
 * its right, the face between). The browser computes the same with an `exclusion` blend: a wall that faces the lamp
 * shows 1, the wall that faces away shows `shade`, and under the lamp both are equal.
 */
export const roomShare = (map: number, profile: number, shade: number): number => shade + (1 - shade) * (map + profile - 2 * map * profile);
/** The lit colour of `hex`: the colour that shows `hex` in the middle of a face under the lamp. The lamp's own colour comes with the pool. */
export function roomLit(hex: string, shade: number): string {
  const rest = roomShare(0.5, 0.5, shade);
  return `#${[0, 1, 2].map((i) => Math.min(255, Math.round(parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16) / rest)).toString(16).padStart(2, '0')).join('')}`;
}
const sideDecl = (name: string): string => `[style^="${name}:"],[style*="; ${name}:"],[style*=";${name}:"]`;
const ownClass = (name: string): string => `[class^="${name}-"],[class*=" ${name}-"],[class^="-${name}-"],[class*=" -${name}-"],[class*="hover:${name}-"]:hover,[class*="active:${name}-"]:active`;
/**
 * Surfaces the browser paints in their own space (a transform on them or above them): `fixed` falls back to `scroll`
 * there, so every key would show a whole pool and a whole side map of its own. Their keys take a flat share of the lamp.
 * Only a declared transform counts: `transition: transform` in a style, or `active:scale-95` in a class list while the
 * key is not held, transforms nothing.
 * shortcut: found by class and inline style, so a transform set in a stylesheet is missed; give that surface `data-own-space`.
 */
export const OWN_SPACE = `:is([data-own-space],${sideDecl('transform')},${sideDecl('scale')},${sideDecl('translate')},${ownClass('translate')},${ownClass('scale')},.animate-scale-in,.animate-slide-in-up)`;
export type Layer = [image: string, size: string, position: string, attachment: string, blend: string];
const flat = (color: string): string => `linear-gradient(${color},${color})`;
/** Paint layers as the five background lists, always in step. */
export const paintOf = (layers: readonly Layer[], must = false): string =>
  [...['image', 'size', 'position', 'attachment', 'blend-mode'].map((name, index) => `background-${name}:${layers.map((layer) => layer[index]).join(',')}`), 'background-repeat:no-repeat'].map((part) => (must ? `${part}!important` : part)).join(';');
/**
 * A control under the room's one lamp, as paint layers of the control itself (no element, no measuring, no script).
 * Bottom to top: the room's side map, fixed to the window (white at the left wall, black at the right); the control's
 * own profile laid over it as an exclusion (a wall of ROOM_BEVEL px on each side, the face falling ROOM_TILT to each
 * side of the middle), which gives every point its share of the light (roomShare); a white veil that keeps the far wall
 * from going black; the lit colour, multiplied; the room's shade and pool, fixed to the window like on the panels, so a
 * control near the lamp is lit more than one far away. A sunk part (`sunk`: a key that is down, a slot, a window) turns
 * its profile round: the wall that faces the lamp is the far one. `floor` is the dark floor of a slot or window, laid
 * over the middle so that only ROOM_FLOOR of it is its own colour.
 */
export function roomLayers(face: readonly [top: string, bottom: string], sunk: boolean, shade: number = ROOM_SHADE.raised, floor?: string): Layer[] {
  const grey = (value: number): string => { const level = Math.round(value * 255); return `rgb(${level} ${level} ${level})`; };
  const far = `calc(100% - ${ROOM_BEVEL}px)`;
  return [
    ...(floor ? [[flat(floor), `calc(100% - ${ROOM_BEVEL * 2}px) 100%`, 'center', 'scroll', 'normal'] as Layer] : []),
    ['var(--silver-far,var(--silver-pool))', 'auto', '0 0', 'fixed', 'normal'],
    ['var(--silver-far-shade,var(--silver-unlit))', 'auto', '0 0', 'fixed', 'normal'],
    [`linear-gradient(180deg,${roomLit(face[0], shade)},${roomLit(face[1], shade)})`, 'auto', '0 0', 'scroll', 'multiply'],
    [flat(`rgb(255 255 255/${shade})`), 'auto', '0 0', 'scroll', 'normal'],
    [`linear-gradient(${sunk ? 270 : 90}deg,#fff ${ROOM_BEVEL}px,${grey(0.5 + ROOM_TILT)} ${ROOM_BEVEL}px,${grey(0.5 - ROOM_TILT)} ${far},#000 ${far})`, 'auto', '0 0', 'scroll', 'exclusion'],
    [`var(--silver-far-side,linear-gradient(90deg,#fff 0,#808080 ${LAMP_X * 100}%,#000 100%))`, 'auto', '0 0', 'fixed', 'normal'],
  ];
}
/** The night key: its own lamp, if it has one, over the room layers. */
export function roomKeyPaint(face: readonly [top: string, bottom: string], down: boolean, lamp?: string): string {
  return paintOf([...(lamp ? [[lamp, 'auto', '0 0', 'scroll', 'normal'] as Layer] : []), ...roomLayers(face, down)]);
}
/** The night key face at rest and down, and the cap of the slide switch. */
const KEY_FACE = ['#26262b', '#202025'] as const;
const KEY_FACE_DOWN = ['#131316', '#202025'] as const;
const SLIDE_FACE = ['#484851', '#35353c'] as const;
/** The walls of a slot or window, and a layer that takes no part in the room light (a lamp, a grip's ridges). */
const SLOT_FACE = ['#1c1c21', '#1c1c21'] as const;
const own = (image: string, size = 'auto', position = '0 0'): Layer => [image, size, position, 'scroll', 'normal'];
/** A slot or window in the room light: lit on its far wall, its floor `floor` (a hex colour). */
const roomSlot = (floor: string, top: readonly Layer[] = [], must = true): string => {
  const [r, g, b] = [1, 3, 5].map((at) => parseInt(floor.slice(at, at + 2), 16));
  return paintOf([...top, ...roomLayers(SLOT_FACE, true, ROOM_SHADE.sunk, `rgb(${r} ${g} ${b}/${ROOM_FLOOR})`)], must);
};

function controlCss(night: boolean, worn: boolean): string {
  const wash = (alpha: number): string => `rgb(var(--hwl-wash-rgb)/${alpha})`;
  const ink = night ? 'var(--hwl-ink)' : '#232126';
  // The 303 prints no red: a lit key keeps its print, the lamp and the key travel show the state.
  const lit = ink;
  // One key for every button, select and switch, with the knob cap's sheen as its top: a flat rubber cap with a thin edge, a small radius and one soft cast
  // shadow. No bevel, no highlight ring, no hard dark side.
  const cast = night ? '0 2px 3px rgba(0,0,0,.6)' : '1px 2px 3px rgba(20,18,26,.35)';
  const cleanKey = night
    ? `border:0;border-radius:2px;background-color:#202025;background-image:${capPaint(NIGHT_KEY_STOPS)};box-shadow:inset 0 1px 0 ${nightEdge(0.12)},0 0 0 1px #000,${cast}`
    : `border:0;border-radius:2px;background-color:#e2e2e5;background-image:${capPaint(DB303_CAP_STOPS)};box-shadow:inset 0 1px 0 #fff,0 0 0 1px #77787a,${cast}`;
  const cleanDown = night
    ? `background-image:linear-gradient(180deg,rgba(0,0,0,.4),rgba(0,0,0,0));box-shadow:inset 0 1px 2px rgba(0,0,0,.8),0 0 0 1px #000,${cast}`
    : `background-image:linear-gradient(180deg,#cdcdd1,#dcdce0);box-shadow:inset 0 1px 2px rgba(20,18,26,.35),0 0 0 1px #77787a,${cast}`;
  const important = (css: string): string => css.split(';').map((part) => `${part}!important`).join(';');
  const image = (css: string): string => /background-image:([^;]+)/.exec(css)?.[1] ?? 'none';
  // Every key, tab, select and pad takes the room's light at night (roomKeyPaint); the day key is lit by its own sheen. The down face is cleanDown's veil on the key colour, opaque so the edge layers stay under it.
  const paint = (isDown: boolean, lampLayer?: string): string => (night
    ? roomKeyPaint(isDown ? KEY_FACE_DOWN : KEY_FACE, isDown, lampLayer)
    : `background-image:${lampLayer ? `${lampLayer},` : ''}${image(isDown ? cleanDown : cleanKey)}`);
  const key = night ? `${cleanKey};${paint(false)}` : cleanKey;
  const down = night ? `${cleanDown};${paint(true)}` : cleanDown;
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
  // At night the cap's side walls come from the room (nightCap): its own edge is the top one only.
  const thumbEdge = `box-shadow:inset ${night ? `0 1px 0 ${nightEdge(0.2)}` : '1px 1px 0 #fff'},inset 0 -1px 0 ${night ? '#000' : '#b2b2b6'},0 0 0 1px ${night ? '#000' : '#0e0e10'}!important`;
  const slot = night ? `background-color:#000!important;border-color:#000!important;box-shadow:inset 1px 2px 3px rgba(0,0,0,.9),0 1px 0 ${nightEdge(0.2)}` : 'background-color:#38383b!important;border-color:#121214!important;box-shadow:inset 1px 2px 3px rgba(0,0,0,.6),0 1px 0 #f7f5fa';
  // A hardware control has no see-through state: a disabled one keeps its face and only its print turns grey.
  const grey = night ? '#6c6c74' : '#8a8890';
  // The fader cap: the key face with ridges milled across the travel (90 = travels sideways, 180 = up and down).
  const ridge = (deg: number): string => `repeating-linear-gradient(${deg}deg,${night ? '#000' : '#8e8995'} 0 1px,${night ? wash(0.25) : '#fff'} 1px 2px,transparent 2px 4px)`;
  const dayCap = (deg: number, top = cleanKey): string => `border:0!important;border-radius:1px!important;background-color:${/background-color:([^;]+)/.exec(top)?.[1]}!important;background-image:${ridge(deg)},${image(top)}!important;background-size:calc(100% - 4px) calc(100% - 6px),100% 100%!important;background-position:center!important;background-repeat:no-repeat!important;${thumbEdge}`;
  // At night a cap is a raised part in the room light: its ridges over the room layers.
  const nightCap = (deg: number, face: readonly [string, string], ridged = true, grip = 'calc(100% - 4px) calc(100% - 6px)'): string =>
    paintOf([...(ridged ? [own(ridge(deg), grip, 'center')] : []), ...roomLayers(face, false)], true);
  const cap = (deg: number, top = cleanKey): string => (night ? `${dayCap(deg, top)};${nightCap(deg, top === cleanKey ? KEY_FACE : SLIDE_FACE)}` : dayCap(deg, top));
  // A slot that holds nothing but its own paint: sunk in the room light, lit on the wall that faces the lamp.
  const slotRoom = night ? `;box-shadow:inset 0 2px 3px rgba(0,0,0,.9),0 1px 0 ${nightEdge(0.2)}!important;${roomSlot('#000000')}` : '';
  const lamp = night ? '#e0281c' : '#c2271f';
  const slotCut = slot.split(';').map((part) => (part.endsWith('!important') ? part : `${part}!important`)).join(';');
  // Group 2 parts. A slide switch: the slot with a ridged key that sits left (off) or right (on, slot lit like a switched-on toggle).
  const keyColor = /background-color:([^;]+)/.exec(cleanKey)?.[1] ?? '';
  /**
   * THE slide switch of the silver themes (Toggle, the native checkbox, Switch3Way): a milled slot and a ridged cap that
   * is clearly lighter than the slot, also at night. Off: the cap is left and the open end of the slot shows an unlit lamp.
   * On: the cap is right and the open end is a lit lamp, white hot in the middle, so on reads by place and by light, not by
   * colour alone. The cap is a flat face (a lamp gradient on a key read as a balloon); only its upper edge takes the lamp.
   */
  const slideColor = night ? '#3b3b43' : keyColor;
  const slideKey = night ? `background-color:${slideColor};background-image:linear-gradient(180deg,#484851,#35353c)` : cleanKey;
  const slideEdge = `box-shadow:inset 0 1px 0 ${night ? nightEdge(0.5) : '#fff'},inset 0 -1px 0 ${night ? '#000' : '#b2b2b6'},0 0 0 1px ${night ? '#000' : '#0e0e10'},1px 0 2px rgba(0,0,0,${night ? 0.8 : 0.35})!important`;
  const slotFloor = night ? '#000' : '#38383b';
  const slideLampOff = `radial-gradient(circle closest-side at ${SLIDE_LAMP_OFF_AT}% 50%,#6a2436 0,#3a0c18 28%,${slotFloor} 42%,rgba(0,0,0,0) 46%)`;
  const slideLampOn = `radial-gradient(circle closest-side at ${SLIDE_LAMP_ON_AT}% 50%,#fff 0,#fff3ec 14%,#ff7a66 34%,${lamp} 62%,#a01a14 100%)`;
  const litSlot = `background-color:#a01a14!important;box-shadow:inset 1px 2px 3px rgba(0,0,0,.5),0 0 6px 1px rgba(244,85,79,.55)!important`;
  const slider = (top: string, lampPaint: string, color = slideColor): string => `${ridge(90)},${image(top)},linear-gradient(${color},${color}),${lampPaint}`;
  const sliderAt = (side: 'left' | 'right'): string => {
    const at = (px: number): string => (side === 'left' ? `${px}px center` : `calc(100% - ${px}px) center`);
    return `background-size:calc(${SLIDE_CAP_SHARE}% - 6px) calc(100% - 6px),${SLIDE_CAP_SHARE}% calc(100% - 2px),${SLIDE_CAP_SHARE}% calc(100% - 2px),100% 100%!important;background-position:${at(4)},${at(1)},${at(1)},0 0!important`;
  };
  const CHECK = `${ROOT} input[type=checkbox]:not(.sr-only,.opacity-0)`;
  // At night the open slot of the unchecked checkbox stands in the room light like the Toggle's: the same four layers over the room's.
  const capSize = `${SLIDE_CAP_SHARE}% calc(100% - 2px)`;
  const checkRoom = (color = slideColor, ridged = true): string => roomSlot('#000000', [
    own(ridged ? ridge(90) : 'linear-gradient(transparent,transparent)', `calc(${SLIDE_CAP_SHARE}% - 6px) calc(100% - 6px)`, '4px center'),
    own(image(slideKey), capSize, '1px center'), own(flat(color), capSize, '1px center'), own(slideLampOff, '100% 100%'),
  ]);
  const knobSide = (value: number): string => { const level = Math.round(value * 255); return `rgb(${level} ${level} ${level})`; };
  // A grip: the key face with ridges, as paint layers in the middle of a slot (long = the length along the slot).
  const grip = (deg: number, long: string, top = cleanKey): string => {
    const size = (length: string): string => (deg === 180 ? `calc(100% - 2px) ${length}` : `${length} calc(100% - 2px)`);
    return `background-image:${ridge(deg)},${image(top)},linear-gradient(${keyColor},${keyColor})!important;background-size:${size(`calc(${long} - 6px)`)},${size(long)},${size(long)}!important;background-position:center!important;background-repeat:no-repeat!important`;
  };
  const HANDLE = `${ROOT} [data-ui=resize-handle]`;
  const BAR = `${ROOT} :not(.scrollbar-hidden)::-webkit-scrollbar`;
  const physicalCss = `/* Checkboxes: the native input, drawn as a slide switch. */
${CHECK}{-webkit-appearance:none;appearance:none;flex:none;width:22px!important;height:12px!important;min-width:0!important;min-height:0!important;margin-block:0;border:0!important;border-radius:1px!important;vertical-align:middle;cursor:pointer;${slotCut};background-image:${slider(slideKey, slideLampOff)}!important;background-repeat:no-repeat!important;${sliderAt('left')}}
${CHECK}:checked{${litSlot};background-image:${slider(slideKey, slideLampOn)}!important;${sliderAt('right')}}
${CHECK}:focus-visible{background-image:${slider(slideKey, slideLampOff, SLIDE_FOCUS[night ? 1 : 0])}!important}
${CHECK}:checked:focus-visible{background-image:${slider(slideKey, slideLampOn, SLIDE_FOCUS[night ? 1 : 0])}!important}
/* Disabled: the cap has no grip. The lamp still tells the state. */
${CHECK}:disabled{cursor:default;background-image:${slider(slideKey, slideLampOff).replace(ridge(90), 'linear-gradient(transparent,transparent)')}!important}
${CHECK}:checked:disabled{background-image:${slider(slideKey, slideLampOn).replace(ridge(90), 'linear-gradient(transparent,transparent)')}!important}
${night ? `${CHECK}:not(:checked){${checkRoom()}}
${CHECK}:not(:checked):focus-visible{${checkRoom(SLIDE_FOCUS[1])}}
${CHECK}:not(:checked):disabled{${checkRoom(slideColor, false)}}
` : ''}/* At finger size the checkbox is the Toggle's finger size, in a 44 px high place. */
${ROOT} .instrument-touch input[type=checkbox]:not(.sr-only,.opacity-0){width:${TOUCH_TOGGLE.width}px!important;height:${TOUCH_TOGGLE.height}px!important;margin-block:${(TOUCH_TOGGLE.target - TOUCH_TOGGLE.height) / 2}px}
/* Switch3Way: a three-position slide switch, the key under the chosen legend. */
${ROOT} .switch3way-track{border-radius:1px!important;${slotCut}${slotRoom}}
${ROOT} .switch3way-indicator{top:2px;bottom:2px;height:auto!important;${cap(90, slideKey)};transition:none!important}
${ROOT} .switch3way-option{color:${night ? grey : '#c9c9ce'}!important;text-shadow:none!important;font-weight:400!important;text-transform:none!important;transition:none!important}
${ROOT} .switch3way-option-active{color:${ink}!important}
${ROOT} .switch3way-option:focus-visible{color:#fff!important;text-decoration:underline}
${ROOT} .switch3way-label{color:${ink}!important;font-weight:400!important;text-transform:none!important;letter-spacing:normal!important}
/* Scrollbars: a milled slot with a ridged grip. The thin bars (scrollbar-color) take no room in the layout and can only hold two flat colours: the key and the slot. */
${ROOT} :is(.scrollbar-modern,.scrollbar-ft2):not(.scrollbar-hidden){scrollbar-color:${keyColor} ${night ? '#000' : '#38383b'}}
${BAR}-track{border-radius:1px!important;${slotCut}${slotRoom}}
${BAR}-corner{background:${night ? '#000' : '#38383b'}!important}
${night ? `${BAR}-thumb{border:0!important;border-radius:1px!important;background-color:${keyColor}!important;${nightCap(180, KEY_FACE, true, 'calc(100% - 4px) 14px')};${thumbEdge}}
${BAR}-thumb:horizontal{${nightCap(90, KEY_FACE, true, '14px calc(100% - 4px)')}}
${BAR}-thumb:is(:hover,:active){${nightCap(180, KEY_FACE_DOWN, true, 'calc(100% - 4px) 14px')}}
${BAR}-thumb:horizontal:is(:hover,:active){${nightCap(90, KEY_FACE_DOWN, true, '14px calc(100% - 4px)')}}` : `${BAR}-thumb{border:0!important;border-radius:1px!important;background-color:${keyColor}!important;background-image:${ridge(180)},${image(cleanKey)}!important;background-size:calc(100% - 4px) 14px,100% 100%!important;background-position:center!important;background-repeat:no-repeat!important;${thumbEdge}}
${BAR}-thumb:horizontal{background-image:${ridge(90)},${image(cleanKey)}!important;background-size:14px calc(100% - 4px),100% 100%!important}
${BAR}-thumb:is(:hover,:active){background-image:${ridge(180)},${image(cleanDown)}!important}
${BAR}-thumb:horizontal:is(:hover,:active){background-image:${ridge(90)},${image(cleanDown)}!important}`}
/* Resize handles: the same slot, with a ridged grip in its middle. Held or focused, the grip is the key held down, and longer. */
${HANDLE}{border:0!important;border-radius:1px;transition:none!important;${slot};${grip(90, '30px')}}
${HANDLE}:is([aria-orientation=vertical],.cursor-col-resize){${grip(180, '30px')}}
${HANDLE}:is(:hover,:active,:focus-visible){filter:none;${grip(90, '48px', cleanDown)}}
${HANDLE}:is([aria-orientation=vertical],.cursor-col-resize):is(:hover,:active,:focus-visible){${grip(180, '48px', cleanDown)}}
${HANDLE}[data-corner]{box-shadow:none!important;background-color:transparent!important;background-image:repeating-linear-gradient(135deg,transparent 0 2px,${night ? wash(0.45) : '#fff'} 2px 3px,${night ? '#000' : '#5c5862'} 3px 4px)!important;background-size:100% 100%!important;clip-path:polygon(100% 0,100% 100%,0 100%)}`;
  // Group 4 parts. The on-screen keyboard is the 303's key row, a tooltip is a printed label stuck on the case, a toast is a small display window.
  const lcd = night ? LCD_NIGHT : LCD_DAY;
  const lcdPrint = night ? LCD_NIGHT.display : LCD_DAY.print;
  const group4Css = `${ROOT} .piano-key-white{${important(cleanKey)};border-radius:0 0 2px 2px!important;color:${ink}!important;font-weight:400!important;transition:none!important}
${ROOT} .piano-key-white:active{${important(cleanDown)};transform:translateY(1px)!important}
${ROOT} .piano-key-black{background:${night ? '#000' : '#1a1a1d'}!important;border-radius:0 0 2px 2px!important;color:${night ? ink : '#e2e2e5'}!important;font-weight:400!important;box-shadow:0 0 0 1px ${night ? nightEdge(0.3) : '#000'},${cast}!important;transition:none!important}
${ROOT} .piano-key-black:active{background:${night ? '#16161a' : '#38383b'}!important;box-shadow:inset 0 1px 2px #000,0 0 0 1px #000!important;transform:translateY(1px)!important}
${ROOT} [role=tooltip]{background-color:${keyColor}!important;background-image:none!important;color:${ink}!important;border:0!important;border-radius:1px!important;box-shadow:0 0 0 1px ${night ? '#000' : '#77787a'},${cast}!important}
${ROOT} [data-ui=toast]{background-color:${lcd.window}!important;background-image:none!important;border:0!important;border-radius:2px!important;box-shadow:inset 0 0 0 1px ${night ? '#000' : '#1c1c20'},inset 2px 3px 4px rgba(0,0,0,${night ? 1 : 0.45}),${cast}!important}
${ROOT} [data-ui=toast] p{color:${lcdPrint}!important;font-weight:400!important}`;
  const rangeCss = (track: string, thumb: string, lift: string): string => `${RANGE}${track}{height:4px;border:0;border-radius:1px;${slot}${slotRoom}}
${RANGE}${thumb}{-webkit-appearance:none;appearance:none;width:10px;height:18px;${lift}${cap(90)}}
${RANGE}:focus-visible${thumb}{${night ? nightCap(90, KEY_FACE_DOWN) : `background-image:${ridge(90)},${image(cleanDown)}!important`}}
${RANGE}.crossfader-slider${thumb}{width:14px;height:22px;${lift.replace('-7px', '-9px')}}`;
  // The level meter: an LED ladder behind a dark window. The segments read these tokens inline, so the frame loop is untouched.
  const meter = `--color-bg-tertiary:${night ? '#2c0812' : '#3a0a1c'};--color-success:#ff5f56;--color-warning:#ff5f56;--color-error:#ff9488;background-color:${night ? '#000' : '#101012'}!important;border-radius:1px;box-shadow:0 0 0 2px ${night ? '#000' : '#101012'},0 0 0 3px ${night ? '#000' : '#121214'},1px 1px 0 3px ${night ? nightEdge(0.3) : '#f7f5fa'}`;
  const window_ = night
    ? `color:${NIGHT_DISPLAY};background-color:${LCD_NIGHT.window};${roomSlot(LCD_NIGHT.window, [own(`linear-gradient(180deg,${LCD_NIGHT.glassTop} 0,rgb(0 0 0/0) 7px)`)], false)};border:1px solid #000;box-shadow:inset 0 3px 4px rgba(0,0,0,.7),1px 1px 2px ${nightEdge(0.32)};transform:none`
    : 'color:#121214;background-color:#bcc4ba;background-image:linear-gradient(180deg,#a3aba2 0,#bcc4ba 7px);border:1px solid #1c1c20;box-shadow:inset 2px 3px 4px rgba(0,0,0,.45),0 1px 0 #f7f5fa,0 -1px 0 #8f8c93;transform:none';
  const step = `border-color:${night ? '#000' : '#85787d'};box-shadow:${PANEL_STEP[night ? 1 : 0]}`;
  const chip = night
    ? 'color:var(--hwl-ink);background:#0c0c0f;border-color:#000;border-radius:1px;box-shadow:none;background-image:var(--silver-far,var(--silver-pool));background-attachment:fixed'
    : 'color:#f4f4f6;background:#38383b;border-color:#38383b;border-radius:1px;box-shadow:none';
  const skirt = night
    ? `radial-gradient(circle closest-side,#0a0a0d 55%,#17171c 80%,${wash(0.3)} 92%,transparent 94%)`
    : 'radial-gradient(circle closest-side,#34343a 55%,#55555b 72%,#85858b 88%,#96969c 92%,transparent 94%)';
  return `${night ? `/* Keys on a surface in its own space take a flat share of the lamp (OWN_SPACE). */
${ROOT} :is(${OWN_SPACE},.toggle-on){--silver-far:linear-gradient(${wash(0.08)},${wash(0.08)});--silver-far-side:linear-gradient(#808080,#808080);--silver-far-shade:none}
` : ''}${BUTTON}{${key};color:${ink};transition:none}
/* Down = on or held, never the variant: a primary action at rest (Play Song) is a raised key (owner 2026-12-22).
   The print of a down key is set !important: a key that reverses its own print (!text-text-inverse, the active view key) printed dark on the dark down face. */
${BUTTON}:is([aria-pressed=true],[aria-selected=true],[aria-checked=true],.bg-accent-primary),${BUTTON}:active:not(:disabled){--color-text:${lit};color:${lit}!important;${down}}
${SMALL}{${key};transition:none}
/* A key that sets a border in its own style (a currentColor frame) would draw it round the key face: the key has no frame. */
:is(${BUTTON},${SMALL})[style*="border"]{border-color:transparent!important}
${SMALL}${ON},${SMALL}${FILLED},${SMALL}:active:not(:disabled){--color-text:${lit};color:${lit}!important;${down}}
/* The lit lamp. :active:not(:disabled) and the filled classes stay out of :is() lists above: inside one they raised its weight over this rule, and a key that was on showed no lamp at all. */
:is(${BUTTON},${SMALL})${ON},${SMALL}${FILLED}{${paint(true, lampOn)}}
/* Key print is plain: no bold, no forced capitals, no spread letters. */
:is(${BUTTON},${SMALL},${PAD},${KEY}){font-weight:400!important;text-transform:none!important;letter-spacing:normal!important}
/* A primary key at rest prints in the key's ink, not the theme's inverse text. */
:is(${BUTTON},${SMALL}).btn-primary{--color-text:${lit};color:${lit}}
:is(${BUTTON},${SMALL})[aria-pressed=false]{${paint(false, lampOff)}}
/* A key that stacks a picture over its label (waveform pickers) grows to hold both; the fixed 18px of .btn-compact let them stick out. */
${ROOT} .btn-compact.flex-col{height:auto}
${DISABLED}{opacity:1!important;color:${grey}!important;--color-text:${grey}}
${DISABLED} *{color:inherit!important}
${ROOT} [data-disabled] :is(.knob-label,.knob-value,.toggle-label){color:${grey}!important}
${noDrawnEdgeCss(down, down)}
/* A tab is the same key as every button: the knob cap top, pressed with its lamp lit when chosen. */
${TAB}{${key};color:${ink};transition:none}
${TAB}[aria-selected=true]{--color-text:${lit};color:${lit};${cleanDown};${paint(true, lampOn)}}
${ROOT} :is([class*="text-accent-primary"],[class*="text-accent-error"],[style*="color: var(--color-accent)"]){color:${ink}!important}
${ROOT} .knob-label{color:${ink}}
/* A chip is a printed block, the 303's reversed legend: flat, no hue, no wash. Its colours are inline or accent classes. */
${CHIP}{${important(chip)}}
${CHIP} *{color:inherit!important}
/* A drawn key has a frame and a cast shadow outside its box: footer keys need room for them. */
${ROOT} [data-pattern-footer] button:not(${NOT_KEY}){margin-inline:2px}
${FIELD}{${window_}}
${SELECT}{${key};color:${ink};transition:none}
${SELECT}:is(:focus-visible,[aria-expanded=true]){${down}}
/* Dub move buttons and deck pads carry inline calm-palette colours: the key replaces them, the lamp shows a live one. */
${PAD}{${important(key)};color:${ink}!important;transition:none}
${PAD}:is(.is-active,[aria-pressed=true]){${important(`${cleanDown};${paint(true, lampOn)}`)}}
/* Drum pad legends carry an inline pad colour; the DJ Sets panel is a 303 panel step with the shared cast. */
${KEY}{${important(key)};transition:none!important}
${KEY}:not([data-led][aria-pressed=true]){color:${ink}!important}
${KEY}[aria-pressed=false]{${important(paint(false, lampOff))}}
${KEY}[aria-pressed=true]{${important(`${cleanDown};${paint(true, lampOn)}`)}}
${KEY}[data-led][aria-pressed=true]{${important(paint(true, `radial-gradient(${lampAt},#fff 0,currentColor 1.2px,currentColor 2.3px,#000 2.7px,rgba(0,0,0,0) 2.9px)`))}}
/* A loop or cue key lights its whole face when on: a corner lamp is too faint to read in the middle of a set. */
${KEY}[data-lit][aria-pressed=true]:not([data-led]){color:#ff5f56!important}
${KEY}[data-lit][aria-pressed=true]{background-color:currentColor!important;background-image:none!important;-webkit-text-fill-color:#1a1a1d!important;box-shadow:inset 0 1px 3px rgba(0,0,0,.45),0 0 9px 1px currentColor!important}
${KEY}[data-lit][aria-pressed=true] svg{color:#1a1a1d!important}
${ROOT} button[data-pad-id] span{color:${ink}!important}
${ROOT} [data-dj-set-panel]{border-radius:2px!important;${important(`${step},${cast}`)}}
${ROOT} .toggle-switch{${slot};${night ? roomSlot('#000000', [own(slideLampOff)]) : `background-image:${slideLampOff}!important`}}
${ROOT} .toggle-thumb{${face};${thumbEdge}}
${ROOT} .toggle-switch>.toggle-thumb{aspect-ratio:${SLIDE_CAP_ASPECT};${cap(90, slideKey).replace(thumbEdge, slideEdge)}}
${ROOT} .toggle-on{${litSlot};background-image:${slideLampOn}!important}
${ROOT} .toggle-touch>.toggle-thumb{aspect-ratio:1}
${ROOT} .toggle-switch:disabled>.toggle-thumb{${night ? nightCap(90, SLIDE_FACE, false) : `background-image:linear-gradient(transparent,transparent),${image(slideKey)}!important`}}
${ROOT} .toggle-switch:focus-visible>.toggle-thumb{background-color:${SLIDE_FOCUS[night ? 1 : 0]}!important}
${KNOB}{border-radius:50%;background:${skirt};box-shadow:${night ? '3px 4px 5px rgba(0,0,0,.8)' : '2px 3px 4px rgba(10,8,16,.45)'}}
${KNOB} path:first-of-type{stroke:${night ? wash(0.22) : 'rgba(18,18,20,.5)'}}
${KNOB} circle{fill:${night ? 'url(#silver-night-cap)' : 'url(#db303-cap)'};stroke:${night ? wash(0.6) : '#77787a'}}
${KNOB} line{stroke:${night ? 'var(--hwl-ink)' : '#121214'}}
${PANEL}{${step}}
/* Every shared Knob carries the drawn 303 face (Knob.tsx takes the registered face): its own drawing steps back. */
${ROOT} .knob-body:has(>.db303-face)>svg:not(.db303-face){opacity:0}
${night ? nightDrawnCss(`${ROOT} .db303-face`) : ''}
${night ? `/* The knob in the room light: paint only, on the knob's own box, nothing that moves with the value. */
${ROOT} .knob-body:has(>.db303-face)::after{content:"";position:absolute;inset:1px;border-radius:50%;pointer-events:none;mix-blend-mode:hard-light;${paintOf([[`linear-gradient(90deg,${knobSide(0.5 + KNOB_TILT)},${knobSide(0.5 - KNOB_TILT)})`, 'auto', '0 0', 'scroll', 'exclusion'], [`var(--silver-far-side,linear-gradient(90deg,#fff 0,#808080 ${LAMP_X * 100}%,#000 100%))`, 'auto', '0 0', 'fixed', 'normal']])}}` : ''}
${ROOT} .knob-value{color:${ink}!important}
/* The shared Fader: a slot with a key cap at the value end of its fill (the fill colour is inline). */
${ROOT} [data-ui=fader-track]{${slot}${slotRoom}}
${ROOT} [data-ui=fader-track]>div{background-color:transparent!important}
${ROOT} [data-ui=fader-track]>div::after{content:"";position:absolute}
${ROOT} [data-ui=fader-track]>div.right-0::after{left:-3px;right:-3px;top:-5px;height:10px;${cap(180)}}
${ROOT} [data-ui=fader-track]>div.top-0::after{top:-3px;bottom:-3px;right:-5px;width:10px;${cap(90)}}
/* Range inputs, the crossfader and the hand-drawn mixer and pitch faders: the same slot and ridged cap. Paint only: the hit box is the input's own. */
${RANGE}{background:transparent!important}
${rangeCss('::-webkit-slider-runnable-track', '::-webkit-slider-thumb', 'margin-top:-7px;')}
${rangeCss('::-moz-range-track', '::-moz-range-thumb', '')}
${ROOT} [data-ui=fader-slot]{border-radius:1px!important;${slotCut}${slotRoom}}
${ROOT} [data-ui=fader-cap]{${cap(180)};transition:none!important}
${ROOT} [data-ui=fader-cap]>*{display:none}
/* The small stem fader, the detent mark (a printed tick on each side of the slot, never a bar across it), the scratch level in the slot, the cut slot (lit like a switched-on toggle), a progress slot and a single lamp. */
${ROOT} [data-ui=fader-cap][data-mini]{height:6px!important;margin-bottom:-2px}
${ROOT} [data-ui=fader-fill]{background-color:transparent!important}
${ROOT} [data-ui=fader-mark]{background:linear-gradient(90deg,${ink} 0 7px,transparent 7px calc(100% - 7px),${ink} calc(100% - 7px))!important}
${ROOT} [data-ui=fader-level]{background-color:${lamp}!important;border-radius:1px!important;opacity:.7;transition:none!important}
${ROOT} [data-ui=fader-slot][data-cut]{background-color:${lamp}!important;background-image:none!important;box-shadow:inset 1px 2px 3px rgba(0,0,0,.5),0 0 6px 1px rgba(244,85,79,.55)!important}
${ROOT} [data-ui=progress]{border-radius:1px!important;${slotCut}}
${ROOT} [data-ui=progress]>div{background-color:${lamp}!important;transition:none!important}
${ROOT} [data-ui=lamp]{background-color:${night ? '#2c0812' : '#6b1a3b'}!important;box-shadow:0 0 0 1px ${night ? '#000' : '#2a1820'};transition:none!important}
${ROOT} [data-ui=lamp][data-on]{background-color:${lamp}!important;box-shadow:0 0 0 1px #5a0e0a,0 0 5px 1px rgba(244,85,79,.6)}
${ROOT} [data-ui=lamp][data-on=peak]{background-color:#fff3ec!important}
/* Printed legends that carried a deck colour. */
${ROOT} [data-ui=print]{color:${ink}!important;opacity:1!important}
${ROOT} [data-ui=meter]{${meter}}
${ROOT} [data-ui=meter]>div[style]{background-image:none!important} /* [style] lifts this above the inline-surface flake rule */
/* A lit segment is the one whose inline colour is a level token; it glows like the lit keys. */
${ROOT} [data-ui=meter]>div:is([style*="--color-success"],[style*="--color-warning"],[style*="--color-error"]){box-shadow:0 0 6px 1px rgba(255,95,86,.6)!important}
${physicalCss}
${group4Css}
/* The shared synth and effect panel (DOMSynthPanel and its siblings set a brand gradient inline): the edge of its sections is in silverPanelLook.ts. */
${ROOT} .synth-editor-container .backdrop-blur-sm,${ROOT} .synth-editor-container .shadow-inner-dark.bg-dark-bgSecondary{background-color:transparent!important}
${silverPanelCss(night)}
${silverPopupCss(night)}
${editorCss(night, cleanKey, cleanDown)}${worn ? `\n${wearCss(night)}` : ''}`;
}

/**
 * The DB303 instrument editor as the 303 drawing (db303-silver-v7): flake case with moulded bands, the knobs drawn
 * by Db303KnobFace over the real Knob, switches as a tall key under its lamp, tabs as a printed block beside a lamp
 * and key, the scope as a dark window. Paint only: every control underneath is the real one.
 */
function editorCss(night: boolean, key: string, keyDown: string): string {
  // Toggle and the panel set their paint inline, so every declaration here has to win over a style attribute.
  const must = (css: string): string => css.split(';').filter(Boolean).map((part) => `${part}!important`).join(';');
  const ink = night ? 'var(--hwl-ink)' : '#121214';
  const block = night ? '#0c0c0f' : '#38383b';
  const frame = night ? '#000' : '#121214';
  const lampOn = must(night ? NIGHT_LAMP_ON : SILVER_LAMP_ON);
  const lampOff = must(night ? NIGHT_LAMP_OFF : SILVER_LAMP_OFF);
  const selected = night ? NIGHT_DISPLAY : '#ff9a4d';
  const tabBlock = `linear-gradient(${block},${block}) left/calc(100% - 46px) 100% no-repeat`;
  return `${EDITOR}{border:0!important;border-radius:5px!important;box-shadow:${night ? `inset 1px 1px 0 ${nightEdge(0.35)},0 2px 0 #000,5px 8px 14px rgba(0,0,0,.8)` : 'inset 1px 1px 0 #fff,inset -1px -1px 0 #938b94,0 2px 0 #85787d,5px 8px 14px rgba(10,8,16,.4)'}!important}
${EDITOR} :is(.knob-label,.knob-value,label,[style*="uppercase"]){color:${ink}!important;font-weight:500!important}
/* The drawing prints its legends in mixed case: no forced capitals in the editor. */
${EDITOR} :is(.uppercase,[style*="uppercase"]){text-transform:none!important;letter-spacing:normal!important}
${EDITOR} .text-xl{color:${ink};font-weight:300;font-style:normal;letter-spacing:0;padding-bottom:1px;border-bottom:4px double ${ink}}
${EDITOR} .h-\\[2px\\]{opacity:1;background:${night ? '#000' : '#938b94'};box-shadow:${night ? `0 1px 0 ${nightEdge(0.3)}` : '0 -1px 0 rgba(255,255,255,.6),0 2px 0 #a39fac,0 4px 0 #a9a3ae,0 5.5px 0 #d9d8e0'}}
${EDITOR} .viz-frame{border-width:1px;border-style:solid}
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
 * Worn finish (Settings > Theme, `silverWornFinish`). Where the wear sits is read off a museum photo of a hard-used
 * 303 (owner 2026-12-21; thoughts/shared/research/worn-303-surface-analysis-2026-12-21.md) and follows the owner's
 * verdicts: only the controls that are used all the time are worn, and each one in its own way; the wear is on the
 * panel right around a control, never on its cap or key face; it is chipped paint with hard edges, not a cloud; the
 * open surface is the clean one (same paint and light as toggle off) with a few fine scratches and a little grit on
 * top (SCRATCHES: one sheet the size of the window, never tiled; no mottle, no stains, no flaked case edge); the
 * print goes with the paint: a legend is missing exactly where a bare area or chip passes over it.
 * So every worn control has its own drawing, set by hand below (KNOB_WEAR, KEY_WEAR): where the paint is gone, which
 * islands of paint survive, where the dirt sits. Only the small facets of a chipped edge come from a fixed number
 * sequence. Static SVG pictures: the same marks on every render, no animation, nothing on the knob's hot path.
 */
const svgUrl = (body: string, size = ''): string =>
  `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' ${size}>${body}</svg>`)}")`;
type Point = readonly [number, number];
type Spot = readonly [x: number, y: number, size: number];
/** A fixed number sequence for the facets of a chipped edge. */
const dice = (seed: number) => (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
/** A chipped paint edge through hand-set corners: straight facets 3 to 8 px long, each knocked in or out, a deeper bite now and then. */
function chipped(corners: readonly Point[], roll: () => number, rough = 2.4): string {
  const out: string[] = [];
  corners.forEach(([x, y], index) => {
    const [nextX, nextY] = corners[(index + 1) % corners.length];
    const length = Math.hypot(nextX - x, nextY - y) || 1;
    for (let at = 0; at < length; at += 3 + roll() * 5) {
      const off = roll() < 0.14 ? -rough * 2.4 : (roll() - 0.5) * 2 * rough;
      out.push(`${(x + ((nextX - x) * at - (nextY - y) * off) / length).toFixed(1)} ${(y + ((nextY - y) * at + (nextX - x) * off) / length).toFixed(1)}`);
    }
  });
  return `M${out.join('L')}Z`;
}
/** A surviving island of paint (inside a bare area) or a stray chip (outside it): an uneven shape of 5 to 7 corners at a hand-set spot. */
function spot([x, y, size]: Spot, roll: () => number): string {
  const corners = 5 + Math.floor(roll() * 3);
  return chipped(Array.from({ length: corners }, (_, index): Point => {
    const angle = ((index + roll() * 0.6) / corners) * 2 * Math.PI;
    const radius = size * (0.55 + roll() * 0.7);
    return [x + radius * 1.3 * Math.cos(angle), y + radius * 0.8 * Math.sin(angle)];
  }), roll, size / 6);
}
const polar = (profile: readonly Point[]): Point[] => profile.map(([degrees, radius]) => [radius * Math.cos((degrees * Math.PI) / 180), radius * Math.sin((degrees * Math.PI) / 180)]);
/** Bare material and dirt, day and night (night: a subdued version, slightly lighter than the dark panel). */
const bare = (night: boolean): string => (night ? "fill='#9a9aa6' fill-opacity='.24' stroke='#000' stroke-opacity='.5'" : "fill='#efede7' fill-opacity='.94' stroke='#5a554e' stroke-opacity='.34'");
const DIRT = ['#3d342a', '#000'] as const;

/**
 * The panel around one knob, in px from the knob centre, 0 degrees to the right and 90 degrees down. `bare`: outlines
 * of the areas where the paint is gone, as (angle, radius) corners; a radius under 33 lies under the knob face, so the
 * paint survives up to the knob there. `spots`: islands of paint inside a bare area, stray chips outside it.
 * `dirt`: the arc of the skirt the dirt lies against and how far it reaches out. The print has no drawing of its own: the bare areas and
 * chips lie in front of every legend they reach, so a letter is missing exactly where the paint is gone.
 */
interface KnobWear { seed: number; bare: readonly (readonly Point[])[]; spots: readonly Spot[]; dirt: readonly [from: number, to: number, reach: number]}
const KNOB_REACH = [90, 65] as const;
/** The legends sit 32 to 47 px above the knob centre (around 270 degrees): a bare area or chip set there takes that part of the print. */
/** Only the knobs a player turns all the time. Cutoff and Resonance are the worst and join; the others have a lobe and a few chips. */
const KNOB_WEAR: Record<string, KnobWear> = {
  cutoff: {
    seed: 303,
    bare: [[[0, 74], [18, 66], [34, 52], [52, 46], [78, 49], [98, 57], [118, 47], [138, 58], [158, 70], [178, 60], [198, 49], [216, 40], [236, 30], [250, 30], [262, 38], [272, 48], [284, 53], [296, 48], [318, 50], [340, 62]]],
    spots: [[52, 9, 7], [-44, 27, 6], [24, 43, 4], [-52, -4, 4], [80, -14, 4], [-78, 30, 3], [-30, -52, 3], [66, 40, 3]],
    dirt: [100, 205, 3.6],
  },
  resonance: {
    seed: 808,
    bare: [[[4, 47], [26, 56], [46, 63], [68, 52], [92, 45], [114, 53], [138, 61], [162, 74], [184, 78], [204, 60], [224, 45], [244, 50], [258, 46], [266, 30], [306, 30], [322, 43], [344, 54]]],
    spots: [[-56, 16, 8], [36, 34, 5], [-38, -20, 4], [-10, 47, 3], [70, 8, 4], [62, -34, 3], [40, 58, 3]],
    dirt: [135, 240, 3.2],
  },
  envMod: {
    seed: 909,
    bare: [[[100, 30], [108, 45], [128, 55], [152, 63], [178, 66], [198, 46], [214, 30]], [[286, 30], [292, 48], [306, 50], [328, 44], [338, 44], [358, 51], [14, 43], [26, 30]]],
    spots: [[-46, 22, 5], [-70, -8, 3], [56, 22, 3], [16, 52, 4], [-20, -48, 2.5]],
    dirt: [115, 185, 2.6],
  },
  decay: {
    seed: 606,
    bare: [[[18, 30], [28, 46], [50, 55], [74, 49], [96, 41], [106, 30]]],
    spots: [[40, 34, 4], [-48, 30, 5], [-58, 12, 3], [62, -6, 3], [-36, 50, 2.5], [9, -40, 4]],
    dirt: [70, 140, 2.2],
  },
  tuning: {
    seed: 202,
    bare: [[[298, 30], [314, 44], [338, 53], [0, 64], [22, 58], [40, 44], [54, 30]], [[150, 30], [158, 42], [176, 46], [192, 40], [200, 30]]],
    spots: [[50, 6, 5], [-30, 44, 4], [-58, -22, 3], [30, 54, 3], [72, 26, 3], [10, -44, 3]],
    dirt: [150, 225, 2.4],
  },
};
/** The corners of a drawn outline, read back from its path. */
const cornersOf = (path: string): number[][] => path.slice(1, -1).split('L').map((corner) => corner.split(' ').map(Number));
/**
 * Owner: "a little less polygonal and more organic and rounded". Every drawn outline (bare areas, chips, dirt, key
 * wear) goes through here: the corners stay where they are and become the control points of one closed curve, so
 * an edge is uneven lobes and bays with no straight facet and no sharp corner.
 */
const rounded = (paths: string): string => paths.split('Z').filter(Boolean).map((path) => {
  const corners = cornersOf(`${path}Z`);
  const mid = (index: number): string => { const [x1, y1] = corners[index % corners.length]; const [x2, y2] = corners[(index + 1) % corners.length]; return `${((x1 + x2) / 2).toFixed(1)} ${((y1 + y2) / 2).toFixed(1)}`; };
  return `M${mid(corners.length - 1)}${corners.map(([x, y], index) => `Q${x} ${y} ${mid(index)}`).join('')}Z`;
}).join('');
const inside = ([x, y]: number[], shape: number[][]): boolean =>
  shape.reduce((hit, [x1, y1], index) => { const [x2, y2] = shape[(index + shape.length - 1) % shape.length]; return y1 > y !== y2 > y && x < ((x2 - x1) * (y - y1)) / (y2 - y1) + x1 ? !hit : hit; }, false);
/**
 * The wear around one knob as two drawings. Owner: "the edges should not be in the overlaps". So no shape carries its
 * own edge: `rim` holds only the outlines and lies under the `fill` drawings of ALL knobs; every fill is one opaque
 * tone. Where two bare shapes overlap (inside one knob or between neighbours) the fills cover the outlines between
 * them and the tone stays the same; only the outer half of the outline of the combined shape is left to see.
 * A spot that lies wholly inside a bare area is an island of paint (a hole); any other spot is a chip that merges.
 */
function knobWear(night: boolean, { seed, bare: areas, spots, dirt: [from, to, reach] }: KnobWear, layer: 'rim' | 'fill'): string {
  const roll = dice(seed);
  const [width, height] = KNOB_REACH;
  const size = `width='${width * 2}' height='${height * 2}' viewBox='${-width} ${-height} ${width * 2} ${height * 2}'`;
  const lobes = areas.map((area) => chipped(polar(area), roll));
  const chips = spots.map((place) => spot(place, roll));
  if (layer === 'rim') return svgUrl(`<path d='${rounded([...lobes, ...chips].join(''))}' fill='none' stroke='${night ? '#000' : '#5a554e'}' stroke-opacity='${night ? 0.5 : 0.34}' stroke-width='1.2'/>`, size);
  const shapes = lobes.map(cornersOf);
  const island = (chip: string): boolean => shapes.some((shape) => cornersOf(chip).every((corner) => inside(corner, shape)));
  // The dirt: thickest in the middle of its arc, running out to nothing at both ends; a thin wider smudge behind it.
  const crescent = (out: number): string => chipped(polar([...Array.from({ length: 13 }, (_, step): Point => [from + ((to - from) * step) / 12, 33 + out * Math.sin((Math.PI * step) / 12) ** 0.6]), [to, 31], [from, 31]]), roll, 0.9);
  return svgUrl(`<g fill='${night ? '#3a3b45' : '#efede7'}'><path d='${rounded([...lobes, ...chips.filter(island)].join(''))}' fill-rule='evenodd'/><path d='${rounded(chips.filter((chip) => !island(chip)).join(''))}'/></g><path d='${rounded(crescent(reach * 1.8))}' fill='${DIRT[night ? 1 : 0]}' opacity='${night ? 0.3 : 0.16}'/><path d='${rounded(crescent(reach))}' fill='${DIRT[night ? 1 : 0]}' opacity='${night ? 0.75 : 0.62}'/>`, size);
}

/**
 * The panel just outside one key: a 96px tile whose outer 12px ring is drawn as a border image outside the key's box
 * (the key is the 72px middle and is never drawn). `bare`: chipped paint at the key's edge; `seam`: dirt in the gap.
 * The key's print is on its face, and the face is never worn: the print stays whole.
 */
interface KeyWear { seed: number; bare: readonly (readonly Point[])[]; seam: string}
/** Only the two keys that are hit all the time: the transport. Play Song doubles as Stop. */
const KEY_WEAR: Record<string, KeyWear> = {
  'play-song': { seed: 404, bare: [[[3, 70], [12, 68], [12, 84], [64, 84], [76, 89], [56, 94], [30, 91], [11, 95], [2, 88]], [[70, 5], [85, 2], [93, 9], [84, 12], [72, 12]]], seam: 'M11.2 58V84.9H52' },
  'play-pattern': { seed: 505, bare: [[[48, 84], [84, 84], [84, 72], [91, 75], [94, 88], [80, 93], [60, 90]], [[2, 30], [9, 28], [12, 45], [4, 49]]], seam: 'M62 84.9H84.8V68' },
};
const keyWear = (night: boolean, { seed, bare: areas, seam }: KeyWear): string => {
  const roll = dice(seed);
  return svgUrl(`<path d='${rounded(areas.map((area) => chipped(area, roll, 1.3)).join(''))}' ${bare(night)} stroke-width='.5'/><path d='${seam}' fill='none' stroke='${DIRT[night ? 1 : 0]}' stroke-width='1.5' opacity='${night ? 0.8 : 0.55}'/>`, "width='96' height='96'");
};
/**
 * The open surface: a few fine scratches (hand-set, x1 y1 x2 y2 on a 2400 by 2000 sheet, larger than a window) and
 * a little grit. The sheet lies on the surface and scrolls with it; each scratch is a dark hairline with a light edge.
 */
const SCRATCHES: readonly (readonly [number, number, number, number])[] = [
  [112, 208, 171, 226], [396, 71, 418, 132], [640, 318, 742, 301], [905, 142, 931, 149], [1180, 402, 1262, 447], [1422, 96, 1436, 171],
  [268, 574, 301, 566], [512, 702, 604, 741], [838, 611, 849, 668], [1066, 792, 1151, 779], [1335, 655, 1362, 702], [188, 871, 262, 889], [727, 915, 751, 948], [1490, 884, 1548, 861],
  [1702, 268, 1761, 251], [1938, 522, 1949, 588], [2204, 164, 2289, 198], [2087, 803, 2131, 822], [2318, 941, 2336, 905],
  [143, 1192, 162, 1249], [431, 1088, 517, 1071], [694, 1347, 728, 1366], [972, 1163, 1058, 1204], [1243, 1418, 1251, 1467], [1519, 1129, 1577, 1140],
  [302, 1583, 384, 1561], [611, 1809, 629, 1862], [889, 1652, 921, 1641], [1148, 1888, 1236, 1913], [1431, 1716, 1448, 1689], [1746, 1504, 1822, 1531], [1983, 1277, 2008, 1269], [2169, 1735, 2181, 1793], [2291, 1402, 2352, 1384],
];
const scratchSheet = (night: boolean): string => {
  const roll = dice(1982);
  const grit = Array.from({ length: 330 }, () => `<circle cx='${(roll() * 2400).toFixed(0)}' cy='${(roll() * 2000).toFixed(0)}' r='${(0.4 + roll() * 0.6).toFixed(2)}'/>`).join('');
  const lines = (shift: number): string => SCRATCHES.map(([x1, y1, x2, y2]) => `M${x1} ${y1 + shift}L${x2} ${y2 + shift}`).join('');
  return svgUrl(`<g fill='none' stroke-linecap='round'><path d='${lines(0.7)}' stroke='#fff' stroke-width='.6' opacity='${night ? 0.1 : 0.55}'/><path d='${lines(0)}' stroke='${night ? '#000' : '#4b4640'}' stroke-width='.6' opacity='${night ? 0.6 : 0.3}'/></g><g fill='${night ? '#000' : '#4b4640'}' opacity='${night ? 0.5 : 0.28}'>${grit}</g>`, "width='2400' height='2000'");
};
/**
 * The scratch sheet as one more layer on top of a surface's paint; the paint under it is untouched. `local`: the
 * scratches are in the panel, so they move when it scrolls; only the room light stays with the window.
 */
const scratched = (css: string): string =>
  `background-position:var(--silver-scratches-at,0 0),0 0,0 0,0 0,0 0;${css.replace('background-image:', 'background-image:var(--silver-scratches),').replace('background-size:', 'background-size:2400px 2000px,').replace('background-attachment:', 'background-attachment:local,')}`;
/** Neighbouring panels start at different parts of the sheet, so they never show the same scratch in the same corner. */
const SHEET_SHIFTS = [['3n+2', '-830px -610px'], ['3n', '-1570px -1290px']] as const;
function wearCss(night: boolean): string {
  // Only inside the 303 case: its knobs have free panel around them and share the case's stacking context.
  const knob = (param: string): string => `${EDITOR} .knob-container[data-param=${param}]`;
  const [width, height] = KNOB_REACH;
  /* The panel around a knob, never the knob: owner: "the grit should cover labels, as they would be worn off there
     so put the wear in front of the labels". The print lies on the paint, so the wear layers lie in front of all the
     print of the case (z-index 1 and 2 inside the case's own stacking context) and in front of the value
     readout under a knob, behind every knob face and under every switch with its lamp (flex items and the positioned switch lifted to z-index 3); the mask is empty inside the 33px radius of the drawn knob face. A key's wear is a border image drawn outside its box only (outset, no fill): no
     element, no layout, no hit area; 3px to the sides, so the wear of two neighbouring keys (6px apart) never meets. The key is positioned, so
     its wear also lies in front of panel print beside it; its own print is on the clean face and stays whole. */
  return `${ROOT}{--silver-scratches:${scratchSheet(night)}}
${Object.entries(KNOB_WEAR).map(([param, wear]) => `${(['rim', 'fill'] as const).map((layer) => `${knob(param)}>.knob-body::${layer === 'rim' ? 'after' : 'before'}{content:"";position:absolute;z-index:${layer === 'rim' ? 1 : 2};left:50%;top:50%;width:${width * 2}px;height:${height * 2}px;margin:${-height}px 0 0 ${-width}px;pointer-events:none;background:${knobWear(night, wear, layer)} center/100% 100% no-repeat;mask-image:radial-gradient(circle,transparent 33px,#000 33.5px)}`).join('\n')}`).join('\n')}
${EDITOR} :is(.knob-body>*,.toggle-switch){z-index:3}
${Object.entries(KEY_WEAR).map(([key, wear]) => `${ROOT} [data-transport=${key}]{border-style:solid!important;border-image:${keyWear(night, wear)} 12/7px 3px 9px 3px/7px 3px 9px 3px stretch!important;position:relative}`).join('\n')}
${EDITOR}{isolation:isolate}
${SHEET_SHIFTS.map(([nth, at]) => `${ROOT} body :nth-child(${nth}){--silver-scratches-at:${at}}`).join('\n')}`;
}

/** The display window frame (`.scm-lcd` of the reference drawings) on the pattern editor, the scopes strip and every visualizer frame. */
const LCD = `${ROOT} :is([data-pattern-editor],[data-track-scopes],[data-piano-roll],.viz-frame)`;
const LCD_GLASS = `${ROOT} :is([data-pattern-editor],[data-track-scopes])`;
function lcdCss(night: boolean): string {
  const window = night ? `${LCD_NIGHT.window} linear-gradient(180deg,${LCD_NIGHT.glassTop} 0,${LCD_NIGHT.window} 7px)` : `${LCD_DAY.window} linear-gradient(180deg,${LCD_DAY.windowShade} 0,${LCD_DAY.window} 7px)`;
  const edge = night ? '#000' : '#1c1c20';
  const sunk = night ? 'inset 2px 3px 5px #000' : 'inset 2px 3px 4px rgba(0,0,0,.45)';
  const lip = night ? `0 1px 0 ${nightEdge(0.3)}` : '0 1px 0 #f7f5fa,0 -1px 0 #8f8c93';
  // The canvases are opaque: the sunk edge is drawn over them, not under.
  return `${LCD}{background:${window};border-radius:2px;box-shadow:inset 0 0 0 1px ${edge},${sunk},${lip}}
${LCD_GLASS}{position:relative}
${LCD_GLASS}::after{content:"";position:absolute;inset:0;z-index:30;pointer-events:none;border-radius:2px;box-shadow:inset 0 0 0 1px ${edge},${sunk}}`;
}

/** Which light falls on the metal; inherited, so everything inside a lit plate shows the plate's light. */
const lightVars = (pool: string, unlit: string): string => `--silver-pool:${pool};--silver-unlit:${unlit}`;
const CARD = `${ROOT} [data-synth-card]`;
const HELD_CARD = `${ROOT} [data-lamp-selected]`;
/** How much more of the lamp the card of the instrument in hand takes than the plates around it. */
export const HELD_LIFT = 0.12;
/** The night metal of a plate, for elements the surface rules skip (a card can be a button). */
const plateMetal = (lift: number): string =>
  `background-image:linear-gradient(rgb(var(--hwl-wash-rgb)/${lift}),rgb(var(--hwl-wash-rgb)/${lift})),var(--silver-pool),${NIGHT_FLAKE_VEIL_LAYER},${FLAKE_IMAGE}!important;background-size:auto,auto,auto,160px 160px!important;background-attachment:scroll,fixed,scroll,scroll!important`;
/**
 * Night Colour, one idea: the room has one lamp, in the colour of the instrument in hand. What belongs to that instrument
 * stands in its beam (NIGHT_PLATE_POOL, never black): the editor column with the strip above the editor (`data-lit-plate`),
 * the synth editors, and the card of its synth in the browser (`data-lamp-selected`), which takes a little more light
 * (HELD_LIFT) and a rim in the lamp's colour. The other cards are on the shelf: a card that names its synth's category in
 * `data-lamp` glows in that category's own lamp, a card without one (a sample pack) takes the room's. Print marked
 * `data-lamp-print` and the tile `data-lamp-tile` take the colour of the lamp they stand under, so the name on a card, the
 * name in the editor and the light on both always agree. Color By palettes go by instrument number, which a synth type has
 * not: they colour the room's lamp, and shelf cards keep the category. `neutral` (Instrument Colors off): one neutral lamp.
 */
export function litPlateCss(neutral: boolean): string {
  const panel = panelCategoryColors(silverTheme('night'));
  const lamps = neutral ? [] : COLOUR_CATEGORIES.map((category) => {
    const [color] = panel[category];
    const { text, textSecondary, textMuted } = silverTheme('colour', color).colors;
    const vars = Object.entries({ ...lightRig(color), '--color-text': text, '--color-text-secondary': textSecondary, '--color-text-muted': textMuted });
    return `${CARD}[data-lamp=${category}]{${vars.map(([name, value]) => `${name}:${value}`).join(';')}}`;
  });
  const edge = synthCardStyle('var(--hwl-key)').boxShadow;
  return `/* Plates in the lamp's beam (litPlateCss). */
${ROOT} ${EDITORS},${EDITOR},${ROOT} [data-lit-plate],${CARD},${HELD_CARD}{${lightVars(NIGHT_PLATE_POOL, 'none')}}
${ROOT} [data-synth-browser-ground]{${lightVars(NIGHT_POOL, NIGHT_UNLIT)}}
${CARD}{${plateMetal(0)};background-color:var(--color-bg-secondary)!important;border-color:#000!important;color:var(--color-text)!important;box-shadow:${edge}!important}
${HELD_CARD}{${plateMetal(HELD_LIFT)};background-color:var(--color-bg-secondary)!important;border-color:var(--hwl-key)!important;color:var(--color-text)!important;box-shadow:${edge},0 0 0 1px var(--hwl-key),0 0 16px rgb(var(--hwl-wash-rgb)/.55)!important}
${lamps.join('\n')}
${ROOT} [data-lamp-print]{color:var(--hwl-key)!important}
${ROOT} [data-lamp-tile]{background-image:linear-gradient(to bottom right,var(--hwl-key),var(--hwl-rim))!important;color:#0b0b0e!important}`;
}

function lookCss(theme: Theme, rig: LightRig | null, worn: boolean, plates: string): string {
  const paint = (css: string): string => (worn ? scratched(css) : css);
  const vars = Object.entries(theme.colors)
    .filter((entry): entry is [string, string] => typeof entry[1] === 'string')
    .map(([key, value]) => `--color-${kebab(key)}:${value}!important`);
  // background-image only: each surface keeps its own background-color, so hover and active fills still work.
  const metal = paint(rig
    ? `background-image:var(--silver-pool),var(--silver-unlit),${NIGHT_FLAKE_VEIL_LAYER},${FLAKE_IMAGE};background-size:auto,auto,auto,160px 160px;background-attachment:fixed,fixed,scroll,scroll`
    : `background-image:${FLAKE_IMAGE},${SILVER_POOL},${SILVER_SHADE};background-size:160px 160px,auto,auto;background-attachment:scroll,fixed,fixed`);
  return `${ROOT}{${vars.join(';')};--color-tracker-cursor:${theme.colors.playbackCursor}!important;color-scheme:${rig ? 'dark' : 'light'}!important;${rig ? `${lightVars(NIGHT_POOL, NIGHT_UNLIT)};` : ''}${rig ? Object.entries({ ...rig, ...nightPaintVars(NIGHT_PAINT_ID) }).map(([name, value]) => `${name}:${value}`).join(';') : ''}}
${SURFACES},${MORE_SURFACES}{${metal}}
${INLINE_SURFACES}{${metal.replace(/;/g, '!important;')}!important}
${lcdCss(rig !== null)}
${silverVisualizerCss(rig !== null)}
${EDITOR},${ROOT} .synth-editor-container{${metal.replace(/;/g, '!important;')}!important;background-color:${rig ? '#0c0c0f' : DB303_SILVER_BASE}!important}
${ROOT} .synth-editor-container{border-color:${rig ? '#000' : '#85787d'}!important}
${plates}
${controlCss(rig !== null, worn)}`;
}

let current: Theme = silverTheme('day');
let currentLight: SilverLight = 'day';
let style: HTMLStyleElement | null = null;

/**
 * The lamp colour of the instrument-colour night: the colour the pattern grid and the instrument list give the selected
 * instrument (same table, so the same palette and the same on/off setting). Null is the neutral lamp: no instrument,
 * or Settings > Instrument Colors off (owner 2026-12-20: "neutral light while instrument colouring is off").
 */
export function instrumentLamp(): string | null {
  const id = useInstrumentStore.getState().currentInstrumentId;
  return (id !== null && instrumentColorTable(silverTheme('night'))?.[id]?.[0]) || null;
}

export function applySilverLook(light: SilverLight): void {
  if (!style) return;
  currentLight = light;
  const color = light === 'colour' ? instrumentLamp() : null;
  current = silverTheme(light, color);
  style.textContent = lookCss(current, light === 'day' ? null : lightRig(color), useThemeStore.getState().silverWornFinish, light === 'colour' ? litPlateCss(!useSettingsStore.getState().instrumentColors) : '');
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
        <linearGradient id="silver-night-cap" x1="0.5" y1="0.05" x2="0.5" y2="0.95">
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
    // The lamp follows Settings > Instrument Colors and Color By, like the pattern grid does.
    useSettingsStore.subscribe((state, previous) => {
      if (currentLight === 'colour' && useThemeStore.getState().currentThemeId.startsWith(SILVER_THEME_ID) && (state.instrumentColors !== previous.instrumentColors || state.instrumentColorMode !== previous.instrumentColorMode)) applySilverLook('colour');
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
