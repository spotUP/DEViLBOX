/**
 * Format themes — per-format editor looks layered on the theme store.
 *
 * Pure module (no DOM, no store import). A format theme is an OVERLAY on the
 * user's theme: it names the roles it changes and the resolver fills the rest
 * from the platform theme, then the user's theme, then Modern. The result is an
 * ordinary `Theme`, so every consumer of `useThemeStore.getCurrentTheme()`,
 * the CSS variables and the pattern renderer snapshot get it with no second
 * system.
 *
 * The registry data is generated from the mockup palette sheet by
 * tools/gen-format-themes.ts (owner 2026-12-07: wire every palette). Mapping:
 * thoughts/shared/design/editor-palettes/app-wiring.md. Design and gap list:
 * thoughts/shared/design/editor-palettes/app-theme-requirements.md
 */

import type { ThemeSnapshot } from '@engine/renderer/worker-types';
import type { Theme, ThemeColors } from './useThemeStore';
import { FORMAT_THEME_PALETTES } from '@generated/formatThemePalettes';
import { BORDER_CONTRAST, fit, MUTED_CONTRAST, readableColors, TEXT_CONTRAST } from './themeContrast';
import { contrastRatio } from '@/components/ui/controlColor';
import { fitFlipped, flipColor, flipRegions, modeFlips, seatsOf, type ThemeMode } from './themeMode';
import { DEVICE_LOOKS } from './deviceLooks';
import { isHardcoreThemeId } from '@/lib/persistence/migrations/themeHardcoreV1';
import { withCardLooks } from './cardLooks';
import { pt23LookFormats, withPt23Layout } from './pt23Look';
import { SYSTEM_PRESETS } from '@constants/systemPresets';
import { FILE_ID_TO_ENUM } from '@/lib/import/formats/FurnaceSongParser';

/** The 17 pattern-editor roles of thoughts/shared/design/editor-palettes/palettes.json (schema 3). */
export type FormatThemeRole =
  | 'rowBg' | 'rowAltBg' | 'rowAltBg2'
  | 'cursorRowBg' | 'cursorRowText' | 'cursorBg' | 'cursorText'
  | 'note' | 'instrument' | 'volume' | 'effect' | 'effectParam'
  | 'rowNumber' | 'rowNumberBeat' | 'separator'
  | 'channelHeaderBg' | 'channelHeaderText';

type ColorKey = { [K in keyof ThemeColors]-?: string extends NonNullable<ThemeColors[K]> ? K : never }[keyof ThemeColors];

/** Which theme tokens each palette role writes. */
export const FORMAT_ROLE_TOKENS: Record<FormatThemeRole, readonly ColorKey[]> = {
  rowBg: ['trackerRowEven', 'trackerRowOdd'],
  rowAltBg: ['trackerRowHighlight'],
  rowAltBg2: ['trackerRowHighlight2'],
  cursorRowBg: ['trackerRowCurrent'],
  cursorRowText: ['currentRowText', 'trackerCursorRowText'],
  cursorBg: ['trackerRowCursor', 'trackerCursorBg'],
  cursorText: ['trackerCursorText'],
  note: ['cellNote', 'trackerNote'],
  instrument: ['cellInstrument'],
  volume: ['cellVolume'],
  effect: ['cellEffect'],
  effectParam: ['trackerEffectParam'],
  rowNumber: ['trackerLineNumber'],
  rowNumberBeat: ['trackerLineNumberBeat'],
  separator: ['trackerBorder'],
  channelHeaderBg: ['trackerHeaderBg'],
  channelHeaderText: ['trackerHeaderText'],
};

/** Handheld device case drawn around the editor (mockup `device` key). */
export type FormatThemeDevice = 'dmg' | 'cgb' | 'gba' | 'wsw' | 'lynx' | 'pkm';

/** Surface treatments the mockup uses beyond flat colours (its CSS classes). */
export type FormatThemeTreatment =
  | 'strict'      // fixed hardware palette: no blended or opacity shades
  | 'bevelTopRight' // OctaMED v4 bevel: light top and right, dark bottom and left, 2 px sides
  | 'flat'        // no bevels, no shadows
  | 'pixelGrid'   // one virtual screen pixel of --ft-px CSS px: the whole page zoomed by that integer (card-look.css)
  | 'bevel'       // raised buttons
  | 'panelBevel'  // the whole ProTracker 2.3 look (src/styles/pt23-look.css); the mock's `panelBevel` key is `panelFrame` here
  | 'panelFrame'  // 2px bevel frame on the pattern, the side lists and the scopes (--ft-panel-light / --ft-panel-dark)
  | 'panelGap'    // gap colour between the framed panels (--ft-panel-gap)
  | 'listSel'     // selected and hovered list line in the editor's own colours (--ft-list-sel, --ft-list-sel-text)
  | 'barBevel'    // 1px raised bevel on every bar (--ft-bar-light / --ft-bar-dark); the mock's `barBevel`
  | 'chromeBlock' // the mock's `cb`: value fields and lit buttons on the panel colour, side lists on the pattern colours
  | 'insetInput'  // sunken inputs
  | 'darkInput'
  | 'vector'      // vector screen: transparent fills, glowing strokes
  | 'echo'        // half-bright glyph copy one pixel right
  | 'textShadow'  // one pixel drop shadow on panel text
  | 'lcdGhost'    // LCD ghosting on glyphs
  | 'dotMatrix'   // pixel-grid overlay on the screen
  | 'cursorOutline' // pattern cursor cell is an outline box, no fill
  | 'pixelFont' // the look's bitmap font at its native cell (size pin in index.css, src/stores/cardLooks.ts)
  | 'buttonFace' // buttons in the editor's own face, border and text colours
  | 'labelText' // field labels in the editor's label colour
  | 'caseTrim'  // hardware case details behind the bars and on the screens (--ft-case-top / -front, --ft-screen-trim / -frame)
  | 'sideList'; // order and instrument lists in the editor's list colours

