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
 * black grid (FamiTracker) only gets its panels flipped for `dark`.
 *
 * Grey panels (ProTracker 2.3 and the other neutral mid-lightness editor looks,
 * `isGreyPanel`) are the light variant of their theme (owner 2026-12-17): `light`
 * and `original` show them as designed, `dark` gives them the structure of the
 * TFMX Editor look. The panels slide down together to the TFMX panel lightness,
 * so the steps between panel, field, bevel and border stay; dark text mirrors to
 * light; accents keep their hue at the TFMX accent lightness; a dark grid stays.
 *
 * Coloured mid-tone panels (Impulse Tracker 2, Commodore 64, Workbench 1.3 blue) take the same path
 * (owner 2026-12-17: "Darken them too"): one rule, `isMidPanel`. Their panel hue stays as a tint
 * (`DARK_TINT_CHROMA`), so the dark variant is the TFMX structure in the look's own colour.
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

/** No hue to speak of: a grey, black or white. Anything that is not a colour is not neutral. */
const isNeutral = (color: string): boolean => {
  if (!COLOR.test(color.trim())) return false;
  const [, a, b] = linearToLab(parse(color.trim()).rgb);
  return Math.hypot(a, b) <= GREY_CHROMA_MAX;
};

/** `color` at lightness `toL(L)` and chroma `toC(C)`; hue and alpha kept. Anything that is not a colour comes back as is. */
function recolor(color: string, toL: (L: number) => number, toC = (chroma: number, _L: number) => chroma): string {
  const source = color.trim();
  if (!COLOR.test(source)) return color;
  const { rgb, alpha } = parse(source);
  const [L, a, b] = linearToLab(rgb);
  const hue = Math.atan2(b, a) * 180 / Math.PI;
  const flipped = toL(L);
  let hex: string | null = null;
  for (let chroma = toC(Math.hypot(a, b), L); !hex && chroma > 0; chroma -= 0.004) hex = lchToHex(flipped, chroma, hue);
  hex ??= lchToHex(flipped, 0, 0) ?? source;
  if (alpha >= 1) return hex;
  if (source.startsWith('#')) return hex + Math.round(alpha * 255).toString(16).padStart(2, '0');
  return `rgba(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(', ')}, ${alpha})`;
}

/**
 * `color` at the mirrored lightness; hue, chroma and alpha kept.
 * `seat` moves the surface side of a region after the mirror (see `seatOf`); a `slide` seat (see `slideSeatOf`)
 * moves the surface side without a mirror and mirrors the text side only when the text is the dark side;
 * a slid surface keeps its hue as a tint (`DARK_TINT_CHROMA`) and the text side lands on light grey (`softenBright`).
 * A mirror to dark (`seat.text` above `seat.surface`) lands its text side on the same light grey.
 */
export function flipColor(color: string, seat?: Seat): string {
  const at = (L: number) => (seat?.slide ? L : flipLightness(L));
  const onSurface = (L: number) => !!seat && Math.abs(at(L) - seat.surface) < Math.abs(at(L) - seat.text);
  return recolor(
    color,
    (L) => (seat && onSurface(L) ? Math.min(1, Math.max(0, at(L) + seat.shift)) : seat?.slide ? softenBright(seat.text < seat.surface ? flipLightness(L) : L) : seat && seat.text > seat.surface ? softenBright(at(L)) : at(L)),
    (chroma, L) => (seat?.slide && onSurface(L) ? Math.min(chroma, DARK_TINT_CHROMA) : chroma),
  );
}

/**
 * A mark of a slid grid (Symphonie Pro's red edit bar on #aaaaaa). The grid lands near black, so a mark that slid
 * along with it from below the rows would clamp to black. It keeps its hue and its share of the way from the rows
 * to the text instead. A mark on the text side is drawn as text already.
 */
