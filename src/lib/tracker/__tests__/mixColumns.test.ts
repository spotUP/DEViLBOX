/**
 * Pan and send columns in the pattern: where they stand, what an edit does, and that a value survives
 * copy, cut, undo, a saved song file and a share package.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/stores/useNotificationStore', () => ({ notify: { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() } }));

import { cellHasMix, isMixPatch, mixBlockWidth, mixColumnsRefusal, mixPanToPan, mixSendToLevel, patternMixChannels, shownMixColumns } from '../mixColumns';
import { computeCaretRect } from '../caretGeometry';
import { resolveCellColumn } from '../cellHitTest';
import { useTrackerStore } from '@/stores/useTrackerStore';
import { useEditorStore } from '@/stores/useEditorStore';
import { useFormatStore } from '@/stores/useFormatStore';
import { channelColumns, useCursorStore } from '@/stores/useCursorStore';
import { notify } from '@/stores/useNotificationStore';
import type { Pattern, TrackerCell } from '@/types/tracker';

const cell = (over: Partial<TrackerCell> = {}): TrackerCell =>
  ({ note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0, ...over }) as TrackerCell;
const patternOf = (...channels: TrackerCell[][]): Pattern =>
  ({ id: 'p', name: 'p', length: channels[0].length, channels: channels.map((rows, i) => ({ id: `c${i}`, name: `c${i}`, rows, muted: false, solo: false, collapsed: false, volume: 64, pan: 0, instrumentId: null, color: null })) }) as unknown as Pattern;
const empty = () => Array.from({ length: 8 }, () => cell());
const store = () => useTrackerStore.getState();
const at = (ch: number, row: number) => store().patterns[0].channels[ch].rows[row];
const cursorTo = (channelIndex: number, rowIndex: number, columnType: 'note' | 'sendA' | 'mixPan') =>
  useCursorStore.setState({ cursor: { channelIndex, rowIndex, columnType, noteColumnIndex: 0, digitIndex: 0 } as never, selection: null });
const hide = () => useEditorStore.getState().setColumnVisibility({ mixPan: false, sendA: false, sendB: false });

beforeEach(() => {
  vi.mocked(notify.warning).mockClear();
  hide();
  useFormatStore.setState({ editorMode: 'classic' } as never);
  store().loadPatterns([patternOf(empty(), empty())]);
});

describe('values', () => {
  it('00 is left, 80 the centre, FF right; a send runs from 0 to 1', () => {
    expect([0, 128, 255].map(mixPanToPan)).toEqual([-1, 0, 1]);
    expect([0, 255].map(mixSendToLevel)).toEqual([0, 1]);
  });

  it('a zero counts as a value, an absent field does not', () => {
    expect(cellHasMix({ sendA: 0 })).toBe(true);
    expect(cellHasMix({})).toBe(false);
    expect([isMixPatch({ sendA: 1 }), isMixPatch({ sendA: 1, note: 2 }), isMixPatch({})]).toEqual([true, false, false]);
    expect([...patternMixChannels([patternOf(empty(), [cell({ sendB: 0 })])])]).toEqual([[1, { sendB: true }]]);
  });
});

describe('place in the channel', () => {
  const vis = { mixPan: true, sendB: true };
  it('a click on each drawn digit finds the digit the caret stands on', () => {
    const cw = 10, mixOff = 200;
    const mixColumns = shownMixColumns(vis);
    expect(mixColumns).toEqual(['mixPan', 'sendB']);
    for (const columnType of mixColumns) for (const digitIndex of [0, 1]) {
      const rect = computeCaretRect({ columnType, digitIndex, noteColumnIndex: 0, charWidth: cw, noteWidth: 30, noteCols: 1, effectCols: 2, hasAcid: false, mixOff, mixColumns } as never);
      const hit = resolveCellColumn({ localX: rect.offX + 1, charWidth: cw, noteWidth: 30, noteCols: 1, effectCols: 2, hasAcid: false, hasProb: false, mixStart: mixOff, mixColumns } as never);
      expect(hit).toMatchObject({ columnType, digitIndex });
    }
    expect(mixBlockWidth(cw, vis)).toBe(48);
    expect(mixBlockWidth(cw, {})).toBe(0);
  });

  it('the cursor reaches a column only while it is shown', () => {
    const types = () => channelColumns(store().patterns[0], 0).map((c) => c.type);
    expect(types()).not.toContain('sendA');
    useEditorStore.getState().setColumnVisibility({ sendA: true });
    expect(types()[types().length - 1]).toBe('sendA');
  });

  it('a loaded song with values shows its columns; one without leaves them hidden', () => {
    store().loadPatterns([patternOf([cell({ sendA: 0 }), cell()])]);
    const v = useEditorStore.getState().columnVisibility;
    expect([!!v.mixPan, !!v.sendA, !!v.sendB]).toEqual([false, true, false]);
  });
});

describe('editing', () => {
  it('a value is written, undone and redone', () => {
    store().setCell(0, 2, { sendA: 0x7f });
    expect(at(0, 2).sendA).toBe(0x7f);
    store().undoEdit();
    expect(at(0, 2).sendA).toBeUndefined();
    store().redoEdit();
    expect(at(0, 2).sendA).toBe(0x7f);
  });

  it('copy and paste of whole cells, and of the column alone, carry the value', () => {
    store().setCell(0, 1, { sendA: 0x40, mixPan: 0 });
    useCursorStore.getState().selectChannel(0);
    store().copySelection();
    cursorTo(1, 0, 'note');
    store().paste();
    expect(at(1, 1)).toMatchObject({ sendA: 0x40, mixPan: 0 });

    cursorTo(0, 1, 'sendA');
    store().copySelection();
    cursorTo(1, 5, 'sendA');
    store().paste();
    expect(at(1, 5).sendA).toBe(0x40);
    expect(at(1, 5).mixPan).toBeUndefined();
  });

  it('cut takes the value away', () => {
    store().setCell(0, 1, { sendA: 0x40 });
    store().setCell(0, 2, { sendA: 0x41 });
    cursorTo(0, 1, 'sendA');
    store().cutSelection();
    expect([at(0, 1).sendA, at(0, 2).sendA]).toEqual([undefined, 0x41]);
    useCursorStore.getState().selectChannel(0);
    store().cutSelection();
    expect(at(0, 2).sendA).toBeUndefined();
  });

  it('a track copy carries it', () => {
    store().setCell(0, 3, { sendB: 9 });
    store().copyTrack(0);
    store().pasteTrack(1);
    expect(at(1, 3).sendB).toBe(9);
  });

  it('a grid that shows another song model refuses, and says why', () => {
    useFormatStore.setState({ editorMode: 'goattracker' } as never);
    store().setCell(0, 0, { sendA: 1 });
    expect(at(0, 0).sendA).toBeUndefined();
    expect(notify.warning).toHaveBeenCalledWith(mixColumnsRefusal('goattracker'));
  });
});

describe('saving', () => {
  it('the song snapshot, its file and a share package keep the values', async () => {
    store().setCell(0, 2, { mixPan: 0, sendA: 0x7f, sendB: 0xff });
    const { snapshotSong } = await import('@/lib/song/snapshotSong');
    const { savedSongToApply } = await import('@/lib/song/savedSong');
    const { packShare, unpackShare } = await import('@/lib/share/shareContainer');
    const bytes = new TextEncoder().encode(JSON.stringify(snapshotSong()));
    const shared = unpackShare(packShare({ name: 'a.dbx', bytes, companions: [] } as never)) as { bytes: Uint8Array };
    const song = savedSongToApply(JSON.parse(new TextDecoder().decode(shared.bytes))) as { patterns?: Pattern[] };
    expect(JSON.stringify(song)).toContain('"mixPan":0,');
    store().loadPatterns(song.patterns!);
    expect(at(0, 2)).toMatchObject({ mixPan: 0, sendA: 0x7f, sendB: 0xff });
    expect(at(0, 3).sendA).toBeUndefined();
  }, 120000);
});