/** Everything a format theme carries that is not a colour token. */
export interface FormatThemeLayers {
  device?: FormatThemeDevice;
  treatments?: readonly FormatThemeTreatment[];
  /** Fixed hardware palette. Derived shades snap to the nearest entry. */
  palette?: readonly string[];
  /** Bitmap font: family name and its fixed cell height in pixels. */
  /** `url`: font file for the pattern renderer worker, which cannot see document fonts. */
  /** `rowPx`: pattern row height at scale 1; else the renderer's 24. */
  /** `big`: the same face redrawn at twice the resolution (em = 2 x cellPx font pixels), for text at 2x. */
  font?: { family: string; cellPx: number; rowPx?: number; uppercase?: boolean; url?: string; big?: { family: string; url: string } };
  /** Extra CSS custom properties (device case, lens, buttons, bevel, glow ...). Keys start with `--ft-`. */
  cssVars?: Readonly<Record<`--ft-${string}`, string>>;
  /** Platform logos shown at the right side of the FT2 toolbar (PlatformLogos.tsx), from the design card (public/images/platform-logos). */
  logos?: readonly string[];
  /** Row number format of the pattern grid (design card `grid`); else the user's hex/decimal setting. */
  rowNumber?: 'hex2' | 'dec2' | 'dec3' | 'hex4';
  /** Pattern text colour per row by distance from the current row (design card `grad`). */
  rowGrad?: readonly string[];
}

export interface FormatThemeDescriptor {
  /** Key into `registry.platforms` for the shared platform look. */
  platform?: string;
  /** Where unset roles come from. Default 'platform' (then user theme, then Modern). */
  fallback?: 'platform' | 'user' | 'modern';
  roles?: Partial<Record<FormatThemeRole, string | null>>;
  /** Measured panel chrome of the original editor (palettes.json `chrome`). Unset: channelHeaderBg / channelHeaderText stand in. */
  chrome?: { panel?: string; bevelLight?: string; bevelDark?: string; text?: string };
  /** Direct token overrides for chrome and instrument editors (panels, text, accents, graphs, knobs). */
  colors?: Partial<ThemeColors>;
  layers?: FormatThemeLayers;
}

export interface FormatThemeRegistry {
  /** Keyed by lower-case format id (FORMAT_REGISTRY key of the source file name, else `activeFormatId`, else `songFormat`). */
  formats: Record<string, FormatThemeDescriptor>;
  platforms: Record<string, FormatThemeDescriptor>;
}

/** Keyed by lower-case FORMAT_REGISTRY key (file-name detection), one platform entry per original editor. */
export const formatThemeRegistry: FormatThemeRegistry = withPt23Layout(withCardLooks({
  formats: { ...FORMAT_THEME_PALETTES.formats, ...DEVICE_LOOKS.formats },
  platforms: { ...FORMAT_THEME_PALETTES.platforms, ...DEVICE_LOOKS.platforms },
}));

const pt23Registry = pt23LookFormats(formatThemeRegistry);
/** Registry for `resolveTheme`: ProTracker 2.3 songs sit on the layout card. */
export const pt23LookRegistry = (): FormatThemeRegistry => pt23Registry;


export interface FormatThemeSelection {
  formatThemesEnabled: boolean;
  activeFormatKeys: readonly string[] | null;
}

/** Registry key (lower case) of the loaded song's format theme, ignoring the flag and the user's override. */
export function activeFormatThemeKey(
  activeFormatKeys: readonly string[] | null,
  registry: FormatThemeRegistry = formatThemeRegistry,
): string | undefined {
  return activeFormatKeys?.map((k) => k.toLowerCase()).find((k) => registry.formats[k]);
}

function descriptorColors(d: FormatThemeDescriptor): Partial<ThemeColors> {
  const out: Partial<ThemeColors> = {};
  for (const [role, value] of Object.entries(d.roles ?? {}) as [FormatThemeRole, string | null | undefined][]) {
    if (value == null) continue;
    for (const token of FORMAT_ROLE_TOKENS[role]) out[token] = value;
  }
  Object.assign(out, chromeColors(d));
  for (const [key, value] of Object.entries(d.colors ?? {})) {
    if (value != null) (out as Record<string, unknown>)[key] = value;
  }
  return out;
}

/**
 * Chrome tokens (bars, panels, borders, text, accent, VU) from the palette, so
 * every token-class component follows the format with no per-component code.
 * Panel shades need both a panel and a text colour; without the pair the user's chrome stays.
 */
