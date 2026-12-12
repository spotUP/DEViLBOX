import { describe, it, expect, vi } from 'vitest';
import { insertShapeOverRange } from '../sweep';
import { useAutomationStore } from '@stores/useAutomationStore';
import { masterFxParamId, findMasterFxParamDef, denormalizeMasterFx, normalizeMasterFx } from '@engine/automation/MasterFxAutomationParams';
import { rampMasterEffectParam, type MasterEffectsContext } from '@engine/tone/MasterEffectsChain';
import type { EffectConfig } from '@typedefs/instrument';

// An EQ band-gain sweep survives the .dbx save/load (automationCurves is JSON)
// and still drives the same EQ parameter values after reload.
describe('master effect EQ sweep save/load round-trip', () => {
  it('reloaded lane gives the same band gain per row and reaches the EQ', () => {
    const def = findMasterFxParamDef('ParametricEQ', 'b1Gain')!;
    const param = masterFxParamId('fxEq', 'b1Gain');
    insertShapeOverRange(param, [{ patternId: 'p1', rowStart: 0, rowEnd: 63 }], 'Rise',
      normalizeMasterFx(def, -12), normalizeMasterFx(def, 12), 1, false, () => 64);

    const store = useAutomationStore.getState;
    const curve = store().curves.find((c) => c.parameter === param)!;
    const rows = [0, 16, 32, 63];
    const before = rows.map((r) => store().getValueAtRow(curve.id, r)!);
    expect(denormalizeMasterFx(def, before[0])).toBeCloseTo(-12, 1);
    expect(denormalizeMasterFx(def, before[3])).toBeCloseTo(12, 1);

    const saved = JSON.parse(JSON.stringify({ automationCurves: store().curves }));
    store().reset();
    expect(store().curves).toHaveLength(0);
    store().loadCurves(saved.automationCurves);

    const loaded = store().curves.find((c) => c.parameter === param)!;
    expect(loaded.channelIndex).toBe(-1);
    expect(rows.map((r) => store().getValueAtRow(loaded.id, r)!)).toEqual(before);

    // The reloaded value lands on the EQ through the same per-row ramp path.
    const applyEffectParametersDiff = vi.fn();
    const config = { id: 'fxEq', category: 'wasm', type: 'ParametricEQ', enabled: true, wet: 100, parameters: { b1Gain: 0 } } as unknown as EffectConfig;
    const ctx = { masterEffectConfigs: new Map([['fxEq', { node: {}, config }]]), applyEffectParametersDiff } as unknown as MasterEffectsContext;
    const dbAt32 = denormalizeMasterFx(def, before[2]);
    rampMasterEffectParam(ctx, 'fxEq', 'b1Gain', dbAt32, dbAt32, 1, 0.1, false);
    expect(applyEffectParametersDiff).toHaveBeenCalledWith({}, 'ParametricEQ', { b1Gain: dbAt32 });
    expect(ctx.masterEffectConfigs.get('fxEq')!.config.parameters.b1Gain).toBeCloseTo(dbAt32);
  });
});
