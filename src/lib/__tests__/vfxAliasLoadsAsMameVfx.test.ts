import { describe, expect, it } from 'vitest';
import { ensureCompleteInstrumentConfig } from '@/lib/migration';
import type { InstrumentConfig } from '@/types/instrument';

describe('saved VFX instruments', () => {
  it("load as MAMEVFX so the VFX editor, faceplate and MIDI routes apply", () => {
    const old = { id: 1, name: 'Ensoniq VFX (alias)', type: 'synth', synthType: 'VFX', volume: -8, pan: 0, effects: [] } as unknown as InstrumentConfig;
    expect(ensureCompleteInstrumentConfig(old).synthType).toBe('MAMEVFX');
  });
});
