/**
 * Keyboard step logic for `Knob`. Pure so it can be tested without React.
 *
 * Without a `step` prop the step is 1/100 of the range, and the result is
 * rounded only as finely as that step needs: ranges wider than 100 stay
 * integer, a 0..1 knob moves in 0.01 (it used to round to tenths, which ate
 * every arrow press).
 */
export function knobKeyStep(min: number, max: number, step?: number): number {
  return step !== undefined && step > 0 ? step : (max - min) / 100;
}

export function roundKnobKeyValue(value: number, min: number, max: number, step?: number): number {
  if (step !== undefined && step > 0) return Math.round(value / step) * step;
  if (max - min > 100) return Math.round(value);
  const decimals = Math.max(0, Math.ceil(-Math.log10(knobKeyStep(min, max))));
  const scale = 10 ** decimals;
  return Math.round(value * scale) / scale;
}