function slideMark(color: string, seat: Seat): string {
  const span = Math.abs(seat.text - seat.surface);
  const share = (L: number) => Math.abs(L - seat.surface) / span;
  if (!span || !COLOR.test(color.trim()) || share(lightnessOf(color)) >= 0.5) return flipColor(color, seat);
  const rows = seat.surface + seat.shift;
  return recolor(color, (L) => rows + share(L) * (DARK_TEXT - rows));
}

/** Mirrored lightness of a region's surface and text, and how far its surfaces move to sit in the new mode. */
export interface Seat { surface: number; text: number; shift: number; slide?: boolean }
/** Where a dark variant's panel sits: the TFMX Editor panel (#292c33, OKLab L 0.293). */
const DARK_SURFACE_MAX = 0.3;
/** Where a slid grid sits: near black, as the TFMX grid, with room for the rows drawn darker than the even row. */
const DARK_GRID = 0.15;
/** Accent lightness of the grey looks' dark variant: the TFMX Editor accent (#8ab9ff, OKLab L 0.78) and its chroma floor. */
const DARK_ACCENT = 0.78;
const DARK_ACCENT_CHROMA = 0.1;
/**
 * Most chroma a slid surface keeps: a coloured panel (Workbench blue #0055aa, chroma 0.153) becomes a tint of its
 * hue on the TFMX panel, not a saturated dark colour. Above every grey look's panel chroma (GREY_CHROMA_MAX).
 */
const DARK_TINT_CHROMA = 0.05;
/**
 * Text and other bright marks of a dark variant are light grey, not white (owner 2026-12-17: white is "too contrasty"
 * on the dark panels). Lightness above the knee is compressed so white lands on DARK_TEXT and the text steps
 * (text, secondary, muted) stay apart; DARK_TEXT on the L 0.30 panel is about 9:1, well above 4.5:1.
 */
const DARK_TEXT = 0.84;
const DARK_TEXT_KNEE = 0.7;
const softenBright = (L: number): number => (L <= DARK_TEXT_KNEE ? L : DARK_TEXT_KNEE + ((L - DARK_TEXT_KNEE) * (DARK_TEXT - DARK_TEXT_KNEE)) / (1 - DARK_TEXT_KNEE));
/** Below this chroma a colour has no hue to keep. */
const HUE_CHROMA_MIN = 0.02;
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

/**
 * Seat of a grey look's dark variant: `surface` and `text` are the designed (unmirrored) lightnesses, the surface
 * side slides down to `target` in one piece. Panel, field, bevel and border keep their order, as in the TFMX look
 * (a mirror would put the lighter field below the panel).
 */
const slideSeatOf = (surface: string, text: string, target: number): Seat => {
  const s = lightnessOf(surface);
  return { surface: s, text: lightnessOf(text), shift: Math.min(0, target - s), slide: true };
};

/** Tokens drawn in the pattern grid; every other colour token is chrome. */
const isGridKey = (key: string): boolean =>
  key.startsWith('tracker') || key.startsWith('cell') || key.startsWith('vuMeter') || key === 'currentRowText' || key === 'playbackCursor';
/** Marks laid on the rows (edit bar, caret, meters): their colour is a step away from the rows, not a row of its own. */
const GRID_MARKS = new Set(['trackerRowCurrent', 'trackerRowCursor', 'trackerCursorBg', 'playbackCursor', 'vuMeter', 'vuMeterRamp']);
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

/** Chroma at or below which a panel reads as grey. Over the looks the tinted greys end at 0.033 (IceTracker) and the coloured panels start at 0.040. */
export const GREY_CHROMA_MAX = 0.035;

/**
 * A grey panel: neutral, and neither a dark nor a light surface (ProTracker 2.3 #787878, NoiseTracker #676767,
 * MED #9999aa). The light variant of its theme, whatever side its text is on.
 */
export function isGreyPanel(panel: string): boolean {
  const [, a, b] = linearToLab(parse(panel.trim()).rgb);
  return Math.hypot(a, b) <= GREY_CHROMA_MAX && isMidPanel(panel);
}

