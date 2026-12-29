/**
 * The two views of the Matrix-1000 hold every row of its table, and what they turn lands in instrument.matrix1000.
 * Inventory: thoughts/shared/research/matrix1000-parameter-audit-2026-12-29.md
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import type { InstrumentConfig } from '@typedefs/instrument';
import type { PackageConfig } from '@engine/registry/SynthDescriptor';
import { matrix1000Package } from '..';
import { Matrix1000Controls } from '../Controls';
import { Matrix1000Panel } from '../Panel';
import { PARAMS, at } from '../machine';
import { MATRIX_PRESETS } from '../presets';

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe('the front panel', () => {
  const open = () => {
    useInstrumentStore.setState({ instruments: [{ id: 1, name: 'Test', synthType: 'Matrix1000' } as InstrumentConfig] });
    const view = render(<Matrix1000Panel instrumentId={1} />);
    const stored = (key: string) => useInstrumentStore.getState().instruments[0].matrix1000?.params[at(key)];
    return { ...view, stored };
  };

  it('has one control for every row, by its full name', () => {
    const { container } = open();
    const names = [...container.querySelectorAll('[role="slider"], [role="button"]')].map((e) => e.getAttribute('aria-label'));
    expect([...names].sort()).toEqual(PARAMS.map((p) => p.name).sort());
  });

  it('writes a knob, a rocker, a lamp and a route, and shows what is stored', async () => {
    const { container, getByRole, stored } = open();
    fireEvent.keyDown(getByRole('slider', { name: 'Filter Resonance' }), { key: 'ArrowUp' });
    fireEvent.click(getByRole('button', { name: 'Unison' }));
    fireEvent.click(container.querySelector('[data-choice="sync:3"]') as Element);
    fireEvent.keyDown(getByRole('slider', { name: 'Modulation 10 Source' }), { key: 'ArrowUp' });
    await waitFor(() => { expect(stored('mod10_source')).toBe(1); });
    expect([stored('resonance'), stored('unison'), stored('sync')]).toEqual([1, 1, 3]);
    await waitFor(() => { expect(container.textContent).toContain('Envelope 1'); });
    fireEvent.click(getByRole('button', { name: 'Oscillator Sync' })); // past the last lamp comes the first
    await waitFor(() => { expect(stored('sync')).toBe(0); });
  });
});

describe('the editor', () => {
  it('names every row, plots nine sections, and writes the whole config', () => {
    const changes: PackageConfig[] = [];
    const { container, getAllByText, getByLabelText } = render(<Matrix1000Controls config={{}} onChange={(c) => changes.push(c)} />);
    for (const p of PARAMS) expect(getAllByText(p.name).length, p.key).toBeGreaterThan(0);
    expect(container.querySelectorAll('[data-matrix1000-plot]').length).toBe(9);
    expect(container.textContent).toContain('GPL-3.0');
    fireEvent.click(getByLabelText('Unison'));
    expect(changes.at(-1)?.params.length).toBe(PARAMS.length);
    expect(changes.at(-1)?.params[at('unison')]).toBe(1);
  });

  it('says so when a file holds no patch', async () => {
    const { getByLabelText, findByRole } = render(<Matrix1000Controls config={{}} onChange={() => undefined} />);
    fireEvent.change(getByLabelText('SysEx file'), { target: { files: [new File([new Uint8Array([1, 2, 3])], 'other.syx')] } });
    expect((await findByRole('alert')).textContent).toContain('other.syx');
  });
});

it('a preset changes the sound and leaves the levers, the volume and the unit as they are', () => {
  const now = PARAMS.map((p) => p.def);
  now[at('volume')] = 90; now[at('transpose')] = 12; now[at('cutoff')] = 3;
  const brass = MATRIX_PRESETS.find((p) => p.name === 'Brass Section');
  const { params } = matrix1000Package.mergeConfig?.({ params: now }, brass?.config) as PackageConfig;
  expect([params[at('volume')], params[at('transpose')], params[at('cutoff')]]).toEqual([90, 12, 46]);
});
