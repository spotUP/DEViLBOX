import { describe, it, expect } from 'vitest';
import { songCapabilitiesOf } from '../useSongCapabilities';
import { formatColumnVisibility, formatEffectColumns } from '@/lib/formats/songCapabilities';

const ALL = { volume: true, effect2: true, pan: true };

// A DJ deck draws its song's columns from that song's own format, not from the tracker's song.
describe('songCapabilitiesOf', () => {
  it('MOD deck song: no volume column, one effect column', () => {
    const caps = songCapabilitiesOf({ format: 'MOD' });
    expect(caps.formatId).toBe('mod');
    expect(formatColumnVisibility(ALL, caps).volume).toBe(false);
    expect(formatEffectColumns(2, caps.ui)).toBe(1);
  });

  it('XM deck song keeps its volume column', () => {
    const caps = songCapabilitiesOf({ format: 'XM' });
    expect(formatColumnVisibility(ALL, caps).volume).toBe(true);
  });

  it('unknown format leaves every column on', () => {
    const caps = songCapabilitiesOf({ format: null });
    expect(caps.ui).toBeNull();
    expect(formatColumnVisibility(ALL, caps).volume).toBe(true);
    expect(formatEffectColumns(2, caps.ui)).toBe(2);
  });
});
