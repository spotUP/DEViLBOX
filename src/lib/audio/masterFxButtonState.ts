/**
 * How the Master FX button shows the chain. An enabled master effect changes
 * every song's sound, so the button says so even while its panel is closed
 * (owner, 2026-10-08: four effects were on and nothing in the main UI showed
 * it - "the master fx button in the main ui needs an active state").
 */
export interface MasterFxButtonState {
  /** Enabled effects in the chain. */
  activeCount: number;
  label: string;
  title: string;
  /** Tailwind token classes for the button's colour state. */
  toneClass: string;
}

export function masterFxButtonState(
  effects: readonly { enabled?: boolean; type?: string }[],
  panelOpen: boolean,
  /** The quick switch: the chain is bypassed, the effects keep their own on/off. */
  bypassed = false,
): MasterFxButtonState {
  const enabled = effects.filter((e) => e.enabled !== false);
  const active = bypassed ? [] : enabled;
  const activeCount = active.length;
  const label = enabled.length > 0 ? `Master FX (${enabled.length})` : 'Master FX';
  const title = bypassed
    ? 'Master effects chain bypassed'
    : activeCount > 0
      ? `Master effects chain: ${active.map((e) => e.type ?? 'effect').join(', ')}`
      : 'Master effects chain (no effects active)';
  // Active keeps the idle button's background and changes only the text to
  // the accent colour (owner's call); an open panel adds a ring on top, so
  // open and active are both visible at once.
  const base = activeCount > 0
    ? 'bg-dark-bgSecondary text-accent-primary'
    : 'bg-dark-bgSecondary text-text-secondary hover:text-text-primary';
  const toneClass = panelOpen ? `${base} ring-1 ring-accent-primary` : base;
  return { activeCount, label, title, toneClass };
}
