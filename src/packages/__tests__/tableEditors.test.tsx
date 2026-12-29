/**
 * The packages without a drawn panel (TinySynth, the Faust Flute): each says why, no view offers one, and the editor made
 * from the table has a control for every row that writes its own row and no other.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { FunctionComponent } from 'react';
import type { PackageConfig, PackageControlsProps } from '@engine/registry/SynthDescriptor';

const knobs = new Map<string, { value: number; onChange: (v: number) => void }>();
vi.mock('@components/controls/Knob', () => ({
  Knob: (p: { paramKey: string; value: number; onChange: (v: number) => void }) => { knobs.set(p.paramKey, p); return null; },
}));

import { SYNTH_PACKAGES } from '..';
import { hasVibeView, MODULE_VIEW_SYNTHS } from '@components/instruments/hardware/vibeView';
import { DEDICATED_UI_MAP } from '@components/instruments/hardware/HardwareUIWrapper';

afterEach(() => { cleanup(); knobs.clear(); });

it('every package has a drawn panel or a written reason why not', () => {
  for (const { id, loadPanel, noPanelReason } of SYNTH_PACKAGES) expect(Boolean(loadPanel) !== Boolean(noPanelReason), id).toBe(true);
});

describe.each(SYNTH_PACKAGES.filter((p) => !p.loadPanel).map((p) => [p.id, p] as const))('%s', (id, { params, configKey, loadControls, factoryPresets = [] }) => {
  it('is not offered a faceplate', () => {
    expect([hasVibeView(id), MODULE_VIEW_SYNTHS.has(id), id in DEDICATED_UI_MAP]).toEqual([false, false, false]);
  });

  it('has a control for every row, and each writes its own', async () => {
    const Controls = (await loadControls()).default as FunctionComponent<PackageControlsProps>;
    const writes: PackageConfig[] = [];
    render(<Controls config={{}} onChange={(c) => writes.push(c)} instrumentId={1} />);
    const values = params.map((p) => p.def);
    const last = () => writes[writes.length - 1]?.params;
    for (const [row, p] of params.entries()) {
      const value = p.def === p.max ? p.min : p.max;
      if (!p.choices) {
        const knob = knobs.get(`${configKey}.${p.key}`);
        expect(knob?.value, p.key).toBe(p.def);
        knob!.onChange(value);
      } else {
        // A Toggle is a button with its label; a CustomSelect opens its list
        const label = screen.getByText(p.name);
        const button = label.closest('button') ?? label.parentElement!.querySelector('button')!;
        fireEvent.click(button);
        if (p.choices[0] !== 'Off') fireEvent.click(await screen.findByText(p.choices[value]));
      }
      values[row] = value;
      expect(last(), p.key).toEqual(values);
    }
  });

  it('has presets with a value for every row, inside its range', () => {
    expect(factoryPresets.length).toBeGreaterThan(5);
    for (const { name, config } of factoryPresets) {
      const stored = (config as PackageConfig).params;
      expect(stored, name).toHaveLength(params.length);
      stored.forEach((v, i) => { expect(v >= params[i].min && v <= params[i].max, `${name}: ${params[i].key}`).toBe(true); });
    }
    expect(new Set(factoryPresets.map((p) => p.name)).size).toBe(factoryPresets.length);
  });
});
