/**
 * A controller or automation lane on an FM operator sent every rate and level as 0..31 or 0..127. The chip masks what
 * does not fit, so half way up the value wrapped to 0 and the knob ran through its range twice.
 */
import { describe, expect, it, vi } from 'vitest';
import { FurnaceDispatchSynth } from '../FurnaceDispatchSynth';
import { FurnaceDispatchPlatform as P } from '../FurnaceDispatchEngine';

/** What `set(param, value)` sends to the chip, or null when it sends nothing. */
function sent(platformType: number, param: string, value: number): number | null {
  const dispatch = vi.fn();
  FurnaceDispatchSynth.prototype.set.call(
    { currentChannel: 0, chipKey: platformType, platformType, engine: { dispatch } } as unknown as FurnaceDispatchSynth, param, value);
  return dispatch.mock.calls.length ? dispatch.mock.calls[0][3] as number : null;
}

const FIELDS = ['TL', 'AR', 'DR', 'SL', 'RR', 'DT', 'MULT'] as const;
/** Largest value of each field, from the register masks in Furnace's engine/platform. null: the chip has no such setting. */
const MAXIMA: Array<[string, number, Array<number | null>]> = [
  ['OPN', P.YM2612, [127, 31, 31, 15, 15, 7, 15]],
  ['OPNA', P.YM2608, [127, 31, 31, 15, 15, 7, 15]],
  ['OPNB', P.YM2610B, [127, 31, 31, 15, 15, 7, 15]],
  ['OPM', P.YM2151, [127, 31, 31, 15, 15, 7, 15]],
  ['OPZ', P.OPZ, [127, 31, 31, 15, 15, 7, 15]],
  ['OPL', P.OPL3, [63, 15, 15, 15, 15, null, 15]],
  ['OPLL', P.OPLL, [63, 15, 15, 15, 15, null, 15]],
  ['ESFM', P.ESFM, [63, 15, 15, 15, 15, 255, 15]],
];

describe('FM operator parameters of a controller', () => {
  it.each(MAXIMA)('%s: value 1 is the largest value the chip can hold', (_name, platform, maxima) => {
    // Total Level is an attenuation: value 0 is the quietest.
    expect(FIELDS.map((field) => sent(platform, `fmOp0${field}`, field === 'TL' ? 0 : 1))).toEqual(maxima);
    expect(FIELDS.map((field) => sent(platform, `fmOp0${field}`, field === 'TL' ? 1 : 0))).toEqual(maxima.map((m) => (m === null ? null : 0)));
  });

  it('the OPLL carrier has a four-bit level', () => {
    expect(sent(P.OPLL, 'fmOp1TL', 0)).toBe(15);
    expect(sent(P.OPL3, 'fmOp1TL', 0)).toBe(63);
    expect(sent(P.OPLL, 'fmTL', 0)).toBe(63);
  });

  it('the middle of the ESFM detune is no detune', () => {
    expect(sent(P.ESFM, 'fmOp0DT', 0.5)).toBe(0x80); // esfm.cpp subtracts 0x80
  });

});
