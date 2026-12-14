/**
 * Owner report 2026-12-06 (Future Composer): typed values in the instrument step table wrote nothing unless the
 * tracker's edit mode was on and the song stopped. An instrument table is not a song: it always writes at the cursor.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { entryModes, handleFormatKey, type FormatKeyHost } from '../formatKeyboard';
import { planCursorEntry } from '@/lib/tracker/formatEntryPlan';
import type { FormatChannel } from '@/components/shared/format-editor-types';
import { useEditorStore } from '@stores/useEditorStore';

const ctx = (modes: { recordMode: boolean; isPlaying: boolean }) => ({
  ...modes, cursorRow: 3, playbackRow: 7, editStep: 1, numRows: 16, recQuantEnabled: false, recQuantRes: 1,
});

describe('instrument table entry', () => {
  it('writes at the cursor with edit mode off and a song playing', () => {
    const plan = planCursorEntry(ctx(entryModes({ alwaysWrites: true, isPlaying: () => true }, false)));
    expect(plan.write).toBe(true);
    expect(plan).toMatchObject({ row: 3 });
  });

  it('a pattern still writes nothing with edit mode off', () => {
    expect(planCursorEntry(ctx(entryModes({ isPlaying: () => false }, false))).write).toBe(false);
  });
});

/** FC-TABLE-FAST-DIGITS: "25" typed in one burst wrote 0x05; the second digit shifted the stale render-time cell. */
describe('fast hex digits', () => {
  beforeEach(() => { useEditorStore.setState({ recordMode: true }); });
  it('two keydowns with no re-render between write 0x25', () => {
    // host.channels is never updated: it stands for the props before React re-renders.
    const channels: FormatChannel[] = [{ label: 'T', patternLength: 4, rows: [{ v: 0 }, { v: 0 }, { v: 0 }, { v: 0 }] }];
    const writes: number[] = [];
    const host: FormatKeyHost = {
      columns: [{ key: 'v', label: 'v', charWidth: 2, type: 'hex', hexDigits: 2, color: 'x', emptyColor: 'x', emptyValue: 0, formatter: String }],
      channels, alwaysWrites: true, isPlaying: () => false, playbackRow: () => 0,
      getCursor: () => ({ channelIndex: 0, rowIndex: 1, columnIndex: 0 }), setCursor: () => {},
      getSelection: () => null, setSelection: () => {},
      onCellChange: (_c, _r, _k, value) => { writes.push(value); },
      copy: () => {}, clearSelection: () => {}, paste: () => {}, transpose: () => {},
      hexTyped: { current: null }, heldArrow: { current: null }, arrowRaf: { current: 0 },
    };
    const key = (k: string) => ({ key: k, preventDefault: () => {}, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, repeat: false }) as unknown as KeyboardEvent;
    handleFormatKey(key('2'), host);
    handleFormatKey(key('5'), host);
    expect(writes).toEqual([0x02, 0x25]);
  });

  it("the editor's own key handler runs first and keeps hex digits for the cell", () => {
    const channels: FormatChannel[] = [{ label: 'T', patternLength: 2, rows: [{ v: 0 }, { v: 0 }] }];
    const writes: number[] = [];
    const ownKeys: Array<[string, number]> = [];
    const host: FormatKeyHost = {
      columns: [{ key: 'v', label: 'v', charWidth: 1, type: 'hex', hexDigits: 1, color: 'x', emptyColor: 'x', emptyValue: 0, formatter: String }],
      channels, alwaysWrites: true, isPlaying: () => false, playbackRow: () => 0,
      getCursor: () => ({ channelIndex: 0, rowIndex: 1, columnIndex: 0 }), setCursor: () => {},
      getSelection: () => null, setSelection: () => {},
      onCellChange: (_c, _r, _k, value) => { writes.push(value); },
      onKey: (e, cursor) => { if (e.key !== 'Enter') return false; ownKeys.push([e.key, cursor.rowIndex]); return true; },
      copy: () => {}, clearSelection: () => {}, paste: () => {}, transpose: () => {},
      hexTyped: { current: null }, heldArrow: { current: null }, arrowRaf: { current: 0 },
    };
    const key = (k: string) => ({ key: k, preventDefault: () => {}, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, repeat: false }) as unknown as KeyboardEvent;
    handleFormatKey(key('Enter'), host);
    handleFormatKey(key('1'), host);
    expect(ownKeys).toEqual([['Enter', 1]]);
    expect(writes).toEqual([1]);
  });
});
