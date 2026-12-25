/** The logarithmic travel of a knob: equal turns are equal ratios. Shared by the Knob and the hardware panel knob. */

/** Zero has no logarithm: a range that starts at 0 (0 = off) counts from this offset, so its bottom is exactly `min`. */
const logOffset = (min: number, max: number): number => (min > 0 ? 0 : (max - min) / 100 - min);

/** Knob position 0-1 to the value there. */
export const linearToLog = (linear: number, min: number, max: number): number => {
  if (linear <= 0) return min;
  const offset = logOffset(min, max);
  const minLog = Math.log(min + offset);
  const maxLog = Math.log(max + offset);
  return Math.exp(minLog + linear * (maxLog - minLog)) - offset;
};

/** Value to its knob position 0-1. */
export const logToLinear = (value: number, min: number, max: number): number => {
  const offset = logOffset(min, max);
  const minLog = Math.log(min + offset);
  const maxLog = Math.log(max + offset);
  return (Math.log(value + offset) - minLog) / (maxLog - minLog);
};
