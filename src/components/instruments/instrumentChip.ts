import type React from 'react';
import { badgeColorStyle } from '@components/ui/controlColor';

/** Geometry every instrument-list chip shares (synth type, channel type): one height, padding, radius, font. */
const CHIP_CLASS = 'instrument-badge block truncate text-[9px] leading-none px-1 py-0.5 rounded border font-mono';

/**
 * Props for one instrument-list chip. `color`: the instrument's resolved colour (instrumentColor, theme-fitted),
 * undefined when Instrument Colors is off or the row is selected; then the `tokens` classes colour it.
 */
export function instrumentChipProps(color: string | undefined, tokens: string): { className: string; style?: React.CSSProperties } {
  return color ? { className: CHIP_CLASS, style: badgeColorStyle(color) } : { className: `${CHIP_CLASS} ${tokens}` };
}
