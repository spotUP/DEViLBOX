import { describe, expect, it, vi } from 'vitest';

const setPtk303Field = vi.fn();
vi.mock('../protrekkr303Editor', () => ({ setPtk303Field: (...a: unknown[]) => setPtk303Field(...a) }));

import { ptk303KnobAdapter } from '../protrekkr303KnobAdapter';

describe('ptk303KnobAdapter', () => {
  const raw: Record<string, number> = { '303.cutoff': 127, '303.tune': 64, '303.volume': 0.5 };
  const read = (f: string) => raw[f] ?? 0;

  it('shows song values on the shared 0..1 knob scale', () => {
    const a = ptk303KnobAdapter(read, () => 0);
    expect(a.cutoff?.value).toBe(1);
    expect(a.tuning?.value).toBeCloseTo(64 / 127);
    expect(a.volume?.value).toBe(0.5);
    expect(a.cutoff?.paramKey).toBeUndefined();
  });

  it('a knob change writes the 0..127 song field of the unit read at change time', () => {
    let unit = 0;
    const a = ptk303KnobAdapter(read, () => unit);
    unit = 1;
    a.cutoff?.onChange(0.5);
    expect(setPtk303Field).toHaveBeenLastCalledWith('303.cutoff', 1, 64);
    a.volume?.onChange(0.25);
    expect(setPtk303Field).toHaveBeenLastCalledWith('303.volume', 1, 0.25);
  });
});