/** How far below a light chrome, and below the grid itself, the edge of a light grid is shaded (OKLab lightness). */
const EDGE_FADE_DROP = 0.12;
const EDGE_SHADE_DROP = 0.3;

/** The sRGB channel (0..255) of the neutral grey at OKLab lightness `L`. */
const greyChannel = (L: number): number => parseInt((lchToHex(L, 0, 0) ?? '#ffffff').slice(1, 3), 16);

/** How the pattern grid's top and bottom edges fade: `color` laid over the rows, `strength` (0..1) its opacity at the very edge. */
export interface EdgeFade { color: string; strength: number }

/**
 * The fade of the pattern grid's top and bottom edges, for every render path. A dark grid fades to its own
 * background. On any other grid that reads as fog (the text loses contrast against its row), so it gets a shadow:
 * text and background alike scaled by one factor `s`, which takes the grid to EDGE_SHADE_DROP below itself and at
 * least EDGE_FADE_DROP below the chrome around it (a dark chrome does not count). Black at opacity 1 - s is that
 * scale: B * (1 - a(1 - s)), the same as a multiply blend with grey `s` at opacity `a`, without the blend mode.
 * A blend mode over the moving grid costs an extra compositing pass on every frame of the scroll.
 */
export function edgeFade(gridBg: string, chromeBg: string): EdgeFade {
  if (!COLOR.test(gridBg.trim())) return { color: gridBg, strength: 1 };
  const grid = lightnessOf(gridBg);
  if (grid <= DARK_PANEL_MAX) return { color: gridBg, strength: 1 };
  const chrome = COLOR.test(chromeBg.trim()) ? lightnessOf(chromeBg) : 1;
  const target = Math.max(0, Math.min(grid - EDGE_SHADE_DROP, (chrome > DARK_PANEL_MAX ? chrome : 1) - EDGE_FADE_DROP));
  return { color: '#000000', strength: 1 - greyChannel(target) / greyChannel(grid) };
}

/**
 * A mid-tone panel, grey or coloured (Impulse Tracker 2 #a58669, Commodore 64 #6c5eb5): neither a dark nor a
 * light surface. The rule of the dark variant; `isGreyPanel` only names its neutral part.
 */
export function isMidPanel(panel: string): boolean {
  const L = lightnessOf(panel);
  return L > DARK_PANEL_MAX && L < LIGHT_SURFACE_MIN;
}

/**
 * A region not in `mode` yet. For `dark` a light surface flips, and so does every region of a mid-panel
 * look that is not dark (its panels always; its grid when the grid is light). For `light` only a clearly
 * dark theme flips (its main panel `bg` at or below DARK_PANEL_MAX): grey and coloured panels, and the
 * black grid they frame, are kept as designed.
 */
const outOfMode = (text: string, surface: string, mode: 'dark' | 'light', panel: string): boolean =>
  modeOf(text, surface) !== mode &&
  (mode === 'light' ? lightnessOf(panel) <= DARK_PANEL_MAX : lightnessOf(surface) >= LIGHT_SURFACE_MIN || isMidPanel(panel));

/** Which regions of `colors` are not in `mode` yet. */
export function modeFlips(colors: ThemeColors, mode: ThemeMode): ModeFlips {
  if (mode === 'original') return { chrome: false, grid: false };
  return {
    // A mid panel under light text (NoiseTracker grey, Workbench blue) is not dark either.
    chrome: (mode === 'dark' && isMidPanel(colors.bg)) || outOfMode(colors.text, colors.bg, mode, colors.bg),
    // Mid rows under light text (SidMon #777777) slide with the panels.
    grid: (mode === 'dark' && isMidPanel(colors.bg) && isMidPanel(colors.trackerRowEven)) ||
      outOfMode(colors.trackerNote ?? colors.cellNote, colors.trackerRowEven, mode, colors.bg),
  };
}

