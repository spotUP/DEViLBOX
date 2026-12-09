import React from 'react';
import { BADGE_ALPHA } from './controlColor';

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  /**
   * Any CSS colour. Default is the theme accent. A decorative colour goes
   * through `themeHue()` first (or is a `var(--hue-*)` already), so it follows the theme.
   */
  color?: string;
}

const pct = (alpha: number) => `${alpha * 100}%`;

/** The one chip / badge / tag look: a wash of the colour, the label in the colour, an edge. */
export const Badge: React.FC<BadgeProps> = ({ color = 'var(--color-accent)', className = '', style, children, ...rest }) => (
  <span
    data-ui="badge"
    className={`inline-flex items-center px-1 py-0.5 rounded border text-[9px] font-mono leading-none whitespace-nowrap ${className}`}
    style={{
      color,
      // A themed hue is washed with its wash variant (themeHueWashes); any other colour with itself.
      backgroundColor: `color-mix(in srgb, ${color.replace(/^var\((--hue-[a-z]+)\)$/, 'var($1-wash)')} ${pct(BADGE_ALPHA.bg)}, transparent)`,
      borderColor: `color-mix(in srgb, ${color} ${pct(BADGE_ALPHA.border)}, transparent)`,
      ...style,
    }}
    {...rest}
  >
    {children}
  </span>
);
