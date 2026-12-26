// The laws behind the Surge panel pictures (owner 2026-12-25: "only knobs no visualization at all"). Sources: see surgeCurves.ts.
import { describe, it, expect } from 'vitest';
import {
  cutoffNote, envelopeCorners, envelopePoints, envelopeSeconds, filterIsDrawn, filterResponse, filterResponsePoints,
  hertzToCutoff, levelDecibel, lfoEnvelopePoints, lfoHertz, lfoWavePoints, noteHertz, picturePoints, stepAt, stepPoints, surgeInt,
} from '../surgeCurves';

const FS = 48000;
const at = (type: number, subtype: number, resonance: number, hz: number, note = 12 * Math.log2(1000 / 440)) =>
  filterResponse({ type, subtype, note, resonance }, FS, hz)!;

describe('Surge value maps', () => {
  it('reads whole numbers, seconds, Hz and dB as the engine does', () => {
    expect(surgeInt(0.005, 35)).toBe(0);
    expect(surgeInt(0.005 + 0.99 / 35, 35)).toBe(1);
    expect(surgeInt(0.995, 7)).toBe(7);
    expect(envelopeSeconds(8 / 13)).toBeCloseTo(1, 6);
    expect(lfoHertz(0.4375)).toBeCloseTo(1, 6); // the start patch: 1 Hz
    expect(noteHertz(cutoffNote(60 / 130))).toBeCloseTo(440, 6);
    expect(hertzToCutoff(440)).toBeCloseTo(60 / 130, 6);
    expect(levelDecibel(0.5)).toBeCloseTo(-18, 6);
    expect(levelDecibel(1)).toBeCloseTo(0, 6);
  });
});

describe('Surge filter response', () => {
  it('low pass passes the low end and falls above the cutoff, 24 dB steeper than 12 dB', () => {
    for (const subtype of [0, 2]) {
      expect(Math.abs(at(1, subtype, 0, 20))).toBeLessThan(1);
      expect(at(1, subtype, 0, 10000)).toBeLessThan(-25);
      expect(at(2, subtype, 0, 8000)).toBeLessThan(at(1, subtype, 0, 8000) - 10);
    }
  });
  it('high pass passes the high end and falls below the cutoff', () => {
    for (const subtype of [0, 2]) {
      expect(Math.abs(at(4, subtype, 0, 15000))).toBeLessThan(2);
      expect(at(4, subtype, 0, 50)).toBeLessThan(-25);
    }
  });
  it('band pass peaks near the cutoff and a notch cuts it', () => {
    expect(at(6, 0, 0.5, 1000)).toBeGreaterThan(at(6, 0, 0.5, 100) + 6);
    expect(at(6, 0, 0.5, 1000)).toBeGreaterThan(at(6, 0, 0.5, 10000) + 6);
    expect(at(7, 0, 0.5, 1000)).toBeLessThan(-25);
    expect(Math.abs(at(7, 0, 0.5, 50))).toBeLessThan(1);
  });
  it('resonance lifts the cutoff region and a cutoff change moves the curve', () => {
    for (const subtype of [0, 1, 2]) expect(at(1, subtype, 0.9, 1000)).toBeGreaterThan(at(1, subtype, 0.1, 1000) + 3);
    const low = filterResponsePoints({ type: 1, subtype: 0, note: 0, resonance: 0.3 }, FS)!;
    const high = filterResponsePoints({ type: 1, subtype: 0, note: 24, resonance: 0.3 }, FS)!;
    expect(low).not.toEqual(high);
    expect(low.every(([hz, db]) => Number.isFinite(hz) && Number.isFinite(db))).toBe(true);
  });
  it('draws nothing for the types it does not derive', () => {
    expect(filterResponsePoints({ type: 3, subtype: 0, note: 0, resonance: 0 }, FS)).toBeNull(); // legacy ladder
    expect(filterIsDrawn(6, 3)).toBe(false); // legacy band pass
    expect(filterIsDrawn(0, 0)).toBe(false); // off
  });
});

describe('Surge envelope and LFO shapes', () => {
  const envelope = { attack: 0.3, decay: 0.4, sustain: 0.6, release: 0.5, attackShape: 1, decayShape: 0, releaseShape: 0 };
  it('the envelope rises to 1, stops at sustain and ends at 0; a shape bends its stage', () => {
    const points = envelopePoints(envelope);
    expect(points[0]).toEqual([0, 0]);
    expect(points.at(-1)![1]).toBeCloseTo(0, 9);
    expect(points.at(-1)![0]).toBeCloseTo(envelopeCorners(envelope).release[0], 9);
    expect(Math.max(...points.map(([, y]) => y))).toBe(1);
    expect(points.filter(([, y]) => y === 0.6).length).toBeGreaterThanOrEqual(2); // the held sustain
    expect(envelopePoints({ ...envelope, attackShape: 0 })[12][1]).toBeCloseTo(Math.sqrt(0.5), 9);
    expect(envelopePoints({ ...envelope, attackShape: 2 })[12][1]).toBeCloseTo(0.25, 9);
  });
  it('draws the four computed LFO shapes and no other', () => {
    const sine = lfoWavePoints(0, 0, 0, 0.5, false)!;
    expect(sine[32][1]).toBeCloseTo(0.5, 6); // quarter cycle, amplitude 0.5
    expect(lfoWavePoints(1, 0, 0, 1, false)![32][1]).toBeCloseTo(0, 6);
    expect(lfoWavePoints(2, 0, 0, 1, true)![100][1]).toBe(0); // unipolar square: low half is 0
    expect(lfoWavePoints(3, 0, 0.5, 1, false)).not.toEqual(lfoWavePoints(3, 0, 0, 1, false));
    for (const type of [4, 5, 6, 7, 8, 9]) expect(lfoWavePoints(type, 0, 0, 1, false)).toBeNull();
    expect(lfoEnvelopePoints({ delay: 0.1, attack: 0.2, hold: 0.3, decay: 0.4, sustain: 0.5, release: 0.6 }).at(-1)![0]).toBeCloseTo(2.1, 9);
  });
});

describe('Surge pictures from the engine', () => {
  it('spreads engine levels over the time drawn and draws steps as a staircase', () => {
    expect(picturePoints([0, 1, 0.5], 4)).toEqual([[0, 0], [2, 1], [4, 0.5]]);
    expect(stepPoints([0.5, -1])).toEqual([[0, 0.5], [1, 0.5], [1, -1], [2, -1]]);
  });
  it('finds the step under the pointer, the edges included', () => {
    expect([0, 0.0624, 0.0626, 0.5, 0.999, 1].map(stepAt)).toEqual([0, 0, 1, 8, 15, 15]);
  });
});
