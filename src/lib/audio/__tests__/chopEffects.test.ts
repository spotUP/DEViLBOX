/** Effect commands of the chop generator: note cut gate, volume slides, roll pitch sweep, panning. */
import { describe, it, expect } from 'vitest';
import {
  chopEventsToCells, generateChopPattern, DEFAULT_CHOP_OPTIONS,
  NOTE_CUT_CODE, VOLUME_SLIDE_CODE, PORTA_UP_CODE, PORTA_DOWN_CODE, PANNING_CODE,
  type ChopEvent, type ChopCellOptions, type ChopOptions, type FurnaceChopScale,
} from '../BreakPatternGenerator';
import { SLICES } from './chopFixture';

const ev = (step: number, slice: number, extra: Partial<ChopEvent> = {}): ChopEvent =>
  ({ bar: 0, step, slice, reverse: false, pitch: 0, velocity: 1, retrig: false, delay: 0, ...extra });

const base: ChopCellOptions = { bars: 1, instrumentIds: [10, 11, 12], reverseInstrumentIds: new Map(), baseNote: 49, speed: 6 };
const tracker = (format: 'mod' | 'xm' | 'it'): ChopCellOptions => ({ ...base, effectFormat: format });
const furnace: ChopCellOptions = { ...base, furnaceEffects: true };

describe('chop effect codes per format', () => {
  it('code maps: XM numbering for trackers, Furnace codes for Furnace, MOD has no panning', () => {
    expect(NOTE_CUT_CODE).toEqual({ mod: 0x0E, xm: 0x0E, it: 0x0E, furnace: 0xEC });
    expect(VOLUME_SLIDE_CODE).toEqual({ mod: 0x0A, xm: 0x0A, it: 0x0A, furnace: 0x0A });
    expect(PORTA_UP_CODE).toEqual({ mod: 0x01, xm: 0x01, it: 0x01, furnace: 0x01 });
    expect(PORTA_DOWN_CODE).toEqual({ mod: 0x02, xm: 0x02, it: 0x02, furnace: 0x02 });
    expect(PANNING_CODE).toEqual({ mod: null, xm: 0x08, it: 0x08, furnace: 0x80 });
  });

  it('gate: tracker ECx with 0xC0 | ticks, Furnace ECxx with ticks', () => {
    // Half a row at speed 6 = 3 ticks.
    for (const f of ['mod', 'xm', 'it'] as const) {
      expect(chopEventsToCells([ev(0, 0, { gate: 0.5 })], tracker(f))[0]).toMatchObject({ effTyp: 0x0E, eff: 0xC3 });
    }
    expect(chopEventsToCells([ev(0, 0, { gate: 0.5 })], furnace)[0]).toMatchObject({ effTyp: 0xEC, eff: 3 });
    // A delayed hit cuts after its delay (3 ticks + 2): Furnace has a column for both, a tracker keeps only the delay.
    const delayed = chopEventsToCells([ev(0, 0, { gate: 0.25, delay: 0.5 })], furnace)[0];
    expect([delayed.effTyp, delayed.eff, delayed.effTyp2, delayed.eff2]).toEqual([0xED, 3, 0xEC, 5]);
    expect(chopEventsToCells([ev(0, 0, { gate: 0.25, delay: 0.5 })], tracker('xm'))[0]).toMatchObject({ effTyp: 0x0E, eff: 0xD3 });
  });

  it('fade out: Axy down to silence by the next hit, on the hit and its empty rows', () => {
    // Full velocity (64) over 4 rows x 5 ticks: rate ceil(64 / 20) = 4.
    const cells = chopEventsToCells([ev(0, 0, { fade: 'out' }), ev(4, 1)], tracker('xm'));
    for (let r = 0; r < 4; r++) expect(cells[r]).toMatchObject({ effTyp: 0x0A, eff: 0x04 });
    expect(cells[4].effTyp).toBe(0);
    expect(chopEventsToCells([ev(0, 0, { fade: 'out' }), ev(4, 1)], furnace)[0]).toMatchObject({ effTyp: 0x0A, eff: 0x04 });
  });

  it('fade in: Axy up (x0) from the hit velocity', () => {
    // Velocity 0.5 = 32, 32 to go over 2 rows x 5 ticks: rate 4 up.
    const cells = chopEventsToCells([ev(0, 0, { fade: 'in', velocity: 0.5 }), ev(2, 1)], tracker('it'));
    expect(cells[0]).toMatchObject({ effTyp: 0x0A, eff: 0x40 });
    expect(cells[1]).toMatchObject({ effTyp: 0x0A, eff: 0x40 });
  });

  it('sweep: 1xx up, 2xx down, carried on the empty rows', () => {
    const up = chopEventsToCells([ev(0, 0, { sweep: 3 }), ev(2, 0, { sweep: 3 })], tracker('xm'));
    expect(up[0]).toMatchObject({ effTyp: 0x01, eff: 3 });
    expect(up[1]).toMatchObject({ effTyp: 0x01, eff: 3 });
    expect(chopEventsToCells([ev(0, 0, { sweep: -5 })], furnace)[0]).toMatchObject({ effTyp: 0x02, eff: 5 });
  });

  it('pan: XM/IT 8xx, Furnace 80xx, MOD writes nothing', () => {
    expect(chopEventsToCells([ev(0, 0, { pan: 0x20 })], tracker('xm'))[0]).toMatchObject({ effTyp: 0x08, eff: 0x20 });
    expect(chopEventsToCells([ev(0, 0, { pan: 0x20 })], tracker('it'))[0]).toMatchObject({ effTyp: 0x08, eff: 0x20 });
    expect(chopEventsToCells([ev(0, 0, { pan: 0x20 })], furnace)[0]).toMatchObject({ effTyp: 0x80, eff: 0x20 });
    const mod = chopEventsToCells([ev(0, 0, { pan: 0x20 })], tracker('mod'))[0];
    expect([mod.effTyp, mod.eff, mod.effTyp2 ?? 0, mod.effTyp3 ?? 0]).toEqual([0, 0, 0, 0]);
  });
});

