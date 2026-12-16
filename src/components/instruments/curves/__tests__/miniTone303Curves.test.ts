import { describe, it, expect } from 'vitest';
import { cutoffHz, ladderDb, envCutoffHz, driveShape, oscSample, pulseDuty, ampLevel, miniTone303Plots } from '../miniTone303Curves';
import { DEFAULT_MINITONE303, MINITONE303_PARAMS } from '@/engine/minitone303/miniTone303Params';
import { MINITONE303_SECTIONS } from '../../controls/miniTone303Sections';

describe('miniTone303Curves laws (eng_tb303.c)', () => {
  it('cutoff knob spans 30 Hz .. 16 kHz', () => {
    expect(cutoffHz(0)).toBeCloseTo(30, 6);
    expect(cutoffHz(127)).toBeCloseTo(16000, 3);
  });
  it('ladder: unity passband at zero resonance, steep skirt, resonance peak at cutoff', () => {
    expect(ladderDb(10, 1000, 0)).toBeCloseTo(0, 1);
    expect(ladderDb(8000, 1000, 0) - ladderDb(16000, 1000, 0)).toBeGreaterThan(18);
    expect(ladderDb(1000, 1000, 120)).toBeGreaterThan(ladderDb(100, 1000, 120));
  });
  it('filter envelope opens up to 52 steps at ENVM 127 and decays to the cutoff; accent opens further', () => {
    expect(envCutoffHz(0, 40, 127, 80, 0, false)).toBeCloseTo(cutoffHz(40 + 127 * (13312 / 32768) * (127 / 128)), 3);
    expect(envCutoffHz(20, 40, 127, 80, 0, false)).toBeCloseTo(cutoffHz(40), 3);
    expect(envCutoffHz(0, 40, 80, 80, 127, true)).toBeGreaterThan(envCutoffHz(0, 40, 80, 80, 127, false));
  });
  it('drive, oscillator, amp envelope', () => {
    expect(driveShape(0.5, 0)).toBeCloseTo(0.375, 6);
    expect(driveShape(1, 127)).toBeLessThan(1);
    expect(pulseDuty(0)).toBeCloseTo(520 / 4096, 6);
    expect(oscSample(0.25, 0, 64)).toBeCloseTo(-0.375, 6);
    expect(ampLevel(0.3, 0, 60, 127, 25, 0.6)).toBeCloseTo(1, 2);
    expect(ampLevel(1.5, 0, 60, 127, 25, 0.6)).toBeLessThan(0.01);
  });
});

describe('miniTone303 panel reachability', () => {
  it('every parameter sits in exactly one section', () => {
    const all = MINITONE303_SECTIONS.flatMap((s) => s.keys);
    expect(new Set(all).size).toBe(all.length);
    expect([...all].sort()).toEqual(MINITONE303_PARAMS.map((p) => p.id).sort());
  });
  it('each section has a plot whose stroke moves with its knob', () => {
    const turn: Record<string, string> = { vcoVcf: 'cutoff', envOut: 'decay', amp: 'release' };
    const base = miniTone303Plots((k) => DEFAULT_MINITONE303[k] ?? 0, ['#0ff', '#f0f']);
    for (const s of MINITONE303_SECTIONS) {
      const key = turn[s.group];
      const moved = miniTone303Plots((k) => (k === key ? (DEFAULT_MINITONE303[k] ?? 0) * 0.5 + 10 : DEFAULT_MINITONE303[k] ?? 0), ['#0ff', '#f0f']);
      expect(base[s.group].length).toBeGreaterThan(0);
      expect(JSON.stringify(moved[s.group][0].series)).not.toBe(JSON.stringify(base[s.group][0].series));
    }
  });
});
