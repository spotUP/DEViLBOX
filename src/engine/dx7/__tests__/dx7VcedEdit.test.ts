import { describe, it, expect, vi } from 'vitest';
import { STORED_KNOB_ROUTES } from '@/midi/performance/storedKnobRoutes';
import { DX7Synth } from '../DX7Synth';
import { mergeVced, nameToVced, vcedDelta, vcedName } from '../dx7VcedEdit';

describe('DX7 VCED edit helpers', () => {
  it('a knob drag value between two steps is sent as the whole number the firmware takes', () => {
    expect(vcedDelta({ '135': 3 }, { '135': 3.14 })).toEqual({});
    expect(vcedDelta({ '135': 3 }, { '135': 3.6 })).toEqual({ '135': 4 });
  });
  it('a select string and a toggle boolean become numbers, unchanged keys are left out', () => {
    expect(vcedDelta({ '11': 0, '17': 0, '5': 9 }, { '11': '2', '17': true, '5': 9 })).toEqual({ '11': 2, '17': 1 });
  });
  it('edits lie over the sounding voice; no voice yet leaves just the edits', () => {
    expect(mergeVced({ '0': 1, '1': 2 }, { '1': 9 })).toEqual({ '0': 1, '1': 9 });
    expect(mergeVced(null, undefined)).toEqual({});
  });
  it('the name round-trips through the ten VCED bytes, padded with spaces and printable ASCII only', () => {
    const bytes = nameToVced('Brass');
    expect(Object.keys(bytes)).toHaveLength(10);
    expect(bytes['150']).toBe(32);
    expect(vcedName(bytes)).toBe('Brass');
    expect(vcedName({})).toBe('');
  });
  it('an operator level knob writes the output level byte of its own operator, the same one the store writes', () => {
    for (const [op, byte] of [[1, 121], [2, 100], [3, 79], [4, 58], [5, 37], [6, 16]]) {
      const setVcedParam = vi.fn();
      DX7Synth.prototype.set.call({ setVcedParam } as unknown as DX7Synth, `op${op}Level`, 80);
      expect(setVcedParam.mock.calls).toEqual([[byte, 80]]);
      expect(STORED_KNOB_ROUTES.find(([id]) => id === `dx7.op${op}Level`)![1].path).toBe(`dx7.vced.${byte}`);
    }
  });
});