function chromeColors(d: FormatThemeDescriptor): Partial<ThemeColors> {
  const out: Partial<ThemeColors> = {};
  const hex = (v: string | null | undefined) => (v && /^#[0-9a-f]{6}$/i.test(v) ? v : undefined);
  const snap = (v: string) => snapToPalette(v, d.layers?.palette);
  const rawPanel = hex(d.chrome?.panel) ?? hex(d.roles?.channelHeaderBg);
  const panel = rawPanel && floorSurface(rawPanel, PANEL_FLOOR);
  const text = hex(d.chrome?.text) ?? hex(d.roles?.channelHeaderText);
  if (panel && text && panel.toLowerCase() !== text.toLowerCase()) {
    out.bg = snap(lightenHex(panel, -16));
    out.bgSecondary = panel;
    out.bgTertiary = snap(lightenHex(panel, 12));
    out.bgHover = snap(lightenHex(panel, 28));
    out.bgActive = snap(lightenHex(panel, 40));
    const edge = tonalBevel(panel);
    out.border = edge.dark;
    out.borderLight = edge.light;
    out.panelShadow = out.border;
    out.text = text;
    out.textSecondary = text;
    const [p, t] = [rgb(panel), rgb(text)];
    // Muted text: two thirds text, one third panel, stepped toward the text until it reads at 4.5:1 on the panel (disabled labels stay legible).
    const mix = (w: number) => snap(`#${t.map((c, i) => Math.round(c * w + p[i] * (1 - w)).toString(16).padStart(2, '0')).join('')}`);
    out.textMuted = [8, 9, 10, 11, 12].map((n) => mix(n / 12)).find((c) => contrastRatio(c, panel) >= TEXT_CONTRAST) ?? text;
  }
  const caret = hex(d.roles?.cursorBg);
  if (caret) {
    out.vuMeter = caret;
    if (caret.toLowerCase() !== panel?.toLowerCase()) {
      out.accent = caret;
      out.accentGlow = `rgba(${rgb(caret).join(', ')}, 0.25)`;
      const caretText = hex(d.roles?.cursorText);
      if (caretText) out.textInverse = caretText;
    }
  }
  return out;
}

/** Format-palette colour for a format-editor column; undefined when no format palette is active (the column keeps its own colour). */
export function formatColumnColor(theme: Theme, column: { key: string; type: string }): string | undefined {
  const f = theme.formatColors;
  if (!f) return undefined;
  if (column.type === 'note') return f.trackerNote;
  if (/^ins/i.test(column.key)) return f.cellInstrument;
  if (/^vol/i.test(column.key)) return f.cellVolume ?? f.cellEffect;
  return f.cellEffect;
}

/** Muted text of a format look (disabled labels, hints) reads at body-text contrast on its panel: the shared pass only holds it to 3:1, and the final panel can differ from the one chromeColors fitted it to. */
function mutedReads<T extends Pick<ThemeColors, 'text' | 'textMuted' | 'bgSecondary'>>(colors: T, palette?: readonly string[]): T {
  return { ...colors, textMuted: fit(colors.textMuted, [colors.bgSecondary], TEXT_CONTRAST, palette, colors.text) };
}

let memo: { user: Theme; modern: Theme; descriptor: FormatThemeDescriptor; platform: FormatThemeDescriptor | undefined; result: Theme } | null = null;

/**
 * Resolve the theme to show: format theme, platform theme, user theme, Modern.
 * Returns `user` itself (same object) when format themes are off, the format
 * has no entry, so the look is untouched.
 */
export function resolveTheme(
  user: Theme,
  modern: Theme,
  selection: FormatThemeSelection,
  registry: FormatThemeRegistry = formatThemeRegistry,
): Theme {
  if (!selection.formatThemesEnabled) return user;
  const key = activeFormatThemeKey(selection.activeFormatKeys, registry);
  if (key === undefined) return user;
  const descriptor = registry.formats[key];
  const fallback = descriptor.fallback ?? 'platform';
  const platform = fallback === 'platform' && descriptor.platform ? registry.platforms[descriptor.platform] : undefined;

  // One-slot memo: consumers call getCurrentTheme() in selectors and need a stable object.
  if (memo && memo.user === user && memo.modern === modern && memo.descriptor === descriptor && memo.platform === platform) {
    return memo.result;
  }
  const base = fallback === 'modern' ? modern : user;
  const ownColors = { ...(platform ? descriptorColors(platform) : {}), ...descriptorColors(descriptor) };
  const formatColors = floorChrome(ownColors);
  const layers = { ...platform?.layers, ...descriptor.layers };
  // A format palette lands on tokens Modern chose for its own panels (status colours, hover shades): fit them to these panels.
  const merged = { ...modern.colors, ...base.colors, ...formatColors };
  // Only a look with its own chrome gets the floor; a plain user theme stays as the user set it.
  const colors = formatColors.bgSecondary
    ? mutedReads(readableColors(keepFieldStep(readableColors(floorChrome(merged), layers.palette)), layers.palette), layers.palette)
    : readableColors(merged, layers.palette);
  const result: Theme = {
    ...base,
    id: user.id,
    name: user.name,
    colors,
    formatColors,
    layers: tonalLayers(layers, colors, ownColors.bgSecondary),
  };
  memo = { user, modern, descriptor, platform, result };
  return result;
}

function rgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  return [parseInt(h.substring(0, 2), 16), parseInt(h.substring(2, 4), 16), parseInt(h.substring(4, 6), 16)];
}

