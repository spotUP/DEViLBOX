import { describe, it, expect, vi } from 'vitest';
import { render } from '@testing-library/react';

vi.mock('@components/controls/Knob', () => ({
  Knob: ({ onChange, value, max }: { onChange: (v: number) => void; value: number; max: number }) => (
    <button data-testid="knob" data-max={max} data-value={value} onClick={() => onChange(0.6)} />
  ),
}));

// The pad audio engine needs a browser audio context.
vi.mock('@/hooks/drumpad/useMIDIPadRouting', () => ({
  useMIDIPadRouting: () => ({ triggerPad: () => {}, releasePad: () => {} }),
  getDrumPadEngine: () => null,
}));

import { PadEditor } from '../PadEditor';
import { useDrumPadStore } from '@/stores/useDrumPadStore';

const send = () => {
  const s = useDrumPadStore.getState();
  return s.programs.get(s.currentProgramId)!.pads.find((p) => p.id === 1)!.dubSend;
};

// DEADCTL-UNSETTABLE-STATE: setPadDubSend had no caller.
describe('pad editor', () => {
  it('the Dub send knob sets the send of that pad', () => {
    const { getByText } = render(<PadEditor padId={1} onClose={() => {}} />);
    const knob = getByText('Dub send').parentElement!.querySelector('[data-testid="knob"]') as HTMLElement;
    knob.click();
    expect(send()).toBeCloseTo(0.6);
  });
});
