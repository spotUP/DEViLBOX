/**
 * es5503PanelValues.ts - the values of the ES5503 engine as its drawn panels move and show them (ESQ-1, Mirage).
 * Ranges and choices come from CHIP_SYNTH_DEFS.MAMEES5503, the table the MIDI routes are built from.
 */
import { CHIP_SYNTH_DEFS, type ChipParameterDef } from '@constants/chipParameters';

export const def = (key: string): ChipParameterDef => {
  const found = CHIP_SYNTH_DEFS.MAMEES5503.parameters.find((p) => p.key === key);
  if (!found) throw new Error(`ES5503 has no parameter ${key}`);
  return found;
};
export const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));
export const stepped = (p: ChipParameterDef): boolean => p.type !== 'knob' || (p.step ?? 0) >= 1;
const low = (p: ChipParameterDef): number => p.min ?? 0;
const high = (p: ChipParameterDef): number => p.max ?? 1;
export const toValue = (p: ChipParameterDef, turn: number): number =>
  p.logarithmic ? low(p) * (high(p) / low(p)) ** turn
    : stepped(p) ? Math.round(low(p) + turn * (high(p) - low(p))) : low(p) + turn * (high(p) - low(p));
export const toTurn = (p: ChipParameterDef, value: number): number =>
  clamp01(p.logarithmic ? Math.log(value / low(p)) / Math.log(high(p) / low(p)) : (value - low(p)) / (high(p) - low(p)));
export const stepOf = (p: ChipParameterDef): number => (stepped(p) ? 1 / (high(p) - low(p)) : 0.01);
export const textOf = (p: ChipParameterDef, value: number): string =>
  p.options?.find((o) => o.value === Math.round(value))?.label
    ?? (p.unit === 's' ? `${value.toFixed(3)} s` : stepped(p) ? String(Math.round(value)) : `${Math.round(value * 100)}%`);
