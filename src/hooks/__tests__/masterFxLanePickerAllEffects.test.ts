/**
 * Global lane "+" picker (owner 2026-12-10): it lists every automatable
 * master effect type, also ones not in the chain; picking one of those adds
 * the effect and binds the curve to it; every EQ the chain offers is driven
 * live by the lane.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { masterFxAutomationGroups, resolveMasterFxPick } from '@hooks/useChannelAutomationParams';
import { useAudioStore } from '@stores/useAudioStore';
import {
  getMasterFxParamDefs, parseMasterFxParam, parsePendingMasterFxParam, denormalizeMasterFx,
} from '@engine/automation/MasterFxAutomationParams';
import { rampMasterEffectParam, type MasterEffectsContext } from '@engine/tone/MasterEffectsChain';
import { applyEffectParametersDiff } from '@engine/tone/EffectParameterEngine';
import type { EffectConfig } from '@typedefs/instrument';

const EQ_LABELS = [
  '3-Band EQ', 'Parametric EQ', '5-Band EQ', '8-Band EQ', '12-Band EQ',
  '31-Band Graphic EQ', 'Dynamic EQ', 'Kuiza EQ', 'ZAM EQ2',
];
// ParametricEQ is instanceof-gated in the diff; MasterFxAutomationParams.test.ts covers it.
const SETPARAM_EQS = ['EQ5Band', 'EQ8Band', 'EQ12Band', 'GEQ31', 'ZamEQ2', 'DynamicEQ', 'Kuiza'];

describe('Global lane picker lists every automatable master effect', () => {
  beforeEach(() => useAudioStore.setState({ masterEffects: [] }));

  it('offers every EQ with an empty chain, under the Master Effects modal names', () => {
    const groups = masterFxAutomationGroups([]);
    const labels = groups.map((g) => g.label);
    for (const l of EQ_LABELS) expect(labels).toContain(l);
    for (const g of groups) for (const p of g.params) expect(parsePendingMasterFxParam(p.key)).not.toBeNull();
  });

  it('picking an absent effect adds it to the chain and binds the curve to its id', () => {
    const groups = masterFxAutomationGroups([]);
    const pick = groups.find((g) => g.label === '31-Band Graphic EQ')!.params.find((p) => p.name.endsWith('1 kHz Gain'))!;
    const key = resolveMasterFxPick(pick.key)!;
    const chain = useAudioStore.getState().masterEffects;
    expect(chain).toHaveLength(1);
    expect(chain[0].type).toBe('GEQ31');
    expect(parseMasterFxParam(key)).toEqual({ effectId: chain[0].id, key: 'band_17' });
    // Now in the chain: listed under its id, no longer as an add entry.
    const after = masterFxAutomationGroups(chain).filter((g) => g.label === '31-Band Graphic EQ');
    expect(after).toHaveLength(1);
    expect(after[0].params.map((p) => p.key)).toContain(key);
    // Keys of effects already in the chain pass through unchanged.
    expect(resolveMasterFxPick(key)).toBe(key);
    expect(useAudioStore.getState().masterEffects).toHaveLength(1);
  });
});

describe('the lane value reaches the node of every EQ', () => {
  function ctxFor(type: string, node: object) {
    const config = { id: 'fx', category: 'wasm', type, enabled: true, wet: 100, parameters: {} } as unknown as EffectConfig;
    return {
      masterEffectConfigs: new Map([['fx', { node, config }]]),
      applyEffectParametersDiff,
    } as unknown as MasterEffectsContext;
  }

  it.each(SETPARAM_EQS)('%s: every parameter lands in setParam', (type) => {
    const node = { setParam: vi.fn() };
    const ctx = ctxFor(type, node);
    const defs = getMasterFxParamDefs(type).filter((d) => d.key !== 'wet');
    expect(defs.length).toBeGreaterThan(0);
    for (const d of defs) {
      const v = denormalizeMasterFx(d, 0.25);
      rampMasterEffectParam(ctx, 'fx', d.key, v, v, 0, 0.1, false);
      expect(node.setParam).toHaveBeenCalledWith(d.key, v);
    }
  });

  it('3-Band EQ: gains and crossovers land on its filters', () => {
    const p = () => ({ rampTo: vi.fn() });
    const filters = [0, 1, 2].map(() => ({ gain: p(), frequency: p() }));
    const ctx = ctxFor('EQ3', { _eq3Filters: filters });
    const sent = (key: string) => {
      const d = getMasterFxParamDefs('EQ3').find((x) => x.key === key)!;
      const v = denormalizeMasterFx(d, 0.75);
      rampMasterEffectParam(ctx, 'fx', key, v, v, 0, 0.1, false);
      return v;
    };
    expect(filters[0].gain.rampTo).toHaveBeenCalledWith(sent('low'), expect.any(Number));
    expect(filters[1].gain.rampTo).toHaveBeenCalledWith(sent('mid'), expect.any(Number));
    expect(filters[2].gain.rampTo).toHaveBeenCalledWith(sent('high'), expect.any(Number));
    expect(filters[0].frequency.rampTo).toHaveBeenCalledWith(sent('lowFrequency'), expect.any(Number));
    expect(filters[2].frequency.rampTo).toHaveBeenCalledWith(sent('highFrequency'), expect.any(Number));
  });
});
