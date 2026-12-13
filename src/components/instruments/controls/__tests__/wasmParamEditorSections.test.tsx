/**
 * The generic WASM replayer editor lays its parameters out as one titled card per descriptor section
 * (owner 2026-12-13: the single column of knobs "looks very basic").
 */
import { describe, it, expect, vi } from 'vitest';
import { render } from '@testing-library/react';
import { WasmParamEditor, groupSections, type WasmFormatDescriptor } from '../WasmParamEditor';

const descriptor: WasmFormatDescriptor = {
  name: 'Test Format',
  brandColor: '#000000',
  params: [
    { key: 'volume', label: 'Volume', min: 0, max: 64 },
    { key: 'mode', label: 'Mode', min: 0, max: 1, type: 'select', section: 'Vibrato', options: [{ value: 0, label: 'Off' }, { value: 1, label: 'On' }] },
    { key: 'depth', label: 'Vibrato Depth', min: -128, max: 127, visibleWhen: (get) => get('mode') === 1 },
    { key: 'loop', label: 'Loop', min: 0, max: 1, type: 'checkbox', section: 'Sample' },
  ],
};

describe('WasmParamEditor', () => {
  it('groups params under their section, drops hidden params and empty sections', () => {
    const titles = (values: Record<string, number>) =>
      groupSections(descriptor.params, (k) => values[k]).map((s) => `${s.title}:${s.params.map((p) => p.key).join(',')}`);
    expect(titles({ mode: 1 })).toEqual(['General:volume', 'Vibrato:mode,depth', 'Sample:loop']);
    expect(titles({ mode: 0 })).toEqual(['General:volume', 'Vibrato:mode', 'Sample:loop']);
  });

  it('renders one titled card per section and requests the instrument params', () => {
    const requestAllParams = vi.fn();
    const { container } = render(
      <WasmParamEditor descriptor={descriptor} instrumentCount={2} getParam={(_i, k) => (k === 'mode' ? 1 : 3)}
        setParam={() => {}} requestAllParams={requestAllParams} />,
    );
    const text = container.textContent ?? '';
    for (const word of ['Test Format', 'General', 'Vibrato', 'Sample', 'Vibrato Depth', 'Loop', '1 of 2']) expect(text).toContain(word);
    expect(requestAllParams).toHaveBeenCalledWith(0);
  });
});
