/**
 * The colour of an automation lane: one per parameter, the same on every channel and every synth
 * (owner 2026-12-22). A decorative palette, like channel colours; this table is its only home.
 * Mid-lightness hues, so a 13 percent fill and a thin line read on dark and on light themes.
 */
const LANE_PALETTE = [
  '#1fb5a0', // teal
  '#4d8df6', // blue
  '#9a6cf0', // violet
  '#e0a020', // amber
  '#e5604a', // red
  '#3fb950', // green
  '#d65fb0', // magenta
  '#38a8d8', // sky
  '#a8a428', // olive
  '#e07f30', // orange
] as const;

/** Parameters that often share a channel get fixed, distinct places in the palette. */
const PINNED: Record<string, number> = {
  cutoff: 0, resonance: 1, envMod: 2, decay: 3, accent: 4, volume: 5, pan: 6, delayMix: 6, tuning: 7, distortion: 8, waveform: 9,
};

/** Colour of the lane of parameter `key` ("tb303.cutoff"). The synth prefix and the id of an instrument's effect do not count. */
export function laneColor(key: string): string {
  const name = key.slice((key.startsWith('instrumentFx.') ? key.lastIndexOf('.') : key.indexOf('.')) + 1);
  const pinned = PINNED[name];
  if (pinned !== undefined) return LANE_PALETTE[pinned];
  let h = 2166136261;
  for (let i = 0; i < name.length; i++) h = Math.imul(h ^ name.charCodeAt(i), 16777619);
  return LANE_PALETTE[(h >>> 0) % LANE_PALETTE.length];
}
