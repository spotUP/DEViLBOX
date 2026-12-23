// @vitest-environment happy-dom
/**
 * The song is silent while a press on the pattern holds the record still. A release that the page
 * never saw (window switch, cancelled touch) left it silent until the next click on the pattern.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { TurntablePhysics } from '@/engine/turntable/TurntablePhysics';
import { followScratchGrab } from '../scratchGrab';

const pointer = (type: string, buttons: number): Event => Object.assign(new Event(type, { bubbles: true }), { buttons, clientY: 10 });

/** A record under a hand: its speed one second after the page got `lost`. */
function speedAfter(lost: (stop: () => void) => void): { held: number; after: number } {
  const physics = new TurntablePhysics();
  const held = { current: false };
  const stop = followScratchGrab(held, () => ({ onGrabMove: () => {}, onGrabEnd: () => physics.setTouching(false) }));
  const run = (): number => { let rate = 1; for (let i = 0; i < 180; i++) rate = physics.tick(1 / 60); return rate; };
  held.current = true;
  physics.setTouching(true);
  physics.setHandVelocity(0);
  const before = run();
  lost(stop);
  const after = run();
  stop();
  return { held: before, after };
}

afterEach(() => { vi.restoreAllMocks(); });

describe('a press on the pattern that never gets its release', () => {
  it.each<[string, (stop: () => void) => void]>([
    ['the window loses focus', () => window.dispatchEvent(new Event('blur'))],
    ['the touch is cancelled', () => document.dispatchEvent(pointer('pointercancel', 0))],
    ['the pointer comes back with no button down', () => document.dispatchEvent(pointer('pointermove', 0))],
    ['the pattern view closes', (stop) => stop()],
    ['the button goes up as usual', () => document.dispatchEvent(pointer('pointerup', 0))],
  ])('the song runs again when %s', (_name, lost) => {
    const { held, after } = speedAfter(lost);
    expect(Math.abs(held)).toBeLessThan(0.02);
    expect(after).toBeGreaterThan(0.98);
  });

  it('a move with the button down keeps the hand on the record', () => {
    const { after } = speedAfter(() => document.dispatchEvent(pointer('pointermove', 1)));
    expect(Math.abs(after)).toBeLessThan(0.02);
  });
});
