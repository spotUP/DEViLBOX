/**
 * Colour-coded controls — the source of truth for every one of them.
 *
 * ONE base colour goes in, and the whole set of surfaces comes out by formula:
 * a readable label, a tinted background, a border, and a glow for when the
 * control is live. A caller picks a hue; it does not get to invent a
 * behaviour.
 *
 * The recipe is the drum pad's, which is the one place in DEViLBOX that had
 * this right — it lived inline in `PadButton` and nothing else could reach it.
 * The dub deck meanwhile grew a seventeen-case switch of hand-written Tailwind
 * strings where some buttons hovered and some did not, some lit by background
 * alone and one had a glow: "why are the buttons so different? only some have
 * an outline when i hover them and some have crazy weird bg colors when
 * hovered... we have better color coded buttons in the drum pad view"
 * (2026-09-23). So the pad's recipe moved here and both call it.
 *
 * Why runtime resolution rather than a table of hex: the accents are CSS
 * variables and change with the theme. A baked table would be wrong the moment
 * anyone switches theme, and Tailwind opacity variants (`bg-accent-primary/70`)
 * cannot express a tint and a glow from the same hue anyway.
 */

/** The four surfaces a colour-coded control draws with. */
export interface ControlColors {
  /** The label, lightened if the hue is too dark to read on a dark panel. */
  text: string;
  /** The resting surface — a wash of the hue, not the hue itself. */
  bg: string;
  /** The edge. */
  border: string;
  /** What it glows when live. */
  glow: string;
}

/** Cache of resolved CSS variables. Cleared when the theme changes. */
const resolved = new Map<string, string>();

if (typeof MutationObserver !== 'undefined' && typeof document !== 'undefined') {
  // A theme switch rewrites the variables, so anything resolved from them is
  // stale. Watching the attributes that carry the theme is cheaper than
  // reading computed style on every render of every button.
  new MutationObserver(() => resolved.clear()).observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['class', 'data-theme', 'style'],
  });
}

/**
 * A colour resolved against the document: `var(--name)` becomes the variable's
 * raw value (hex, `rgb()` or `hsl()`; use `withAlpha` to tint it, never a hex suffix).
 *
 * Returns the input unchanged when it is already hex, and a neutral grey when
 * a variable cannot be read — in a test environment, say, where there is no
 * document to ask.
 */
export function resolveColor(color: string): string {
  const trimmed = color.trim();
  if (!trimmed.startsWith('var(')) return trimmed;

  const cached = resolved.get(trimmed);
  if (cached) return cached;

  const name = trimmed.slice(4, -1).split(',')[0].trim();
  const value = typeof document === 'undefined'
    ? ''
    : getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  const hex = value || '#9ca3af';
  resolved.set(trimmed, hex);
  return hex;
}

/** HSL (degrees, percent, percent) to RGB channels 0..255. */
function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const sat = s / 100;
  const lig = l / 100;
  const k = (n: number) => (n + h / 30) % 12;
  const a = sat * Math.min(lig, 1 - lig);
  const f = (n: number) => lig - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
  return [Math.round(f(0) * 255), Math.round(f(8) * 255), Math.round(f(4) * 255)];
}

/**
 * A colour to its three channels. Accepts `#abc`, `#abcd`, `#aabbcc`,
 * `#aabbccdd`, `rgb()`/`rgba()` and `hsl()`/`hsla()` in comma or space syntax,
 * because a theme variable may hold any of them. Existing alpha is dropped.
 */
function channels(color: string): [number, number, number] {
  const fn = /^(rgba?|hsla?)\((.*)\)$/i.exec(color.trim());
  if (fn) {
    const parts = fn[2].split('/')[0].split(/[\s,]+/).filter(Boolean).slice(0, 3);
    const num = (v: string | undefined, scale: number) =>
      v === undefined ? 0 : v.endsWith('%') ? (parseFloat(v) / 100) * scale : parseFloat(v) || 0;
    if (fn[1].toLowerCase().startsWith('hsl')) {
      return hslToRgb(parseFloat(parts[0] ?? '0') || 0, num(parts[1], 100), num(parts[2], 100));
    }
    return [num(parts[0], 255), num(parts[1], 255), num(parts[2], 255)].map(Math.round) as [number, number, number];
  }
  const h = color.trim().replace('#', '');
  const full = h.length === 3 || h.length === 4 ? h.split('').map((c) => c + c).join('') : h;
  return [
    parseInt(full.substring(0, 2), 16) || 0,
    parseInt(full.substring(2, 4), 16) || 0,
    parseInt(full.substring(4, 6), 16) || 0,
  ];
}

