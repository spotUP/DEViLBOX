/**
 * Lemus Pro-One: every row of the machine's table has a control on the drawn panel and in the editor, and both
 * write instrument.lemus. Inventory: thoughts/shared/research/lemus-proone-parameter-audit-2026-12-28.md
 */
import { beforeAll, describe, it, expect, afterEach, vi } from 'vitest';
import { render, cleanup, fireEvent } from '@testing-library/react';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import type { InstrumentConfig } from '@typedefs/instrument';
import { HardwareUIWrapper } from '@components/instruments/hardware/HardwareUIWrapper';
import { preloadPackagePanels } from '@components/instruments/hardware/__tests__/preloadPackagePanels';
import { setVibeView } from '@components/instruments/hardware/vibeView';
import { lemusValues, type LemusConfig } from '../../lemus-shared/machine';
import { DEVILBOX_SOURCE_URL, LEMUS_SOURCE_URL } from '../../lemus-shared/source';
import { ProOneControls } from '../Controls';
import { PRO_ONE as MACHINE } from '../machine';

beforeAll(preloadPackagePanels, 120_000);

const lemusOf = () => useInstrumentStore.getState().instruments.find((i) => i.id === 1)?.lemus;

afterEach(() => { cleanup(); setVibeView('editor'); });

describe('Lemus Pro-One controls', () => {
  it('the drawn panel has one control per table row, the Gate lamp and 37 keys, and no control is hidden', () => {
    setVibeView('full');
    useInstrumentStore.setState({ instruments: [{ id: 1, name: 'Test', synthType: 'LemusProOne' } as InstrumentConfig] });
    const { container, getAllByRole } = render(<HardwareUIWrapper synthType="LemusProOne" parameters={{}} onParamChange={() => undefined} instrumentId={1} />);
    for (const p of MACHINE.params) expect(container.querySelectorAll(`[data-param="${p.key}"]`).length, p.key).toBe(1);
    expect(container.querySelector('[data-param="gate"]')).not.toBeNull();
    expect(getAllByRole('button', { name: /^Key (?!Click)/ }).length).toBe(37);
    expect(container.textContent).toContain('AGPL-3.0');
    expect(container.textContent).toContain('Not affiliated with Sequential');
  });

  it('a panel switch writes instrument.lemus', async () => {
    setVibeView('full');
    useInstrumentStore.setState({ instruments: [{ id: 1, name: 'Test', synthType: 'LemusProOne' } as InstrumentConfig] });
    const { container } = render(<HardwareUIWrapper synthType="LemusProOne" parameters={{}} onParamChange={() => undefined} instrumentId={1} />);
    const index = MACHINE.params.findIndex((p) => p.key === 'osca_sync');
    const before = lemusValues(MACHINE, undefined)[index];
    fireEvent.click(container.querySelector('[data-param="osca_sync"]') as Element);
    await vi.waitFor(() => expect(lemusOf()?.params[index]).toBe(1 - before));
  });

  it('the editor names every table row, plots six sections, links both sources and writes the whole config', () => {
    const changes: LemusConfig[] = [];
    const { container, getAllByText } = render(<ProOneControls config={{}} onChange={(c) => changes.push(c)} />);
    for (const p of MACHINE.params) expect(getAllByText(p.name).length, p.key).toBeGreaterThan(0);
    expect(container.querySelectorAll('[data-lemus-plot]').length).toBe(6);
    expect(container.querySelector(`a[href="${LEMUS_SOURCE_URL}"]`)).not.toBeNull();
    expect(container.querySelector(`a[href="${DEVILBOX_SOURCE_URL}"]`)).not.toBeNull();
    expect(container.textContent).toContain('AGPL-3.0');
    const sync = MACHINE.params.findIndex((p) => p.key === 'osca_sync');
    fireEvent.click(container.querySelector(`[aria-label="${MACHINE.params[sync].name}"]`) as Element);
    expect(changes.at(-1)?.params.length).toBe(MACHINE.params.length);
    expect(changes.at(-1)?.params[sync]).toBe(1 - MACHINE.params[sync].def);
  });
});
