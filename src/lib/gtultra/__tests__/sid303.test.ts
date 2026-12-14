import { describe, it, expect } from 'vitest';
import { compileSid303, sid303Step, hzToCutoffRegister, resonanceRegister, DEFAULT_SID303, type Sid303Rows } from '../sid303';

/** Frames the filter program spends sweeping (sum of the modulation row times). */
const sweepFrames = (p: Sid303Rows) => p.left.reduce((n, l) => n + (l >= 0x01 && l <= 0x7f ? l : 0), 0);

describe('SID 303 register mapping', () => {
  const cfg = { ...DEFAULT_SID303, cutoff: 0.7, resonance: 0.6, envMod: 0.6, decay: 0.6, accent: 0.8 };
  const patch = compileSid303(cfg, 1, 0b010);
  const [normal, accent, normalHeld, accentHeld] = patch.voices;

  it('filter program: low pass with resonance and routing, peak, sweep, base, stop', () => {
    const f = normal.filter;
    expect(f.left[0]).toBe(0x90);
    expect(f.right[0]).toBe((resonanceRegister(0.6) << 4) | 0b010);
    expect(f.left[1]).toBe(0x00); // peak cutoff set in the same frame
    expect(f.left.at(-1)).toBe(0xff);
    expect(f.left.at(-2)).toBe(0x00);
    expect(f.right[1]).toBeGreaterThan(f.right.at(-2)!); // envelope starts above the base cutoff
    expect(f.left.length).toBeLessThanOrEqual(42);
    for (let i = 2; i < f.left.length - 2; i++) expect(f.right[i] === 0 || f.right[i] >= 0x80).toBe(true); // sweep holds or falls, never rises
  });

  it('accent: louder start, higher filter peak, shorter filter decay, same resting level', () => {
    expect(accent.sr).toBe(normal.sr);
    expect(normal.sr >> 4).toBeLessThan(15); // sustain below the attack peak leaves room for the accent
    expect(accent.ad & 0x0f).toBeGreaterThan(normal.ad & 0x0f); // slow decay from 15 = louder first part
    expect(accent.filter.right[1]).toBeGreaterThan(normal.filter.right[1]);
    expect(sweepFrames(accent.filter)).toBeLessThan(sweepFrames(normal.filter));
    expect(accent.filter.right.at(-2)).toBe(normal.filter.right.at(-2));
  });

  it('envelope modulation 0 leaves the cutoff on the base', () => {
    const flat = compileSid303({ ...cfg, envMod: 0, accent: 0 }, 1).voices[0];
    expect(sweepFrames(flat.filter)).toBe(0);
    expect(flat.sr >> 4).toBe(15);
  });

  it('gate length: gated voices clear the gate bit, held voices never do', () => {
    // note init plays the gate-off first wave; the wave table's first row opens the gate
    expect(normal.firstwave & 1).toBe(0);
    expect(normal.wave.left[0]).toBe(0x21);
    expect(normal.wave.left[2] & 1).toBe(0);
    expect(compileSid303({ ...cfg, gateLength: 0 }, 1).voices[0].wave.left[1]).toBe(1);
    expect(compileSid303({ ...cfg, gateLength: 1 }, 1).voices[0].wave.left[1]).toBe(15);
    for (const v of [normalHeld, accentHeld]) expect(v.wave.left).toEqual([0x21, 0xff]);
  });

  it('slide: tone portamento on the target note, held instrument on the note before', () => {
    expect(sid303Step(10, 5, {})).toEqual({ instrument: 10, command: 0, data: 0 });
    expect(sid303Step(10, 5, { accent: true, nextSlides: true })).toEqual({ instrument: 13, command: 0, data: 0 });
    expect(sid303Step(10, 5, { slide: true })).toEqual({ instrument: 10, command: 3, data: 5 });
    const fast = compileSid303({ ...cfg, slideTime: 0.1 }, 1).slideSpeed;
    const slow = compileSid303({ ...cfg, slideTime: 1 }, 1).slideSpeed;
    expect(fast).toBeGreaterThan(slow);
    expect(slow).toBeGreaterThan(0);
    expect(fast).toBeLessThan(0x8000); // 0x8000 and up means relative speed in GoatTracker
  });

  it('waveform switch and chip calibration', () => {
    expect(normal.firstwave).toBe(0x20);
    expect(patch.pulse).toBeNull();
    const square = compileSid303({ ...cfg, waveform: 'square' }, 1);
    expect(square.voices[0].firstwave).toBe(0x40);
    expect(square.pulse).not.toBeNull();
    expect(hzToCutoffRegister(1000, 0)).not.toBe(hzToCutoffRegister(1000, 1));
    for (const model of [0, 1] as const) {
      let prev = -1;
      for (let hz = 100; hz < 12000; hz *= 1.2) { const r = hzToCutoffRegister(hz, model); expect(r).toBeGreaterThanOrEqual(prev); expect(r).toBeLessThanOrEqual(255); prev = r; }
    }
  });
});
