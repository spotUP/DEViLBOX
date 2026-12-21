// Regression: two edits of a layout panel before a render were each merged into the config of the last render, so the
// second undid the first.
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { DOMSynthPanel } from '@components/instruments/controls/DOMSynthPanel';
import type { SynthPanelLayout } from '@/types/synthPanel';

vi.mock('@components/controls/Knob', async (original) => ({
  ...(await original<object>()),
  Knob: ({ label, onChange }: { label: string; onChange: (v: number) => void }) => <button onClick={() => onChange(9)}>turn {label}</button>,
}));

describe('DOMSynthPanel', () => {
  it('a layout panel keeps both of two edits made before a render', () => {
    let config: Record<string, unknown> = { probe: { a: 1, b: 1, kept: 1 } };
    const layout = { name: 'Probe', configKey: 'probe', sections: [{ label: 'One', controls: [
      { type: 'knob', key: 'a', label: 'Knob A', min: 0, max: 10 }, { type: 'knob', key: 'b', label: 'Knob B', min: 0, max: 10 },
    ] }] } as unknown as SynthPanelLayout;
    render(<DOMSynthPanel layout={layout} config={config} onChange={(u) => { config = { ...config, ...u }; }} />);
    act(() => { fireEvent.click(screen.getByText('turn Knob A')); fireEvent.click(screen.getByText('turn Knob B')); });
    expect(config.probe).toEqual({ a: 9, b: 9, kept: 1 });
  });
});
