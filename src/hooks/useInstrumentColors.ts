/**
 * useInstrumentColors — Shared hook for instrument control panel theming.
 *
 * Every instrument control panel picks a "brand color" and derives accent,
 * knob, dim, and panel-background tokens from it.
 *
 * Replaces 40+ inline copies of the same ternary pattern.
 */

import type React from 'react';
import { exclusiveThemeActive, useThemeStore } from '@stores/useThemeStore';

/** Darken a hex color to ~20% brightness for dim backgrounds. */
function hexToDim(hex: string): string {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return `#${Math.round(r * 0.2).toString(16).padStart(2, '0')}${Math.round(g * 0.2).toString(16).padStart(2, '0')}${Math.round(b * 0.2).toString(16).padStart(2, '0')}`;
}

export interface InstrumentColors {
  /** Whether the cyan-lineart theme is active */
  /** Primary accent color (#00ffff in cyan theme, brandColor otherwise) */
  accent: string;
  /** Knob/control color (same as accent unless overridden) */
  knob: string;
  /** Dark background tint derived from accent */
  dim: string;
  /** Tailwind panel background classes (bg only — use panelStyle for border) */
  panelBg: string;
  /** Inline style for panel border + background (works with any color) */
  panelStyle: React.CSSProperties;
}

/**
 * Derive a consistent color palette from a brand color.
 *
 * @param brandColor  The instrument's accent color 
 * @param opts.knob   Optional separate knob color (defaults to brandColor)
 * @param opts.dim    Optional explicit dim color (defaults to auto-derived)
 */
export function useInstrumentColors(
  brandColor: string,
  opts?: { knob?: string; dim?: string },
): InstrumentColors {
  // A format look (ProTracker 2.3, the design cards) or an exclusive look (silver 303) owns every surface: the editor then takes
  // the look's text and border colours and the panel tokens of src/styles/treatment-tokens.css
  // instead of the instrument's brand colour. Callers append hex alpha, so these stay hex.
  const look = useThemeStore((s) => {
    const theme = s.getCurrentTheme();
    return theme.layers?.treatments?.length || exclusiveThemeActive(s) ? `${theme.colors.text}|${theme.colors.border}` : '';
  });
  const panelBg = '';
  if (look) {
    const [text, border] = look.split('|');
    return {
      accent: text,
      knob: text,
      dim: border,
      panelBg,
      panelStyle: {
        background: 'var(--ft-panel-bg, var(--color-bg-secondary))',
        backgroundOrigin: 'border-box',
        borderColor: 'var(--ft-panel-border, var(--color-border))',
      },
    };
  }
  const accent = brandColor;
  const knob = (opts?.knob ?? brandColor);
  const dim = (opts?.dim ?? hexToDim(brandColor));
  // A translucent wash of the accent, not the opaque `dim`: the editor's own
  // background shows through the module panels. Before April the panel class
  // was built at runtime (`bg-[${dim}]`), which Tailwind never generates, so the
  // panels were see-through; making the colour real made them solid.
  const panelStyle: React.CSSProperties = {
    backgroundColor: accent + '14', // ~8% opacity hex suffix
    borderColor: accent + '33', // 20% opacity hex suffix
  };

  return { accent, knob, dim, panelBg, panelStyle };
}
