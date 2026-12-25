/**
 * The ranges of the Geonkick knobs that the panel and the MIDI page share, in the units the engine takes
 * (seconds, Hz, levels). The panel spreads a row into its Knob; storedKnobRoutes.ts turns 0-1 into the same values.
 */
export interface GeonkickKnobRange { min: number; max: number; logarithmic?: true }

const LEVEL: GeonkickKnobRange = { min: 0, max: 1 };
const FREQUENCY: GeonkickKnobRange = { min: 20, max: 20000, logarithmic: true };

export const GEONKICK_KNOBS = {
  length: { min: 0.05, max: 4 },
  amplitude: LEVEL,
  limiter: { min: 0, max: 1.5 },
  filterCutoff: FREQUENCY,
  filterQ: { min: 0.1, max: 20 },
  distDrive: { min: 0, max: 10 },
  distVolume: { min: 0, max: 2 },
  osc0Freq: FREQUENCY, osc0Amp: LEVEL,
  osc1Freq: FREQUENCY, osc1Amp: LEVEL,
  osc2Freq: FREQUENCY, osc2Amp: LEVEL,
} satisfies Record<string, GeonkickKnobRange>;

/** The value at a 0-1 turn, by the law the panel's Knob draws. */
export const geonkickKnobAt = ({ min, max, logarithmic }: GeonkickKnobRange, turn: number): number =>
  logarithmic ? min * (max / min) ** turn : min + turn * (max - min);