/** Add a flat amount to each RGB channel of a hex color. */
export function lightenHex(hex: string, add: number): string {
  return `#${rgb(hex).map((c) => Math.max(0, Math.min(255, c + add)).toString(16).padStart(2, '0')).join('')}`;
}

/**
 * Owner 2026-12-16 (THEME-BEVEL-TONE): a bevel is the tone of the surface it sits on, highlight 12% toward white,
 * shadow 30% toward black, in every look. Fixed greys on a darker panel read as foreign.
 * THEME-PANEL-FLOOR: each edge sits at least BEVEL_MIN_EDGE per channel from the surface, so both tones show on a dark panel.
 */
export const BEVEL_MIN_EDGE = 0x30;
/**
 * RETRO-THEMES-ROUND-3 (2026-12-27): a surface closer to white than this has no room for a highlight (measured: the light
 * edge was the face itself, 1.0:1, on the white buttons of OpenMPT, Vortex Tracker II, Aegis Sonix and TFMX 7-voice).
 * Its light edge is then 12% toward black, above the 30% shadow, as TFMX draws its white buttons (#bbbbbb over #000000).
 */
export const BEVEL_NO_HIGHLIGHT_ROOM = BEVEL_MIN_EDGE / 4;
export function tonalBevel(surface: string, panel?: string): { light: string; dark: string } {
  const toHex = (v: number[]) => `#${v.map((c) => Math.round(c).toString(16).padStart(2, '0')).join('')}`;
  const c = rgb(surface);
  const noRoom = 255 - Math.max(...c) < BEVEL_NO_HIGHLIGHT_ROOM;
  // GREY-LOOKS-TINT-ALL (owner 2026-12-27): the shades of a white face on a coloured panel were neutral grey (Aegis Sonix
  // #e0e0e0 / #b3b3b3 on #0000aa). They go toward the panel instead of toward black, far enough to count as tinted.
  if (noRoom && panel && spread(surface) < TINTED && spread(panel) >= TINTED) {
    const toward = (w: number) => toHex(c.map((x, i) => x + (rgb(panel)[i] - x) * w));
    // The audit measures an edge on its brightest channel, and toward a blue panel that channel moves least: at 0.55 the
    // dark edge #7373d0 stood 47 from the face, one under BEVEL_MIN_EDGE. 0.6 gives #6666cc, 51 off.
    return { light: toward(0.3), dark: toward(0.6) };
  }
  return {
    light: toHex(c.map((x) => (noRoom ? x * 0.88 : Math.min(255, Math.max(x + (255 - x) * 0.12, x + BEVEL_MIN_EDGE))))),
    dark: toHex(c.map((x) => Math.max(0, Math.min(x * 0.7, x - BEVEL_MIN_EDGE)))),
  };
}

/**
 * Owner 2026-12-16 (THEME-PANEL-FLOOR): chrome (bars, toolbars, side panels, buttons) never sits below a floor, measured on
 * the brightest channel so a tinted panel keeps its tint. The pattern grid draws from the tracker row tokens and keeps the
 * look's own black. Buttons and fields sit SURFACE_STEP above their panel unless the look sets them clearly apart.
 */
export const PANEL_FLOOR = 0x3a;
export const CHROME_FLOOR = 0x2a;
export const SURFACE_STEP = 12;
/** Owner 2026-12-16 (GTU-CONTROL-LIFT): on dark chrome a 12 step does not read; controls on a panel below DARK_CHROME step DARK_SURFACE_STEP. */
export const DARK_CHROME = 0x60;
export const DARK_SURFACE_STEP = 20;
export const surfaceStep = (panel: string) => (brightest(panel) < DARK_CHROME ? DARK_SURFACE_STEP : SURFACE_STEP);
export const brightest = (hex: string) => Math.max(...rgb(hex));
export function floorSurface(hex: string, floor: number = PANEL_FLOOR): string {
  const m = brightest(hex);
  return m < floor ? lightenHex(hex, floor - m) : hex;
}
/** `ownPanel` is the look's panel before the floor lifted it: a face that was not darker than that stays above the lifted panel (owner 2026-12-20). */
export function stepAbove(face: string, panel: string, ownPanel?: string): string {
  const f = floorSurface(face);
  const d = brightest(f) - brightest(panel);
  const step = surfaceStep(panel);
  const raised = ownPanel !== undefined && brightest(face) >= brightest(ownPanel);
  return (raised ? d : Math.abs(d)) < step ? lightenHex(f, step - d) : f;
}

/** Fields (bgTertiary) a visible step off the panel, on the side where the text still reads. */
function keepFieldStep<T extends Pick<ThemeColors, 'bgSecondary' | 'bgTertiary' | 'text'>>(c: T): T {
  const d = brightest(c.bgTertiary) - brightest(c.bgSecondary);
  const step = surfaceStep(c.bgSecondary);
  if (Math.abs(d) >= step) return c;
  const up = lightenHex(c.bgTertiary, step - d);
  const down = lightenHex(c.bgTertiary, -step - d);
  const reads = (s: string) => contrastRatio(c.text, s) >= TEXT_CONTRAST;
  return { ...c, bgTertiary: reads(up) || !reads(down) ? up : down };
}

