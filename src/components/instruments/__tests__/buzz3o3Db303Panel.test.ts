/**
 * Both Oomek Aggressor 3o3 instruments (Buzz3o3, Buzz3o3DF) use the DB-303
 * panel, with one enabled control per machine parameter, and every control
 * reaches its machine parameter index.
 *
 * Owner, 2026-12-16: "the aggressor 303 does not have the db-303 ui and it's
 * missing most parameters". Buzz3o3DF had no tb303 editor mode, and the
 * Aggressor create path wrote only 7 of its 17 parameters.
 */
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

vi.mock('@engine/ToneEngine', () => import('@/test/mocks/silentToneEngine'));
import { BUZZ3O3_PARAM_INDEX, BUZZ3O3_PARAMS } from '@engine/buzzmachines/buzz3o3Params';
import { BuzzmachineGenerator } from '@engine/buzzmachines/BuzzmachineGenerator';
import { BuzzmachineType } from '@engine/buzzmachines/BuzzmachineEngine';
import { DEFAULT_TB303 } from '@typedefs/instrument';
import type { TB303Config } from '@typedefs/instrument';

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8');
const src = (p: string) => read(join('src', p));

/** Global parameters of the machine, in table order (track params start at paraNote). */
function machineGlobals(): string[] {
  const cpp = read('third-party/buzzmachines-master/Oomek/Aggressor/303_devilfish.cpp');
  const table = cpp.slice(cpp.indexOf('pParameters[]'), cpp.indexOf('&paraNote'));
  return [...table.matchAll(/&(para\w+)/g)].map((m) => m[1]);
}

/** Run applyTB303Config on a generator without its audio graph; returns index -> value written. */
function applied(tb: TB303Config): Map<number, number> {
  const writes = new Map<number, number>();
  const gen = Object.create(BuzzmachineGenerator.prototype) as BuzzmachineGenerator;
  Object.assign(gen, { machineType: BuzzmachineType.OOMEK_AGGRESSOR_DF, filterTrackingAmount: 0, currentCutoff: 1000 });
  gen.setParameter = (i: number, v: number) => { writes.set(i, v); };
  gen.applyTB303Config(tb);
  return writes;
}

describe('Aggressor 3o3 DB-303 panel', () => {
  it('maps one panel control to each machine parameter, indices 0..16', () => {
    const globals = machineGlobals();
    expect(globals).toHaveLength(17);
    expect(Object.values(BUZZ3O3_PARAM_INDEX).sort((a, b) => a - b)).toEqual(globals.map((_, i) => i));
    expect(BUZZ3O3_PARAMS.size).toBe(globals.length);
  });

  it('every mapped control is enabled by key exactly once in the panel', () => {
    const panel = src('components/instruments/controls/JC303StyledKnobPanel.tsx');
    for (const key of BUZZ3O3_PARAMS) {
      const n = panel.split(`off('${key}')`).length - 1;
      // waveform has a knob and a switch variant; only one renders (waveformSwitch).
      expect(n, key).toBe(key === 'waveform' ? 2 : 1);
    }
  });

  it('both instruments open the DB-303 panel with the Aggressor parameter set', () => {
    expect(src('components/instruments/editors/UnifiedInstrumentEditor.tsx')).toMatch(/synthType === 'Buzz3o3DF'\) return 'tb303'/);
    expect(src('components/instruments/editors/SynthTypeDispatcher.tsx')).toMatch(/isBuzz3o3=\{instrument\.synthType === 'Buzz3o3' \|\| instrument\.synthType === 'Buzz3o3DF'\}/);
    expect(src('components/instruments/controls/TB303Controls.tsx')).toMatch(/enabledParams=\{isBuzz3o3 \? BUZZ3O3_PARAMS : undefined\}/);
    expect(src('components/instruments/shared/EditorHeader.tsx')).toMatch(/case 'Buzz3o3DF': updates\.tb303 = \{ \.\.\.DEFAULT_TB303 \}/);
    expect(src('stores/instrument/synthTypeDefaults.ts')).toMatch(/newType !== 'Buzz3o3DF'/);
    // One copy, in the dispatch that both the realtime and the full update go through.
    const store = src('stores/useInstrumentStore.ts');
    expect(store.match(/synthType === 'Buzz3o3DF'\) && \w+\.tb303 && updates\.tb303/g)).toHaveLength(1);
    expect(store.match(/= routeEngineUpdate\(/g)).toHaveLength(2);
  });

  it('applyTB303Config writes all 17 machine parameters', () => {
    const w = applied({ ...DEFAULT_TB303 });
    expect([...w.keys()].sort((a, b) => a - b)).toEqual(Object.values(BUZZ3O3_PARAM_INDEX).sort((a, b) => a - b));
    expect(w.get(BUZZ3O3_PARAM_INDEX.volume)).toBe(0x64); // Level default 1.0 = machine default
  });

  it('muffler soft and hard reach the machine (1, 2)', () => {
    const df = { ...DEFAULT_TB303.devilFish! };
    expect(applied({ ...DEFAULT_TB303, devilFish: { ...df, muffler: 'soft' } }).get(15)).toBe(1);
    expect(applied({ ...DEFAULT_TB303, devilFish: { ...df, muffler: 'hard' } }).get(15)).toBe(2);
  });
});
