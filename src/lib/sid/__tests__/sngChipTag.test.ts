// GoatTracker .sng has no chip field: the generators tag 8580 songs with "8580" in an info string.
import { describe, it, expect } from 'vitest';
import { sngChipTag } from '../SIDHeaderParser';

describe('sngChipTag', () => {
  it('reads the 8580 tag from the copyright or author field', () => {
    expect(sngChipTag({ author: 'DEViLBOX', copyright: '8580' })).toBe(1);
    expect(sngChipTag({ author: 'DEViLBOX 8580', copyright: '' })).toBe(1);
  });
  it('leaves an untagged song alone', () => {
    expect(sngChipTag({ author: 'DEViLBOX', copyright: '2026' })).toBeNull();
    expect(sngChipTag({ author: 'x85801', copyright: '' })).toBeNull();
  });
});
