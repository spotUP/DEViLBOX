import { describe, expect, it } from 'vitest';
import { sidechainKeyOptions } from '../sidechainKeyOptions';

const drumsLabel = (key?: number | null) =>
  sidechainKeyOptions(4, [], key).find((o) => o.value === '-2')?.label;

describe('sidechainKeyOptions drums label', () => {
  it('names the detected key channel', () => {
    expect(drumsLabel(2)).toBe('Drums (auto): CH 3');
  });
  it('says when the song has no drums', () => {
    expect(drumsLabel(-1)).toBe('Drums (auto): none found');
  });
  it('stays plain while unresolved', () => {
    expect(drumsLabel(null)).toBe('Drums (auto)');
    expect(drumsLabel()).toBe('Drums (auto)');
  });
});