/**
 * A colour at the given opacity (0..1), as `rgba()`.
 *
 * The one way to tint a colour: appending hex digits (`color + '80'`) only
 * works while the theme value happens to be six-digit hex, and silently
 * breaks for `rgb()`, `hsl()` or `#abc`.
 */
export function withAlpha(color: string, alpha: number): string {
  const [r, g, b] = channels(resolveColor(color));
  return `rgba(${r},${g},${b},${alpha})`;
}

/**
 * Lighten a colour that is too dark to read on DEViLBOX's dark panels.
 *
 * Below a relative luminance of 0.35 the label disappears into the background,
 * so the hue is boosted by half until it does not.
 */
export function ensureContrast(hexColor: string): string {
  const [r, g, b] = channels(resolveColor(hexColor));
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  if (luminance >= 0.35) return resolveColor(hexColor);

  const boost = 1.5;
  const lift = (c: number) => Math.min(255, Math.floor(c * boost)).toString(16).padStart(2, '0');
  return `#${lift(r)}${lift(g)}${lift(b)}`;
}

/**
 * Opacities the whole app shares, so a tint means the same thing everywhere.
 *
 * From the drum pad, which chose them: a wash you can read a label on, an edge
 * that reads as an edge, and a glow with presence but no bloom.
 */
export const CONTROL_ALPHA = { bg: 0.12, border: 0.35, glow: 0.5 } as const;

/** Every surface for one hue. */
export function deriveControlColors(color: string): ControlColors {
  const hex = resolveColor(color);
  const [r, g, b] = channels(hex);
  return {
    text: ensureContrast(hex),
    bg: `rgba(${r},${g},${b},${CONTROL_ALPHA.bg})`,
    border: `rgba(${r},${g},${b},${CONTROL_ALPHA.border})`,
    glow: `rgba(${r},${g},${b},${CONTROL_ALPHA.glow})`,
  };
}

/** The inline colours of a control in the CALM palette. */
export interface CalmControlStyle {
  color: string;
  backgroundColor: string;
  borderColor: string;
  boxShadow: string | undefined;
  /** The surface and edge a hover rule should show. */
  hoverBackground: string;
  hoverBorder: string;
}

/**
 * The one look of a pad or button that is either idle or live (CALM palette,
 * owner decision 2026-10-11).
 *
 * Idle is neutral: a wash of the secondary text colour. Live is the single
 * accent at full strength behind dark text, with a glow. No other hue: what a
 * control IS is said by its label and its place, not by a colour, so a row of
 * them never reads as a paintbox. Dub move buttons and the deck FX pads both
 * call this, so they cannot drift apart.
 */
export function calmControlStyle(active: boolean): CalmControlStyle {
  const idle = deriveControlColors('var(--color-text-secondary)');
  const live = deriveControlColors('var(--color-accent)');
  const c = active ? live : idle;
  return {
    color: active ? 'var(--color-bg)' : idle.text,
    backgroundColor: active ? live.text : idle.bg,
    borderColor: active ? live.text : idle.border,
    boxShadow: active ? `0 0 10px 2px ${live.glow}` : undefined,
    hoverBackground: c.border,
    hoverBorder: c.text,
  };
}

/**
 * The named colours a control may carry.
 *
 * `Knob`, `Fader`, `Toggle` and `Switch3Way` took a raw hex string, and 1,822
 * call sites duly passed one — `<Knob color="#4a9eff">`, `<Knob
 * color="#f97316">` — which is the largest single source of hardcoded colour
 * in DEViLBOX and the reason those controls do not follow the theme.
 *
 * A name instead of a hex fixes it at four files rather than at 1,822 call
 * sites, and it keeps working when the theme changes, because every one of
 * these resolves through a CSS variable.
 */
export type ControlTone =
  | 'primary'
  | 'secondary'
  | 'highlight'
  | 'warning'
  | 'error'
  | 'success'
  | 'neutral';

const TONE_VARS: Record<ControlTone, string> = {
  primary: 'var(--color-accent)',
  secondary: 'var(--color-accent-secondary)',
  highlight: 'var(--color-accent-highlight)',
  warning: 'var(--color-warning)',
  error: 'var(--color-error)',
  success: 'var(--color-success)',
  neutral: 'var(--color-text-secondary)',
};

/** The CSS colour for a tone, for a control to draw with. */
export function toneColor(tone: ControlTone): string {
  return TONE_VARS[tone];
}

/**
 * What a control should actually paint with.
 *
 * `tone` wins when both are given. The raw `color` stays accepted so the 1,822
 * call sites can migrate view by view instead of in one unreviewable change —
 * when the last one is gone, this argument goes with it.
 */
