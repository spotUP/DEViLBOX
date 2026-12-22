/** The two lane targets that are a player's hand on the keyboard, not a stored setting of the instrument. */
export const PITCH_BEND_LANE = 'performance.pitchBend';
export const AFTERTOUCH_LANE = 'performance.aftertouch';

/** Where the hand rests: the wheel in the middle, no pressure. Null for any other parameter. */
export const performanceRest = (parameter: string): number | null =>
  parameter === PITCH_BEND_LANE ? 0.5 : parameter === AFTERTOUCH_LANE ? 0 : null;
