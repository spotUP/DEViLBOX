import { describe, it, expect, vi, beforeEach } from 'vitest';

const pushToCloud = vi.fn(() => Promise.resolve());
vi.mock('@/lib/cloudSync', () => ({ pushToCloud }));

import {
  useMasterFxUserPresetStore,
  parseUserMasterFxPresets,
  MASTER_FX_USER_PRESETS_KEY,
} from '../useMasterFxUserPresetStore';
import type { EffectConfig } from '@typedefs/instrument';

const fx = { id: 'a', category: 'tonejs', type: 'Distortion', enabled: true, wet: 50, parameters: {} } as unknown as EffectConfig;

describe('useMasterFxUserPresetStore', () => {
  beforeEach(() => {
    localStorage.clear();
    useMasterFxUserPresetStore.getState().reload();
  });

  it('saves to the shared key in the bare-array shape, lists it, and pushes to the cloud', async () => {
    useMasterFxUserPresetStore.getState().savePreset(' Chip Metal ', [fx], -2);
    expect(useMasterFxUserPresetStore.getState().presets.map((p) => p.name)).toEqual(['Chip Metal']);
    const stored = JSON.parse(localStorage.getItem(MASTER_FX_USER_PRESETS_KEY) ?? 'null');
    expect(stored).toEqual([{ name: 'Chip Metal', gainCompensationDb: -2, effects: [fx] }]);
    await vi.waitFor(() => expect(pushToCloud).toHaveBeenCalled());
  });

  it('replaces a same-name preset and deletes by name', () => {
    const s = useMasterFxUserPresetStore.getState();
    s.savePreset('A', [fx]);
    s.savePreset('B', [fx]);
    s.savePreset('A', [fx, fx]);
    expect(useMasterFxUserPresetStore.getState().presets.map((p) => [p.name, p.effects.length])).toEqual([['B', 1], ['A', 2]]);
    useMasterFxUserPresetStore.getState().deletePreset('B');
    expect(useMasterFxUserPresetStore.getState().presets.map((p) => p.name)).toEqual(['A']);
  });

  it('reload picks up a write that bypassed the store', () => {
    localStorage.setItem(MASTER_FX_USER_PRESETS_KEY, JSON.stringify([{ name: 'Other Tab', effects: [] }]));
    useMasterFxUserPresetStore.getState().reload();
    expect(useMasterFxUserPresetStore.getState().presets.map((p) => p.name)).toEqual(['Other Tab']);
  });

  it('validates stored JSON', () => {
    expect(parseUserMasterFxPresets(null)).toEqual([]);
    expect(parseUserMasterFxPresets('{not json')).toEqual([]);
    expect(parseUserMasterFxPresets('{"name":"x"}')).toEqual([]);
    expect(parseUserMasterFxPresets('[null, {"name":1,"effects":[]}, {"name":"ok"}, {"name":"Keep","effects":[]}]'))
      .toEqual([{ name: 'Keep', effects: [] }]);
  });
});
