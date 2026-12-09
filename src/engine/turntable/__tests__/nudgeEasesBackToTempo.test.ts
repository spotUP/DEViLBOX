/**
 * A nudge eases back to the tempo, never past it.
 *
 * Owner, 2026-12-09: "when i nudge the record forward it goes fast and then
 * slower than the actual tempo, that is not how it works it should only slow
 * down to the current tempo". The P-only motor and the record's drag settled
 * the platter ~5% slow, and the trackpad's inertia tail read as a slow forward
 * drag that braked the record below the tempo.
 *
 * Owner, 2026-12-09: "scratching backwards and releasing it does not feel
 * natural either slows down with a nice ease and then shoots away instantly
 * use the turntable physics". The scratch exited on idle mid-recovery and
 * snapped the rate to 1.0.
 */
import { describe, it, expect, vi } from 'vitest';

vi.mock('../../TrackerReplayer', () => ({ getTrackerReplayer: () => ({ isPlaying: () => true, setTempoMultiplier: () => {}, setPitchMultiplier: () => {}, getC64SIDEngine: () => null }) }));
vi.mock('../../ToneEngine', () => ({ getToneEngine: () => ({ setScratchLiveGate: () => {} }) }));
vi.mock('../../dj/DeckScratchBuffer', () => ({ DeckScratchBuffer: class {}, TRACKER_SCRATCH_BUFFER_ID: 'x' }));
import { TurntablePhysics } from '../TurntablePhysics';
import { TrackerScratchController } from '../../TrackerScratchController';

const DT = 1 / 60;
const EPS = 1e-9;

function rates(p: TurntablePhysics, frames: number): number[] {
  return Array.from({ length: frames }, () => p.tick(DT));
}

describe('nudge recovery in TurntablePhysics', () => {
  it('normal play holds exactly 1.0', () => {
    const p = new TurntablePhysics();
    for (const r of rates(p, 300)) expect(r).toBeCloseTo(1, 6);
  });

  it('forward nudge (hand push) eases down to 1.0, never below', () => {
    const p = new TurntablePhysics();
    p.setTouching(true);
    p.setHandRate(1.6);
    rates(p, 10);
    p.setTouching(false);
    const after = rates(p, 240);
    expect(after[0]).toBeGreaterThan(1.2);
    for (const r of after) expect(r).toBeGreaterThanOrEqual(1 - EPS);
    expect(after[after.length - 1]).toBeCloseTo(1, 4);
  });

  it('forward nudge (impulse, DJ deck wheel) eases down to 1.0, never below', () => {
    const p = new TurntablePhysics();
    p.applyImpulse(TurntablePhysics.deltaToImpulse(-4000));
    const after = rates(p, 240);
    expect(after[0]).toBeGreaterThan(1.1);
    for (const r of after) expect(r).toBeGreaterThanOrEqual(1 - EPS);
    expect(after[after.length - 1]).toBeCloseTo(1, 4);
  });

  it('backward nudge eases up to 1.0, never above', () => {
    for (const nudge of [
      (p: TurntablePhysics) => { p.setTouching(true); p.setHandRate(0.4); rates(p, 10); p.setTouching(false); },
      (p: TurntablePhysics) => { p.applyImpulse(TurntablePhysics.deltaToImpulse(4000)); },
    ]) {
      const p = new TurntablePhysics();
      nudge(p);
      const after = rates(p, 240);
      expect(after[0]).toBeLessThan(0.9);
      for (const r of after) expect(r).toBeLessThanOrEqual(1 + EPS);
      expect(after[after.length - 1]).toBeCloseTo(1, 4);
    }
  });
});

