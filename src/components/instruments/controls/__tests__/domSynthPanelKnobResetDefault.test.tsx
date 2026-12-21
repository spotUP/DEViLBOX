/**
 * "the 909 knobs still dont work" / "channel 3 plays silent": DOMSynthPanel did not pass the layout default to Knob,
 * so a right-click or double-click reset put every TR909 level at the knob minimum, 0, which silences the drum.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, fireEvent } from '@testing-library/react';
import { DOMSynthPanel } from '../DOMSynthPanel';
import { TR909_LAYOUT } from '@/constants/synthLayouts/tr909';

class FakeResizeObserver { observe() {} unobserve() {} disconnect() {} }

const DRUMS = ['kick', 'snare', 'closedHat', 'openHat', 'clap', 'rimshot', 'tomLow', 'tomMid', 'tomHigh', 'crash', 'ride'];

describe('DOMSynthPanel knob reset', () => {
  it('a right-click reset on a TR909 level knob writes the layout default (100), never 0', () => {
    vi.stubGlobal('ResizeObserver', FakeResizeObserver);
    const tr909 = Object.fromEntries(DRUMS.map((d) => [d, { level: 50 }]));
    const writes: Array<Record<string, { level?: number }>> = [];
    const { getAllByRole, getByText } = render(
      <DOMSynthPanel layout={TR909_LAYOUT} config={{ id: 2, name: '909', synthType: 'TR909', tr909 } as Record<string, unknown>}
        onChange={(u) => writes.push((u as { tr909: Record<string, { level?: number }> }).tr909)} />,
    );
    for (const tab of ['KICK', 'SNARE']) {
      fireEvent.click(getByText(tab));
      for (const slider of getAllByRole('slider')) fireEvent.contextMenu(slider);
    }
    // Each write holds the earlier edits too, so count the drums, not the writes.
    const resets = writes.flatMap((w) => DRUMS.map((d) => [d, w[d]?.level] as const)).filter(([, v]) => v !== undefined && v !== 50);
    expect(new Set(resets.map(([d]) => d)), 'the kick and snare level knobs were reset').toEqual(new Set(['kick', 'snare']));
    expect(new Set(resets.map(([, v]) => v))).toEqual(new Set([100]));
    vi.unstubAllGlobals();
  });
});
