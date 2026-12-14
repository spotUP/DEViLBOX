// Regression: PROTREKKR-EDITOR-UNKNOWN. A ProTrekkr instrument (synthType ProTrekkrSynth) opened in the tracker knob panel
// showed "No editable parameters for Unknown": SynthControlsRouter had no route to the WASM_FORMAT_DESCRIPTORS editor.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import { SynthControlsRouter } from '@components/tracker/SynthControlsRouter';
import { getSynthInfo } from '@constants/synthCategories';
import { SynthTypeDispatcher } from '@components/instruments/editors/SynthTypeDispatcher';
import { getEditorMode } from '@components/instruments/editors/UnifiedInstrumentEditor';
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

  // Regression PTK-303-NOT-VISIBLE: the instrument editor modal clipped the editor (container overflow hidden, no
  // scroll body), so the 303 button sat out of reach. The body must be the scrolling synth-editor-content.
  it('shows the ProTrekkr editor in the instrument editor inside a scrolling body', async () => {
    const instrument = { id: 3, name: 'Bass', synthType: 'ProTrekkrSynth' } as unknown as InstrumentConfig;
    expect(getEditorMode(instrument)).toBe('wasm-param');
    const noop = vi.fn();
    render(<SynthTypeDispatcher editorMode="wasm-param" instrument={instrument} handleChange={noop} onChange={noop}
      vizMode={'oscilloscope' as never} setVizMode={noop} uiMode="simple" setUIMode={noop} vstUiMode="custom"
      setVstUiMode={noop} isBaked={false} isBaking={false} handleBake={async () => {}} handleBakePro={async () => {}}
      handleUnbake={noop} />);
    const editor = await screen.findByText('ProTrekkr editor ProTrekkrSynth');
    const body = editor.closest('.synth-editor-content');
    expect(body?.className).toContain('overflow-y-auto');
    expect(body?.className).toContain('synth-editor-content--no-columns');
  });
});
