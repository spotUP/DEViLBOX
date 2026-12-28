/**
 * Per-instrument colours for the tracker (idea: ProTracker 2.3 FC). One resolver for every surface.
 *
 * An instrument's colour comes from its category (the classification in useInstrumentTypeStore, the user's
 * manual type, or the synth's NKS type), or from the optional `color` override on its config. A theme owns its
 * category colours: each category has a fixed hue, and lightness, chroma and a small hue shift are fitted to the
 * theme so the colour reads on the pattern rows and stays away from the cursor row, the caret, the selection
 * and the normal note text.
 */
import type { InstrumentType } from '@/bridge/analysis/AudioSetInstrumentMap';
import { SYNTH_TYPE_TO_NKS, type NKSInstrumentType } from '@/midi/performance/nksTaxonomy';
import { contrastRatio } from '@/components/ui/controlColor';
import type { InstrumentConfig } from '@/types/instrument/defaults';
import type { Theme } from './useThemeStore';

export const COLOUR_CATEGORIES = ['kick', 'snare', 'hat', 'percussion', 'guitar', 'keys', 'wind', 'pad', 'bass', 'synth', 'voice', 'strings'] as const;
export type ColourCategory = typeof COLOUR_CATEGORIES[number];

/** [text, digits]: `digits` is the darker variant for the instrument number (PT2.3FC draws it at about 60%). */
export type ColourPair = [string, string];

/** OKLCH hue per category, 30 degrees apart (kick red ... strings pink). */
const HUE = Object.fromEntries(COLOUR_CATEGORIES.map((c, i) => [c, 30 + i * 30])) as Record<ColourCategory, number>;

const TYPE_CATEGORY: Partial<Record<InstrumentType, ColourCategory>> = {
  kick: 'kick', snare: 'snare', hihat: 'hat', cymbal: 'hat', drum: 'percussion', percussion: 'percussion',
  bass: 'bass', guitar: 'guitar', piano: 'keys', keyboard: 'keys', organ: 'keys', synthesizer: 'synth', sampler: 'synth',
  pad: 'pad', strings: 'strings', brass: 'wind', wind: 'wind', voice: 'voice',
};

const NKS_CATEGORY: Partial<Record<NKSInstrumentType, ColourCategory>> = {
  'Bass': 'bass', 'Bowed Strings': 'strings', 'Brass': 'wind', 'Flute': 'wind', 'Reed Instruments': 'wind',
  'Drums': 'percussion', 'Percussion': 'percussion', 'Guitar': 'guitar', 'Plucked Strings': 'guitar',
  'Mallet Instruments': 'keys', 'Organ': 'keys', 'Piano / Keys': 'keys', 'Soundscapes': 'pad', 'Synth Pad': 'pad',
  'Synth Lead': 'synth', 'Synth Misc': 'synth', 'Vocal': 'voice',
};

/** Row text contrast (WCAG): never below FLOOR; TARGET when the theme leaves room for a hue at that lightness. */
export const CONTRAST_FLOOR = 3;
const CONTRAST_TARGET = 4.5;
/** Smallest OKLab distance to the cursor row, caret and selection, and to the normal note text. */
export const MIN_AVOID_DISTANCE = 0.1;
export const MIN_TEXT_DISTANCE = 0.05;

type Triple = [number, number, number];

/** `#rgb`, `#rrggbb[aa]`, `rgb()`/`rgba()` to linear-light RGB 0..1 plus alpha. */
export function parse(color: string): { rgb: Triple; alpha: number } {
  const fn = /^rgba?\((.*)\)$/i.exec(color.trim());
  let c: number[]; let alpha = 1;
  if (fn) {
    const p = fn[1].split(/[\s,/]+/).filter(Boolean).map(parseFloat);
    c = p.slice(0, 3); alpha = p[3] ?? 1;
  } else {
    const h = color.trim().replace('#', '');
    const full = h.length <= 4 ? h.split('').map((x) => x + x).join('') : h;
    c = [0, 2, 4].map((i) => parseInt(full.substring(i, i + 2), 16) || 0);
    if (full.length === 8) alpha = parseInt(full.substring(6, 8), 16) / 255;
  }
  return { rgb: c.map((v) => { const s = v / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; }) as Triple, alpha };
}

