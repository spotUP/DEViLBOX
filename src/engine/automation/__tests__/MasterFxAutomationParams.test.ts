import { describe, it, expect, vi } from 'vitest';
import {
  parseMasterFxParam, masterFxParamId, getMasterFxParamDefs, findMasterFxParamDef,
  denormalizeMasterFx, normalizeMasterFx,
  rebindMasterFxCurves, missingMasterFxParams,
} from '../MasterFxAutomationParams';
import { rampMasterEffectParam, type MasterEffectsContext } from '@engine/tone/MasterEffectsChain';
import type { EffectConfig } from '@typedefs/instrument';

describe('master effect lane parameters', () => {
  it('parses masterFx.<effectId>.<key> and leaves the fixed addresses alone', () => {
    const id = masterFxParamId('master-fx-1765-abc123', 'frequency');
    expect(parseMasterFxParam(id)).toEqual({ effectId: 'master-fx-1765-abc123', key: 'frequency' });
    expect(parseMasterFxParam('masterFx.slot0.wet')).toBeNull();
    expect(parseMasterFxParam('masterFx.masterVolume')).toBeNull();
    expect(parseMasterFxParam('global.bpm')).toBeNull();
  });

  it('covers the native filter and the parametric EQ', () => {
    expect(getMasterFxParamDefs('Filter').map((d) => d.key)).toEqual(['frequency', 'Q', 'gain', 'wet']);
    expect(getMasterFxParamDefs('ParametricEQ')).toHaveLength(13);
    expect(getMasterFxParamDefs('Reverb')).toEqual([]);
  });

  it('maps frequency on a log scale and round-trips', () => {
    const def = findMasterFxParamDef('Filter', 'frequency')!;
    expect(denormalizeMasterFx(def, 0)).toBeCloseTo(20);
    expect(denormalizeMasterFx(def, 1)).toBeCloseTo(20000);
    expect(denormalizeMasterFx(def, 0.5)).toBeCloseTo(Math.sqrt(20 * 20000));
    expect(normalizeMasterFx(def, 632.4555)).toBeCloseTo(0.5, 4);
    const gain = findMasterFxParamDef('ParametricEQ', 'b2Gain')!;
    expect(denormalizeMasterFx(gain, 0.5)).toBeCloseTo(0);
    expect(denormalizeMasterFx(gain, 2)).toBeCloseTo(18);
  });
});

describe('rampMasterEffectParam', () => {
  function ctxWith(node: object, config: EffectConfig) {
    const applyEffectParametersDiff = vi.fn();
    const ctx = {
      masterEffectConfigs: new Map([[config.id, { node, config }]]),
      applyEffectParametersDiff,
    } as unknown as MasterEffectsContext;
    return { ctx, applyEffectParametersDiff };
  }
  const eq = { id: 'fx1', category: 'wasm', type: 'ParametricEQ', enabled: true, wet: 100, parameters: { b1Gain: 0 } } as unknown as EffectConfig;

  it('sends the row start value to message-driven DSP and keeps the stored config in step', () => {
    const { ctx, applyEffectParametersDiff } = ctxWith({}, eq);
    expect(rampMasterEffectParam(ctx, 'fx1', 'b1Gain', -6, 6, 1, 0.125, false)).toBe(-6);
    expect(applyEffectParametersDiff).toHaveBeenCalledWith({}, 'ParametricEQ', { b1Gain: -6 });
    expect(ctx.masterEffectConfigs.get('fx1')!.config.parameters.b1Gain).toBe(-6);
  });

  it('returns null for an effect that is not in the chain', () => {
    const { ctx } = ctxWith({}, eq);
    expect(rampMasterEffectParam(ctx, 'missing', 'b1Gain', 0, 1, 0, 0.1, false)).toBeNull();
  });
});

describe('rebindMasterFxCurves (plan D6)', () => {
  const curve = (id: string, parameter: string, patternId = 'p1') => ({ id, patternId, channelIndex: -1, parameter });

  it('moves a removed effect curve to the first effect of the same type', () => {
    const prev = [{ id: 'a', type: 'Filter' }, { id: 'b', type: 'MoogFilter' }];
    const next = [{ id: 'b', type: 'MoogFilter' }, { id: 'c', type: 'Filter' }];
    expect(rebindMasterFxCurves([curve('1', 'masterFx.a.frequency')], prev, next))
      .toEqual([{ curveId: '1', parameter: 'masterFx.c.frequency' }]);
  });

  it('leaves the curve, listed as missing, when no effect of that type remains or the target has one', () => {
    const prev = [{ id: 'a', type: 'Filter' }, { id: 'c', type: 'Filter' }];
    expect(rebindMasterFxCurves([curve('1', 'masterFx.a.frequency')], prev, [])).toEqual([]);
    expect(missingMasterFxParams([curve('1', 'masterFx.a.frequency')], [])).toEqual(['masterFx.a.frequency']);
    const both = [curve('1', 'masterFx.a.frequency'), curve('2', 'masterFx.c.frequency')];
    expect(rebindMasterFxCurves(both, prev, [{ id: 'c', type: 'Filter' }])).toEqual([]);
  });
});
