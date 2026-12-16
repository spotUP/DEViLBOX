import { describe, it, expect } from 'vitest';
import { DJ_FX_ACTION_MAP } from '@/engine/drumpad/DjFxActions';

describe('filter sweep action ids', () => {
  it('registers the declared ids the tour and pads fire', () => {
    expect(DJ_FX_ACTION_MAP.fx_filter_hp_sweep?.name).toBe('HP Sweep');
    expect(DJ_FX_ACTION_MAP.fx_filter_lp_sweep?.name).toBe('LP Sweep');
    expect(DJ_FX_ACTION_MAP.fx_filter_bp_sweep?.name).toBe('BP Sweep');
  });

  it('keeps pads saved with the old spellings working', () => {
    const map = DJ_FX_ACTION_MAP as Record<string, unknown>;
    expect(map.fx_filter_lo_sweep).toBe(DJ_FX_ACTION_MAP.fx_filter_lp_sweep);
    expect(map.fx_filter_hi_sweep).toBe(DJ_FX_ACTION_MAP.fx_filter_hp_sweep);
    expect(map.fx_filter_ba_sweep).toBe(DJ_FX_ACTION_MAP.fx_filter_bp_sweep);
  });
});