export function linearToLab([r, g, b]: Triple): Triple {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}

/** OKLCH to hex; null when outside sRGB. */
export function lchToHex(L: number, C: number, hue: number): string | null {
  const a = C * Math.cos(hue * Math.PI / 180), b = C * Math.sin(hue * Math.PI / 180);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3, m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3, s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const lin = [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
  return lin.some((v) => v < -0.0005 || v > 1.0005) ? null : linearToHex(lin);
}

function linearToHex(lin: number[]): string {
  return `#${lin.map((v) => { const x = Math.max(0, Math.min(1, v)); return Math.round((x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055) * 255).toString(16).padStart(2, '0'); }).join('')}`;
}

const lab = (color: string): Triple => linearToLab(parse(color).rgb);

/** A translucent colour as drawn on `under` (the selection is a wash on the rows), as hex. */
export function washOn(over: string, under: string): string {
  const o = parse(over), u = parse(under).rgb;
  return linearToHex(o.rgb.map((v, i) => v * o.alpha + u[i] * (1 - o.alpha)));
}

/** OKLab distance of two colours (0 = same, about 1 = black to white). */
export function colourDistance(a: string, b: string): number {
  const x = lab(a), y = lab(b);
  return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]);
}

/**
 * What a category colour must stay clear of in a theme. Shared with the no-clash test.
 * `rows`: the plain rows, plus the highlight row when the theme's own note text reads on it (a look with an
 * inverted highlight row, light rows and a dark beat row, has no colour that reads on both).
 */
export function themeSurfaces(theme: Theme): { rows: string[]; avoid: Triple[]; text: string } {
  const c = theme.colors;
  const text = c.trackerNote ?? c.textSecondary;
  return {
    rows: [c.trackerRowEven, c.trackerRowOdd, ...(contrastRatio(text, c.trackerRowHighlight) >= CONTRAST_FLOOR ? [c.trackerRowHighlight] : [])],
    avoid: [lab(c.trackerRowCurrent), lab(c.trackerCursorBg ?? c.accent), lab(washOn(c.accentGlow, c.trackerRowEven))],
    text,
  };
}

const dist = (a: Triple, b: Triple): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** The most saturated in-gamut colour at this lightness and hue, up to `maxC`. */
function atLightness(L: number, hue: number, maxC: number): { hex: string; chroma: number } {
  for (let C = maxC; C > 0; C -= 0.01) {
    const hex = lchToHex(L, C, hue);
    if (hex) return { hex, chroma: C };
  }
  return { hex: lchToHex(Math.max(0, Math.min(1, L)), 0, 0) ?? '#808080', chroma: 0 };
}

/** PT2.3FC instrument digits: the same hue at about 60% brightness (OKLab L x 0.7), never below the contrast floor.
 * Always darker: on a dark theme that is the quieter PT2.3FC column; on a light theme it moves away from the rows
 * (lighter digits there washed into the background). */
function digitsOf(L: number, hue: number, maxC: number, worst: (hex: string) => number): string {
  let hex = atLightness(L, hue, maxC).hex;
  for (let d = L - 0.02; d >= L * 0.7; d -= 0.02) {
    const next = atLightness(d, hue, maxC).hex;
    if (worst(next) < CONTRAST_FLOOR) break;
    hex = next;
  }
  return hex;
}

/** One hue fitted to a theme: [text, digits]. `maxC` caps the chroma (an override keeps its own). */
function fitHue(hue: number, maxC: number, theme: Theme, only?: number): ColourPair {
  return fitHueL(hue, maxC, theme, only).pair;
}

