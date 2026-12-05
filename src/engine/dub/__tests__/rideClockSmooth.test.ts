/**
 * Owner 2026-12-05 (RIDE-SMOOTH): "can the fader anims be smooth instead of
 * stepped like they are now?" Rides only moved on the planner's 250 ms tick,
 * 4 writes a second, so a send ride climbed in visible stairs. A separate ride
 * clock (RIDE_CLOCK_MS) now moves them between planner ticks.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, resolve } from 'path';
import { RIDE_CLOCK_MS } from '../AutoDub';
import { RideBook } from '../rideRunner';
import { clampRide, type AutoDubRide } from '../chooseRide';

const MS_PER_BAR_AT_120 = 2000;

/** Every value one ride writes when ticked every `periodMs` at 120 BPM. */
function rideWrites(periodMs: number): { perBar: number; maxStep: number } {
  const ride: AutoDubRide = clampRide({ param: 'dub.channelSend.ch2', target: 0.8, bars: 2, curve: 'ease', returns: true });
  const book = new RideBook();
  book.start(ride, 0.3, 0, 0);
  const values: number[] = [0.3];
  for (let ms = periodMs; book.active.length > 0; ms += periodMs) {
    for (const o of book.tick({ bar: ms / MS_PER_BAR_AT_120, nowMs: ms, heldParams: new Set() })) {
      if (o.kind !== 'abandoned') values.push(o.value);
    }
  }
  let maxStep = 0;
  for (let i = 1; i < values.length; i++) maxStep = Math.max(maxStep, Math.abs(values[i] - values[i - 1]));
  return { perBar: (values.length - 1) / ride.bars, maxStep };
}

describe('Auto Dub rides move smoothly', () => {
  it('writes at least 16 times a bar at 120 BPM, in small steps', () => {
    const smooth = rideWrites(RIDE_CLOCK_MS);
    expect(smooth.perBar).toBeGreaterThanOrEqual(16);
    expect(smooth.maxStep).toBeLessThan(0.03);
    // The planner tick alone, for contrast: the stairs the owner saw.
    expect(rideWrites(250).maxStep).toBeGreaterThan(0.1);
  });

  it('runs the ride clock with the planner and stops it with the planner', () => {
    const src = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '../AutoDub.ts'), 'utf8');
    const start = src.slice(src.indexOf('export function startAutoDub'), src.indexOf('export function stopAutoDub'));
    const stop = src.slice(src.indexOf('export function stopAutoDub'), src.indexOf('export function stopAutoDub') + 600);
    expect(start).toContain('setInterval(rideClockTick, RIDE_CLOCK_MS)');
    expect(stop).toContain('clearInterval(_rideTimer)');
  });
});
