import { describe, it, expect } from 'vitest';
import { resolveAutomationParams, resolveChannelInstrumentId } from '../useChannelAutomationParams';
import type { TrackerCell } from '@typedefs/tracker';

const cell = (instrument: number) => ({ instrument } as unknown as TrackerCell);

describe('automation parameter list (one shared resolver)', () => {
  it('never offers TB-303 parameters for a Future Composer song', () => {
    const keys = resolveAutomationParams({
      synthType: 'FCSynth', editorMode: 'classic', songEngineSynthType: 'FutureComposerWasmSynth',
    }).map((p) => p.key);
    expect(keys.some((k) => k.startsWith('tb303.'))).toBe(false);
    // The whole-song replayer owns the voices: no synth params, only bus-level ones.
    expect(keys.some((k) => k.startsWith('fc.'))).toBe(false);
    expect(keys.some((k) => k.startsWith('mixer.'))).toBe(true);
  });

  it('offers TB-303 parameters only for a real TB-303', () => {
    const keys = resolveAutomationParams({ synthType: 'TB303', editorMode: 'classic', songEngineSynthType: null }).map((p) => p.key);
    expect(keys).toContain('tb303.cutoff');
  });

  it('gives no synth parameters when the channel has no instrument', () => {
    const keys = resolveAutomationParams({ synthType: null, editorMode: 'classic', songEngineSynthType: null }).map((p) => p.key);
    expect(keys.some((k) => k.startsWith('tb303.') || k.startsWith('generic.'))).toBe(false);
  });

  it('finds the instrument a channel plays from its cells when the default is null', () => {
    expect(resolveChannelInstrumentId({ instrumentId: null, rows: [cell(0), cell(3), cell(5)] })).toBe(3);
    expect(resolveChannelInstrumentId({ instrumentId: 7, rows: [cell(3)] })).toBe(7);
    expect(resolveChannelInstrumentId({ instrumentId: null, rows: [cell(0)] })).toBeNull();
  });
});