export function resolveControlTone(
  tone: ControlTone | undefined,
  color: string | undefined,
  fallback: string,
): string {
  if (tone) return toneColor(tone);
  return color ?? fallback;
}

/**
 * Decorative hues that follow the theme (owner 2026-12-09: "the colorful chips
 * and badges ... clash with the theme colors ... make them harmonize").
 *
 * A category colour (synth family, macro slot, undo kind) says "these differ",
 * never "this is blue". So the app keeps a fixed set of named hues, and each
 * theme gets its own rendering of them: `themeHues` below, written to
 * `--hue-<name>` by the theme store. Tailwind's `text-blue-400`-style classes
 * (shades 300..600) and `themeHue()` both resolve to those variables, so a
 * chip changes with the theme without re-rendering.
 */
export const HUE_BASE = {
  red: '#f87171', orange: '#fb923c', amber: '#fbbf24', yellow: '#facc15', lime: '#a3e635',
  green: '#4ade80', emerald: '#34d399', teal: '#2dd4bf', cyan: '#22d3ee', sky: '#38bdf8',
  blue: '#60a5fa', indigo: '#818cf8', violet: '#a78bfa', purple: '#c084fc', fuchsia: '#e879f9',
  pink: '#f472b6', rose: '#fb7185',
} as const;
export type HueName = keyof typeof HUE_BASE;

/** How far every hue is pulled toward the theme's text colour: the shared tint that makes a set read as one palette. */
const HUE_THEME_MIX = 0.35;
/** The badge look: a wash of the hue behind a label in the hue, with an edge. */
export const BADGE_ALPHA = { bg: 0.15, border: 0.4 } as const;

const pct = (alpha: number) => `${alpha * 100}%`;

/** The badge colouring for `color`: a wash of the colour, the label in the colour, an edge. */
export const badgeColorStyle = (color: string): { color: string; backgroundColor: string; borderColor: string } => ({
  color,
  // A themed hue is washed with its wash variant (themeHueWashes); any other colour with itself.
  backgroundColor: `color-mix(in srgb, ${color.replace(/^var\((--hue-[a-z]+)\)$/, 'var($1-wash)')} ${pct(BADGE_ALPHA.bg)}, transparent)`,
  borderColor: `color-mix(in srgb, ${color} ${pct(BADGE_ALPHA.border)}, transparent)`,
});
/** WCAG AA for small text. */
const AA = 4.5;

