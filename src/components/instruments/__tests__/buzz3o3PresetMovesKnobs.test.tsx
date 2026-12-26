/**
 * Aggressor 3o3 presets move the DB-303 panel knobs: the Buzz factory presets
 * carry a tb303 config that writes exactly their machine parameters, and a TB-303
 * preset chosen in the header list updates the store and the knobs.
 *
 * Owner, 2026-12-16: "the knobs dont update when i select a preset in
 * agressor 303". The header presets (BUZZMACHINE_FACTORY_PRESETS) carried only
 * raw machine parameters; the DB-303 panel reads instrument.tb303, so no knob
 * moved, and the next knob edit wrote the old tb303 back over the preset.
 */
import { describe, it, expect, vi, beforeAll } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';

vi.mock('@engine/ToneEngine', () => import('@/test/mocks/silentToneEngine'));
vi.mock('../../../engine/ToneEngine', () => import('@/test/mocks/silentToneEngine'));

import { UnifiedInstrumentEditor } from '@/components/instruments/editors/UnifiedInstrumentEditor';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { FACTORY_PRESETS } from '@constants/factoryPresets';
import { BuzzmachineGenerator } from '@engine/buzzmachines/BuzzmachineGenerator';
import { BuzzmachineType } from '@engine/buzzmachines/BuzzmachineEngine';
import { DEFAULT_TB303 } from '@typedefs/instrument';
import type { InstrumentConfig, TB303Config } from '@typedefs/instrument';

/** Run applyTB303Config on a generator without its audio graph; returns index -> value written. */
function applied(tb: TB303Config): Map<number, number> {
  const writes = new Map<number, number>();
  const gen = Object.create(BuzzmachineGenerator.prototype) as BuzzmachineGenerator;
  Object.assign(gen, { machineType: BuzzmachineType.OOMEK_AGGRESSOR_DF, filterTrackingAmount: 0, currentCutoff: 1000 });
  gen.setParameter = (i: number, v: number) => { writes.set(i, v); };
  gen.applyTB303Config(tb);
  return writes;
}

const aggressorPresets = FACTORY_PRESETS.filter((p) => p.synthType === 'Buzz3o3' || p.synthType === 'Buzz3o3DF');

function Editor({ id }: { id: number }) {
  const inst = useInstrumentStore((s) => s.instruments.find((i) => i.id === id))!;
  return <UnifiedInstrumentEditor instrument={inst} onChange={(u) => useInstrumentStore.getState().updateInstrument(id, u)} />;
}

beforeAll(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => new Proxy({}, { get: () => () => {}, set: () => true }) as never);
});

describe('Aggressor 3o3 header presets', () => {
  it('every preset carries a panel config that writes exactly its machine parameters', () => {
    expect(aggressorPresets.length, 'sentinel: Aggressor presets are listed').toBeGreaterThanOrEqual(5);
    for (const p of aggressorPresets) {
      expect(p.tb303, p.name).toBeDefined();
      const writes = applied(p.tb303 as TB303Config);
      for (const [index, value] of Object.entries(p.buzzmachine!.parameters as Record<string, number>)) {
        expect(writes.get(Number(index)), `${p.name} param ${index}`).toBe(value);
      }
    }
  });

  it('choosing a TB-303 preset in the header list moves the DB-303 knobs and keeps the volume', { timeout: 60_000 }, async () => {
    const id = 1;
    useInstrumentStore.setState({
      instruments: [{
        id, name: 'Aggressor', type: 'synth', synthType: 'Buzz3o3', volume: -10, pan: 0, effects: [],
        tb303: structuredClone(DEFAULT_TB303),
        buzzmachine: { machineType: BuzzmachineType.OOMEK_AGGRESSOR, parameters: {} },
      } as InstrumentConfig],
    });
    render(<Editor id={id} />);
    const cutoff = await screen.findByRole('slider', { name: /^Cutoff/ }, { timeout: 30_000 });
    expect(cutoff.getAttribute('aria-valuenow')).toBe('0.5');

    const { TB303_PRESETS } = await import('@constants/tb303Presets');
    const preset = TB303_PRESETS.find((p) => p.name === '303 Deep Sub')!;
    expect(preset.tb303!.filter!.cutoff).toBe(0.15);
    await act(async () => { fireEvent.click(document.querySelector('.lucide-music')!.closest('button')!); });
    await act(async () => { fireEvent.click(screen.getAllByText(preset.name!, { exact: false }).at(-1)!); });

    const tb = useInstrumentStore.getState().instruments.find((i) => i.id === id)!.tb303!;
    expect(tb.filter.cutoff).toBe(0.15);
    expect(tb.filter.resonance).toBe(0.35);
    expect(useInstrumentStore.getState().instruments.find((i) => i.id === id)!.volume).toBe(-10);
    expect(screen.getByRole('slider', { name: /^Cutoff/ }).getAttribute('aria-valuenow')).toBe('0.2');
  });
});