describe('Furnace chop effects scaled per chip', () => {
  // Furnace 0Axy moves x / 4 chip volume steps per tick on every tick (FurnaceSequencer.cpp:844-850, 1716);
  // linear-pitch 01xx/02xx slide xx * pitchSlideSpeed / 128 semitone per tick on every chip (1904-1908).
  const chip = (scale: Partial<FurnaceChopScale>): ChopCellOptions => ({
    ...furnace, furnaceScale: { volMax: 127, slidesOnFirstTick: true, pitchSlideSpeed: 4, linearPitch: true, ...scale },
  });
  const fadeOut = (o: ChopCellOptions) => chopEventsToCells([ev(0, 0, { fade: 'out' }), ev(4, 1)], o)[0];

  it('PSG (AY-3-8910, volume 0-15): fade out 15 steps over 4 rows x 6 ticks = 0A03, fade in 0A30', () => {
    expect(fadeOut(chip({ volMax: 15 }))).toMatchObject({ effTyp: 0x0A, eff: 0x03 });
    // Velocity 0.5 = volume 8 of 15: 7 to go over 2 rows x 6 ticks, ceil(7 * 4 / 12) = 3 up.
    expect(chopEventsToCells([ev(0, 0, { fade: 'in', velocity: 0.5 }), ev(2, 1)], chip({ volMax: 15 }))[0]).toMatchObject({ effTyp: 0x0A, eff: 0x30 });
  });

  it('FM (YM2612, volume 0-127): fade out needs ceil(127 * 4 / 24) = 22, clamped to 0A0F', () => {
    expect(fadeOut(chip({ volMax: 127 }))).toMatchObject({ effTyp: 0x0A, eff: 0x0F });
  });

  it('Amiga / sample chips (volume 0-64): fade out ceil(64 * 4 / 24) = 0A0B; no slide on the first tick = 0A0D', () => {
    expect(fadeOut(chip({ volMax: 64 }))).toMatchObject({ effTyp: 0x0A, eff: 0x0B });
    expect(fadeOut(chip({ volMax: 64, slidesOnFirstTick: false }))).toMatchObject({ effTyp: 0x0A, eff: 0x0D });
  });

  it('sweep: linear pitch scales XM xx by 8 * (speed - 1) / (pitchSlideSpeed * ticks); non-linear keeps xx', () => {
    // XM 2xx 5 at speed 6 = 25/16 semitone per row; Furnace 02xx 8 * 4 / 128 * 6 ticks = 24/16.
    expect(chopEventsToCells([ev(0, 0, { sweep: -5 })], chip({}))[0]).toMatchObject({ effTyp: 0x02, eff: 8 });
    expect(chopEventsToCells([ev(0, 0, { sweep: 5 })], chip({ pitchSlideSpeed: 1 }))[0]).toMatchObject({ effTyp: 0x01, eff: 33 });
    expect(chopEventsToCells([ev(0, 0, { sweep: 5 })], chip({ linearPitch: false }))[0]).toMatchObject({ effTyp: 0x01, eff: 5 });
  });

  it('column 4: all four effects fit, pan 80xx last', () => {
    const cell = chopEventsToCells([ev(0, 0, { gate: 0.5, sweep: 2, fade: 'out', pan: 0x40 })], chip({ volMax: 15 }))[0];
    expect([cell.effTyp, cell.effTyp2, cell.effTyp3, cell.effTyp4, cell.eff4]).toEqual([0x01, 0x0A, 0xEC, 0x80, 0x40]);
  });

  it('the hit after a fade sets its volume and stops the slide with 0A00 (Furnace slides run on until 0A00)', () => {
    // FM 0A0F only reaches 90 of 127 steps by the next hit, so without 0A00 the slide would fade that hit too.
    const cells = chopEventsToCells([ev(0, 0, { fade: 'out' }), ev(4, 1, { sweep: 2 }), ev(8, 0, { fade: 'out' }), ev(10, 1, { fade: 'in', velocity: 0.5 })], chip({ volMax: 127 }));
    expect(cells[4]).toMatchObject({ volume: 0x50, effTyp: 0x0A, eff: 0, effTyp2: 0x01 });
    // A hit with its own fade replaces the rate instead.
    expect(cells[10].effTyp).toBe(0x0A);
    expect(cells[10].eff >> 4).toBeGreaterThan(0);
    // Trackers keep one-row Axy and write no A00 (A00 repeats the last rate there).
    expect(chopEventsToCells([ev(0, 0, { fade: 'out' }), ev(4, 1)], tracker('xm'))[4].effTyp).toBe(0);
  });

  it('gate ECxx (ticks) and pan 80xx (linear 00-FF) are the same on every chip', () => {
    for (const volMax of [15, 64, 127]) {
      expect(chopEventsToCells([ev(0, 0, { gate: 0.5 })], chip({ volMax }))[0]).toMatchObject({ effTyp: 0xEC, eff: 3 });
      expect(chopEventsToCells([ev(0, 0, { pan: 0x20 })], chip({ volMax }))[0]).toMatchObject({ effTyp: 0x80, eff: 0x20 });
    }
  });
});