export interface Seats { chrome: Seat; grid: Seat }
/** A mid-panel look only ever flips to dark, by sliding; every other look mirrors. */
export const seatsOf = (colors: ThemeColors): Seats => {
  const gridText = colors.trackerNote ?? colors.cellNote;
  return isMidPanel(colors.bg)
    ? { chrome: slideSeatOf(colors.bg, colors.text, DARK_SURFACE_MAX), grid: slideSeatOf(colors.trackerRowEven, gridText, DARK_GRID) }
    : { chrome: seatOf(colors.bg, colors.text), grid: seatOf(colors.trackerRowEven, gridText) };
};

const ACCENT_KEYS = new Set(['accent', 'accentSecondary', 'accentHighlight', 'accentGlow', 'error', 'success', 'warning']);
/** Panels and their edges are surface whatever their lightness (a bevel edge near the text lightness is not text). */
const isSurfaceKey = (key: string): boolean => key.startsWith('bg') || key.startsWith('border') || key === 'panelShadow';
/** An accent of a dark-text grey look in its dark variant: its own hue at the TFMX accent lightness (the contrast pass had darkened it to read on grey). */
const liftAccent = (color: string): string =>
  recolor(color, () => DARK_ACCENT, (chroma) => (chroma >= HUE_CHROMA_MIN ? Math.max(chroma, DARK_ACCENT_CHROMA) : chroma));

/** The colour tokens of the flipped regions mirrored and seated; no contrast fit (see `fitFlipped`). Works on a partial set too. */
export function flipRegions<T extends Partial<ThemeColors>>(colors: T, flips: ModeFlips, seats: Seats): T {
  const out: Record<string, unknown> = { ...colors };
  for (const [key, value] of Object.entries(colors)) {
    const grid = isGridKey(key);
    if (KEPT.has(key)) continue;
    if (!(grid ? flips.grid : flips.chrome)) {
      // A dark grid kept under a panel that went dark is part of the dark variant: its white marks go light grey with the chrome text.
      // Only its neutral marks: a coloured mark stays the designed colour (instrument colours are fitted against it).
      if (grid && flips.chrome && (seats.chrome.slide || seats.chrome.text > seats.chrome.surface) && typeof value === 'string' && isNeutral(value)) out[key] = recolor(value, softenBright);
      continue;
    }
    let seat = grid ? seats.grid : seats.chrome;
    if (seat.slide && ACCENT_KEYS.has(key)) {
      // Accents already read on a grey panel under light text; under dark text they were fitted dark.
      if (typeof value === 'string') out[key] = seat.text < seat.surface ? liftAccent(value) : recolor(value, softenBright);
      continue;
    }
    if (seat.slide && isSurfaceKey(key)) seat = { ...seat, text: Infinity };
    const flip = seat.slide && GRID_MARKS.has(key) ? slideMark : flipColor;
    if (typeof value === 'string') out[key] = flip(value, seat);
    else if (Array.isArray(value)) out[key] = value.map((v) => (typeof v === 'string' ? flip(v, seat) : v));
  }
  return out as T;
}

/** Step 2: the contrast pass, plus the grid tokens its table does not hold. */
export function fitFlipped(colors: ThemeColors): ThemeColors {
  // A bevel edge mirrored to the wrong side of its panel (black to white on a light panel) may cross back here;
  // readableColors keeps a border on its side.
  const panels = [colors.bg, colors.bgSecondary, colors.bgTertiary];
  // A designed look may have a faint edit bar; a derived one must not lose it. First, because the bar's text is fitted on it.
  const trackerRowCurrent = fit(colors.trackerRowCurrent, [colors.trackerRowEven, colors.trackerRowOdd], BORDER_CONTRAST);
  const out = readableColors({ ...colors, trackerRowCurrent, border: fit(colors.border, panels, BORDER_CONTRAST), borderLight: fit(colors.borderLight, panels, BORDER_CONTRAST) });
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
