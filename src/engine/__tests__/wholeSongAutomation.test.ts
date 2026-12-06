import { describe, it, expect, vi, beforeEach } from 'vitest';

const setVolBytes = vi.fn();
vi.mock('@/engine/futurecomposer/FutureComposerEngine', () => ({
  FutureComposerEngine: { hasInstance: () => true, getInstance: () => ({ setVolBytes }) },
}));

const fcInstrument = {
  id: 3,
  fc: { synthSpeed: 1, vibSpeed: 0, vibDepth: 0, vibDelay: 0, atkLength: 4, atkVolume: 64, decLength: 8, decVolume: 32, sustVolume: 32, relLength: 8 },
  uadeChipRam: { instrBase: 0x1000 + 2 * 64, sections: { volMacros: 0x1000 } },
};
vi.mock('@stores/storeAccess', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@stores/storeAccess')>()),
  getInstrumentStoreRef: () => ({ getState: () => ({ getInstrument: (id: number) => (id === 3 ? fcInstrument : undefined) }) }),
}));

import { applyWholeSongAutomation } from '../wholeSongAutomation';

describe('whole-song replayer automation routing', () => {
  beforeEach(() => setVolBytes.mockClear());

  it('sends a declared FC header key to the replayer volume sequence of the cell instrument', () => {
    expect(applyWholeSongAutomation(3, 'fc.vibDepth', 1, 'FutureComposerWasmSynth')).toBe(true);
    // Sequence 2 (from chip RAM), header byte 3, value = 1.0 * 63.
    expect(setVolBytes).toHaveBeenCalledWith(2, 3, [63]);
  });

  it('re-encodes the envelope for an envelope key', () => {
    expect(applyWholeSongAutomation(3, 'fc.atkVolume', 0.5, 'FutureComposerWasmSynth')).toBe(true);
    const [seq, offset, bytes] = setVolBytes.mock.calls[0] as [number, number, number[]];
    expect([seq, offset]).toEqual([2, 5]);
    // Attack ramps up to 0.5 * 64 = 32; the opcode list ends with the E1 end marker.
    expect(bytes).toContain(32);
    expect(bytes[bytes.length - 1]).toBe(0xE1);
  });

  it('leaves keys alone when another engine plays the song or the key is undeclared', () => {
    expect(applyWholeSongAutomation(3, 'fc.vibDepth', 1, null)).toBe(false);
    expect(applyWholeSongAutomation(3, 'fc.vibDepth', 1, 'HivelySynth')).toBe(false);
    expect(applyWholeSongAutomation(3, 'tb303.cutoff', 1, 'FutureComposerWasmSynth')).toBe(false);
    expect(setVolBytes).not.toHaveBeenCalled();
  });
});
