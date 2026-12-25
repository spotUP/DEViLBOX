// @vitest-environment node
/**
 * The hardware views turn a control number and 0..1 into a parameter name and real units. A name list off by one
 * mislabels every control after the gap, a wrong range or skew stores another sound. The shipped builds are the judge.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { HELM_PARAM_RANGES, HELM_UI_PARAM_NAMES } from '@/lib/presetImport/tables/helmParams';
import { ODIN2_PARAM_TABLE } from '../odin2ParamTable';
import { odin2ToNormalized, odin2ToUnits } from '../odin2Units';
import { createOdin2 } from '../../../../tools/lib/odin2Wasm';

type UIModule = Record<string, (index?: number) => number>;

/** Starts a shipped UI build and reads the names and the 0..1 start values of its controls. */
async function uiControls(file: string, factory: string, prefix: string, idsKey: string) {
  const path = join(process.cwd(), 'public', file);
  const g = globalThis as unknown as Record<string, unknown>;
  g.window = globalThis;
  try {
    const create = new Function(`${readFileSync(`${path}.js`, 'utf8')};return ${factory};`)() as (o: object) => Promise<UIModule>;
    const m = await create({ wasmBinary: readFileSync(`${path}.wasm`) });
    m[`_${prefix}_ui_init`]();
    const names = g[idsKey] as string[];
    return { names, values: names.map((_, i) => m[`_${prefix}_ui_get_param`](i)) };
  } finally {
    delete g.window;
  }
}

describe('hardware view names and units', () => {
  it('Helm: the list has the order of the UI build', async () => {
    const { names, values } = await uiControls('helm/HelmUI', 'createHelmUIModule', 'helm', '_helmParamIds');
    expect(HELM_UI_PARAM_NAMES).toEqual(names);
    // step_sequencer_retrigger and other start values come from the init patch, so only the neighbours of the gap count.
    for (const name of ['osc_feedback_amount', 'osc_feedback_transpose', 'osc_feedback_tune', 'pitch_bend_range']) {
      const [min, max, def] = HELM_PARAM_RANGES[name];
      expect(values[names.indexOf(name)], name).toBeCloseTo((def - min) / (max - min), 5);
    }
  }, 60_000);

  it('Odin2: every control of the UI build is in the table, with the skew that gives its start position', async () => {
    const { names, values } = await uiControls('odin2/Odin2UI', 'createOdin2UIModule', 'odin2', '_odin2ParamIds');
    expect([...names].sort()).toEqual(Object.keys(ODIN2_PARAM_TABLE).sort());
    const wrong = names.filter((name, i) => Math.abs(odin2ToNormalized(name, ODIN2_PARAM_TABLE[name][3]) - values[i]) > 1e-4);
    expect(wrong).toEqual([]);
  }, 60_000);

  it('Odin2: minimum, maximum and default are those of the engine', async () => {
    const synth = await createOdin2() as unknown as Record<string, (id?: number) => number> & { getParameterName(id: number): string };
    const engine: Record<string, number[]> = {};
    for (let id = 0; id < synth.getParameterCount(); id++) {
      engine[synth.getParameterName(id)] = [synth.getParameterMin(id), synth.getParameterMax(id), synth.getParameterDefault(id)];
    }
    expect(Object.keys(engine).sort()).toEqual(Object.keys(ODIN2_PARAM_TABLE).sort());
    const wrong = Object.entries(ODIN2_PARAM_TABLE).filter(([name, [min, max, , def]]) =>
      [min, max, def].some((v, i) => Math.abs(v - engine[name][i]) > 1e-3 * Math.max(1, Math.abs(v))));
    expect(wrong).toEqual([]);
  }, 60_000);

  it('Odin2: units and 0..1 convert back and forth', () => {
    for (const name of Object.keys(ODIN2_PARAM_TABLE)) {
      for (const at of [0, 0.25, 0.5, 1]) {
        const units = odin2ToUnits(name, at);
        expect(odin2ToUnits(name, odin2ToNormalized(name, units)), `${name} at ${at}`).toBeCloseTo(units, 2);
      }
    }
  });
});