/** fitHue plus the lightness it settled on. `only`: fit at this one lightness (hue shift and chroma still free). */
function fitHueL(hue: number, maxC: number, theme: Theme, only?: number): { pair: ColourPair; L: number; score: number } {
  const s = themeSurfaces(theme);
  const worst = (hex: string): number => Math.min(...s.rows.map((r) => contrastRatio(hex, r)));
  const lighter = worst('#ffffff') >= worst('#000000');   // away from the rows: lighter on dark themes
  const textLab = lab(s.text);
  let best: { pair: ColourPair; L: number; score: number } | null = null;
  for (const shift of [0, 6, -6, 12, -12]) {
    const h = hue + shift;
    for (const dir of lighter ? [1, -1] : [-1, 1]) {
      // Walk away from the rows. First choice: the lightness that reaches the target with a real hue left, and the
      // three steps after it; then every lightness from the floor up (a grey-row theme has no room for the target).
      const walk: { L: number; hex: string }[] = only === undefined ? [] : [{ L: only, hex: atLightness(only, h, maxC).hex }];
      let target = -1;
      for (let L = dir > 0 ? 0.7 : 0.5; only === undefined && L >= 0 && L <= 1; L += dir * 0.02) {
        const { hex, chroma } = atLightness(L, h, maxC);
        const ratio = worst(hex);
        if (ratio < CONTRAST_FLOOR) continue;
        if (target < 0 && ratio >= CONTRAST_TARGET && chroma >= Math.min(maxC, 0.07)) target = walk.length;
        walk.push({ L, hex });
      }
      const order = target < 0 ? walk : [...walk.slice(target, target + 4), ...walk.slice(0, target), ...walk.slice(target + 4)];
      for (const { L, hex } of order) {
        const own = lab(hex);
        // 1 = clear of everything; below 1 = the share of the required distance it keeps.
        const score = Math.min(1, ...s.avoid.map((a) => dist(own, a) / MIN_AVOID_DISTANCE), dist(own, textLab) / MIN_TEXT_DISTANCE);
        if (!best || score > best.score) best = { pair: [hex, digitsOf(L, h, maxC, worst)], L, score };
        if (score >= 1) return best;
      }
    }
  }
  return best ?? { pair: [s.text, s.text], L: lab(s.text)[0], score: 0 };
}

const sets = new Map<string, Record<ColourCategory, ColourPair>>();
const levels = new Map<string, number>();
/** Below this OKLab chroma a hue reads as black or grey. */
const MIN_CHROMA = 0.07;
const LEVEL_GRID = Array.from({ length: 46 }, (_, i) => 0.05 + i * 0.02);
const fitted = new Map<string, ColourPair>();

/** The theme colours a fit depends on, as a cache key. */
function themeKey(theme: Theme): string {
  const c = theme.colors;
  return [c.trackerRowEven, c.trackerRowOdd, c.trackerRowHighlight, c.trackerRowCurrent, c.trackerCursorBg, c.accent, c.accentGlow, c.trackerNote, c.textSecondary].join();
}

/**
 * One lightness for every category and palette colour in a theme, so no hue reads darker than another (a free fit
 * left blue and purple darker: spread up to 0.19 OKLab L). Candidates: each hue's free lightness, the median first;
 * the first one at which every hue reads (contrast floor) and stays clear of the cursor, caret, selection and note
 * text with a hue still visible wins, else the one that comes closest. When no free lightness does, every other
 * lightness is tried too (silver day: the free ones clear the accent only near black).
 */
function themeLevel(theme: Theme): number {
  const key = themeKey(theme);
  let level = levels.get(key);
  if (level === undefined) {
    const rows = themeSurfaces(theme).rows;
    const ls = COLOUR_CATEGORIES.map((cat) => fitHueL(HUE[cat], 0.15, theme).L).sort((a, b) => a - b);
    const median = ls[ls.length >> 1];
    let best = { L: median, score: -1 };
    const near = (a: number, b: number) => Math.abs(a - median) - Math.abs(b - median);
    for (const L of [...ls.sort(near), ...[...LEVEL_GRID].sort(near)]) {
      const score = Math.min(...COLOUR_CATEGORIES.map((cat) => {
        const fit = fitHueL(HUE[cat], 0.15, theme, L);
        if (Math.min(...rows.map((r) => contrastRatio(fit.pair[0], r))) < CONTRAST_FLOOR) return 0;
        const [, a, b] = lab(fit.pair[0]);
        return fit.score < 1 ? fit.score : 1 + Math.min(1, Math.hypot(a, b) / MIN_CHROMA);
      }));
      if (score > best.score) best = { L, score };
      if (score >= 2) break;
    }
    level = best.L;
    levels.set(key, level);
  }
  return level;
}

