import { describe, expect, it } from 'vitest';
import {
  FM1AMB_CP, drumPatterns, echoSeconds, euclid, fm1ambPlots, glideSeconds, hatOpenSeconds, levelOf, stepSeconds, swingShare,
} from '../fm1ambCurves';

describe('fm1ambCurves (amb.c laws)', () => {
  it('ports en_euclid (Bjorklund)', () => {
    expect(euclid(3, 8, 0)).toBe(0b01001001); // x..x..x. (LSB = step 0)
    expect(euclid(4, 16, 0)).toBe(0x1111);
    expect(euclid(0, 16, 0)).toBe(0);
    expect(euclid(1, 7, 3)).toBe(1 << 3);
    expect(euclid(5, 8, 0).toString(2).split('1').length - 1).toBe(5);
  });

  it('scales Hits into the three drum lanes', () => {
    expect(drumPatterns(0)).toEqual([0, 0, 0]);
    const full = drumPatterns(100).map((m) => m.toString(2).split('1').length - 1);
    expect(full).toEqual([5, 7, 3]); // DRUM_KMAX
  });

  it('follows the level, time and tempo laws', () => {
    expect(levelOf(100)).toBeCloseTo(1);
    expect(levelOf(50)).toBeCloseTo(0.25);
    expect(stepSeconds(60)).toBeCloseTo(0.25);
    expect(echoSeconds(3, 120)).toBeCloseTo(2); // 1 bar at 120
    expect(echoSeconds(5, 30)).toBeLessThanOrEqual(62000 / 11025); // 4 bars at 30 do not fit the tape
    expect(glideSeconds(0)).toBeCloseTo(0.02);
    expect(glideSeconds(100)).toBeCloseTo(1.22);
    expect(swingShare(100)).toBeCloseTo(0.5);
    expect(hatOpenSeconds(0)).toBeCloseTo(0.6);
  });

  it('plots move with their knobs', () => {
    const at = (over: Record<number, number>) => fm1ambPlots((i) => over[i] ?? 50, ['#0ff', '#fa0']);
    const base = at({ [FM1AMB_CP.TEMPO]: 72 });
    expect(Object.keys(base).sort()).toEqual(['Bass', 'Layers', 'Motion', 'Pulse', 'Space']);
    const moved = at({ [FM1AMB_CP.TEMPO]: 72, [FM1AMB_CP.GLIDE]: 90, [FM1AMB_CP.HITS]: 100, [FM1AMB_CP.PAD]: 10 });
    expect(moved.Bass[0].series[0].points).not.toEqual(base.Bass[0].series[0].points);
    expect(moved.Motion[0].series[0].points).not.toEqual(base.Motion[0].series[0].points);
    expect(moved.Layers[0].series[0].points).not.toEqual(base.Layers[0].series[0].points);
  });
});
