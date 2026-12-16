import { describe, it, expect } from 'vitest';
import { cutoffHz, decayTauMs, ladderDb, envCutoffHz, saturate, driveTransfer, delaySeconds, reverbLevel, atek303Plots } from '../atek303Curves';
import { DEFAULT_ATEK303, ATEK303_PARAMS } from '@/engine/atek303/atek303Params';
import { ATEK303_SECTIONS } from '../../controls/atek303Sections';

describe('atek303Curves laws (atek_voice.c, fx.c)', () => {
  it('cutoff knob spans 314 Hz .. 2394 Hz, decay spans T 200 ms .. 2.5 s', () => {
    expect(cutoffHz(0)).toBeCloseTo(313.8, 1);
    expect(cutoffHz(1)).toBeCloseTo(2394.4, 1);
    expect(decayTauMs(0) * Math.LN10).toBeCloseTo(200, 3);
    expect(decayTauMs(1) * Math.LN10).toBeCloseTo(2500, 2);
  });
  it('filter: flat passband, steep skirt, resonance peak', () => {
    expect(ladderDb(10, 1000, 0)).toBeCloseTo(0, 1);
    expect(ladderDb(8000, 1000, 0) - ladderDb(16000, 1000, 0)).toBeGreaterThan(18);
    expect(ladderDb(1000, 1000, 0.9)).toBeGreaterThan(ladderDb(100, 1000, 0.9));
  });
  it('envelope settles below the cutoff by the offset; accent opens further', () => {
    expect(envCutoffHz(0, 0.3, 0.8, 0.4, 0, false)).toBeGreaterThan(cutoffHz(0.3));
    expect(envCutoffHz(10, 0.3, 0.8, 0.4, 0, false)).toBeLessThan(cutoffHz(0.3));
    expect(envCutoffHz(0.03, 0.3, 0.8, 0.4, 1, true)).toBeGreaterThan(envCutoffHz(0.03, 0.3, 0.8, 0.4, 0, true));
  });
  it('saturation, drive, delay, reverb', () => {
    expect(saturate(0.1, 0)).toBe(0.1);
    expect(saturate(10, 0.6)).toBeLessThan(0.61);
    expect(driveTransfer(0.3, 0, 1, 1)).toBe(0.3);
    expect(Math.abs(driveTransfer(1, 3, 1, 1))).toBeLessThanOrEqual(1.2 * 2);
    expect(delaySeconds(3)).toBeCloseTo(0.36, 6);
    expect(reverbLevel(0.001, 0.5, 1, 1)).toBe(0);
    expect(reverbLevel(1, 0.9, 0, 1)).toBeLessThan(reverbLevel(1, 1, 0, 1) + 1e-9);
  });
});

describe('atek303 panel reachability', () => {
  it('every parameter sits in exactly one section', () => {
    const all = ATEK303_SECTIONS.flatMap((s) => s.keys);
    expect(new Set(all).size).toBe(all.length);
    expect([...all].sort()).toEqual(ATEK303_PARAMS.map((p) => p.id).sort());
  });
  it('each section has a plot whose stroke moves with its knob', () => {
    const turn: Record<string, [string, number]> = {
      voice: ['cutoff', 0.9], envelope: ['decay', 0.9], analog: ['otaSaturation', 2], drive: ['drive', 0.9],
      modulation: ['modRate', 0.8], delay: ['delayFeedback', 0.9], reverb: ['reverbDecay', 0.1],
    };
    const base = DEFAULT_ATEK303;
    const withType: Record<string, number> = { ...base, driveType: 1 };
    const plots0 = atek303Plots((k) => withType[k] ?? 0, ['#0ff', '#f0f']);
    for (const s of ATEK303_SECTIONS) {
      const [key, v] = turn[s.group];
      const moved = atek303Plots((k) => (k === key ? v : withType[k] ?? 0), ['#0ff', '#f0f']);
      expect(plots0[s.group].length).toBeGreaterThan(0);
      expect(JSON.stringify(moved[s.group][0].series)).not.toBe(JSON.stringify(plots0[s.group][0].series));
    }
  });
});
