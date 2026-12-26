import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';

const decoded = { tag: 'decoded' };
vi.mock('../hardware/decodeSampleAtOwnRate', () => ({ decodeSampleAtOwnRate: vi.fn(async () => decoded) }));

import type { InstrumentConfig } from '@typedefs/instrument';
import { SampleEffectDialog } from '../SampleEffectDialog';
import { SampleConvolutionDialog } from '../SampleConvolutionDialog';
import { DELAY_KNOBS } from '../sampleEffectKnobs';

afterEach(cleanup);

describe('sample effect dialogs', () => {
  it('Delay shows every knob and applies their values', () => {
    const onApply = vi.fn();
    render(<SampleEffectDialog isOpen title="Delay" knobs={DELAY_KNOBS} onClose={() => {}} onApply={onApply} />);
    expect(screen.getAllByRole('slider')).toHaveLength(Object.keys(DELAY_KNOBS).length);
    fireEvent.click(screen.getByText('Apply Delay'));
    expect(onApply).toHaveBeenCalledWith({ mix: 35, delayMs: 180, echoes: 5, feedback: 60, detune: 0, bandPassHz: 20, saturation: 0 });
  });

  it('Convolution needs an impulse, takes the clipboard by default and another sample when chosen', async () => {
    const onApply = vi.fn();
    const instruments = [{ id: 3, name: 'Hall', sample: { url: 'hall.wav' } }, { id: 4, name: 'Synth' }] as unknown as InstrumentConfig[];
    const clipboard = { tag: 'clipboard' } as unknown as AudioBuffer;
    const dialog = (clip: AudioBuffer | null) => <SampleConvolutionDialog isOpen clipboard={clip} instruments={instruments} onClose={() => {}} onApply={onApply} />;
    const { rerender } = render(dialog(null));
    fireEvent.click(screen.getByText('Apply Convolution'));
    expect(onApply).not.toHaveBeenCalled();

    rerender(dialog(clipboard));
    fireEvent.click(screen.getByText('Apply Convolution'));
    await waitFor(() => expect(onApply).toHaveBeenLastCalledWith(clipboard, { mix: 50, length: 100 }));

    fireEvent.click(screen.getByText('Clipboard'));
    fireEvent.click(await screen.findByText('3: Hall'));
    expect(screen.queryByText('4: Synth')).toBeNull();
    fireEvent.click(screen.getByText('Apply Convolution'));
    await waitFor(() => expect(onApply).toHaveBeenLastCalledWith(decoded, { mix: 50, length: 100 }));
  });
});
