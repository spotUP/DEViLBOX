/**
 * Alesis 3630: every control of the unit's own panel and of the editor reaches the stored parameters and from there the machine's
 * worklet, the lamps show what the machine reports, the side chain can be keyed, and each parameter has a MIDI route.
 * Inventory: thoughts/shared/research/lemus-a3630-parameter-audit-2026-12-28.md
 */
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, waitFor } from '@testing-library/react';
import { A3630_PARAMS } from '@engine/lemus/a3630';
import { lemusPanelRig, panelTests } from './lemusPanelRig';

const live = vi.hoisted(() => ({ nodes: [] as unknown[] }));
vi.mock('@engine/ToneEngine', () => ({ getToneEngine: () => ({ getEffectNodes: () => live.nodes }) }));

const rig = lemusPanelRig('LemusA3630', 'a3630', live, async () => (await import('../../editors/A3630Editor')).A3630Editor);
const { Slot, reached } = rig;
const KNOBS = A3630_PARAMS.filter((p) => !p.step), SWITCHES = A3630_PARAMS.filter((p) => p.step);
/** 26 lamps a channel: Gain Reduction from -1 dB, Input/Output from -30 dB, Open, Close */
const report = (lit: Record<number, number>) => rig.report({ type: 'levels', levels: Array.from({ length: 52 }, (_, i) => lit[i] ?? 0) });

panelTests(rig, 'LemusA3630', '3630', KNOBS.map((p) => p.key));

describe('the 3630 panel in the editor', () => {
  it('has no power switch of its own: stored off, the machine still runs', () => rig.heldOn('power'), 60000);

  it('every switch reaches the machine, those of the rear after the panel is turned', async () => {
    const p = await rig.panel();
    const rear = (key: string) => /_(level|sidechain)$/.test(key);
    for (const { key } of SWITCHES.filter((s) => !rear(s.key))) { p.click(key); reached(key, 1); }
    p.click('rear');
    for (const { key } of SWITCHES.filter((s) => rear(s.key))) { p.click(key); reached(key, 1); }
  }, 60000);

  it('gets each lamp the machine lights, and darkness when the machine is gone', async () => {
    await rig.panel();
    report({ 0: 1, 12: 0.5, 51: 1 });
    expect(rig.lit().levels.length).toBe(52);
    expect([0, 1, 12, 51].map((i) => rig.lit().levels[i])).toEqual([1, 0, 0.5, 1]);
    live.nodes = [];
    await waitFor(() => expect(rig.lit().levels[0]).toBe(0));
    expect(rig.lit().levels[51]).toBe(0);
  }, 60000);

  it('gets the lamps as they stand when it opens later', async () => {
    report({ 0: 1 });
    await rig.panel();
    await waitFor(() => expect(rig.lit().levels[0]).toBe(1));
  }, 60000);

  it('names its origin and carries no maker claim', () => {
    const { container } = render(<Slot />);
    expect(container.textContent).toContain('AGPL-3.0');
    expect(container.textContent).toContain('Not affiliated with Alesis');
  });
});

describe('the 3630 editor', () => {
  it('has a control for each parameter that reaches the machine, and the lamps', () => {
    const { container, getByText, getByRole } = render(<Slot />);
    fireEvent.click(getByText('Show Knobs'));
    expect(container.querySelector('canvas[aria-label$="front panel"]')).toBeNull();
    for (const p of KNOBS) {
      fireEvent.doubleClick(getByRole('slider', { name: p.label }));
      reached(p.key, p.def);
    }
    for (const p of SWITCHES) {
      fireEvent.click(container.querySelector(`[aria-label="${p.label}"]`)!);
      reached(p.key, 1 - p.def);
    }
    report({ 1: 1 });
    expect(container.querySelector('[data-lamp="Gain Reduction -2 dB"]')!.getAttribute('data-level')).toBe('1');
  });
});

describe('the side chain of the 3630', () => {
  it('is wired by the app like that of the other keyed effects', () => {
    const node = rig.effect() as unknown as { getSidechainInput(): { gain: unknown }; setSelfSidechain(on: boolean): void };
    expect(node.getSidechainInput().gain).toBeDefined();
    expect(() => { node.setSelfSidechain(false); node.setSelfSidechain(true); }).not.toThrow();
  });
});

describe('3630 by MIDI', () => {
  it.each(A3630_PARAMS.map((p) => [p.key, p.max] as const))('a3630.%s sets the effect of the instrument', (key, max) => rig.routes(key, max));
});
