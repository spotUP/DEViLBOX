import { describe, it, expect } from 'vitest';
import { formatColumnVisibility, songCapabilities } from '../songCapabilities';
import { FORMAT_LIMITS } from '@lib/formatCompatibility';
import { DEFAULT_COLUMN_VISIBILITY } from '@typedefs/tracker';
import { computeCaretRect } from '@/lib/tracker/caretGeometry';
import { resolveCellColumn } from '@/lib/tracker/cellHitTest';

const all = { ...DEFAULT_COLUMN_VISIBILITY, volume: true, effect2: true, pan: true };
const visFor = (songFormat: string | null) => formatColumnVisibility(all, songCapabilities({ songFormat }, FORMAT_LIMITS));

describe('formatColumnVisibility', () => {
  it('MOD has no volume, second effect or pan column, whatever the toggles say', () => {
    expect(visFor('MOD')).toMatchObject({ volume: false, effect2: false, pan: false, note: true, effect: true });
  });
  it('XM and IT keep every column', () => {
    expect(visFor('XM')).toBe(all);
    expect(visFor('IT')).toBe(all);
  });
  it('S3M keeps its volume column and drops only the second effect column', () => {
    expect(visFor('S3M')).toMatchObject({ volume: true, effect2: false, pan: true });
  });
  it('a song with no format identity is unrestricted', () => {
    expect(visFor(null)).toBe(all);
  });
  it('a user-hidden column stays hidden', () => {
    expect(formatColumnVisibility({ ...all, volume: false }, songCapabilities({ songFormat: 'XM' }, FORMAT_LIMITS)).volume).toBe(false);
  });
});

describe('grid geometry without a volume column', () => {
  const cw = 10;
  it('effects start where the volume slot was', () => {
    const base = { columnType: 'effTyp', digitIndex: 0, noteColumnIndex: 0, charWidth: cw, noteCols: 1, effectCols: 1, hasAcid: false };
    expect(computeCaretRect(base).offX - computeCaretRect({ ...base, hasVolume: false }).offX).toBe(cw * 2 + 4);
  });
  it('a click never lands on volume', () => {
    const base = { charWidth: cw, totalNoteCols: 1, effectCols: 1, hasAcid: false, hasProb: false, hasVolume: false };
    for (let x = 0; x < 140; x++) expect(resolveCellColumn({ ...base, localX: x }).columnType).not.toBe('volume');
    // The old volume slot now holds the effect type.
    expect(resolveCellColumn({ ...base, localX: cw * 5 + 12 + 1 }).columnType).toBe('effTyp');
  });
});
