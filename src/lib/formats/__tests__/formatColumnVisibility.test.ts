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
  // Editor-palette cards (thoughts/shared/design/editor-palettes, LAY okt / mms / ma / fred): the grid shows the original editor's columns.
  const visForId = (activeFormatId: string) => formatColumnVisibility(all, songCapabilities({ activeFormatId }, FORMAT_LIMITS));
  it.each(['oktalyzer', 'multiMediaSound', 'musicAssembler'])('%s shows note, instrument and one effect column', (id) => {
    expect(visForId(id)).toMatchObject({ note: true, instrument: true, volume: false, effect: true, effect2: false, pan: true });
  });
  it('Fred Editor drops the volume column and keeps its command columns', () => {
    expect(visForId('fredEditor')).toMatchObject({ volume: false, effect: true, effect2: true });
  });
  it('a column-set entry restricts no feature', () => {
    const caps = songCapabilities({ activeFormatId: 'oktalyzer' }, FORMAT_LIMITS);
    for (const cap of ['fm', 'filter', 'macros', 'wavetables', 'samples', 'envelopes', 'pattern-grid'] as const) expect(caps.has(cap)).toBe(true);
    expect(caps.effectFits(0x21)).toBe(true);
  });
  it('formats whose importer writes the volume column keep it', () => {
    for (const id of ['sonicArranger', 'futureComposer', 'symphoniePro']) expect(visForId(id)).toBe(all);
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
