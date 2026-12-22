/**
 * The resting text colour of the fixed top bar ("Quiet line"): the quietest text token that still
 * reaches WCAG 4.5:1 on the page colour of the theme that is drawn right now, faded further toward
 * that page colour as far as 4.5:1 allows (owner 2026-12-22: inactive view tabs darker).
 */
import { useEffect, useState } from 'react';
import { contrastRatio, mixColors } from '@components/ui/controlColor';
import { exclusiveThemeActive, useThemeStore } from '@stores/useThemeStore';

const FLOOR = 4.5;
const QUIET_TOKENS = ['--color-text-muted', '--color-text-secondary'] as const;

/** `read` returns the value of a theme colour variable ('' when not set); `fade` false keeps the token as it is. */
export function quietTextColor(read: (variable: string) => string, fade = true): string {
  const bg = read('--color-bg');
  // No theme applied yet: the stylesheet's own defaults (Modern) are drawn, and its muted text passes.
  if (!bg) return `var(${QUIET_TOKENS[0]})`;
  const token = QUIET_TOKENS.find((variable) => contrastRatio(read(variable) || bg, bg) >= FLOOR);
  if (!token) return 'var(--color-text)';
  let color = `var(${token})`;
  for (let step = 1; fade && step < 20; step++) {
    const faded = mixColors(read(token), bg, step / 20);
    if (contrastRatio(faded, bg) < FLOOR) break;
    color = faded;
  }
  return color;
}

const readRoot = (variable: string): string => document.documentElement.style.getPropertyValue(variable).trim();

/** The colour of resting text in the top bar; follows every theme change (applyTheme writes the root style). */
export function useQuietTextColor(): string {
  // The Silver 303 looks stay pure: their print keeps its own colour.
  const printed = useThemeStore(exclusiveThemeActive);
  const [color, setColor] = useState(() => quietTextColor(readRoot, !printed));
  useEffect(() => {
    const update = (): void => setColor(quietTextColor(readRoot, !printed));
    const observer = new MutationObserver(update);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['style'] });
    update();
    return () => observer.disconnect();
  }, [printed]);
  return color;
}
