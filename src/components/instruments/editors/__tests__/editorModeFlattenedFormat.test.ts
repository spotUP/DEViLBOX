import { describe, expect, it } from 'vitest';
import { getEditorMode } from '../UnifiedInstrumentEditor';
import type { InstrumentConfig } from '@typedefs/instrument';

type ModeInput = Parameters<typeof getEditorMode>[0];

describe('getEditorMode with a flattened playback synthType', () => {
  it('opens the format editor when a Sampler carries a parsed format config', () => {
    const cases: Array<[Partial<InstrumentConfig>, string]> = [
      [{ ronKlaren: {} as InstrumentConfig['ronKlaren'] }, 'ronklaren'],
      [{ synTracker: {} as InstrumentConfig['synTracker'] }, 'syntracker'],
      [{ aProSys: {} as InstrumentConfig['aProSys'] }, 'aprosys'],
      [{ jamCracker: {} as InstrumentConfig['jamCracker'] }, 'jamcracker'],
      [{ fred: {} as InstrumentConfig['fred'] }, 'fred'],
      [{ deltaMusic2: {} as InstrumentConfig['deltaMusic2'] }, 'deltamusic2'],
    ];
    for (const [config, mode] of cases) {
      expect(getEditorMode({ synthType: 'Sampler', ...config } as ModeInput)).toBe(mode);
      expect(getEditorMode({ synthType: 'UADEEditableSynth', ...config } as ModeInput)).toBe(mode);
    }
  });

  it('keeps the sample editor for a plain Sampler', () => {
    expect(getEditorMode({ synthType: 'Sampler' } as ModeInput)).toBe('sample');
  });
});
