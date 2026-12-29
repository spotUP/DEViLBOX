// The tracker's instrument strip drew general oscillator, envelope and filter knobs, which change nothing, for three
// synths that have controls of their own; the OctaMED tables named their commands wrongly.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { SynthControlsRouter } from '@components/tracker/SynthControlsRouter';
import * as octamed from '@components/instruments/controls/OctaMEDControls';
import type { InstrumentConfig } from '@/types';

vi.mock('@components/instruments/controls/NarratorControls', () => ({ NarratorControls: () => <div data-testid="own" /> }));
vi.mock('@components/instruments/controls/MusicLineControls', () => ({ MusicLineControls: () => <div data-testid="own" /> }));
vi.mock('@components/instruments/controls/DavidWhittakerControls', () => ({ DavidWhittakerControls: () => <div data-testid="own" /> }));
afterEach(cleanup);

describe('the instrument strip shows the synth\'s own controls', () => {
  it.each(['Narrator', 'MusicLineSynth', 'DavidWhittakerWasmSynth'])('%s', async (synthType) => {
    const instrument = { id: 1, name: 'x', type: 'synth', synthType, effects: [], volume: 0, pan: 0 } as unknown as InstrumentConfig;
    render(<SynthControlsRouter instrument={instrument} onUpdate={vi.fn()} fallback={<div data-testid="general" />} />);
    expect(await screen.findByTestId('own')).toBeTruthy();
    expect(screen.queryByTestId('general')).toBeNull();
  });
});

describe('OctaMED command tables', () => {
  it('names a volume table\'s bytes as the player reads them', () => {
    // Volume 64, wait 3 steps, volume 32, jump to step 0; 0x85 is no command.
    expect(octamed.tableCellClasses([0x40, 0xf1, 3, 0x20, 0x85, 0xfe, 0, 0xff], 'vol'))
      .toEqual(['value', 'command', 'command', 'value', 'other', 'jump', 'command', 'hold']);
  });
  it('names a waveform table\'s bytes, the arpeggio notes included', () => {
    expect(octamed.tableCellClasses([0x0a, 0xf4, 32, 0xfc, 0, 4, 0xfd, 1, 0xfb], 'wave'))
      .toEqual(['value', 'command', 'command', 'command', 'command', 'command', 'command', 'value', 'hold']);
  });
  // The player of a synth never reads the record's loop, so its two fields did nothing.
  it('shows the loop fields only for a hybrid instrument', async () => {
    const { DEFAULT_OCTAMED } = await import('@/types/instrument/defaults');
    const chipRam = (sections: Record<string, number>) => ({ moduleBase: 0, moduleSize: 0, instrBase: 0, instrSize: 0, sections });
    const { rerender } = render(<octamed.OctaMEDControls config={DEFAULT_OCTAMED} onChange={vi.fn()} uadeChipRam={chipRam({})} />);
    expect(screen.queryByText(/Loop Start/)).toBeNull();
    rerender(<octamed.OctaMEDControls config={DEFAULT_OCTAMED} onChange={vi.fn()} uadeChipRam={chipRam({ hybridLoop: 10 })} />);
    expect(screen.getByText(/Loop Start/)).toBeTruthy();
  });
});
