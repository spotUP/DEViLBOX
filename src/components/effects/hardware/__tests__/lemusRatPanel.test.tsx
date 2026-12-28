/**
 * ProCo RAT: every control of the drawn pedal and of the editor reaches the stored parameters and from there the machine's
 * worklet, and each parameter has a MIDI route. Inventory: thoughts/shared/research/lemus-rat-parameter-audit-2026-12-28.md
 */
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render } from '@testing-library/react';
import { RAT_PARAMS } from '@engine/lemus/lemusEffects';
import { control, lemusPanelRig } from './lemusPanelRig';

const live = vi.hoisted(() => ({ nodes: [] as unknown[] }));
vi.mock('@engine/ToneEngine', () => ({ getToneEngine: () => ({ getEffectNodes: () => live.nodes }) }));

const rig = lemusPanelRig('LemusRat', 'lemusRat', live, async () => (await import('../../editors/LemusRatEditor')).LemusRatEditor);
const { Slot, reached } = rig;
const KNOBS = ['distortion', 'filter', 'volume', 'input'] as const;

describe('the drawn RAT', () => {
  it('has exactly one control for each parameter', () => {
    const { container } = render(<Slot />);
    for (const p of RAT_PARAMS) expect(container.querySelectorAll(`svg [data-param="${p.key}"]`).length, p.key).toBe(1);
  });

  it.each(KNOBS)('the %s knob reaches the machine at both ends, and a double click returns it', (key) => {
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

  it('the footswitch bypasses and engages, by click and by key, and the panel says which', () => {
    const { container } = render(<Slot />);
    expect(control(container, 'on').getAttribute('aria-checked')).toBe('true');
    fireEvent.click(control(container, 'on'));
    reached('on', 0);
    expect(container.querySelector('svg[aria-label$="front panel"]')!.textContent).toContain('Bypassed');
    fireEvent.keyDown(control(container, 'on'), { key: 'Enter' });
    reached('on', 1);
    expect(container.querySelector('svg[aria-label$="front panel"]')!.textContent).not.toContain('BypassedInput');
  });

  it('two controls moved in turn keep each other', () => {
    const { container } = render(<Slot />);
    fireEvent.keyDown(control(container, 'distortion').querySelector('[role="slider"]')!, { key: 'End' });
    fireEvent.keyDown(control(container, 'filter').querySelector('[role="slider"]')!, { key: 'Home' });
    expect(rig.stored()).toEqual({ distortion: 10, filter: 0 });
  });

  it('names its origin and carries no maker claim', () => {
    const { container } = render(<Slot />);
    expect(container.textContent).toContain('AGPL-3.0');
    expect(container.textContent).toContain('Not affiliated with Pro Co Sound');
  });
});

describe('the RAT editor', () => {
  it('has a control for each parameter that reaches the machine', () => {
    const { container, getByText, getByRole } = render(<Slot />);
    fireEvent.click(getByText('Show Knobs'));
    expect(container.querySelector('svg[aria-label$="front panel"]')).toBeNull();
    for (const key of KNOBS) {
      fireEvent.doubleClick(getByRole('slider', { name: rig.find(key).label }));
      reached(key, rig.find(key).def);
    }
    fireEvent.click(container.querySelector('[aria-label="On"]')!);
    reached('on', 0);
  });
});

describe('RAT by MIDI', () => {
  it.each(RAT_PARAMS.map((p) => [p.key, p.max] as const))('lemusRat.%s sets the effect of the instrument', (key, max) => rig.routes(key, max));
});
