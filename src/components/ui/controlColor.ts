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