/** The theme's own category colours. */
export function themeCategoryColors(theme: Theme): Record<ColourCategory, ColourPair> {
  const key = themeKey(theme);
  let set = sets.get(key);
  if (!set) {
    const level = themeLevel(theme);
    set = Object.fromEntries(COLOUR_CATEGORIES.map((cat) => [cat, fitHue(HUE[cat], 0.15, theme, level)])) as Record<ColourCategory, ColourPair>;
    sets.set(key, set);
  }
  return set;
}

/** A user-picked colour fitted to the theme: hue and chroma kept, lightness moved until it reads. */
export function fitColorToTheme(color: string, theme: Theme): ColourPair {
  const key = `${color}/${themeKey(theme)}`;
  let pair = fitted.get(key);
  if (!pair) {
    const [, a, b] = lab(color);
    pair = fitHue(Math.atan2(b, a) * 180 / Math.PI, Math.max(0.01, Math.hypot(a, b)), theme);
    fitted.set(key, pair);
  }
  return pair;
}

/**
 * A palette colour in a theme: its hue and chroma, at the theme's one lightness. Shortcut: deviates from the raw
 * PT2.3FC palette values (their own lightness varies a lot) so every instrument reads alike; use the raw values only
 * if a theme ever mimics PT2.3FC's black screen exactly.
 */
function fitPaletteColor(color: string, theme: Theme): ColourPair {
  const key = `palette:${color}/${themeKey(theme)}`;
  let pair = fitted.get(key);
  if (!pair) {
    const [, a, b] = lab(color);
    pair = fitHue(Math.atan2(b, a) * 180 / Math.PI, Math.max(0.01, Math.hypot(a, b)), theme, themeLevel(theme));
    fitted.set(key, pair);
  }
  return pair;
}

/** Settings > Color By: the instrument's category, or a PT2.3FC palette by instrument number. */
export type InstrumentColorMode = 'category' | 'c64' | 'fantasy' | 'nanner';

/**
 * The three palettes that ship with ProTracker 2.3FC by PSK (Amiga 0RGB words, 32 entries; entry 0 is the default
 * colour, entries 1..31 are samples 1..31).
 */
const PT23FC_PALETTES: Record<Exclude<InstrumentColorMode, 'category'>, number[]> = {
  c64: [0x087c, 0x0666, 0x0888, 0x0aaa, 0x0fff, 0x0944, 0x0c77, 0x0651, 0x0a63, 0x0cd8, 0x09e9, 0x05a5, 0x06bc, 0x087c, 0x0549, 0x0a5a,
    0x0333, 0x0666, 0x0888, 0x0aaa, 0x0fff, 0x0944, 0x0c77, 0x0651, 0x0a63, 0x0cd8, 0x09e9, 0x05a5, 0x06bc, 0x087c, 0x0549, 0x0a5a],
  fantasy: [0x0eed, 0x0bbb, 0x0988, 0x0666, 0x0334, 0x0a44, 0x0c55, 0x0e64, 0x0e94, 0x0eb5, 0x0ec5, 0x0ba5, 0x0895, 0x0575, 0x0465, 0x0354,
    0x08ba, 0x079a, 0x068a, 0x0569, 0x0558, 0x076a, 0x0979, 0x0b8a, 0x0daa, 0x0dcb, 0x0ba9, 0x0875, 0x0764, 0x0754, 0x0643, 0x0433],
  nanner: [0x067a, 0x069c, 0x08be, 0x0aef, 0x0cee, 0x0ffe, 0x0dee, 0x0bbc, 0x099a, 0x0779, 0x0558, 0x0436, 0x0414, 0x0624, 0x0735, 0x0945,
    0x0b66, 0x0d87, 0x0da8, 0x0eca, 0x0eeb, 0x0bda, 0x08c9, 0x07a8, 0x0678, 0x0b67, 0x0c88, 0x0dba, 0x0edc, 0x0b78, 0x0957, 0x0736],
};

