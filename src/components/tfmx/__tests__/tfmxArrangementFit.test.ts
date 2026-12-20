import { describe, it, expect } from 'vitest';
import { tfmxArrangementFit } from '../TFMXArrangement';

describe('tfmxArrangementFit', () => {
  it('keeps the default lane and header when the label fits (Inter 10px)', () => {
    expect(tfmxArrangementFit({ labelWidth: 30, cellChrome: 9, rowHeight: 16 })).toEqual({ lane: 44, header: 16 });
  });
  it('widens the lanes and the header for the TFMX Topaz look (16 px cell; was cut at 44 x 16)', () => {
    // measured live 2026-12-20: "Track 8" 56 px, border-l 2 px + px-1, header row 16 px text + 1 px border
    expect(tfmxArrangementFit({ labelWidth: 56, cellChrome: 10, rowHeight: 17 })).toEqual({ lane: 66, header: 17 });
  });
});
