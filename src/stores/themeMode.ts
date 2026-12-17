import { contrastRatio } from '@/components/ui/controlColor';
import { lchToHex, linearToLab, parse } from './instrumentCategoryColors';
import { BORDER_CONTRAST, fit, MUTED_CONTRAST, readableColors } from './themeContrast';
import type { ThemeColors } from './useThemeStore';

/**
 * Dark and light variants of every theme (owner 2026-12-17). A theme's own
 * palette is its native variant and is never changed: `original` (the default)
 * and the mode a theme already has return its colours untouched. The other
 * variant is generated here, one derivation for every theme:
 *
 *  1. OKLCH lightness of each colour is mirrored (`flipLightness`), hue and
 *     chroma kept (chroma only reduced until the colour fits sRGB).
 *  2. `readableColors` (the app's one contrast pass) fits what the mirror left unreadable.
 *
 * A theme has two regions with their own native mode, chrome (panels, text,
 * accents) and pattern grid (rows, cells): a look with white panels around a
 * black grid (FamiTracker) only gets its panels flipped for `dark`. Mid-grey
 * panels under dark text (ProTracker 2.3 and the other Amiga editors) are
 * already a dark-mode look and stay as designed (owner 2026-12-17).
 */
export type ThemeMode = 'original' | 'dark' | 'light';
export const THEME_MODES: readonly { value: ThemeMode; label: string }[] = [
  { value: 'original', label: 'As designed' },
  { value: 'dark', label: 'Dark' },
  { value: 'light', label: 'Light' },
];

/**
 * Mirror curve, its own inverse. Steeper than 1 - L so a dark theme's surfaces
 * (L 0.15..0.35) land near white (0.96..0.86), not on mid grey, and back.
 */
const CURVE = 1.5;
export const flipLightness = (L: number): number => (1 - Math.min(1, Math.max(0, L)) ** CURVE) ** (1 / CURVE);

