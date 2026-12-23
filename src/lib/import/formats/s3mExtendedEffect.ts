/**
 * Scream Tracker 3 / Impulse Tracker Sxy against the grid's Exy. The two number their sub-commands differently
 * (OpenMPT soundlib/ModCommand.cpp, ExtendedS3MtoMOD), and S2x finetune counts from -8 where E5x is signed.
 */
const S_TO_E: Readonly<Record<number, number>> = {
  0x0: 0x0, // filter
  0x1: 0x3, // glissando
  0x2: 0x5, // finetune
  0x3: 0x4, // vibrato waveform
  0x4: 0x7, // tremolo waveform
  0x8: 0x8, // panning
  0xb: 0x6, // pattern loop
  0xc: 0xc, // note cut
  0xd: 0xd, // note delay
  0xe: 0xe, // pattern delay
};
const E_TO_S = Object.fromEntries(Object.entries(S_TO_E).map(([s, e]) => [e, Number(s)])) as Readonly<Record<number, number>>;

/** Parameter of Exy for the parameter of Sxy; null when the grid has no such command. */
export function extendedS3MToGrid(param: number): number | null {
  const sub = S_TO_E[param >> 4];
  if (sub === undefined) return null;
  return (sub << 4) | ((param & 0x0f) ^ (sub === 0x5 ? 8 : 0));
}

/** Parameter of Sxy for the parameter of Exy; null when S has no such command. */
export function extendedGridToS3M(eff: number): number | null {
  const sub = E_TO_S[eff >> 4];
  if (sub === undefined) return null;
  return (sub << 4) | ((eff & 0x0f) ^ (sub === 0x2 ? 8 : 0));
}
