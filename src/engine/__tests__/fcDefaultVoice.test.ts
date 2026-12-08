/**
 * FCSynth and FutureComposerWasmSynth play in an empty song (SILENT-VOICES-G5, 2026-12-08). The default FC voice's
 * frequency macro must start with E2 (set wave + start DMA): an E4-only macro never starts the channel, so the
 * replayer stays silent. FutureComposerWasmSynth has no replayer note routine and opens the FC editor on FCSynth.
 */
import { describe, it, expect } from 'vitest';
import { DEFAULT_FC } from '@/types/instrument/defaults';
import { encodeFCFreqMacro } from '@/engine/uade/chipRamEncoders';
import { getEditorMode } from '@/components/instruments/editors/UnifiedInstrumentEditor';

describe('default FC voice', () => {
  it('starts its frequency macro with E2 so the channel plays', () => {
    const macro = encodeFCFreqMacro(DEFAULT_FC.synthTable, DEFAULT_FC.arpTable);
    expect(macro[0]).toBe(0xE2);
  });

  it('FutureComposerWasmSynth opens the FC editor', () => {
    expect(getEditorMode({ synthType: 'FutureComposerWasmSynth' })).toBe('fc');
    expect(getEditorMode({ synthType: 'FCSynth' })).toBe('fc');
  });
});
