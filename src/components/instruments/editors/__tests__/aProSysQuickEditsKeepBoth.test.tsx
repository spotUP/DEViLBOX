// Regression: two knob turns before a render (a speed, then an envelope level) sent the whole config of the last render
// twice, so the second undid the first and the exported song lacked it. The host may merge shallowly (the pad editor).
import { it, expect, vi } from 'vitest';
import { render, screen, fireEvent, act } from '@testing-library/react';
import { SynthTypeDispatcher } from '@components/instruments/editors/SynthTypeDispatcher';
import type { InstrumentConfig } from '@/types';

vi.mock('@components/instruments/controls/AProSysControls', () => ({
  AProSysControls: ({ onChange }: { onChange: (u: object) => void }) => (
    <button onClick={() => { onChange({ record: [9] }); onChange({ envelopes: [8] }); }}>turn both</button>
  ),
}));

it('keeps both of two AProSys edits made before a render', async () => {
  let instrument = { id: 4, name: 'four', synthType: 'UADEEditableSynth', aProSys: { record: [1], envelopes: [1], samples: [1], sampleWords: 1 } } as unknown as InstrumentConfig;
  const noop = vi.fn();
  render(<SynthTypeDispatcher editorMode="aprosys" instrument={instrument}
    handleChange={(u) => { instrument = { ...instrument, ...u }; }} onChange={noop}
    vizMode={'oscilloscope' as never} setVizMode={noop} uiMode="simple" setUIMode={noop} vstUiMode="custom"
    setVstUiMode={noop} isBaked={false} isBaking={false} handleBake={async () => {}} handleBakePro={async () => {}}
    handleUnbake={noop} />);
  const button = await screen.findByText('turn both');
  act(() => { fireEvent.click(button); });
  expect(instrument.aProSys).toEqual({ record: [9], envelopes: [8], samples: [1], sampleWords: 1 });
});
