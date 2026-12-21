/** Knob ranges with the "Wide" toggles on, as the reference site maps them (0-1 knob in). */
export const wideCutoffHz = (knob: number): number => 10 * Math.pow(500, knob);   // 10-5000 Hz
export const wideEnvModPercent = (knob: number): number => knob * 300;            // 0-300 %
