/**
 * BBE 362: every control of the drawn front and of the editor reaches the stored parameters and from there the machine's
 * worklet, the lamps show what the machine reports, and each parameter has a MIDI route.
 * Inventory: thoughts/shared/research/lemus-bbe362-parameter-audit-2026-12-28.md
 */
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render } from '@testing-library/react';
import { BBE362_PARAMS } from '@engine/lemus/lemusEffects';
import { control, lemusPanelRig } from './lemusPanelRig';

const live = vi.hoisted(() => ({ nodes: [] as unknown[] }));
vi.mock('@engine/ToneEngine', () => ({ getToneEngine: () => ({ getEffectNodes: () => live.nodes }) }));

const rig = lemusPanelRig('LemusBbe362', 'bbe362', live, async () => (await import('../../editors/Bbe362Editor')).Bbe362Editor);
const { Slot, reached } = rig;
/** The machine reports its lamps, as the worklet posts them */
const lamps = (bits: number) => rig.report({ type: 'lamps', lamps: bits });

describe('the drawn BBE 362', () => {
  it('has exactly one control for each parameter and shows its three lamps', () => {
    const { container } = render(<Slot />);
    for (const p of BBE362_PARAMS) expect(container.querySelectorAll(`svg [data-param="${p.key}"]`).length, p.key).toBe(1);
    for (const lamp of ['clipA', 'clipB', 'functionLamp']) expect(control(container, lamp), lamp).not.toBeNull();
  });

  it.each(['lo', 'process', 'input'] as const)('the %s knob reaches the machine at both ends, and a double click returns it', (key) => {
    const { container } = render(<Slot />);
    const p = rig.find(key);
    const knob = control(container, key).querySelector('[role="slider"]')!;
    fireEvent.keyDown(knob, { key: 'End' });
    reached(key, p.max);
    fireEvent.keyDown(knob, { key: 'Home' });
    reached(key, p.min);
    fireEvent.doubleClick(knob);
    reached(key, p.def);
  });

  it.each(['function', 'power'] as const)('the %s switch reaches the machine, by click and by key', (key) => {
    const { container } = render(<Slot />);
    const knob = () => control(container, key);
    expect(knob().getAttribute('aria-checked')).toBe('true');
    fireEvent.click(knob());
    reached(key, 0);
    expect(knob().getAttribute('aria-checked')).toBe('false');
    fireEvent.keyDown(knob(), { key: 'Enter' });
    reached(key, 1);
  });

  it('says in plain type whether Power is On or Off, and lets the front shrink to the room', () => {
    const { container } = render(<Slot />);
    const state = () => container.querySelector('[data-plate-state="Power"]')!.textContent;
    expect(state()).toBe('Power: On');
    fireEvent.click(control(container, 'power'));
    expect(state()).toBe('Power: Off');
    expect(container.querySelector('svg')!.parentElement!.className).toContain('[&>svg]:!min-w-0');
  });

  it('two controls moved in turn keep each other', () => {
    const { container } = render(<Slot />);
    fireEvent.keyDown(control(container, 'lo').querySelector('[role="slider"]')!, { key: 'End' });
    fireEvent.keyDown(control(container, 'process').querySelector('[role="slider"]')!, { key: 'Home' });
    expect(rig.stored()).toEqual({ lo: 9, process: 1 });
  });

  it('points each knob at the first and the last printed dot at its ends', () => {
    const { container } = render(<Slot parameters={{ lo: 1, process: 9 }} />);
    const pointer = (key: string) => control(container, key).querySelector<SVGGElement>('g[style*="rotate"]')!.style.transform;
    expect(pointer('lo')).toBe('rotate(-120deg)');
    expect(pointer('process')).toBe('rotate(120deg)');
  });

  it('shows the lamps the machine reports, with the brightness of Clip', () => {
    const { container } = render(<Slot />);
    const level = (id: string) => Number(control(container, id).getAttribute('data-level'));
    lamps(0x100 | 15 | (3 << 4));
    expect([level('clipA'), level('clipB'), level('functionLamp')]).toEqual([1, 0.2, 1]);
    expect(control(container, 'functionLamp').getAttribute('aria-label')).toBe('Function Lamp: Green, In');
    lamps(0x200);
    expect([level('clipA'), level('clipB')]).toEqual([0, 0]);
    expect(control(container, 'functionLamp').getAttribute('aria-label')).toBe('Function Lamp: Red, Out');
    lamps(0);
    expect(level('functionLamp')).toBe(0);
  });

  // The worklet reports changes only: the lamp of a unit that was already on stayed dark in a panel opened later
  it('shows the lamps as they stand when it opens after the machine reported them', () => {
    lamps(0x100);
    const { container } = render(<Slot />);
    expect(control(container, 'functionLamp').getAttribute('data-level')).toBe('1');
  });

  it('is dark, and does not fail, while no copy runs', () => {
    live.nodes = [];
    const { container } = render(<Slot />);
    expect(control(container, 'functionLamp').getAttribute('data-level')).toBe('0');
  });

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
    expect(container.querySelector('svg[aria-label$="front panel"]')).toBeNull();
    for (const key of ['lo', 'process', 'input'] as const) {
      const p = rig.find(key);
      fireEvent.doubleClick(getByRole('slider', { name: p.label }));
      reached(key, p.def);
    }
    fireEvent.click(container.querySelector('[aria-label="Function"]')!);
    reached('function', 0);
    fireEvent.click(container.querySelector('[aria-label="Power"]')!);
    reached('power', 0);
    lamps(0x200 | 15);
    const level = (name: string) => container.querySelector(`[data-lamp="${name}"]`)!.getAttribute('data-level');
    expect([level('Clip A'), level('Clip B'), level('Function Lamp')]).toEqual(['1', '0', '1']);
  });
});

describe('BBE 362 by MIDI', () => {
  it.each(BBE362_PARAMS.map((p) => [p.key, p.max] as const))('bbe362.%s sets the effect of the instrument', (key, max) => rig.routes(key, max));
});
