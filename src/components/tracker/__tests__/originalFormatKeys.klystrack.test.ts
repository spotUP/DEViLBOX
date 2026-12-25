import { describe, it, expect, vi, beforeEach } from 'vitest';

const cmd = vi.hoisted(() => ({
  playSong: vi.fn(), playPattern: vi.fn(), stopPlayback: vi.fn(), playFromCursor: vi.fn(),
  saveSong: vi.fn(), soloChannel: vi.fn(), unmuteAll: vi.fn(), redoHively: vi.fn(),
  insertKlysStep: vi.fn(), deleteKlysStep: vi.fn(),
}));
vi.mock('@/engine/keyboard/commands/transport', () => ({
  playSong: cmd.playSong, playPattern: cmd.playPattern, stopPlayback: cmd.stopPlayback,
}));
vi.mock('@/engine/keyboard/commands/playFromCursor', () => ({ playFromCursor: cmd.playFromCursor }));
vi.mock('@/engine/keyboard/commands/file', () => ({ saveSong: cmd.saveSong }));
vi.mock('@/engine/keyboard/commands/channel', () => ({ soloChannel: cmd.soloChannel, unmuteAll: cmd.unmuteAll }));
vi.mock('@/components/hively/hivelyEdit', () => ({ redoHively: cmd.redoHively }));
vi.mock('@/components/klystrack/klysEdit', () => ({ insertKlysStep: cmd.insertKlysStep, deleteKlysStep: cmd.deleteKlysStep }));
const scheme = vi.hoisted(() => ({ id: 'klystrack' }));
vi.mock('@hooks/useEffectiveKeyScheme', () => ({ getEffectiveKeyScheme: () => scheme.id }));

import { handleOriginalFormatKey } from '../originalFormatKeys';
import type { FormatKeyHost } from '../formatKeyboard';
import { useEditorStore } from '@stores/useEditorStore';
import { useTransportStore } from '@stores/useTransportStore';
import { useTrackerStore } from '@stores/useTrackerStore';

const key = (k: string, opts: KeyboardEventInit = {}) => new KeyboardEvent('keydown', { key: k, ...opts });

function makeHost(row = 3): FormatKeyHost & { cursor: { channelIndex: number; rowIndex: number; columnIndex: number } } {
  const cursor = { channelIndex: 0, rowIndex: row, columnIndex: 0 };
  const host = {
    cursor,
    columns: [{ key: 'note', type: 'note' }],
    channels: [{ label: 'c', patternLength: 16, rows: [], trackIndex: 5, trackSteps: Array.from({ length: 16 }, (_, r) => 8 + r), firstRowNumber: 10 }],
    isPlaying: () => false,
    playbackRow: () => 0,
    getCursor: () => cursor,
    setCursor: (u: (p: typeof cursor) => typeof cursor) => Object.assign(cursor, u(cursor)),
    getSelection: () => null,
    setSelection: vi.fn(),
    onCellChange: vi.fn(),
    copy: vi.fn(), clearSelection: vi.fn(), paste: vi.fn(), transpose: vi.fn(),
    hexTyped: { current: null }, heldArrow: { current: null }, arrowRaf: { current: 0 },
  };
  return host as unknown as FormatKeyHost & { cursor: typeof cursor };
}

