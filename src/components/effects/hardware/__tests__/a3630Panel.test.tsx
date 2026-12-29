/**
 * Alesis 3630: every control of the drawn front and of the editor reaches the stored parameters and from there the machine's
 * worklet, the lamps show what the machine reports, the side chain can be keyed, and each parameter has a MIDI route.
 * Inventory: thoughts/shared/research/lemus-a3630-parameter-audit-2026-12-28.md
 */
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render } from '@testing-library/react';
import { A3630_PARAMS } from '@engine/lemus/a3630';
import { control, lemusPanelRig } from './lemusPanelRig';

const live = vi.hoisted(() => ({ nodes: [] as unknown[] }));
vi.mock('@engine/ToneEngine', () => ({ getToneEngine: () => ({ getEffectNodes: () => live.nodes }) }));

const rig = lemusPanelRig('LemusA3630', 'a3630', live, async () => (await import('../../editors/A3630Editor')).A3630Editor);
const { Slot, reached } = rig;
const KNOBS = A3630_PARAMS.filter((p) => !p.step), SWITCHES = A3630_PARAMS.filter((p) => p.step);
/** 26 lamps a channel: Gain Reduction from -1 dB, Input/Output from -30 dB, Open, Close */
const report = (lit: Record<number, number>) => rig.report({ type: 'levels', levels: Array.from({ length: 52 }, (_, i) => lit[i] ?? 0) });

describe('the drawn 3630', () => {
  it('has exactly one control for each parameter, and 52 lamps', () => {
    const { container } = render(<Slot />);
    for (const p of A3630_PARAMS) expect(container.querySelectorAll(`svg [data-param="${p.key}"]`).length, p.key).toBe(1);
    expect(container.querySelectorAll('svg [data-level]').length).toBe(52);
  });

  it('has no power switch of its own: stored off, the machine still runs', () => rig.heldOn('power'), 60000);

  it.each(KNOBS.map((p) => p.key))('the %s knob reaches the machine at both ends, and a double click returns it', (key) => {
    const { container } = render(<Slot />);
    const p = rig.find(key);
    const knob = control(container, key).querySelector('[role="slider"]')!;
    fireEvent.keyDown(knob, { key: 'Home' });
    reached(key, p.min);
    fireEvent.keyDown(knob, { key: 'End' });
    reached(key, p.max);
    fireEvent.doubleClick(knob);
    reached(key, p.def);
  });

  it.each(SWITCHES.map((p) => p.key))('the %s switch reaches the machine, by click and by key', (key) => {
    const { container } = render(<Slot />);
    const press = () => { const g = control(container, key); return g.hasAttribute('role') ? g : g.querySelector('[role="button"]')!; };
    const { def } = rig.find(key);
    fireEvent.click(press());
    reached(key, 1 - def);
    fireEvent.keyDown(press(), { key: 'Enter' });
    reached(key, def);
  });

  it('shows each lamp the machine lights, in its place', () => {
    const { container } = render(<Slot />);
    const level = (id: string) => Number(control(container, id).getAttribute('data-level'));
    const place = (id: string) => container.querySelector(`[data-param="${id}"] g[transform]`)!.getAttribute('transform')!.match(/[\d.]+/)!;
    report({ 0: 1, 12: 0.5, 24: 1, 51: 1 });
    expect([level('a_reduction-1'), level('a_reduction-2'), level('a_level-30'), level('a_open'), level('a_close'), level('b_close')]).toEqual([1, 0, 0.5, 1, 0, 1]);
    // Gain Reduction grows from right to left, Input or Output from left to right
    expect(Number(place('a_reduction-1')[0])).toBeGreaterThan(Number(place('a_reduction-30')[0]));
    expect(Number(place('a_level6')[0])).toBeGreaterThan(Number(place('a_level-30')[0]));
    report({});
    expect(level('a_reduction-1')).toBe(0);
  });

  it('shows the lamps as they stand when it opens later', () => {
    report({ 0: 1 });
    const { container } = render(<Slot />);
    expect(control(container, 'a_reduction-1').getAttribute('data-level')).toBe('1');
  });

  it('dims the front of channel B while Stereo Link is in', () => {
    const { container } = render(<Slot />);
    const b = () => container.querySelector('[data-channel="b"]')!.getAttribute('opacity');
    expect(b()).toBe('1');
    fireEvent.click(control(container, 'link'));
    expect(b()).toBe('0.5');
  });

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
    expect(container.querySelector('svg[aria-label$="front panel"]')).toBeNull();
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