/** The floor on the merged chrome tokens: a look's own colour overrides land here too. */
export function floorChrome<T extends Partial<ThemeColors>>(c: T): T {
  const out = { ...c };
  const hex = (v: string | undefined): v is string => !!v && /^#[0-9a-f]{6}$/i.test(v);
  // A tinted surface can pass the channel floor and still be too dark for the black bevel edge to show on it.
  const edgeReads = (v: string) => {
    while (contrastRatio('#000000', v) < BORDER_CONTRAST && brightest(v) < 255) v = lightenHex(v, 1);
    return v;
  };
  if (hex(out.bg)) out.bg = edgeReads(floorSurface(out.bg, CHROME_FLOOR));
  if (hex(out.bgSecondary)) {
    out.bgSecondary = edgeReads(floorSurface(out.bgSecondary, PANEL_FLOOR));
    if (hex(out.bgTertiary)) out.bgTertiary = edgeReads(stepAbove(out.bgTertiary, out.bgSecondary));
  }
  return out;
}

const HEX_COLOR = /^#[0-9a-f]{6}$/i;
/** Channel spread from which a surface counts as coloured, not grey. */
export const TINTED = 0x30;
const spread = (hex: string) => Math.max(...rgb(hex)) - Math.min(...rgb(hex));
const lum = (hex: string) => rgb(hex).reduce((a, b) => a + b, 0);

/**
 * Every bevel pair of the look (buttons and fields, panel frame, bars) re-derived from its surface by tonalBevel.
 * A pair kept only for direction: a sunken pair (light edge darker) stays sunken, a flat pair (one colour) stays flat.
 */
/** A selected list line must stand this far from the list it lies on (measured: under it the bar is lost in 26 looks). */
export const LIST_SEL_APART = 1.5;
/**
 * Owner 2026-12-27 (SEQ-SELECTED-ROW-LOOK): the selected line of the order list and the instrument list is the
 * pattern edit-row bar, not the accent (the accent is fitted as text on the panel, so as a fill it goes near black).
 * Undefined when the bar does not stand LIST_SEL_APART from a list background or no text reads on it at TEXT_CONTRAST.
 */
export function listSelection(c: Partial<ThemeColors>, listBgs: readonly (string | undefined)[]): { bg: string; text: string } | undefined {
  const bg = c.trackerRowCurrent;
  if (!bg || !HEX_COLOR.test(bg)) return undefined;
  if (listBgs.some((l) => !l || !HEX_COLOR.test(l) || contrastRatio(bg, l) < LIST_SEL_APART)) return undefined;
  const text = [c.trackerCursorRowText, c.currentRowText, c.text, c.textInverse].find((t) => t && HEX_COLOR.test(t) && contrastRatio(t, bg) >= TEXT_CONTRAST);
  return text ? { bg, text } : undefined;
}

function tonalLayers(layers: FormatThemeLayers, colors: Partial<ThemeColors>, ownPanel?: string): FormatThemeLayers {
  const v = layers.cssVars;
  const panel = colors.bgSecondary;
  if (!v || !panel || !HEX_COLOR.test(panel)) return layers;
  const out: Record<`--ft-${string}`, string> = { ...v };
  const side = v['--ft-side-bg'];
  if (side && HEX_COLOR.test(side)) {
    // The floor keeps a tint but a black or grey list has none: lifted, it stood neutral grey in a coloured panel
    // (owner 2026-12-27, Delta Music 2: "grey bg should match the blue theme"). Such a list takes the panel colour.
    const lifted = floorSurface(side);
    const swap = lifted !== side && spread(lifted) < TINTED && spread(panel) >= TINTED;
    out['--ft-side-bg'] = swap ? panel : lifted;
    const sideText = v['--ft-side-text'];
    if (swap && sideText && HEX_COLOR.test(sideText)) out['--ft-side-text'] = fit(sideText, [panel], TEXT_CONTRAST, layers.palette, colors.text ?? sideText);
  }
  const btnBg = v['--ft-btn-bg'] && HEX_COLOR.test(v['--ft-btn-bg']) ? stepAbove(v['--ft-btn-bg'], panel, ownPanel && HEX_COLOR.test(ownPanel) ? ownPanel : undefined) : undefined;
  if (btnBg) out['--ft-btn-bg'] = btnBg;
  // The panel may have been lifted under the label colour the look chose: keep the label readable on it.
  const label = v['--ft-label-text'];
  if (label && HEX_COLOR.test(label)) out['--ft-label-text'] = fit(label, [panel], TEXT_CONTRAST, undefined, colors.text ?? label);
  // THEME-GRID-CONTRAST: the scope trace reads at 3:1 on what it is drawn over (the framed panel, else the pattern rows).
  const scope = v['--ft-scope-trace'];
  const scopeBg = layers.treatments?.includes('panelFrame') ? panel : colors.trackerRowEven;
  if (scope && HEX_COLOR.test(scope) && scopeBg && HEX_COLOR.test(scopeBg)) out['--ft-scope-trace'] = fit(scope, [scopeBg], MUTED_CONTRAST, layers.palette);
  // Selected list line: the pattern edit-row bar when it shows on both lists; else the stylesheet keeps the accent pair.
  const sel = listSelection(colors, [out['--ft-side-bg'] ?? panel, colors.trackerRowEven]);
  delete out['--ft-row-sel'];
  delete out['--ft-row-sel-text'];
  if (sel) Object.assign(out, { '--ft-row-sel': sel.bg, '--ft-row-sel-text': sel.text });
  const surfaces = { bevel: btnBg ?? panel, panel, bar: panel };
  for (const [name, surface] of Object.entries(surfaces)) {
    const light = v[`--ft-${name}-light`], dark = v[`--ft-${name}-dark`];
    if (!light || !dark || !HEX_COLOR.test(light) || !HEX_COLOR.test(dark) || light.toLowerCase() === dark.toLowerCase()) continue;
    const edge = tonalBevel(surface, name === 'bevel' ? panel : undefined);
    const sunken = lum(light) < lum(dark);
    out[`--ft-${name}-light`] = sunken ? edge.dark : edge.light;
    out[`--ft-${name}-dark`] = sunken ? edge.light : edge.dark;
  }
  return { ...layers, cssVars: out };
}