describe('klystrack original keys', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    scheme.id = 'klystrack';
    useEditorStore.setState({ recordMode: true, currentOctave: 3 });
    useTransportStore.setState({ isPlaying: false });
  });

  it('F5 plays the song, F6 plays from the cursor, Shift+F6 loops the pattern, F8 stops', () => {
    const setCurrentPosition = vi.fn();
    useTrackerStore.setState({ setCurrentPosition });
    const host = makeHost();
    expect(handleOriginalFormatKey(key('F5'), host)).toBe(true);
    expect(handleOriginalFormatKey(key('F6'), host)).toBe(true);
    expect(handleOriginalFormatKey(key('F6', { shiftKey: true }), host)).toBe(true);
    expect(handleOriginalFormatKey(key('F8'), host)).toBe(true);
    expect(cmd.playSong).toHaveBeenCalledTimes(1);
    expect(cmd.playFromCursor).toHaveBeenCalledTimes(1);
    expect(cmd.playPattern).toHaveBeenCalledTimes(1);
    expect(cmd.stopPlayback).toHaveBeenCalledTimes(1);
    // F5 starts at step 0; F6 keeps the shown step (tracker position) and plays from the cursor row inside it.
    expect(setCurrentPosition.mock.calls).toEqual([[0]]);
  });

  it('F9 / F10 step the octave', () => {
    handleOriginalFormatKey(key('F10'), makeHost());
    expect(useEditorStore.getState().currentOctave).toBe(4);
    handleOriginalFormatKey(key('F9'), makeHost());
    handleOriginalFormatKey(key('F9'), makeHost());
    expect(useEditorStore.getState().currentOctave).toBe(2);
  });

  it('Space toggles edit mode when stopped and stops when playing', () => {
    handleOriginalFormatKey(key(' '), makeHost());
    expect(useEditorStore.getState().recordMode).toBe(false);
    useTransportStore.setState({ isPlaying: true });
    handleOriginalFormatKey(key(' '), makeHost());
    expect(cmd.stopPlayback).toHaveBeenCalledTimes(1);
    expect(useEditorStore.getState().recordMode).toBe(false);
  });

  it('Insert / Delete / Backspace insert and delete pattern steps in edit mode', () => {
    handleOriginalFormatKey(key('Insert'), makeHost(3));
    expect(cmd.insertKlysStep).toHaveBeenCalledWith(5, 11);
    handleOriginalFormatKey(key('Delete'), makeHost(3));
    expect(cmd.deleteKlysStep).toHaveBeenLastCalledWith(5, 11);
    const host = makeHost(3);
    handleOriginalFormatKey(key('Backspace'), host);
    expect(cmd.deleteKlysStep).toHaveBeenLastCalledWith(5, 10);
    expect(host.cursor.rowIndex).toBe(2);
    cmd.deleteKlysStep.mockClear();
    handleOriginalFormatKey(key('Backspace'), makeHost(0));
    expect(cmd.deleteKlysStep).not.toHaveBeenCalled();
  });

  it('step edits hit the step the row shows after a Loop Pattern has jumped back, and nothing on an empty row', () => {
    const looped = (row: number) => {
      const host = makeHost(row);
      host.channels[0].trackSteps = [8, 9, 0, 1, null];
      return host;
    };
    handleOriginalFormatKey(key('Insert'), looped(3));
    expect(cmd.insertKlysStep).toHaveBeenLastCalledWith(5, 1);
    handleOriginalFormatKey(key('Backspace'), looped(2));
    expect(cmd.deleteKlysStep).toHaveBeenLastCalledWith(5, 9);
    cmd.insertKlysStep.mockClear();
    handleOriginalFormatKey(key('Insert'), looped(4));
    expect(cmd.insertKlysStep).not.toHaveBeenCalled();
  });

  it('step edits do nothing outside edit mode', () => {
    useEditorStore.setState({ recordMode: false });
    handleOriginalFormatKey(key('Insert'), makeHost());
    expect(cmd.insertKlysStep).not.toHaveBeenCalled();
    expect(handleOriginalFormatKey(key('Delete'), makeHost())).toBe(false);
  });

  it("'1' in the note column writes the release note", () => {
    const host = makeHost(3);
    expect(handleOriginalFormatKey(key('1'), host)).toBe(true);
    expect(host.onCellChange).toHaveBeenCalledWith(0, 3, 'note', 0xFE);
  });

  it('Ctrl+S saves, Ctrl+Y redoes, Ctrl+M / Ctrl+Shift+M unmute and solo, Ctrl+Insert / Shift+Insert copy and paste', () => {
    const host = makeHost();
    handleOriginalFormatKey(key('s', { ctrlKey: true }), host);
    handleOriginalFormatKey(key('y', { ctrlKey: true }), host);
    handleOriginalFormatKey(key('m', { ctrlKey: true }), host);
    handleOriginalFormatKey(key('M', { ctrlKey: true, shiftKey: true }), host);
    handleOriginalFormatKey(key('Insert', { ctrlKey: true }), host);
    handleOriginalFormatKey(key('Insert', { shiftKey: true }), host);
    expect(cmd.saveSong).toHaveBeenCalled();
    expect(cmd.redoHively).toHaveBeenCalled();
    expect(cmd.unmuteAll).toHaveBeenCalled();
    expect(cmd.soloChannel).toHaveBeenCalled();
    expect(host.copy).toHaveBeenCalled();
    expect(host.paste).toHaveBeenCalled();
  });

  it('Shift(+Ctrl)+keypad +/- transposes', () => {
    const host = makeHost();
    handleOriginalFormatKey(key('+', { code: 'NumpadAdd', shiftKey: true }), host);
    handleOriginalFormatKey(key('-', { code: 'NumpadSubtract', shiftKey: true, ctrlKey: true }), host);
    expect(host.transpose).toHaveBeenNthCalledWith(1, 1);
    expect(host.transpose).toHaveBeenNthCalledWith(2, -12);
  });

  it('the dry run claims keys without acting; note letters are not claimed', () => {
    expect(handleOriginalFormatKey(key('F5'), null, true)).toBe(true);
    expect(handleOriginalFormatKey(key('s', { ctrlKey: true }), null, true)).toBe(true);
    expect(handleOriginalFormatKey(key('q'), null, true)).toBe(false);
    expect(cmd.playSong).not.toHaveBeenCalled();
    expect(cmd.saveSong).not.toHaveBeenCalled();
  });

  it('claims nothing under the global scheme', () => {
    scheme.id = 'fasttracker2';
    expect(handleOriginalFormatKey(key('F5'), makeHost())).toBe(false);
    expect(cmd.playSong).not.toHaveBeenCalled();
  });
});
