// Regression OPENFW-TRACKER-VIEW: the tracker's expanded synth panel showed an open-firmware synth's knob panel with no
// View select, so Full / Rack / Display could not be chosen there. SynthControlsRouter wraps those synths in OpenFirmwareView.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, act } from '@testing-library/react';
import { SynthControlsRouter } from '@components/tracker/SynthControlsRouter';
import { setVibeView } from '@components/instruments/hardware/vibeView';
import type { InstrumentConfig } from '@/types';

vi.mock('@components/instruments/controls/Fm1DubControls', () => ({
  Fm1DubControls: () => <div>DUB-1 knob panel</div>,
}));
vi.mock('@components/instruments/hardware/HardwareUIWrapper', () => ({
  HardwareUIWrapper: ({ synthType }: { synthType: string }) => <div>hardware panel {synthType}</div>,
}));

afterEach(() => { act(() => setVibeView('editor')); cleanup(); });

describe('open-firmware synth in the tracker synth panel', () => {
  it('shows the View select and switches between the knob panel and the hardware panel', async () => {
    const instrument = { id: 7, name: 'Dub', synthType: 'Fm1Dub' } as unknown as InstrumentConfig;
    act(() => setVibeView('editor')); // the default is Full since 2026-12-17
    render(<SynthControlsRouter instrument={instrument} onUpdate={vi.fn()} fallback={<div>generic fallback</div>} />);
    expect(await screen.findByText('DUB-1 knob panel')).toBeTruthy();
    expect(screen.getByText(/^View/)).toBeTruthy();
    act(() => setVibeView('rack'));
    expect(screen.getByText('hardware panel Fm1Dub')).toBeTruthy();
    expect(screen.queryByText('DUB-1 knob panel')).toBeNull();
    expect(screen.getByText(/^View/)).toBeTruthy();
  });
});
