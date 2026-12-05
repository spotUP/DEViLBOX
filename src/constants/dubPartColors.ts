/**
 * Decorative palette for Auto Dub part tints in the pattern grid (like channel
 * colours: a fixed per-part hue, not a theme token). One entry per PartKind from
 * bridge/analysis/songParts; the index is what the grid tint data carries.
 */
import type { PartKind } from '@/bridge/analysis/songParts';

export interface DubPartColor {
  kind: PartKind;
  label: string;
  color: string;
}

export const DUB_PART_COLORS: readonly DubPartColor[] = [
  { kind: 'kick',     label: 'Kick',       color: '#ef4444' },
  { kind: 'snare',    label: 'Snare',      color: '#f97316' },
  { kind: 'hat',      label: 'Hi-Hat',     color: '#facc15' },
  { kind: 'perc',     label: 'Percussion', color: '#a3a3a3' },
  { kind: 'bass',     label: 'Bass',       color: '#3b82f6' },
  { kind: 'skank',    label: 'Skank',      color: '#22c55e' },
  { kind: 'chord',    label: 'Chord',      color: '#14b8a6' },
  { kind: 'pad',      label: 'Pad',        color: '#8b5cf6' },
  { kind: 'arpeggio', label: 'Arpeggio',   color: '#ec4899' },
  { kind: 'lead',     label: 'Lead',       color: '#06b6d4' },
  { kind: 'fx',       label: 'Effects',    color: '#d946ef' },
];

/** Same palette as 0..1 RGB, for the WebGL grid. */
export const DUB_PART_RGB: readonly [number, number, number][] = DUB_PART_COLORS.map(({ color }) => {
  const n = parseInt(color.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
});

export const dubPartIndex = (kind: PartKind): number => DUB_PART_COLORS.findIndex(p => p.kind === kind);
