// Regression: PT-EXPANDED-SAMPLE-EDITOR. Expanding the tracker synth panel on a MOD sample showed the generic
// Sampler layout (DOMSynthPanel) instead of the ProTracker 2 sampler screen the instrument editor shows.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import { useUIStore } from '@stores/useUIStore';
import { SynthControlsRouter } from '@components/tracker/SynthControlsRouter';
import type { InstrumentConfig } from '@/types';

vi.mock('@components/instruments/hardware/PT2Hardware', () => ({
  PT2Hardware: () => <div data-testid="pt2-sampler" />,
}));
// the standard sample editor the instrument editor's sample mode renders (SynthTypeDispatcher, editorMode 'sample')
vi.mock('@components/instruments/controls/SampleControls', () => ({
  SampleControls: () => <div data-testid="sample-editor" />,
}));

afterEach(() => { cleanup(); useUIStore.getState().setModSampleSimpleUI(false); });

const sampler = (metadata: InstrumentConfig['metadata']) =>
  ({ id: 1, name: 'bass', type: 'sample', synthType: 'Sampler', effects: [], volume: 0, pan: 0, metadata }) as unknown as InstrumentConfig;

describe('MOD sample in the tracker synth panel', () => {
  it('renders the ProTracker 2 sampler screen for a period-playback sample', async () => {
    render(<SynthControlsRouter instrument={sampler({ modPlayback: { usePeriodPlayback: true } } as InstrumentConfig['metadata'])} onUpdate={vi.fn()} />);
    expect(await screen.findByTestId('pt2-sampler')).toBeTruthy();
  });

  it('keeps the generic Sampler panel for a non-MOD sample', async () => {
    render(<SynthControlsRouter instrument={sampler(undefined)} onUpdate={vi.fn()} />);
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByTestId('pt2-sampler')).toBeNull();
  });

  it('switches to the normal sample editor and back, and keeps the choice in the UI store', async () => {
    const mod = sampler({ modPlayback: { usePeriodPlayback: true } } as InstrumentConfig['metadata']);
    render(<SynthControlsRouter instrument={mod} onUpdate={vi.fn()} />);
    expect(await screen.findByTestId('pt2-sampler')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Hardware UI/ }));
    expect(useUIStore.getState().modSampleSimpleUI).toBe(true);
    expect(await screen.findByTestId('sample-editor')).toBeTruthy();
    expect(screen.queryByTestId('pt2-sampler')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Hardware UI/ }));
    expect(await screen.findByTestId('pt2-sampler')).toBeTruthy();
  });
});
