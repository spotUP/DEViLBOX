import { describe, expect, it } from 'vitest';
import { compileSid303, DEFAULT_SID303, type Sid303Config } from '../sid303';
import { ACID_MODES, DEFAULT_ACID, acidFilterRows, acidName, acidRiseCurve, filterProgramValues, parseAcidName } from '../sid303AcidModes';

const FPS = 50;
const compile = (cfg: Sid303Config) => compileSid303(cfg, 1, 1, FPS);

describe('SID 303 acid modes', () => {
  it('leaves the cutoff envelope alone in the default mode', () => {
    const plain = compile(DEFAULT_SID303), acid = compile({ ...DEFAULT_SID303, acid: DEFAULT_ACID });
    acid.voices.forEach((v, i) => expect(filterProgramValues(v.filter)).toEqual(filterProgramValues(plain.voices[i].filter)));
    expect(acid.voices[0].wave).toEqual(plain.voices[0].wave);
  });

  it('writes the pass band into the filter type row', () => {
    const head = (passBand: 'low' | 'lowBand' | 'band') => compile({ ...DEFAULT_SID303, acid: { ...DEFAULT_ACID, passBand } }).voices[0].filter.left[0];
    expect([head('low'), head('lowBand'), head('band')]).toEqual([0x90, 0xb0, 0xa0]);
  });

  it('rises to the peak of the fall and holds it', () => {
    const cfg = { ...DEFAULT_SID303, cutoff: 16 / 255, envMod: 0.5 };
    const fall = filterProgramValues(compile(cfg).voices[0].filter);
    const rise = filterProgramValues(compile({ ...cfg, acid: { ...DEFAULT_ACID, envelope: 'rise' } }).voices[0].filter);
    expect(rise[0]).toBe(fall[fall.length - 1]);
    expect(rise[rise.length - 1]).toBe(fall[0]);
    for (let f = 1; f < rise.length; f++) expect(rise[f]).toBeGreaterThanOrEqual(rise[f - 1]);
    const both = filterProgramValues(compile({ ...cfg, acid: { ...DEFAULT_ACID, envelope: 'riseFall' } }).voices[0].filter);
    expect(Math.max(...both)).toBe(fall[0]);
    expect(both[both.length - 1]).toBe(fall[fall.length - 1]);
  });

  it('keeps the fall on normal notes when the rise is for accents only', () => {
    const cfg = { ...DEFAULT_SID303, cutoff: 16 / 255, envMod: 0.5, accent: 0.4 };
    const plain = compile(cfg), acid = compile({ ...cfg, acid: { ...DEFAULT_ACID, envelope: 'riseFall', accentOnly: true } });
    expect(filterProgramValues(acid.voices[0].filter)).toEqual(filterProgramValues(plain.voices[0].filter));
    const accent = filterProgramValues(acid.voices[1].filter);
    expect(accent[0]).toBeLessThan(Math.max(...accent));
  });

  it('steps the resonance down in the lower half of the envelope without losing a frame', () => {
    const values = [100, 80, 60, 40, 20, 10];
    const rows = acidFilterRows(values, 0x30, 15, 4, 1);
    expect(filterProgramValues(rows)).toEqual(values);
    const types = rows.left.map((l, i) => (l >= 0x80 && l !== 0xff ? rows.right[i] : -1)).filter(r => r >= 0);
    expect(types).toEqual([0xf1, 0x41]);
    expect(rows.left[rows.left.length - 1]).toBe(0xff);
  });

  it('bends the rise: a quarter of the depth in the first half of the time', () => {
    const curve = acidRiseCurve(16, 80, 400, FPS);
    expect(curve).toHaveLength(21);
    expect(curve[10]).toBe(32);
    expect(curve[20]).toBe(80);
  });

  it('switches sawtooth and pulse on together and sets the pulse width', () => {
    const patch = compile({ ...DEFAULT_SID303, waveform: 'saw', acid: { ...DEFAULT_ACID, sawPulse: true, pulseWidth: 0 } });
    expect(patch.voices[0].wave.left[0]).toBe(0x61);
    expect(patch.pulse).toEqual({ left: [0x80, 0xff], right: [0x80, 0x00] });
  });

  it('round-trips every mode through the instrument name and keeps each program inside the table budget', () => {
    for (const mode of ACID_MODES) {
      const name = acidName(mode.acid);
      expect(name.length).toBeLessThanOrEqual(15);
      const back = parseAcidName(name)!;
      expect(acidName(back)).toBe(name);
      expect(back.passBand).toBe(mode.acid.passBand);
      expect(back.envelope).toBe(mode.acid.envelope);
      const patch = compile({ ...DEFAULT_SID303, ...mode.knobs, acid: mode.acid });
      // Four programs share one 255 row GoatTracker table with the drum kit and other instruments.
      const rows = patch.voices.reduce((n, v) => n + v.filter.left.length, 0);
      expect(rows, mode.name).toBeLessThanOrEqual(4 * 44);
    }
    expect(parseAcidName('303M Slide')).toBeUndefined();
  });
});
