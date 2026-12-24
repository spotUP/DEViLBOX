import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { HeadphoneSetupDialog } from '../HeadphoneSetupDialog';
import { useDJStore } from '@/stores/useDJStore';

// DEADCTL-UNSETTABLE-STATE: cueMode had a setter that no control called.
describe('Headphone Setup', () => {
  it('has a Split output switch that sets the cue mode', () => {
    vi.stubGlobal('navigator', { ...navigator, mediaDevices: { enumerateDevices: async () => [] } });
    render(<HeadphoneSetupDialog isOpen onClose={() => {}} />);
    const toggle = () => screen.getByLabelText(/Split output/);
    fireEvent.click(toggle());
    expect(useDJStore.getState().cueMode).toBe('split-stereo');
    fireEvent.click(toggle());
    expect(useDJStore.getState().cueMode).toBe('none');
  });
});