/** Palette colour (CSS hex) for an instrument number: entry N for 1..31, higher numbers wrap over 1..31 (never 0). */
export function paletteColor(mode: Exclude<InstrumentColorMode, 'category'>, instrument: number): string {
  const w = PT23FC_PALETTES[mode][instrument < 1 ? 0 : ((instrument - 1) % 31) + 1];
  return '#' + [w >> 8, w >> 4, w].map((n) => ((n & 15) * 17).toString(16).padStart(2, '0')).join('');
}

type ColouredInstrument = Pick<InstrumentConfig, 'id' | 'color' | 'manualInstrumentType' | 'synthType'>;

/** Category of an instrument: manual type, then the classifier's result, then the synth's NKS type. */
export function instrumentCategory(inst: ColouredInstrument, classified?: InstrumentType): ColourCategory | null {
  const type = (inst.manualInstrumentType as InstrumentType | undefined) ?? classified;
  return (type && TYPE_CATEGORY[type]) ?? NKS_CATEGORY[SYNTH_TYPE_TO_NKS[inst.synthType]?.type ?? 'Sound Effects'] ?? null;
}

/** A synth type's NKS category; a type without one counts as a synth. */
export const synthTypeCategory = (synthType: InstrumentConfig['synthType']): ColourCategory => instrumentCategory({ id: 0, synthType }) ?? 'synth';

/** The category colours on the app's panels (synth browser cards), not on the pattern rows. */
export function panelCategoryColors(theme: Theme): Record<ColourCategory, ColourPair> {
  const c = theme.colors;
  return themeCategoryColors({
    ...theme,
    colors: {
      ...c, trackerRowEven: c.bgSecondary, trackerRowOdd: c.bgTertiary, trackerRowHighlight: theme.litPanel ?? c.bgTertiary,
      trackerRowCurrent: c.bgTertiary, trackerCursorBg: undefined, trackerNote: c.textSecondary,
    },
  });
}

/** A synth type's NKS category colour on the app's panels. */
export function synthTypeColor(synthType: InstrumentConfig['synthType'], theme: Theme): string {
  return panelCategoryColors(theme)[synthTypeCategory(synthType)][0];
}

/**
 * [text, digits] for an instrument in a theme. Order: the instrument's own `color`, then the palette (palette modes),
 * then its category. No category, or only the generic 'synth' one with no manual type behind it, takes a hue by
 * instrument number so a synth-only song (HVL, AHX, Furnace) is not one colour.
 */
export function instrumentColor(inst: ColouredInstrument, theme: Theme, classified?: InstrumentType, mode: InstrumentColorMode = 'category'): ColourPair {
  // PT2.3FC: a black sample colour blanks the channel (PSK's demo mods paint fades that end in black).
  if (inst.color && /^#0{3}(0{3})?$/.test(inst.color)) return [theme.colors.trackerRowEven, theme.colors.trackerRowEven];
  if (inst.color) return fitColorToTheme(inst.color, theme);
  if (mode !== 'category') return fitPaletteColor(paletteColor(mode, inst.id), theme);
  const category = instrumentCategory(inst, classified);
  const byIndex = !category || (category === 'synth' && !inst.manualInstrumentType);
  const n = COLOUR_CATEGORIES.length;
  return themeCategoryColors(theme)[byIndex ? COLOUR_CATEGORIES[((inst.id % n) + n) % n] : category];
}

/** A channel role (classifier or mixer pick; Dub Deck words included) and the category colour it borrows. */
const ROLE_CATEGORY: Partial<Record<string, ColourCategory>> = {
  percussion: 'percussion', bass: 'bass', lead: 'synth', chord: 'keys', skank: 'keys', arpeggio: 'guitar', pad: 'pad',
};

/**
 * THE colour of a channel: its own where set, else (Settings > Channel Role Colors) its role's category colour
 * fitted to the theme. Header, grid tint and VU meters all read it. Undefined: no colour (excluded, fx, unknown).
 */
export function effectiveChannelColor(own: string | null | undefined, role: string | null | undefined, roleColors: boolean, theme: Theme): string | undefined {
  if (own) return own;
  const cat = roleColors && role ? ROLE_CATEGORY[role] : undefined;
  return cat ? themeCategoryColors(theme)[cat][0] : undefined;
}
