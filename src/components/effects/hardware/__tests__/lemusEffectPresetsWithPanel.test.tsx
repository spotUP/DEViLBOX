/** The presets of the lemus effects are in the header of the effect, over their own panel as over the knobs: one list, and a choice is stored. */
import React, { useState } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@engine/registry/effects';
import { EffectRegistry } from '@engine/registry/EffectRegistry';
import { VisualEffectEditorWrapper } from '../../VisualEffectEditors';
import type { EffectConfig } from '@typedefs/instrument';

vi.mock('@engine/ToneEngine', () => ({ getToneEngine: () => ({ getEffectNodes: () => [] }) }));

let stored: EffectConfig['parameters'] = {};
const Slot: React.FC<{ type: string }> = ({ type }) => {
  const [parameters, setParameters] = useState<EffectConfig['parameters']>({});
  stored = parameters;
  return (
    <VisualEffectEditorWrapper
      effect={{ id: 'fx', category: 'wasm', type, enabled: true, wet: 100, parameters } as EffectConfig}
      onUpdateParameter={(key, value) => setParameters((p) => ({ ...p, [key]: value }))}
      onUpdateParameters={(next) => setParameters((p) => ({ ...p, ...next }))}
      onUpdateWet={() => {}}
    />
  );
};

beforeAll(() => { vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} }); });
afterEach(cleanup);

describe.each([['LemusBbe362', 4], ['LemusRat', 11], ['LemusA3630', 12]])('%s', (type) => {
  it.each(['panel', 'knobs'])('with the %s shown', async (view) => {
    const { container } = render(<Slot type={type} />);
    await waitFor(() => expect(container.querySelector('canvas[aria-label$="front panel"]')).toBeTruthy(), { timeout: 30_000 });
    if (view === 'knobs') {
      fireEvent.click(screen.getByText('Show Knobs'));
      expect(container.querySelector('canvas[aria-label$="front panel"]')).toBeNull();
    }
    const presets = EffectRegistry.getPresets(type);
    expect(presets.length).toBeGreaterThan(1);
    const wanted = presets.at(-1)!;
    fireEvent.click(screen.getByText(/^Presets/));
    for (const p of presets) expect(screen.getAllByText(p.name), p.name).toHaveLength(1);
    await act(async () => { fireEvent.click(screen.getByText(wanted.name)); });
    expect(stored).toMatchObject(wanted.params);
  }, 60_000);
});
