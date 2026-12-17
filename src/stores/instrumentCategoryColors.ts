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

/** [text, digits]: `digits` is the brighter variant for the instrument number. */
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
function parse(color: string): { rgb: Triple; alpha: number } {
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

function linearToLab([r, g, b]: Triple): Triple {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}

/** OKLCH to hex; null when outside sRGB. */
function lchToHex(L: number, C: number, hue: number): string | null {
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

/** One hue fitted to a theme: [text, digits]. `maxC` caps the chroma (an override keeps its own). */
function fitHue(hue: number, maxC: number, theme: Theme): ColourPair {
  const s = themeSurfaces(theme);
  const worst = (hex: string): number => Math.min(...s.rows.map((r) => contrastRatio(hex, r)));
  const lighter = worst('#ffffff') >= worst('#000000');   // away from the rows: lighter on dark themes
  const textLab = lab(s.text);
  let best: { pair: ColourPair; score: number } | null = null;
  for (const shift of [0, 6, -6, 12, -12]) {
    const h = hue + shift;
    for (const dir of lighter ? [1, -1] : [-1, 1]) {
      // Walk away from the rows. First choice: the lightness that reaches the target with a real hue left, and the
      // three steps after it; then every lightness from the floor up (a grey-row theme has no room for the target).
      const walk: { L: number; hex: string }[] = [];
      let target = -1;
      for (let L = dir > 0 ? 0.7 : 0.5; L >= 0 && L <= 1; L += dir * 0.02) {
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
        if (!best || score > best.score) best = { pair: [hex, atLightness(Math.max(0, Math.min(1, L + dir * 0.08)), h, maxC).hex], score };
        if (score >= 1) return best.pair;
      }
    }
  }
  return best?.pair ?? [s.text, s.text];
}

const sets = new Map<string, Record<ColourCategory, ColourPair>>();

/** The theme's own category colours. */
export function themeCategoryColors(theme: Theme): Record<ColourCategory, ColourPair> {
  const c = theme.colors;
  const key = [c.trackerRowEven, c.trackerRowOdd, c.trackerRowHighlight, c.trackerRowCurrent, c.trackerCursorBg, c.accent, c.accentGlow, c.trackerNote, c.textSecondary].join();
  let set = sets.get(key);
  if (!set) {
    set = Object.fromEntries(COLOUR_CATEGORIES.map((cat) => [cat, fitHue(HUE[cat], 0.15, theme)])) as Record<ColourCategory, ColourPair>;
    sets.set(key, set);
  }
  return set;
}

/** A user-picked colour fitted to the theme: hue and chroma kept, lightness moved until it reads. */
export function fitColorToTheme(color: string, theme: Theme): ColourPair {
  const [, a, b] = lab(color);
  return fitHue(Math.atan2(b, a) * 180 / Math.PI, Math.max(0.01, Math.hypot(a, b)), theme);
}

type ColouredInstrument = Pick<InstrumentConfig, 'color' | 'manualInstrumentType' | 'synthType'>;

/** Category of an instrument: manual type, then the classifier's result, then the synth's NKS type. */
export function instrumentCategory(inst: ColouredInstrument, classified?: InstrumentType): ColourCategory | null {
  const type = (inst.manualInstrumentType as InstrumentType | undefined) ?? classified;
  return (type && TYPE_CATEGORY[type]) ?? NKS_CATEGORY[SYNTH_TYPE_TO_NKS[inst.synthType]?.type ?? 'Sound Effects'] ?? null;
}

/** [text, digits] for an instrument in a theme; null = no colour, the surface keeps its themed colour. */
export function instrumentColor(inst: ColouredInstrument, theme: Theme, classified?: InstrumentType): ColourPair | null {
  if (inst.color) return fitColorToTheme(inst.color, theme);
  const category = instrumentCategory(inst, classified);
  return category ? themeCategoryColors(theme)[category] : null;
}
