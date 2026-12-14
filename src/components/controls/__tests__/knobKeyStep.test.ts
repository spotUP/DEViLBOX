import { describe, it, expect } from 'vitest';
import { knobKeyStep, roundKnobKeyValue } from '../knobKeyStep';

const press = (v: number, min: number, max: number, step?: number) =>
  roundKnobKeyValue(Math.min(max, v + knobKeyStep(min, max, step)), min, max, step);

describe('knob keyboard default step', () => {
  it('moves a 0..1 knob in hundredths, not tenths', () => {
    expect(press(0.5, 0, 1)).toBe(0.51);
    expect(press(0.51, 0, 1)).toBe(0.52);
  });
  it('keeps integer steps on a 0..127 knob', () => {
    expect(press(64, 0, 127)).toBe(65);
  });
  it('honours an explicit step', () => {
    expect(press(4, 0, 10, 2)).toBe(6);
  });
  it('steps a bipolar -1..1 knob by 0.02', () => {
    expect(press(0, -1, 1)).toBe(0.02);
  });
});
