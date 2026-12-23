/**
 * SunVox notes above B-7, its player commands (129 and up) and module numbers above FF loaded as empty fields:
 * the grid hid them, and an edit of the cell could not write them back.
 */
import { describe, it, expect, vi } from 'vitest';

vi.mock('@engine/TrackerReplayer', () => ({
  getTrackerReplayer: () => ({ isPlaying: () => false, getCurrentPosition: () => 0, seekTo: () => {} }),
  peekTrackerReplayer: () => null,
}));

import { useTrackerStore, useCursorStore } from '@stores';
import { sunVoxEventToCell, sunVoxInstrumentDigits, sunVoxPatternEvent } from '@/lib/song/sunvoxTimeline';
import { getNoteTable, instrumentGlyphs, noteGlyphs } from '@/engine/renderer/TrackerGLRenderer';
import { noteStr } from '@/engine/renderer/TrackerCanvas2DRenderer';
import { computeCaretRect, computeFieldRect } from '@/lib/tracker/caretGeometry';
import { resolveCellColumn } from '@/lib/tracker/cellHitTest';
import { computeNibbleAdvance } from '@/lib/tracker/nibbleAdvance';

const NOTE_BYTES = Array.from({ length: 255 }, (_, i) => i + 1);
const event = (note: number, mm = 0) => ({ note, vel: 0, module: mm - 1, ctl: 0, ctlVal: 0 });
const source = { pattern: 3, track: 1, line: 0, lines: 256 };
const glyphs = (note: number) => noteGlyphs(getNoteTable(0), note, 0);

describe('every value a SunVox event can hold', () => {
  it('writes each note byte and module number back unchanged', () => {
    for (const nn of NOTE_BYTES) {
      const cell = sunVoxEventToCell(event(nn));
      expect(sunVoxPatternEvent(source, 0, cell, { note: cell.note })?.nn).toBe(nn);
    }
    for (const mm of [0, 1, 0xff, 0x100, 0x1234, 0xffff]) {
      const cell = sunVoxEventToCell(event(0, mm));
      expect(sunVoxPatternEvent(source, 0, cell, { instrument: cell.instrument })?.mm).toBe(mm);
    }
  });

  it('draws each note byte with its own three glyphs, the same in both renderers', () => {
    const names = NOTE_BYTES.map((nn) => glyphs(sunVoxEventToCell(event(nn)).note));
    expect(new Set(names).size).toBe(255);
    expect(names.filter((name) => name.length !== 3 || name === '---' || name === '???')).toEqual([]);
    expect([96, 97, 120, 121, 127, 128, 129, 255].map((nn) => names[nn - 1])).toEqual(['B-7', 'C-8', 'B-9', 'C-A', 'F#A', 'OFF', '$81', '$FF']);
    for (const nn of NOTE_BYTES.filter((n) => n !== 128)) {
      const { note } = sunVoxEventToCell(event(nn));
      expect(noteStr(note, 0)).toBe(glyphs(note));
    }
  });

  it('widens the module column only for a song that needs it', () => {
    const song = (mm: number) => [{ notes: [[event(1, mm)]] }] as unknown as Parameters<typeof sunVoxInstrumentDigits>[0];
    expect(sunVoxInstrumentDigits(song(99), [99])).toBe(2);
    expect(sunVoxInstrumentDigits(song(100), [1])).toBe(4);
    expect(sunVoxInstrumentDigits(song(1), [300])).toBe(4);
    expect(instrumentGlyphs(0x1234, 4, true)).toBe('1234');
    expect(instrumentGlyphs(300, 4, false)).toBe('0300');
    expect(instrumentGlyphs(0x9c, 2, true)).toBe('9C');
  });

  it('puts caret, click and typing on each of four module digits', () => {
    const caret = { noteColumnIndex: 0, charWidth: 10, noteCols: 1, effectCols: 2, hasAcid: false, instrumentDigits: 4 } as const;
    const hit = { charWidth: 10, totalNoteCols: 1, effectCols: 2, hasAcid: false, hasProb: false, instrumentDigits: 4 };
    for (let digitIndex = 0; digitIndex < 4; digitIndex++) {
      const { offX } = computeCaretRect({ ...caret, columnType: 'instrument', digitIndex });
      expect(resolveCellColumn({ ...hit, localX: offX + 1 })).toEqual({ columnType: 'instrument', noteColumnIndex: 0, digitIndex });
      const move = computeNibbleAdvance({
        columnType: 'instrument', digitIndex, editStep: 1, isPlaying: false, currentRow: 5, patternLength: 64, instrumentDigits: 4,
      });
      expect(move.kind).toBe(digitIndex < 3 ? 'nibble' : 'row');
    }
    expect(computeFieldRect({ ...caret, columnType: 'instrument', digitIndex: 2 })).toEqual({ offX: 38, width: 40 });
    for (const columnType of ['volume', 'effTyp'] as const) {
      const { offX } = computeCaretRect({ ...caret, columnType, digitIndex: 0 });
      expect(resolveCellColumn({ ...hit, localX: offX + 1 }).columnType).toBe(columnType);
    }
  });

  it('keeps the values through copy, paste and undo', () => {
    const cells = Array.from({ length: 64 }, (_, row) => sunVoxEventToCell(event(96 + row, 0x1200 + row)));
    useTrackerStore.setState((state) => { state.currentPatternIndex = 0; state.patterns[0].channels[0].rows = cells.map((cell) => ({ ...cell })); });
    const column = (channel: number) => useTrackerStore.getState().patterns[0].channels[channel].rows.slice(0, 64).map(({ note, instrument }) => ({ note, instrument }));
    const wanted = cells.map(({ note, instrument }) => ({ note, instrument }));
    const before = column(1);
    const cursor = { channelIndex: 0, rowIndex: 0, noteColumnIndex: 0, columnType: 'note' as const, digitIndex: 0 };
    useCursorStore.setState({
      cursor,
      selection: { startChannel: 0, endChannel: 0, startRow: 0, endRow: 63, startColumn: 'note', endColumn: 'effParam2', columnTypes: ['note', 'instrument', 'volume', 'effTyp', 'effParam', 'effTyp2', 'effParam2'] },
    });
    useTrackerStore.getState().copySelection();
    useCursorStore.setState({ cursor: { ...cursor, channelIndex: 1 }, selection: null });
    useTrackerStore.getState().paste();
    expect(column(1)).toEqual(wanted);
    useTrackerStore.getState().undoEdit();
    expect(column(1)).toEqual(before);
    expect(column(0)).toEqual(wanted);
  });
});
