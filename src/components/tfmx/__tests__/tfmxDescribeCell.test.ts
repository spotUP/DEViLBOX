import { describe, it, expect } from 'vitest';
import { tfmxDescribeCell } from '../tfmxAdapter';

describe('tfmxDescribeCell', () => {
  it('names the note-byte classes', () => {
    expect(tfmxDescribeCell({ note: 49, effTyp: 0x0F, eff: 6 }, 0)?.value).toBe('Wait 6 jiffies');
    expect(tfmxDescribeCell({ note: 49, effTyp: 0x03, eff: 4 }, 0)?.name).toContain('Portamento');
    expect(tfmxDescribeCell({ note: 49, effTyp2: 0x0E, eff2: 2 }, 1)?.name).toBe('Note with detune');
  });
  it('names pattern commands with source names, not FT2 effects', () => {
    expect(tfmxDescribeCell({ note: 0, effTyp: 0x0F, eff: 3 }, 0)?.name).toBe('WAIT (F3)');
    expect(tfmxDescribeCell({ note: 0, effTyp: 0x08, eff: 1 }, 0)?.name).toBe('GSPT (F8)');
    expect(tfmxDescribeCell({ note: 0, effTyp: 0x02, eff: 5 }, 0)?.name).toBe('CONT (F2)');
    expect(tfmxDescribeCell({ note: 0, effTyp: 0x0D, eff: 0 }, 0)?.name).toBe('END (F0)');
    expect(tfmxDescribeCell({ note: 0, effTyp: 0, eff: 0 }, 0)).toBeNull();
  });
});
