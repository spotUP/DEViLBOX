/**
 * Optional "Scroll text" from the export dialog, appended to the scroller of every native ROM / disk player.
 * Each target's own scroll-text function calls romScrollText on its base text, then applies its charset and length.
 */

// shortcut: module state set by the export dialog right before an export, so the deep builder chains need no new
// parameter; upgrade to an explicit export option if two exports ever run at once.
let custom = '';

export function setRomScrollText(text: string): void {
  custom = text.replace(/\s+/g, ' ').trim();
}

/** `base`, then the custom scroll text, three spaces apart; either may be empty. */
export function romScrollText(base: string, extra: string = custom): string {
  return [base.trim(), extra].filter(Boolean).join('   ');
}
