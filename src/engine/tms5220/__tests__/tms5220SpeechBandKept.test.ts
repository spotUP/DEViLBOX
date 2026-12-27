/**
 * tms5220SpeechBandKept.test.ts — the Speak & Spell voice keeps its consonant band.
 *
 * Owner 2026-12-27: "its very hard to hear what our speak n spell synth says". Measured
 * cause in the output path, not in the chip model (tables and maths equal MAME's
 * tms5110): the 8 kHz chip stream was brought to the host rate by linear interpolation
 * and three 3.4 kHz Butterworth sections, which took 6 dB off at 3 kHz and 9 dB and more
 * from 3.4 kHz up. That band tells s, sh, f, t and k apart. The repair is a band-limited
 * (windowed sinc) interpolator cut at the chip Nyquist.
 *
 * Drives the shipped bundle with the real ROM, as tms5220RomSpeechLevel.test.ts does.
 */
import { describe, it, expect } from 'vitest';
import { existsSync, readFileSync } from 'fs';
import { join } from 'path';
import { parseVSMDirectory } from '../../speech/VSMROMParser';

const ROOT = process.cwd();
const BUNDLE = join(ROOT, 'public/mame/TMS5220.js');
const ROM0 = join(ROOT, 'public/roms/snspell/tmc0351n2l.vsm');
const ROM1 = join(ROOT, 'public/roms/snspell/tmc0352n2l.vsm');
const VOLUME = 0.8; // the chip class's default output gain

/** Mean of |X(f)/fs|^2 over a band (Goertzel-style sum): the same for one signal at any sample rate. */
function bandPower(x: Float32Array, sampleRate: number, lo: number, hi: number): number {
  let total = 0, count = 0;
  for (let f = lo; f <= hi; f += 25) {
    const w = 2 * Math.PI * f / sampleRate;
    let re = 0, im = 0;
    for (let n = 0; n < x.length; n++) { re += x[n] * Math.cos(w * n); im -= x[n] * Math.sin(w * n); }
    total += (re * re + im * im) / (sampleRate * sampleRate);
    count++;
  }
  return total / count;
}
const dB = (a: number, b: number) => 10 * Math.log10(a / b);

describe('TMS5220 ROM speech — the band that carries the consonants', () => {
  it.skipIf(!existsSync(BUNDLE) || !existsSync(ROM0) || !existsSync(ROM1))(
    'keeps 2.5-3.5 kHz of the chip signal at the host rate, without images above 4.6 kHz',
    async () => {
      const { renderRomWord } = await import('../../../../tools/tms5220-audit/renderWord');
      const words = parseVSMDirectory(new Uint8Array(Buffer.concat([readFileSync(ROM0), readFileSync(ROM1)])));
      const six = words.find(w => w.name === 'SIX');
      expect(six).toBeDefined();
      const addr = six!.startBit >> 3;

      // At the chip's own rate nothing is interpolated: the output is the 8-bit DAC's
      // steps (int16 / 32768, times the volume). A filter in the path leaves that grid.
      const chip = await renderRomWord(addr, 1, 8000);
      let offGrid = 0, nonzero = 0;
      for (const v of chip.samples) {
        const steps = (v / VOLUME) * 32768;
        if (Math.abs(steps - Math.round(steps)) > 0.02) offGrid++;
        if (v !== 0) nonzero++;
      }
      expect(nonzero).toBeGreaterThan(1000);
      expect(offGrid).toBe(0);

      // At 44.1 kHz the consonant band must hold what the chip put there (it lost 6 dB
      // and more), and the copies of the spectrum above the chip Nyquist must be gone.
      const host = await renderRomWord(addr, 1, 44100);
      const kept = dB(bandPower(host.samples, 44100, 2500, 3500), bandPower(chip.samples, 8000, 2500, 3500));
      expect(Math.abs(kept)).toBeLessThan(1);
      const images = dB(bandPower(host.samples, 44100, 4600, 7400), bandPower(host.samples, 44100, 200, 1000));
      expect(images).toBeLessThan(-45);

      // Still inside full scale (band-limited interpolation overshoots between samples).
      expect(host.peak).toBeLessThanOrEqual(1.0);
    },
    120_000,
  );
});
