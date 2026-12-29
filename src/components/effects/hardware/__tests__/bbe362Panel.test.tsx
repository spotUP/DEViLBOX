/**
 * BBE 362: every control of the unit's own panel and of the editor reaches the stored parameters and from there the machine's
 * worklet, the lamps show what the machine reports, and each parameter has a MIDI route.
 * Inventory: thoughts/shared/research/lemus-bbe362-parameter-audit-2026-12-28.md
 */
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, waitFor } from '@testing-library/react';
import { BBE362_PARAMS } from '@engine/lemus/lemusEffects';
import { lemusPanelRig, panelTests } from './lemusPanelRig';

const live = vi.hoisted(() => ({ nodes: [] as unknown[] }));
vi.mock('@engine/ToneEngine', () => ({ getToneEngine: () => ({ getEffectNodes: () => live.nodes }) }));

const rig = lemusPanelRig('LemusBbe362', 'bbe362', live, async () => (await import('../../editors/Bbe362Editor')).Bbe362Editor);
const { Slot, reached } = rig;
/** The machine reports its lamps, as the worklet posts them */
const lamps = (bits: number) => rig.report({ type: 'lamps', lamps: bits });

panelTests(rig, 'LemusBbe362', 'BBE 362', ['lo', 'process', 'input']);

describe('the BBE 362 panel in the editor', () => {
  it('the Function switch reaches the machine', async () => {
    const p = await rig.panel();
    p.click('function');
    reached('function', 0);
    p.click('function');
    reached('function', 1);
  }, 60000);

  it('has no power switch of its own: stored off, the machine still runs', () => rig.heldOn('power'), 60000);

  it('two controls moved in turn keep each other', async () => {
    const p = await rig.panel();
    p.press('lo', 40); p.release('lo', 40);
    p.press('process', -40); p.release('process', -40);
    expect(Object.keys(rig.stored())).toEqual(['lo', 'process']);
    expect(p.shown('lo')).toBe(rig.stored().lo);
    expect(p.shown('process')).toBe(rig.stored().process);
  }, 60000);

  it('gets the lamps the machine reports, with the brightness of Clip', async () => {
    await rig.panel();
    lamps(0x100 | 15 | (3 << 4));
    expect(rig.lit().lamps).toBe(0x100 | 15 | (3 << 4));
    lamps(0x200);
    expect(rig.lit().lamps).toBe(0x200);
  }, 60000);

  // The worklet reports changes only: the lamp of a unit that was already on stayed dark in a panel opened later
  it('gets the lamps as they stand when it opens after the machine reported them', async () => {
    lamps(0x100);
    await rig.panel();
    await waitFor(() => expect(rig.lit().lamps).toBe(0x100));
  }, 60000);

  it('is dark, and does not fail, while no copy runs', async () => {
    live.nodes = [];
    await rig.panel();
    expect(rig.lit().lamps).toBe(0);
  }, 60000);

  it('names its origin and carries no maker claim', () => {
    const { container } = render(<Slot />);
    expect(container.textContent).toContain('AGPL-3.0');
    expect(container.textContent).toContain('Not affiliated with BBE Sound');
  });
});

describe('the BBE 362 editor', () => {
  it('has a control for each parameter that reaches the machine, and the three lamps', () => {
    const { container, getByText, getByRole } = render(<Slot />);
    fireEvent.click(getByText('Show Knobs'));
    expect(container.querySelector('canvas[aria-label$="front panel"]')).toBeNull();
    for (const key of ['lo', 'process', 'input'] as const) {
      const p = rig.find(key);
      fireEvent.doubleClick(getByRole('slider', { name: p.label }));
      reached(key, p.def);
    }
    fireEvent.click(container.querySelector('[aria-label="Function"]')!);
    reached('function', 0);
    lamps(0x200 | 15);
    const level = (name: string) => container.querySelector(`[data-lamp="${name}"]`)!.getAttribute('data-level');
    expect([level('Clip A'), level('Clip B'), level('Function Lamp')]).toEqual(['1', '0', '1']);
  });
});

describe('BBE 362 by MIDI', () => {
  it.each(BBE362_PARAMS.map((p) => [p.key, p.max] as const))('bbe362.%s sets the effect of the instrument', (key, max) => rig.routes(key, max));
});