const COLOR = /^(#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})|rgba?\(.*\))$/i;

const lightnessOf = (color: string): number => linearToLab(parse(color.trim()).rgb)[0];

/**
 * `color` at the mirrored lightness; hue, chroma and alpha kept. Anything that is not a colour comes back as is.
 * `seat` moves the surface side of a region after the mirror (see `seatOf`).
 */
export function flipColor(color: string, seat?: Seat): string {
  const source = color.trim();
  if (!COLOR.test(source)) return color;
  const { rgb, alpha } = parse(source);
  const [L, a, b] = linearToLab(rgb);
  const hue = Math.atan2(b, a) * 180 / Math.PI;
  let flipped = flipLightness(L);
  if (seat && Math.abs(flipped - seat.surface) < Math.abs(flipped - seat.text)) flipped = Math.min(1, Math.max(0, flipped + seat.shift));
  let hex: string | null = null;
  for (let chroma = Math.hypot(a, b); !hex && chroma > 0; chroma -= 0.004) hex = lchToHex(flipped, chroma, hue);
  hex ??= lchToHex(flipped, 0, 0) ?? source;
  if (alpha >= 1) return hex;
  if (source.startsWith('#')) return hex + Math.round(alpha * 255).toString(16).padStart(2, '0');
  return `rgba(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(', ')}, ${alpha})`;
}

/** Mirrored lightness of a region's surface and text, and how far its surfaces move to sit in the new mode. */
export interface Seat { surface: number; text: number; shift: number }
const DARK_SURFACE_MAX = 0.3;
const LIGHT_SURFACE_MIN = 0.88;
/**
 * Mid-grey panels mirror to mid grey (ProTracker 2.3: #787878 to #9a9a9a), which is neither mode. The colours on
 * the surface side of the region then move together, so the surface lands at the dark or light bound and the
 * steps between panels, borders and bevels stay.
 */
export function seatOf(surface: string, text: string): Seat {
  const s = flipLightness(lightnessOf(surface));
  const t = flipLightness(lightnessOf(text));
  const shift = t > s ? Math.min(0, DARK_SURFACE_MAX - s) : Math.max(0, LIGHT_SURFACE_MIN - s);
  return { surface: s, text: t, shift };
}

/** Tokens drawn in the pattern grid; every other colour token is chrome. */
const isGridKey = (key: string): boolean =>
  key.startsWith('tracker') || key.startsWith('cell') || key.startsWith('vuMeter') || key === 'currentRowText' || key === 'playbackCursor';
/** White piano keys stay white in both modes. */
const KEPT = new Set(['pianoKeyColors']);

const lighter = (a: string, b: string) => contrastRatio(a, '#000000') >= contrastRatio(b, '#000000');
const modeOf = (text: string, surface: string): 'dark' | 'light' => (lighter(text, surface) ? 'dark' : 'light');

export interface ModeFlips { chrome: boolean; grid: boolean }

/**
 * The mirror of LIGHT_SURFACE_MIN (0.31): a panel at or below it mirrors to a light surface. Over the 223 themes
 * the dark-chrome cluster ends at 0.306 and the designed mid-grey and coloured panels start at 0.315.
 */
const DARK_PANEL_MAX = flipLightness(LIGHT_SURFACE_MIN);

/**
 * A region not in `mode` yet. For `dark` only a light surface flips: dark text on a mid-grey panel
 * (ProTracker 2.3, #888888) is how those editors look in the dark and is never inverted. For `light`
 * only a clearly dark theme flips (its main panel `bg` at or below DARK_PANEL_MAX): mid-grey and
 * coloured panels, and the black grid they frame, are kept as designed.
 */
const outOfMode = (text: string, surface: string, mode: 'dark' | 'light', panel: string): boolean =>
  modeOf(text, surface) !== mode &&
  (mode === 'light' ? lightnessOf(panel) <= DARK_PANEL_MAX : lightnessOf(surface) >= LIGHT_SURFACE_MIN);

/** Which regions of `colors` are not in `mode` yet. */
export function modeFlips(colors: ThemeColors, mode: ThemeMode): ModeFlips {
  if (mode === 'original') return { chrome: false, grid: false };
  return {
    chrome: outOfMode(colors.text, colors.bg, mode, colors.bg),
    grid: outOfMode(colors.trackerNote ?? colors.cellNote, colors.trackerRowEven, mode, colors.bg),
  };
}

export interface Seats { chrome: Seat; grid: Seat }
export const seatsOf = (colors: ThemeColors): Seats => ({
  chrome: seatOf(colors.bg, colors.text),
  grid: seatOf(colors.trackerRowEven, colors.trackerNote ?? colors.cellNote),
});

/** The colour tokens of the flipped regions mirrored and seated; no contrast fit (see `fitFlipped`). Works on a partial set too. */
export function flipRegions<T extends Partial<ThemeColors>>(colors: T, flips: ModeFlips, seats: Seats): T {
  const out: Record<string, unknown> = { ...colors };
  for (const [key, value] of Object.entries(colors)) {
    const grid = isGridKey(key);
    if (KEPT.has(key) || !(grid ? flips.grid : flips.chrome)) continue;
    const seat = grid ? seats.grid : seats.chrome;
    if (typeof value === 'string') out[key] = flipColor(value, seat);
    else if (Array.isArray(value)) out[key] = value.map((v) => (typeof v === 'string' ? flipColor(v, seat) : v));
  }
  return out as T;
}

/** Step 2: the contrast pass, plus the two grid tokens its table does not hold. */
export function fitFlipped(colors: ThemeColors): ThemeColors {
  // A bevel edge mirrored to the wrong side of its panel (black to white on a light panel) may cross back here;
  // readableColors keeps a border on its side.
  const panels = [colors.bg, colors.bgSecondary, colors.bgTertiary];
  const out = readableColors({ ...colors, border: fit(colors.border, panels, BORDER_CONTRAST), borderLight: fit(colors.borderLight, panels, BORDER_CONTRAST) });
  const rows = [out.trackerRowEven, out.trackerRowOdd];
  out.cellAccent = fit(out.cellAccent, rows, MUTED_CONTRAST);
  out.cellSlide = fit(out.cellSlide, rows, MUTED_CONTRAST);
  return out;
}

/** `colors` in `mode`: untouched when already there. */
export function colorsInMode(colors: ThemeColors, mode: ThemeMode): ThemeColors {
  const flips = modeFlips(colors, mode);
  return flips.chrome || flips.grid ? fitFlipped(flipRegions(colors, flips, seatsOf(colors))) : colors;
}
