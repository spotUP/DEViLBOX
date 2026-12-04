import { describe, it, expect } from 'vitest';
import type { InstrumentConfig } from '@/types/instrument';
import { instrumentsLeftOutOfModule, leftOutInstrumentsWarning } from '../moduleSampleInstruments';

type Inst = Pick<InstrumentConfig, 'id' | 'name' | 'synthType'>;

describe('instrumentsLeftOutOfModule', () => {
  it('names the synth and the drum kit a MOD file leaves out', () => {
    const song: Inst[] = [
      { id: 1, name: 'Bass', synthType: 'Sampler' },
      { id: 2, name: 'Lead', synthType: 'TB303' },
      { id: 3, name: 'Breaks', synthType: 'DrumKit' },
    ];
    const leftOut = instrumentsLeftOutOfModule(song);
    expect(leftOut.map((i) => i.name)).toEqual(['Lead', 'Breaks']);
    const notice = leftOutInstrumentsWarning(leftOut, 'mod');
    expect(notice).toContain('2 "Lead" (synth)');
    expect(notice).toContain('3 "Breaks" (drum kit)');
    expect(notice).toContain('Bake');
    expect(notice).toContain('Create Sliced Instruments');
  });

  it('returns nothing for an all-sample song', () => {
    const song: Inst[] = [
      { id: 1, name: 'Bass', synthType: 'Sampler' },
      { id: 2, name: 'Snare', synthType: 'Player' },
    ];
    expect(instrumentsLeftOutOfModule(song)).toEqual([]);
    expect(leftOutInstrumentsWarning([], 'mod')).toBeNull();
  });
});
