/**
 * Units of Furnace ADSR and LFO macro parameters. Songs before version 245 hold rates as 0-255 of the macro's range;
 * version 245 made them steps of a 16-bit position. The store holds the current units. Reference:
 * third-party/furnace-master/src/engine/instrument.cpp convertOldADSRLFO.
 *
 * `open` is DivInstrumentMacro::open: bit 0 = shown open in the editor, 2 = ADSR, 4 = LFO, 8 = active release.
 * ADSR values: 0 bottom, 1 top, 2 attack, 3 hold, 4 decay, 5 sustain, 6 sustain time, 7 sustain rate, 8 release.
 * LFO values: 0 bottom, 1 top, 11 speed, 12 wave, 13 phase.
 */
export const MACRO_OPEN_KIND = 6;
const ADSR = 2;
const RATES = [2, 4, 7, 8];

/** convertOldADSRLFO: values of a file before version 245 in current units. A sequence comes back unchanged. */
export function macroValuesFromPre245(data: readonly number[], open: number): number[] {
  const v = data.slice();
  const kind = open & MACRO_OPEN_KIND;
  if (!kind) return v;
  if (v[0] >= v[1]) v[0] = v[1] + ((255 + (v[0] - v[1]) * 255) >> 8);
  const span = Math.abs(v[1] - v[0]);
  if (kind & ADSR) {
    for (const i of RATES) v[i] = Math.trunc(((v[i] ?? 0) * (span << 8)) / 255);
    v[5] = v[0] + Math.trunc(((v[1] - v[0]) * v[5]) / 255);
  } else {
    v[11] = [(span * v[11]) >> 1, (span * v[11]) >> 2, v[11] << 6, v[11]][v[12] & 3];
  }
  return v;
}

/**
 * The inverse, for a file written before version 245: values convertOldADSRLFO turns back into `data`.
 * shortcut: old rates have 256 steps, so a finer or faster rate made in a newer Furnace becomes the next step (at most
 * 255); write version 245 or later when that matters.
 */
export function macroValuesToPre245(data: readonly number[], open: number): number[] {
  const v = data.slice();
  const kind = open & MACRO_OPEN_KIND;
  if (!kind) return v;
  const span = Math.abs(v[1] - v[0]);
  const step = (n: number, unit: number): number => (unit > 0 ? Math.min(255, Math.ceil(n / unit)) : 0);
  if (kind & ADSR) {
    v[5] = step(Math.abs(v[5] - v[0]) * 255, span);
    for (const i of RATES) v[i] = step((v[i] ?? 0) * 255, span * 256);
  } else if ((v[12] & 3) < 3) {
    v[11] = [step(v[11] * 2, span), step(v[11] * 4, span), step(v[11], 64)][v[12] & 3];
  }
  if (v[0] > v[1]) v[0] = v[1] + span + Math.floor((span - 1) / 255);
  return v;
}
