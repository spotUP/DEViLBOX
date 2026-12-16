import { describe, it, expect } from 'vitest';
import { compileSid303, sid303Step, hzToCutoffRegister, resonanceRegister, DEFAULT_SID303, type Sid303Rows } from '../sid303';

/** Frames the filter program spends sweeping (sum of the modulation row times). */
const sweepFrames = (p: Sid303Rows) => p.left.reduce((n, l) => n + (l >= 0x01 && l <= 0x7f ? l : 0), 0);

describe('SID 303 register mapping', () => {
  const cfg = { ...DEFAULT_SID303, cutoff: 0.2, resonance: 0.6, envMod: 0.6, decay: 0.6, accent: 0.8 };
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

  it('accent: LMan envelopes, higher filter peak, same resting cutoff', () => {
    // LMan "Acid" and "Acid Accent" share one amplitude envelope: the accent is filter only
    expect([normal.ad, normal.sr]).toEqual([0x00, 0xe4]);
    expect([accent.ad, accent.sr]).toEqual([0x00, 0xe4]);
    expect(accent.filter.right[1]).toBeGreaterThan(normal.filter.right[1]);
  });

  it('envelope modulation 0 leaves the cutoff on the base', () => {
    const flat = compileSid303({ ...cfg, envMod: 0, accent: 0 }, 1).voices[0];
    expect(sweepFrames(flat.filter)).toBe(0);
  });

  it('gate length: gated voices clear the gate bit, held voices never do', () => {
    // note init plays the gated waveform at once, no test bit (it cut notes off with the hard restart)
    expect(normal.firstwave).toBe(0x21);
    expect(normal.wave.left).toEqual([0x21, 0xff]); // full gate length: the hard restart ends the note
    const half = compileSid303({ ...cfg, gateLength: 0.5 }, 1).voices[0].wave.left;
    expect(half[0]).toBe(0x21);
    expect(half.at(-2)! & 1).toBe(0);
    // a delay row of N keeps the gate N + 2 frames (measured in sid303Lman.test.ts)
    expect(compileSid303({ ...cfg, gateLength: 0 }, 1).voices[0].wave.left).toEqual([0x21, 0x20, 0xff]);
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
    expect(normal.firstwave).toBe(0x21);
    expect(patch.pulse).toBeNull();
    const square = compileSid303({ ...cfg, waveform: 'square' }, 1);
    expect(square.voices[0].firstwave).toBe(0x41);
    expect(square.voices[0].wave.left[0]).toBe(0x41);
    expect(square.pulse).not.toBeNull();
    expect(hzToCutoffRegister(1000, 0)).not.toBe(hzToCutoffRegister(1000, 1));
    for (const model of [0, 1] as const) {
      let prev = -1;
      for (let hz = 100; hz < 12000; hz *= 1.2) { const r = hzToCutoffRegister(hz, model); expect(r).toBeGreaterThanOrEqual(prev); expect(r).toBeLessThanOrEqual(255); prev = r; }
    }
  });
});

describe('SID 303 on DevilSID (engine 2)', () => {
  const cfg = { ...DEFAULT_SID303, cutoff: 0.2, resonance: 0.6, envMod: 0.6, decay: 0.6, accent: 0.8 };

  it('engine 0 output is unchanged by the engine argument', () => {
    expect(compileSid303(cfg, 1, 0b010, undefined, 0)).toEqual(compileSid303(cfg, 1, 0b010));
    expect(compileSid303(cfg, 1, 0b010).devil).toBeUndefined();
  });

  it('engine 2 emits the voice-page patch and the four slot flags; the chip does the envelope', () => {
    const p = compileSid303(cfg, 1, 0b010, undefined, 2);
    expect(p.devil?.flags).toEqual([0x80, 0x81, 0x82, 0x83]);
    const pages = new Set(p.devil?.writes.map(([a]) => a & ~63));
    expect([...pages]).toEqual([0x240]);
    const reg = (off: number) => p.devil?.writes.find(([a]) => a === 0x240 + off)?.[1];
    expect(reg(0x11)).toBeGreaterThan(0); // ENV_DEPTH
    expect(reg(0x16)).toBeGreaterThan(0); // MENV_D
    expect(reg(0x1a)).toBeGreaterThan(0); // ACCENT_AMOUNT
    expect(reg(0x1f)).toBeGreaterThan(0); // GLIDE_TIME
    expect(p.voices[0].filter.left).toEqual(p.voices[1].filter.left);
  });

  it('engine 2 sweeps the same octaves as the SID engines (default patch: base 1, peak 26, accent peak 42)', () => {
    const reg = (off: number) => compileSid303(DEFAULT_SID303, 1, 1, 50, 2).devil?.writes.find(([a]) => a === 0x200 + off)?.[1];
    const hz = (r: number) => 30 + r * 8 * 5.8; // sid3host.c fcToHz
    expect(reg(0x11)).toBe(Math.round(Math.log2(hz(26) / hz(1)) * 16)); // ENV_DEPTH, 4 octaves
    expect(reg(0x1a)).toBe(Math.round(Math.log2(hz(42) / hz(26)) * 16)); // ACCENT_AMOUNT on top of the peak
  });
});
