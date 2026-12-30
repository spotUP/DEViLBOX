/**
 * SectionHeader — Colored accent dot + section title.
 *
 * Replaces 5+ inline copies across instrument editors and effects.
 * Two sizes: 'sm' (instrument editors) and 'lg' (effect editors, with glow).
 */

import { resolveControlTone, type ControlTone } from '@components/ui/controlColor';

interface SectionHeaderProps {
  /** Raw colour of the dot. Prefer `tone`: a name follows the theme, a hex does not. */
  color?: string;
  /** Named colour of the dot, resolved through the theme's CSS variables. Wins over `color`. */
  tone?: ControlTone;
  title: string;
  /** 'sm' = w-1 h-4 dot (default). 'lg' = w-1.5 h-5 dot with glow. The title is the same in both. */
  size?: 'sm' | 'lg';
}

/** A section title of a panel: as it is written, 11 px, medium. No capitals by class, no letter spacing, no bold. */
const TITLE = 'text-[11px] font-medium text-text-primary';

export function SectionHeader({ color: colorProp, tone, title, size = 'sm' }: SectionHeaderProps) {
  const color = resolveControlTone(tone, colorProp, 'var(--color-accent)');
  if (size === 'lg') {
    return (
      <div className="flex items-center gap-2.5 mb-4">
        <div
          className="w-1.5 h-5 rounded-full"
          style={{ backgroundColor: color, boxShadow: `var(--ft-soft-shadow, 0 0 8px color-mix(in srgb, ${color} 38%, transparent))` }}
        />
        <h3 className={TITLE}>{title}</h3>
      </div>
    );
  }
  return (
    <div className="flex items-center gap-2 mb-4">
      <div className="w-1 h-4 rounded-full" style={{ backgroundColor: color }} />
      <h3 className={TITLE}>{title}</h3>
    </div>
  );
}