describe('chop effect column priority', () => {
  it('tracker (one column): retrigger keeps it, then sweep beats fade, fade beats gate, gate beats pan', () => {
    const all: Partial<ChopEvent> = { gate: 0.5, sweep: 2, fade: 'out', pan: 0x40 };
    expect(chopEventsToCells([ev(0, 0, { ...all, retrig: true })], tracker('xm'))[0]).toMatchObject({ effTyp: 0x0E, eff: 0x93 });
    expect(chopEventsToCells([ev(0, 0, all)], tracker('xm'))[0]).toMatchObject({ effTyp: 0x01, eff: 2 });
    expect(chopEventsToCells([ev(0, 0, { sweep: 2, fade: 'out', pan: 0x40 })], tracker('xm'))[0]).toMatchObject({ effTyp: 0x01, eff: 2 });
    expect(chopEventsToCells([ev(0, 0, { gate: 0.5, fade: 'out', pan: 0x40 })], tracker('xm'))[0]).toMatchObject({ effTyp: 0x0A });
    expect(chopEventsToCells([ev(0, 0, { gate: 0.5, pan: 0x40 })], tracker('xm'))[0]).toMatchObject({ effTyp: 0x0E, eff: 0xC3 });
  });

  it('Furnace (three columns): sweep, fade, gate fill them; pan is dropped', () => {
    const cell = chopEventsToCells([ev(0, 0, { gate: 0.5, sweep: 2, fade: 'out', pan: 0x40 })], furnace)[0];
    expect([cell.effTyp, cell.effTyp2, cell.effTyp3]).toEqual([0x01, 0x0A, 0xEC]);
    // With a retrigger in column 1, gate and pan lose out.
    const retrig = chopEventsToCells([ev(0, 0, { gate: 0.5, sweep: 2, fade: 'out', pan: 0x40, retrig: true })], furnace)[0];
    expect([retrig.effTyp, retrig.effTyp2, retrig.effTyp3]).toEqual([0x0C, 0x01, 0x0A]);
  });
});

describe('chop effect amounts in the generator', () => {
  const opts = (extra: Partial<ChopOptions>): ChopOptions => ({ ...DEFAULT_CHOP_OPTIONS, bars: 4, seed: 7, variation: 0.8, ...extra });
  const fx = (e: ChopEvent) => [e.gate, e.fade, e.sweep, e.pan];

  it('amount 0 writes no effect fields and leaves the hits as they were', () => {
    const plain = generateChopPattern(SLICES, 4, opts({}));
    expect(plain.every((e) => fx(e).every((v) => v === undefined))).toBe(true);
    expect(generateChopPattern(SLICES, 4, opts({ gate: 0, fade: 0, sweep: 0, pan: 0 }))).toEqual(plain);
  });

  it('amounts add effects on the same hits, deterministic from the seed', () => {
    const plain = generateChopPattern(SLICES, 4, opts({}));
    const withFx = generateChopPattern(SLICES, 4, opts({ gate: 1, fade: 1, sweep: 1, pan: 1 }));
    expect(withFx).toEqual(generateChopPattern(SLICES, 4, opts({ gate: 1, fade: 1, sweep: 1, pan: 1 })));
    expect(withFx.map((e) => [e.bar, e.step, e.slice])).toEqual(plain.map((e) => [e.bar, e.step, e.slice]));
    expect(withFx.every((e) => e.pan !== undefined)).toBe(true);
    expect(withFx.some((e) => e.gate !== undefined || e.fade !== undefined)).toBe(true);
  });
});
