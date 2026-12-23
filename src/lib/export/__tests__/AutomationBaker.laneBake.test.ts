/**
 * bakeLanesForExport — the one lane-to-effect bake every pattern exporter runs
 * (owner decision 2026-12-06): lanes the format has a command for become that
 * command; lanes it has no command for are dropped with a warning naming them.
 */

import { describe, it, expect } from 'vitest';
import type { AutomationCurve } from '@/types/automation';
import type { Pattern } from '@/types/tracker';
import { bakeLanesForExport, canBakeParameter, laneDropWarnings, MASTER_FX_LANE_WARNING } from '../AutomationBaker';
import { FORMAT_LIMITS } from '../../formatCompatibility';

function makeCell() {
  return { note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 };
}

function makePattern(id: string, len: number): Pattern {
  return {
    id,
    name: 'Test',
    length: len,
    channels: [0, 1].map((i) => ({
      id: `ch${i}`,
      name: `Ch ${i + 1}`,
      rows: Array(len).fill(null).map(() => makeCell()),
    })),
  } as unknown as Pattern;
}

function lane(parameter: string, value: number): AutomationCurve {
  return {
    id: `lane-${parameter}`,
    patternId: 'p0',
    channelIndex: 0,
    parameter,
    mode: 'steps',
    interpolation: 'linear',
    points: [{ row: 0, value }, { row: 15, value }],
    enabled: true,
  } as AutomationCurve;
}

describe('bakeLanesForExport', () => {
  it('bakes a MOD volume lane to Cxx', () => {
    const { patterns } = bakeLanesForExport([makePattern('p0', 16)], [lane('volume', 0.5)], 'MOD');
    const cell = patterns[0].channels[0].rows[0];
    expect(cell.effTyp).toBe(12);
    expect(cell.eff).toBe(32);
  });

  it('drops a MOD pan lane with a warning naming it', () => {
    const { patterns, warnings } = bakeLanesForExport([makePattern('p0', 16)], [lane('pan', 1)], 'MOD');
    const rows = patterns[0].channels[0].rows;
    expect(rows.some((c) => c.effTyp === 8 || c.effTyp2 === 8)).toBe(false);
    expect(warnings.some((w) => w.includes('pan') && w.includes('MOD'))).toBe(true);
  });

  it('bakes an XM pan lane to 8xx', () => {
    const { patterns, warnings } = bakeLanesForExport([makePattern('p0', 16)], [lane('pan', 1)], 'XM');
    const cell = patterns[0].channels[0].rows[0];
    expect(cell.effTyp === 8 || cell.effTyp2 === 8).toBe(true);
    expect(warnings.some((w) => w.startsWith('Automation not saved'))).toBe(false);
  });
});

describe('master effect lanes (plan D10)', () => {
  const masterLane = { ...lane('masterFx.fx1.frequency', 0.5), channelIndex: -1 } as AutomationCurve;

  it('warns that master effect sweeps stay in the project, on every export door', () => {
    const p = [makePattern('p0', 16)];
    expect(bakeLanesForExport(p, [masterLane], 'MOD', 'MOD').warnings).toEqual([MASTER_FX_LANE_WARNING]);
    expect(bakeLanesForExport(p, [masterLane, lane('volume', 0.5)], 'MOD', 'MOD').warnings).toContain(MASTER_FX_LANE_WARNING);
    expect(laneDropWarnings([masterLane], 'Furnace .fur')).toEqual([MASTER_FX_LANE_WARNING]);
  });

  it('says nothing for other Global lane parameters', () => {
    const dub = { ...lane('dub.echoWet', 0.5), channelIndex: -1 } as AutomationCurve;
    expect(laneDropWarnings([dub], 'Furnace .fur')).toEqual([]);
  });
});

describe('filter lanes', () => {
  const firstCell = (parameter: string, value: number) =>
    bakeLanesForExport([makePattern('p0', 16)], [lane(parameter, value)], 'IT').patterns[0].channels[0].rows[0];
  const chips = Object.keys(FORMAT_LIMITS).filter((k) => FORMAT_LIMITS[k].chipType);

  // The mixer's channel filter is DEViLBOX's own (0 = high-pass, 0.5 = off, 1 = low-pass): no file format has a command for it.
  it.each(['mixer.filterPosition', 'mixer.filterResonance'])('%s is dropped and named, never written as a chip or Zxx filter command', (p) => {
    const before = makePattern('p0', 16);
    const r = bakeLanesForExport([before], [lane(p, 0.5)], 'IT');
    expect(r.patterns).toEqual([before]);
    expect(r.warnings.some((w) => w.includes(p))).toBe(true);
    expect(chips.length).toBeGreaterThan(5);
    expect(chips.filter((k) => canBakeParameter(p, FORMAT_LIMITS[k]))).toEqual([]);
  });

  it('writes a cutoff lane as Zxx 00-7F and a resonance lane as Zxx 80-8F', () => {
    for (const p of ['cutoff', 'obxd.filterCutoff', 'calfmono.filter', 'monosynth.filter.frequency', 'vital.filter1Cutoff']) {
      expect(firstCell(p, 1), p).toMatchObject({ effTyp: 26, eff: 0x7f });
    }
    for (const p of ['obxd.filterResonance', 'synare.filterReso', 'tb303.filter.resonance']) {
      expect(firstCell(p, 1), p).toMatchObject({ effTyp: 26, eff: 0x8f });
    }
  });

  it('takes no other filter lane for the cutoff', () => {
    for (const p of ['obxd.filterAttack', 'tal.filterType', 'wavesabre.filterEnvAmount', 'oidos.filterQ', 'calfmono.env2cutoff']) {
      expect(canBakeParameter(p, FORMAT_LIMITS.IT), p).toBe(false);
    }
  });
});
