/** A lane of an Amiga Hybrid knob names itself from the patch table, also where the channel's parameter list has no entry for it. */
import { describe, expect, it } from 'vitest';
import { HYBRID_PARAMS } from '@/engine/amigahybrid/amigaHybridParams';
import { laneLabel } from '../laneNames';

describe('the name of an Amiga Hybrid lane', () => {
  it('is the label of the knob, without the engine in front', () => {
    expect(laneLabel('amigaHybrid.vowel')).toBe('Vowel');
    for (const defs of Object.values(HYBRID_PARAMS)) for (const def of defs) {
      if (def.bit === undefined) expect(laneLabel(`amigaHybrid.${def.key}`)).not.toMatch(/^Amiga Hybrid/);
    }
  });
});
