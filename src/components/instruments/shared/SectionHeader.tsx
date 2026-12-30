/**
 * SectionHeader — Colored accent dot + bold title.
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
  /** 'sm' = w-1 h-4 dot, text-sm (default). 'lg' = w-1.5 h-5 dot with glow, text-xs font-black. */
  size?: 'sm' | 'lg';
  /** The title as it is written, in the panel's section-title type (11 px, medium), not in bold capitals. */
  plainCase?: boolean;
}

export function SectionHeader({ color: colorProp, tone, title, size = 'sm', plainCase = false }: SectionHeaderProps) {
  const color = resolveControlTone(tone, colorProp, 'var(--color-accent)');
  if (size === 'lg') {
    return (
      <div className="flex items-center gap-2.5 mb-4">
        <div
          className="w-1.5 h-5 rounded-full"
          style={{ backgroundColor: color, boxShadow: `var(--ft-soft-shadow, 0 0 8px color-mix(in srgb, ${color} 38%, transparent))` }}
        />
        <h3 className="text-xs font-black text-text-primary uppercase tracking-[0.15em]">{title}</h3>
      </div>
    );
  }
  return (
    <div className="flex items-center gap-2 mb-4">
      <div className="w-1 h-4 rounded-full" style={{ backgroundColor: color }} />
      <h3 className={plainCase ? 'text-[11px] font-medium text-text-primary' : 'text-sm font-bold text-text-primary uppercase tracking-wide'}>{title}</h3>
    </div>
  );
}