describe('backward scratch release', () => {
  it('rises continuously and monotonically through 0 to 1.0, never above', () => {
    const p = new TurntablePhysics();
    p.setTouching(true);
    p.setHandRate(-1.5);
    rates(p, 20);
    const start = p.playbackRate;
    expect(start).toBeLessThan(-1.2);
    p.setTouching(false);
    const after = rates(p, 300);
    // Largest step the slipmat pull can make in one frame from the start error.
    const maxStep = 14 * DT * (1 - start) + EPS;
    let prev = start;
    for (const r of after) {
      expect(r - prev).toBeGreaterThanOrEqual(-EPS);
      expect(r - prev).toBeLessThanOrEqual(maxStep);
      expect(r).toBeLessThanOrEqual(1 + EPS);
      prev = r;
    }
    expect(after.some((r) => Math.abs(r) < 0.1)).toBe(true);
    expect(after[after.length - 1]).toBeCloseTo(1, 4);
  });

  it('the tracker scratch stays engaged until the motor has the record back at tempo', () => {
    let frame: ((now: number) => void) | null = null;
    vi.stubGlobal('requestAnimationFrame', (cb: (now: number) => void) => { frame = cb; return 1; });
    vi.stubGlobal('cancelAnimationFrame', () => {});
    const sc = new TrackerScratchController() as unknown as {
      _isActive: boolean; physics: TurntablePhysics; lastEventTime: number; lastTickTime: number;
      startPhysicsLoop(): void; exitScratchMode(r: unknown): void;
    };
    let exitRate: number | null = null;
    sc.exitScratchMode = () => { exitRate = sc.physics.playbackRate; sc._isActive = false; };
    sc._isActive = true;
    sc.physics.setTouching(true);
    sc.physics.setHandRate(-1.5);
    for (let i = 0; i < 20; i++) sc.physics.tick(DT);
    sc.physics.setTouching(false);
    sc.lastEventTime = 0;
    sc.startPhysicsLoop();
    let now = 1000; // idle far past the timeout from the first frame
    sc.lastTickTime = now;
    for (let i = 0; i < 600 && exitRate === null; i++) { now += DT * 1000; frame!(now); }
    vi.unstubAllGlobals();
    expect(exitRate).not.toBeNull();
    expect(Math.abs(exitRate! - 1)).toBeLessThan(0.01);
  });
});

describe('wheel direction', () => {
  it('scroll up (negative deltaY) pushes the record forward, scroll down pulls it back', () => {
    expect(TurntablePhysics.deltaToImpulse(-100)).toBeGreaterThan(0);
    expect(TurntablePhysics.deltaToImpulse(100)).toBeLessThan(0);
    expect(TurntablePhysics.scrollNudgeToAngularVelocity(-100, DT)).toBeGreaterThan(0);
    expect(TurntablePhysics.scrollNudgeToAngularVelocity(100, DT)).toBeLessThan(0);
  });
});

describe('tracker wheel nudge', () => {
  it('the trackpad inertia tail of a forward flick never slows the record below tempo', () => {
    const sc = new TrackerScratchController() as unknown as {
      onScrollDelta(d: number, t: number, m?: number): boolean;
      enterScratchMode(r: unknown): void; _isActive: boolean; physics: TurntablePhysics;
    };
    sc.enterScratchMode = () => { sc._isActive = true; };
    let t = 100_000;
    // Flick: big deltas, then the Mac inertia tail decaying to 1px per frame.
    for (const d of [-40, -40, -30, -20, -12, -8, -5, -3, -2, -1, -1]) {
      t += DT * 1000;
      expect(sc.onScrollDelta(d, t)).toBe(true);
      expect(sc.physics.tick(DT)).toBeGreaterThanOrEqual(1 - EPS);
    }
  });
});

// Owner, 2026-12-09: holding the record still "still scroll but very slow".
describe('hand holding the record', () => {
  it('stops the record dead while the motor keeps spinning', () => {
    const p = new TurntablePhysics();
    rates(p, 60);
    p.setTouching(true);
    p.setHandVelocity(0);
    const r = rates(p, 120);
    expect(Math.abs(r[r.length - 1])).toBeLessThan(1e-4);
  });
});