let modeMemo: { theme: Theme; mode: ThemeMode; result: Theme } | undefined;

/**
 * `theme` (a user theme or a resolved format theme) in dark or light mode; see ./themeMode.ts.
 * Returns `theme` itself when the mode is `original` or the theme is already in it.
 * One-slot memo: consumers call getCurrentTheme() in selectors and need a stable object.
 */
export function themeInMode(theme: Theme, mode: ThemeMode): Theme {
  const flips = modeFlips(theme.colors, mode);
  if (!flips.chrome && !flips.grid) return theme;
  const seats = seatsOf(theme.colors);
  if (modeMemo && modeMemo.theme === theme && modeMemo.mode === mode) return modeMemo.result;
  const colors = fitFlipped(flipRegions(theme.colors, flips, seats));
  let layers = theme.layers;
  if (layers) {
    // The look's own chrome variables follow the chrome, then the bevels are re-derived from the new panel.
    // A `-bg` variable is a surface whatever its lightness: a black sample screen slides with the panels, it is not mirrored to white as text.
    const screen = seats.chrome.slide ? { ...seats.chrome, text: Infinity } : seats.chrome;
    const cssVars = layers.cssVars && flips.chrome
      ? Object.fromEntries(Object.entries(layers.cssVars).map(([name, value]) => [name, flipColor(value, name.endsWith('-bg') ? screen : seats.chrome)])) as FormatThemeLayers['cssVars']
      : layers.cssVars;
    // A derived colour is off the hardware palette by definition: no palette snapping in the generated variant.
    layers = tonalLayers({ ...layers, cssVars, palette: undefined, rowGrad: flips.grid ? layers.rowGrad?.map((c) => flipColor(c, seats.grid)) : layers.rowGrad }, colors);
  }
  const result: Theme = { ...theme, colors, formatColors: theme.formatColors && flipRegions(theme.formatColors, flips, seats), layers };
  modeMemo = { theme, mode, result };
  return result;
}

/** Nearest palette entry by RGB distance; `color` itself when there is no palette. */
export function snapToPalette(color: string, palette: readonly string[] | undefined): string {
  if (!palette?.length || !color.startsWith('#')) return color;
  const [r, g, b] = rgb(color);
  let best = palette[0];
  let bestDistance = Infinity;
  for (const entry of palette) {
    const [pr, pg, pb] = rgb(entry);
    const distance = (r - pr) ** 2 + (g - pg) ** 2 + (b - pb) ** 2;
    if (distance < bestDistance) { best = entry; bestDistance = distance; }
  }
  return best;
}

/** Raised edge of the edit-row bar: the look's bar bevel, else its panel or button bevel; none in a flat look. */
function rowBevel(theme: Theme): ThemeSnapshot['rowBevel'] {
  const { treatments = [], cssVars = {} } = theme.layers ?? {};
  const pair = (name: string) => {
    const light = cssVars[`--ft-${name}-light`];
    const dark = cssVars[`--ft-${name}-dark`];
    return light && dark ? { light, dark } : undefined;
  };
  const bar = pair('bar');
  if (bar) return bar;
  if (treatments.includes('flat')) return undefined;
  if (treatments.includes('panelFrame') && pair('panel')) return pair('panel');
  const bevel = treatments.includes('bevel') && pair('bevel');
  if (bevel) return treatments.includes('bevelTopRight') ? { ...bevel, topRight: true } : bevel;
  return treatments.includes('panelBevel') || theme.colors.buttonStyle === 'beveled'
    ? { light: theme.colors.borderLight, dark: theme.colors.border } : undefined;
}

