// Regression: PROTREKKR-EDITOR-UNKNOWN. A ProTrekkr instrument (synthType ProTrekkrSynth) opened in the tracker knob panel
// showed "No editable parameters for Unknown": SynthControlsRouter had no route to the WASM_FORMAT_DESCRIPTORS editor.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { SynthControlsRouter } from '@components/tracker/SynthControlsRouter';
import { getSynthInfo } from '@constants/synthCategories';
import type { InstrumentConfig } from '@/types';

vi.mock('@components/instruments/controls/ProTrekkrControls', () => ({
  ProTrekkrControls: ({ instrument }: { instrument: InstrumentConfig }) => <div>ProTrekkr editor {instrument.synthType}</div>,
}));

afterEach(cleanup);

describe('ProTrekkr instrument editor in the tracker knob panel', () => {
  it('routes a ProTrekkrSynth instrument to the ProTrekkr editor, not the generic fallback', async () => {
    const instrument = { id: 12, name: 'SinePad', synthType: 'ProTrekkrSynth' } as unknown as InstrumentConfig;
    render(<SynthControlsRouter instrument={instrument} onUpdate={vi.fn()} fallback={<div>generic fallback</div>} />);
    expect(await screen.findByText('ProTrekkr editor ProTrekkrSynth')).toBeTruthy();
    expect(screen.queryByText('generic fallback')).toBeNull();
  });

  it('names ProTrekkrSynth instead of Unknown', () => {
    expect(getSynthInfo('ProTrekkrSynth').name).toBe('ProTrekkr Synth');
  });
});
