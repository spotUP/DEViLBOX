import { describe, expect, it } from 'vitest';
import { minPlayTimeRemaining } from '../minPlayGate';

// AUTODJ-SHORT-LOOP (owner 2026-11-30): tracker decks have no length (Infinity). A short looping
// song loops until Minimum Play Time, then the transition snaps to the next loop end.
describe('minPlayTimeRemaining', () => {
  it('holds a 20 s loop before the minimum even after it looped', () => {
    expect(minPlayTimeRemaining(60, 90, 40)).toBe(Infinity);
  });
  it('after the minimum waits for the next loop end, then goes', () => {
    expect(minPlayTimeRemaining(95, 90, 80)).toBe(Infinity);
    expect(minPlayTimeRemaining(100, 90, 100)).toBe(0);
  });
  it('goes at once after the minimum when the engine gave no loop event', () => {
    expect(minPlayTimeRemaining(90, 90, null)).toBe(0);
  });
  it('0 = off keeps the unknown length', () => {
    expect(minPlayTimeRemaining(500, 0, 100)).toBe(Infinity);
  });
});