type Rgb = [number, number, number];
const mixRgb = (a: Rgb, b: Rgb, t: number): Rgb => [0, 1, 2].map((i) => a[i] + (b[i] - a[i]) * t) as Rgb;
const toHex = (c: Rgb): string => `#${c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;

/** `t` 0 is `a`, 1 is `b`. */
export const mixColors = (a: string, b: string, t: number): string => toHex(mixRgb(channels(a), channels(b), t));

/** WCAG relative luminance. */
function luminance(c: Rgb): number {
  const [r, g, b] = c.map((v) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio of two colours. */
export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [luminance(channels(a)), luminance(channels(b))].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/**
 * What a badge in `hue` looks like on `surface`: its label colour and the
 * washed background under it. `under` is the colour the wash is made of, the
 * hue itself unless the theme washes with something else (`themeHueWashes`).
 */
export function badgeOn(hue: string, surface: string, under: string = hue): { text: string; bg: string } {
  return { text: hue, bg: toHex(mixRgb(channels(surface), channels(under), BADGE_ALPHA.bg)) };
}

type HueTheme = { bg: string; bgSecondary: string; bgTertiary: string; text: string };
const WHITE: Rgb = [255, 255, 255];
const BLACK: Rgb = [0, 0, 0];
/** Below this own-wash reach a theme's panels count as mid-tone. */
const MID_TONE_REACH = 6;
/** How much of the hue a mid-tone theme's wash keeps. */
const MID_TONE_KEEP = 0.5;

/** The lowest contrast a label in `hex` has on the theme: bare on each panel surface and on its badge wash there. */
export function hueContrast(hex: string, theme: HueTheme, under: string = hex): number {
  return Math.min(...[theme.bg, theme.bgSecondary, theme.bgTertiary].map((s) => {
    const b = badgeOn(hex, s, under);
    return Math.min(contrastRatio(hex, s), contrastRatio(b.text, b.bg));
  }));
}

/**
 * The pole a mid-tone theme's washes lean to, null on a dark or light theme.
 *
 * A wash of the label's own colour pulls a mid-tone panel toward the label and
 * eats the contrast (measured 2026-12-09: MOD 3.11, HivelyTracker 3.19, C64
 * 2.95, and on MED every hue went to pure black to hold 4.5). So there the
 * wash leans to the far side from the label, whichever side reads best.
 */
function washPole(theme: HueTheme): Rgb | null {
  if (Math.max(hueContrast('#ffffff', theme), hueContrast('#000000', theme)) >= MID_TONE_REACH) return null;
  // The palest wash a white label can get, the darkest a black one can: the worst case of each side.
  const grey = toHex(mixRgb(BLACK, WHITE, MID_TONE_KEEP));
  return hueContrast('#ffffff', theme, grey) >= hueContrast('#000000', theme, grey) ? BLACK : WHITE;
}

/** One theme's rendering of every hue: the label colours and what each badge is washed with. */
function deriveHues(theme: HueTheme): { labels: Record<HueName, string>; washes: Record<HueName, string>; target: number } {
  const text = channels(theme.text);
  const pole = washPole(theme);
  // A mid-tone theme has one readable side, opposite its wash. Elsewhere the theme text's side first.
  const poles = pole ? [pole === BLACK ? WHITE : BLACK]
    : luminance(text) >= luminance(channels(theme.bg)) ? [WHITE, BLACK] : [BLACK, WHITE];
  const underOf = (tinted: Rgb, label: string) => (pole ? toHex(mixRgb(pole, tinted, MID_TONE_KEEP)) : label);
  const grey = toHex(mixRgb(BLACK, WHITE, MID_TONE_KEEP));
  const reach = Math.max(...poles.map((p) => hueContrast(toHex(p), theme, pole ? grey : toHex(p))));
  // AA, or where not even white or black reaches it, 85% of what the theme can give, so the hues keep some colour.
  const target = reach >= AA ? AA : reach * 0.85;
  const labels = {} as Record<HueName, string>;
  const washes = {} as Record<HueName, string>;
  for (const name of Object.keys(HUE_BASE) as HueName[]) {
    const tinted = mixRgb(channels(HUE_BASE[name]), text, HUE_THEME_MIX);
    const worst = (hex: string) => hueContrast(hex, theme, underOf(tinted, hex));
    let best = toHex(tinted);
    search: for (const p of poles) {
      for (let step = 0; step <= 20; step++) {
        const hex = toHex(mixRgb(tinted, p, step / 20));
        if (worst(hex) > worst(best)) best = hex;
        if (worst(best) >= target) break search;
      }
    }
    labels[name] = best;
    washes[name] = underOf(tinted, best);
  }
  return { labels, washes, target };
}

/**
 * The named hues as one theme shows them: each pulled toward the theme's text
 * colour, then moved toward white or black until its label passes AA bare on
 * every panel surface and on its badge wash, or as close as the theme allows.
 */
export function themeHues(theme: HueTheme): Record<HueName, string> {
  return deriveHues(theme).labels;
}

/**
 * What each hue's badge is washed with (`--hue-<name>-wash`, and every
 * `bg-<hue>-NNN` class): the label colour itself, or on a mid-tone theme the
 * hue leaning away from the label, so the chip keeps its colour and the label its contrast.
 */
export function themeHueWashes(theme: HueTheme): Record<HueName, string> {
  return deriveHues(theme).washes;
}

/** The contrast a theme's hues are held to: AA, or less where the theme's own panels cannot give it. */
export function hueContrastTarget(theme: HueTheme): number {
  return deriveHues(theme).target;
}

/** Hue angle (0..360) and HSV saturation (0..1) of a colour. */
function hueAngle([r, g, b]: Rgb): { angle: number; saturation: number } {
  const max = Math.max(r, g, b);
  const delta = max - Math.min(r, g, b);
  if (!delta) return { angle: 0, saturation: 0 };
  const raw = max === r ? ((g - b) / delta) % 6 : max === g ? (b - r) / delta + 2 : (r - g) / delta + 4;
  return { angle: (raw * 60 + 360) % 360, saturation: delta / max };
}

const HUE_ANGLES = (Object.keys(HUE_BASE) as HueName[]).map((name) => ({ name, angle: hueAngle(channels(HUE_BASE[name])).angle }));

/**
 * The themed stand-in for a decorative colour: `var(--hue-<nearest name>)`, or
 * the secondary text colour for a grey. Use it wherever a fixed colour map
 * (synth family, channel, category) reaches a chip, badge or label.
 */
export function themeHue(color: string): string {
  const { angle, saturation } = hueAngle(channels(resolveColor(color)));
  if (saturation < 0.15) return 'var(--color-text-secondary)';
  const arc = (a: number) => Math.min(Math.abs(a - angle), 360 - Math.abs(a - angle));
  const nearest = HUE_ANGLES.reduce((best, h) => (arc(h.angle) < arc(best.angle) ? h : best));
  return `var(--hue-${nearest.name})`;
}
