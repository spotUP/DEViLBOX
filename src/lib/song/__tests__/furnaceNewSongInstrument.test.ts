import { describe, it, expect } from 'vitest';
import { readFileSync } from 'fs';
import { join } from 'path';

// The New Song template's instrument must be Furnace's own default FM patch
// (instrument.h DivInstrumentFM defaults), not a held, long-release song patch.
describe('Furnace New Song template instrument', () => {
  it('uses the upstream default FM patch with decaying carriers', () => {
    const fur = readFileSync(join(__dirname, '../../../../public/templates/furnace.fur'));
    const ins = fur.indexOf('INS2');
    const fm = fur.indexOf('FM', ins);
    expect(ins).toBeGreaterThan(0);
    const body = fur.subarray(fm + 4, fm + 4 + 37); // after 'FM' + u16 length
    expect(Buffer.from(body).toString('hex')).toBe(
      'f404000000' + '552a1f0840f30000' + '51301f0440b10000' + '01121f0a40f40000' + '01021f0940f90000',
    );
  });
});
