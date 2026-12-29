/**
 * ProCo RAT: every control of the pedal's own panel and of the editor reaches the stored parameters and from there the
 * machine's worklet, and each parameter has a MIDI route. Inventory: thoughts/shared/research/lemus-rat-parameter-audit-2026-12-28.md
 */
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render } from '@testing-library/react';
import { RAT_PARAMS } from '@engine/lemus/lemusEffects';
import { lemusPanelRig, panelTests } from './lemusPanelRig';

const live = vi.hoisted(() => ({ nodes: [] as unknown[] }));
vi.mock('@engine/ToneEngine', () => ({ getToneEngine: () => ({ getEffectNodes: () => live.nodes }) }));

const rig = lemusPanelRig('LemusRat', 'lemusRat', live, async () => (await import('../../editors/LemusRatEditor')).LemusRatEditor);
const { Slot, reached } = rig;
const KNOBS = ['distortion', 'filter', 'volume', 'input'] as const;

// As tall as wide and a half: never wider than 420 pixels
panelTests(rig, 'LemusRat', 'RAT', KNOBS, 420);

describe('the RAT panel in the editor', () => {
  it('has no footswitch of its own: stored bypassed, the machine still runs', () => rig.heldOn('on'), 60000);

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
    expect(container.querySelector('canvas[aria-label$="front panel"]')).toBeNull();
    for (const key of KNOBS) {
      fireEvent.doubleClick(getByRole('slider', { name: rig.find(key).label }));
      reached(key, rig.find(key).def);
    }
  });
});

describe('RAT by MIDI', () => {
  it.each(RAT_PARAMS.map((p) => [p.key, p.max] as const))('lemusRat.%s sets the effect of the instrument', (key, max) => rig.routes(key, max));
});