/** The colours the WebGL pattern renderer worker receives, from a resolved theme. */
export function themeSnapshot(theme: Theme): ThemeSnapshot {
  const c = theme.colors;
  // A caret in the bar's own colour vanishes on it (card looks set cursorBg = cur): draw it inverse, bar text on bar colour.
  const barText = c.trackerCursorRowText ?? c.text;
  const caretOnBar = (c.trackerCursorBg ?? c.accent).toLowerCase() === c.trackerRowCurrent.toLowerCase()
    && barText.toLowerCase() !== c.trackerRowCurrent.toLowerCase();
  return {
    accent:              c.accent,
    accentSecondary:     c.accentSecondary,
    accentGlow:          c.accentGlow,
    rowCurrent:          c.trackerRowCurrent,
    rowBevel:            rowBevel(theme),
    bg:                  c.trackerRowEven,
    rowNormal:           c.trackerRowOdd,
    rowHighlight:        c.trackerRowHighlight,
    rowSecondaryHighlight: c.trackerRowHighlight2 ?? snapToPalette(lightenHex(c.trackerRowHighlight, 20), theme.layers?.palette),
    border:              c.border,
    trackerBorder:       c.trackerBorder,
    textNote:            c.trackerNote ?? c.textSecondary,
    textNoteActive:      c.text,
    textMuted:           c.cellEmpty,
    textInstrument:      c.cellInstrument,
    textVolume:          c.cellVolume,
    textEffect:          c.cellEffect,
    cursorBg:            caretOnBar ? barText : c.trackerCursorBg,
    // A caret left on the accent is a solid block: its glyph takes the inverse text (held to 4.5 on accent by CONTRAST_RULES).
    cursorText:          caretOnBar ? c.trackerRowCurrent : c.trackerCursorText ?? (c.trackerCursorBg ? undefined : c.textInverse),
    cursorRowText:       c.trackerCursorRowText,
    textEffectParam:     c.trackerEffectParam,
    font:                theme.layers?.font && { family: theme.layers.font.family, sizePx: GRID_CELL_UNITS, cellPx: theme.layers.font.cellPx, rowPx: gridRowUnits(theme.layers.font), url: theme.layers.font.url, big: theme.layers.font.big },
    cursorOutline:       theme.layers?.treatments?.includes('cursorOutline'),
    lineNumber:          c.trackerLineNumber ?? c.textMuted,
    lineNumberHighlight: c.trackerLineNumberBeat ?? c.accentSecondary,
    lineNumberBg:        theme.layers?.cssVars?.['--ft-num-bg'],
    rowNumber:           theme.layers?.rowNumber,
    rowGrad:             theme.layers?.rowGrad,
    selection:           c.accentGlow,
    bookmark:            c.warning,
  };
}

/** Colours for canvas-drawn instrument views (envelopes, waves, tables, knobs). */
export function instrumentGraphColors(theme: Theme): {
  bg: string; line: string; fill: string; grid: string; knobBody: string; knobIndicator: string;
} {
  const c = theme.colors;
  return {
    bg: c.graphBg ?? c.bgTertiary,
    line: c.graphLine ?? c.accent,
    fill: c.graphFill ?? c.accentGlow,
    grid: c.graphGrid ?? c.border,
    knobBody: c.knobBody ?? c.bgSecondary,
    knobIndicator: c.knobIndicator ?? c.accent,
  };
}

/** Optional theme tokens and the CSS variable each one sets (removed when unset, so `var(--x, fallback)` works). */
export const OPTIONAL_COLOR_VARS = {
  trackerRowHighlight2: '--color-tracker-row-highlight-2',
  trackerCursorText: '--color-tracker-cursor-text',
  trackerNote: '--color-tracker-note',
  trackerEffectParam: '--color-tracker-effect-param',
  trackerLineNumber: '--color-tracker-line-number',
  trackerLineNumberBeat: '--color-tracker-line-number-beat',
  trackerHeaderBg: '--color-tracker-header-bg',
  trackerHeaderText: '--color-tracker-header-text',
  graphBg: '--color-graph-bg',
  graphLine: '--color-graph-line',
  graphFill: '--color-graph-fill',
  graphGrid: '--color-graph-grid',
  knobBody: '--color-knob-body',
  knobIndicator: '--color-knob-indicator',
} as const satisfies Partial<Record<ColorKey, string>>;

/** Width of one pattern-grid character cell in layout units (the renderers' CHAR_WIDTH). */
export const GRID_CELL_UNITS = 10;

type GridFont = { cellPx: number; rowPx?: number };

/**
 * A bitmap grid font fills the character cell: the pattern is drawn at k * gridCellStep
 * (k = 1, 2, 3...), so a glyph is k * cellPx screen pixels, a whole number. 0 = no bitmap font.
 */
export function gridCellStep(font: GridFont | undefined): number {
  return font ? font.cellPx / GRID_CELL_UNITS : 0;
}

/** The font's row height in layout units: rowPx screen pixels at k = 1. */
export function gridRowUnits(font: GridFont | undefined): number | undefined {
  return font?.rowPx === undefined ? undefined : font.rowPx / gridCellStep(font);
}

/** The renderer's row height in layout units when the look sets none (the modern look). */
export const DEFAULT_GRID_ROW_UNITS = 24;

/**
 * Channel VU meter size factor for the look: the meter (28 x 208 units) is sized for the 24-unit row,
 * so it follows the look's row height. Modern look = 1; Topaz (10-unit row) = 10/24.
 */
export function vuMeterLookScale(font: GridFont | undefined): number {
  return (gridRowUnits(font) ?? DEFAULT_GRID_ROW_UNITS) / DEFAULT_GRID_ROW_UNITS;
}

/** Theme keys of a Furnace song's first chip. A Game Boy chip flagged CGB (`chipType` 1 or 2) gets `.cgb` first; a Game Boy chip beside a Game Boy Advance sample chip (Furnace's Game Boy Advance systems: GB + GBA_DMA 104 or GBA_MINMOD 105) gets the Game Boy Advance key first; an AY-3-8910 on the Vectrex clock (`clockSel=4`, 1.5 MHz) gets `.vectrex` first. */
export function furChipThemeKeys(chip: number | undefined, flags?: string, allChips?: readonly number[]): string[] {
  if (chip === undefined) return [];
  return [...(chip === 6 && allChips?.some((c) => c === 104 || c === 105) ? ['fur.chip104'] : []), ...(chip === 6 /* FurnaceDispatchPlatform.GB */ && /chipType=[12](\D|$)/.test(flags ?? '') ? ['fur.chip6.cgb'] : []), ...(chip === 17 /* FurnaceDispatchPlatform.AY */ && /clockSel=4(\D|$)/.test(flags ?? '') ? ['fur.chip17.vectrex'] : []), `fur.chip${chip}`];
}

