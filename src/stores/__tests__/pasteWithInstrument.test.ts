import { describe, it, expect, vi } from 'vitest';

vi.mock('@engine/TrackerReplayer', () => ({
  getTrackerReplayer: () => { throw new Error('no audio'); },
  peekTrackerReplayer: () => null,
}));

import { useTrackerStore } from '../useTrackerStore';
import { pasteHelper, pasteMixHelper, pasteFloodHelper, pastePushForwardHelper, cutSelectionHelper, cutTrackHelper, pasteTrackHelper, clipboardWithInstrument } from '../tracker/clipboardActions';
import { applyInstrumentToSelectionHelper } from '../tracker/patternEditActions';
import type { ClipboardData, CursorPosition, Pattern, TrackerCell } from '@typedefs';

const ALL = 0xFFFF;
const cursor = { channelIndex: 0, rowIndex: 0, columnType: 'note' } as CursorPosition;

function fixed(): { pattern: Pattern; clip: ClipboardData } {
  const st = useTrackerStore.getState();
  const pattern = structuredClone(st.patterns[st.currentPatternIndex]);
  const cell = (note: number, instrument: number): TrackerCell => ({ ...pattern.channels[0].rows[0], note, instrument });
  const clip: ClipboardData = { channels: 1, rows: 3, data: [[cell(49, 1), cell(0, 0), cell(52, 2)]] };
  pattern.channels[0].rows[0] = { ...pattern.channels[0].rows[0], note: 60, instrument: 7 };
  return { pattern, clip };
}
const notes = (p: Pattern) => [0, 1, 2].map((r) => [p.channels[0].rows[r].note, p.channels[0].rows[r].instrument]);

describe('paste with instrument', () => {
  it('rewrites the instrument of pasted notes only', () => {
    const { pattern, clip } = fixed();
    pasteHelper(pattern, cursor, clipboardWithInstrument(clip, 9), ALL);
    expect(notes(pattern)).toEqual([[49, 9], [0, 0], [52, 9]]);
  });
  it('background mode keeps existing cells and fills empty ones', () => {
    const { pattern, clip } = fixed();
    pasteMixHelper(pattern, cursor, clipboardWithInstrument(clip, 9), ALL);
    expect(notes(pattern)).toEqual([[60, 7], [0, 0], [52, 9]]);
  });
  it('change instrument of selection sets every note and skips empty rows', () => {
    const { pattern, clip } = fixed();
    pasteHelper(pattern, cursor, clip, ALL);
    applyInstrumentToSelectionHelper(pattern, { startChannel: 0, endChannel: 0, startRow: 0, endRow: 2 } as never, cursor, 5);
    expect(notes(pattern)).toEqual([[49, 5], [0, 0], [52, 5]]);
  });
});

describe('effect columns 3 to 8 survive cut and paste (they can be out of sight)', () => {
  const at = (p: Pattern, row: number) => { const c = p.channels[0].rows[row]; return [c.effTyp3 ?? 0, c.eff3 ?? 0, c.effTyp8 ?? 0, c.eff8 ?? 0]; };
  const source = () => {
    const { pattern } = fixed();
    Object.assign(pattern.channels[0].rows[0], { effTyp3: 4, eff3: 0x37, effTyp8: 10, eff8: 2 });
    return pattern;
  };
  const row0 = { startChannel: 0, endChannel: 0, startRow: 0, endRow: 0 } as never;
  const to = (rowIndex: number) => ({ ...cursor, rowIndex });

  it('moves them with the cell', () => {
    for (const paste of [pasteHelper, pasteMixHelper, pasteFloodHelper, pastePushForwardHelper]) {
      const pattern = source();
      const clip = cutSelectionHelper(pattern, row0, cursor);
      expect(at(pattern, 0)).toEqual([0, 0, 0, 0]);
      paste(pattern, to(5), clip, ALL);
      expect(at(pattern, 5)).toEqual([4, 0x37, 10, 2]);
    }
  });

  it('moves them with a whole track', () => {
    const pattern = source();
    const track = cutTrackHelper(pattern, 0)!;
    pasteTrackHelper(pattern, 0, track, ALL);
    expect(at(pattern, 0)).toEqual([4, 0x37, 10, 2]);
  });

  it('an empty source column does not erase the target command', () => {
    const pattern = source();
    pasteHelper(pattern, cursor, fixed().clip, ALL);
    expect(pattern.channels[0].rows[0].note).toBe(49);
    expect(at(pattern, 0)).toEqual([4, 0x37, 10, 2]);
  });

  it('push forward shifts them down once and leaves the inserted row to the clipboard', () => {
    const pattern = source();
    pastePushForwardHelper(pattern, cursor, { channels: 1, rows: 1, data: [[fixed().clip.data[0][0]]] }, ALL);
    expect(at(pattern, 0)).toEqual([0, 0, 0, 0]);
    expect(at(pattern, 1)).toEqual([4, 0x37, 10, 2]);
  });
});
