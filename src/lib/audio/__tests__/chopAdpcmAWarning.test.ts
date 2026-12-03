/**
 * Generate on a Neo Geo ADPCM-A source warns once that the chip ignores pitch (the cells stay as
 * generated); any other source gets no such warning.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { useInstrumentStore } from '@/stores';
import { notify } from '@/stores/useNotificationStore';
import { warnIfPitchIgnored } from '../breakPatternToTracker';
import type { InstrumentConfig } from '@typedefs/instrument';

function voice(id: number, synthType: string, divInsType?: number): InstrumentConfig {
  return { id, name: `Voice ${id}`, type: 'synth', synthType, furnace: divInsType === undefined ? undefined : { chipType: 9, divInsType } } as unknown as InstrumentConfig;
}

describe('warnIfPitchIgnored', () => {
  afterEach(() => vi.restoreAllMocks());

  it('warns once for an ADPCM-A source, never for ADPCM-B, FM or a Sampler', () => {
    useInstrumentStore.setState({ instruments: [
      voice(1, 'FurnaceOPNB', 37), voice(2, 'FurnaceOPNB', 38), voice(3, 'FurnaceOPNB', 1), voice(4, 'Sampler'),
    ] });
    const warn = vi.spyOn(notify, 'warning');
    warnIfPitchIgnored(1);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0][0])).toContain('ADPCM-A ignores pitch');
    warn.mockClear();
    for (const id of [2, 3, 4, 99]) warnIfPitchIgnored(id);
    expect(warn).not.toHaveBeenCalled();
  });
});