/** Theme key of a system-preset song (it has no file): its chip's Furnace key, as a .fur song of that system gets. Null for the generic preset and presets with no Furnace system. */
export function systemPresetThemeKey(presetId: string): string | null {
  const chip = FILE_ID_TO_ENUM[SYSTEM_PRESETS.find((p) => p.id === presetId)?.fileID ?? 0];
  return chip === undefined ? null : furChipThemeKeys(chip)[0];
}

/**
 * Theme keys of the song's file name: `<key>.<extension>`, `<key>.<first name part>`, then the registry key
 * (one registry format can hold two editors, hvl: HivelyTracker and AHX). `key` is the name-only registry key.
 * `.ftm` is Face the Music by name alone; a song the Furnace loader parsed is a FamiTracker module
 * (the magic rule of FormatRegistry detectFormatFromContent, which the loader already applied).
 */
export function fileThemeKeys(key: string | undefined, fileName: string | null | undefined, furnaceLoaded: boolean): string[] {
  if (!key || !fileName) return [];
  const own = furnaceLoaded && key === 'faceTheMusic' ? 'famitracker' : key;
  const parts = (fileName.split('/').pop() ?? '').split('.');
  return [`${own}.${parts[parts.length - 1]}`, `${own}.${parts[0]}`, own];
}

/**
 * Order of a song's theme keys (first registry hit wins). The editor that wrote the file goes before the
 * sound chip: a FamiTracker module shows the FamiTracker card, not a chip card. Only the many-system
 * containers (`fur`, `vgm`) and a song with no file key are keyed by chip first.
 */
export function orderThemeKeys(chipKeys: readonly string[], headerKeys: readonly string[], fileKeys: readonly string[]): string[] {
  const own = fileKeys[fileKeys.length - 1]?.toLowerCase();
  return own === undefined || own === 'fur' || own === 'vgm'
    ? [...chipKeys, ...headerKeys, ...fileKeys]
    : [...headerKeys, ...fileKeys, ...chipKeys];
}

/**
 * Theme keys read from the song file's own header, for a registry format several editors write.
 * MOD: the 4-byte tag at 1080 (`mod.flt4`, Startrekker). XM: the first word of the 20-byte tracker
 * name at 38 (`xm.milkytracker`). MED: the 4-byte id at 0, `med.mmd0` (MED card) or, for MMD1 and
 * later, the plain `med` key (OctaMED card) so a `.mmd0` file name cannot pull an OctaMED song to MED.
 * S98: `s98.x1` when the tag block says `system=` Sharp X1 (the format also logs PC-88, PC-98 and MSX).
 * Same `<key>.<variant>` shape as the extension and prefix keys.
 */
export function headerThemeKeys(key: string | undefined, bytes: ArrayBuffer | null | undefined): string[] {
  // S98 v3 tag block (`[S98]` at the offset in header word 0x10): `system=` names the machine. v1 has a bare title there.
  if (key === 's98' && bytes && bytes.byteLength >= 0x14) {
    const tagAt = new DataView(bytes).getUint32(0x10, true);
    if (!tagAt || tagAt >= bytes.byteLength) return [];
    const tag = String.fromCharCode(...new Uint8Array(bytes, tagAt, Math.min(1024, bytes.byteLength - tagAt)));
    return /^(\xef\xbb\xbf)?\[S98\]/.test(tag) && /(?:^|\])system=.*x1/im.test(tag) ? ['s98.x1'] : [];
  }
  const at = key === 'mod' ? [1080, 4] : key === 'xm' ? [38, 20] : key === 'med' ? [0, 4] : undefined;
  if (!at || !bytes || bytes.byteLength < at[0] + at[1]) return [];
  const tag = String.fromCharCode(...new Uint8Array(bytes, at[0], at[1])).replace(/[^\x21-\x7e].*$/, '').toLowerCase();
  if (key === 'med') return tag === 'mmd0' ? ['med.mmd0'] : /^mmd[1-3]$/.test(tag) ? ['med'] : [];
  return tag ? [`${key}.${tag}`] : [];
}

/** The system logo files of a theme or look, or null when it has none and shows the DEViLBOX logo (PlatformLogos.tsx). */
export const systemLogosOf = (theme: { layers?: FormatThemeLayers }): readonly string[] | null =>
  theme.layers?.logos?.length ? theme.layers.logos : null;

/**
 * Whether a theme or look is a retro one: a format look drawn in its bitmap font (the `pixelFont`
 * treatment), or a hardcore skin. While one is active the DEViLBOX logo is drawn
 * as pixel art (DevilboxLogo.tsx: nav bar, about, tips, changelog); every other theme keeps the vector one.
 */
export const isRetroLook = (theme: { id?: string; layers?: FormatThemeLayers }): boolean =>
  Boolean(theme.layers?.treatments?.includes('pixelFont')) || isHardcoreThemeId(theme.id);
