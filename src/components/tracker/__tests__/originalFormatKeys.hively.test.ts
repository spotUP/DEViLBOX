import { describe, it, expect, vi, beforeEach } from 'vitest';

const cmd = vi.hoisted(() => ({
  playSong: vi.fn(), playPattern: vi.fn(), stopPlayback: vi.fn(), saveSong: vi.fn(),
  insertHivelyRow: vi.fn(), deleteHivelyRow: vi.fn(), copyHivelyTrack: vi.fn(), pasteHivelyTrack: vi.fn(),
}));
vi.mock('@/engine/keyboard/commands/transport', () => ({
  playSong: cmd.playSong, playPattern: cmd.playPattern, stopPlayback: cmd.stopPlayback,
}));
vi.mock('@/engine/keyboard/commands/playFromCursor', () => ({ playFromCursor: vi.fn() }));
vi.mock('@/engine/keyboard/commands/file', () => ({ saveSong: cmd.saveSong }));
vi.mock('@/engine/keyboard/commands/channel', () => ({ soloChannel: vi.fn(), unmuteAll: vi.fn() }));
vi.mock('@/components/hively/hivelyEdit', () => ({
  redoHively: vi.fn(), insertHivelyRow: cmd.insertHivelyRow, deleteHivelyRow: cmd.deleteHivelyRow,
  copyHivelyTrack: cmd.copyHivelyTrack, pasteHivelyTrack: cmd.pasteHivelyTrack,
}));
vi.mock('@/engine/hively/HivelyEngine', () => ({ HivelyEngine: { hasInstance: () => false } }));
const scheme = vi.hoisted(() => ({ id: 'hively' }));
vi.mock('@hooks/useEffectiveKeyScheme', () => ({ getEffectiveKeyScheme: () => scheme.id }));

import { handleOriginalFormatKey } from '../originalFormatKeys';
import type { FormatKeyHost } from '../formatKeyboard';
import { useEditorStore } from '@stores/useEditorStore';
import { useTransportStore } from '@stores/useTransportStore';
import { useFormatStore } from '@stores/useFormatStore';
import type { HivelyNativeData } from '@/types/tracker';
import { HIVELY_COLUMNS } from '@/components/hively/hivelyAdapter';
import { typedNoteValue } from '@/components/shared/format-editor-types';
import { typedPitch } from '@/lib/tracker/formatEntryPlan';
import { typingOctaveFor } from '@/lib/amiga/periodNotes';

const key = (k: string, opts: KeyboardEventInit = {}) => new KeyboardEvent('keydown', { key: k, ...opts });

function makeHost(row = 3): FormatKeyHost & { cursor: { channelIndex: number; rowIndex: number; columnIndex: number } } {
  const cursor = { channelIndex: 0, rowIndex: row, columnIndex: 0 };
  const host = {
    cursor,
    columns: [{ key: 'note', type: 'note' }],
    channels: [{ label: 'c', patternLength: 16, rows: [], trackIndex: 7 }],
    getCursor: () => cursor,
    setCursor: (u: (p: typeof cursor) => typeof cursor) => Object.assign(cursor, u(cursor)),
    getSelection: () => null,
    setSelection: vi.fn(), copy: vi.fn(), paste: vi.fn(), clearSelection: vi.fn(),
  };
  return host as unknown as FormatKeyHost & { cursor: typeof cursor };
}

describe('HivelyTracker original keys', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    scheme.id = 'hively';
    useEditorStore.setState({ recordMode: true, currentOctave: 3 });
    useTransportStore.setState({ isPlaying: false });
  });

  it('F1-F5 set the octave and never cut, copy or paste', () => {
    const host = makeHost();
    expect(handleOriginalFormatKey(key('F1'), host)).toBe(true);
    expect(useEditorStore.getState().currentOctave).toBe(1);
    handleOriginalFormatKey(key('F5'), host);
    expect(useEditorStore.getState().currentOctave).toBe(5);
    handleOriginalFormatKey(key('F3'), host);
    handleOriginalFormatKey(key('F4'), host);
    expect(useEditorStore.getState().currentOctave).toBe(4);
    expect(host.copy).not.toHaveBeenCalled();
    expect(cmd.copyHivelyTrack).not.toHaveBeenCalled();
    expect(cmd.pasteHivelyTrack).not.toHaveBeenCalled();
  });

  // HivelyTracker writes note i + basekey + 1 (gui.c:7859), basekey = (F-1)*12, default 24, nothing past 60.
  it('piano keys write the notes HivelyTracker writes', () => {
    const noteCol = HIVELY_COLUMNS[0];
    const written = (k: string) => typedNoteValue(noteCol, typedPitch(k, useEditorStore.getState().currentOctave)!);
    useEditorStore.getState().setCurrentOctave(typingOctaveFor('HVL'));
    expect(written('z')).toBe(25);
    expect(written('q')).toBe(37);
    expect(written('p')).toBe(53);
    for (const f of [1, 2, 3, 4, 5]) {
      handleOriginalFormatKey(key(`F${f}`), makeHost());
      expect(written('z')).toBe((f - 1) * 12 + 1);
      expect(written('q')).toBe(f === 5 ? null : (f - 1) * 12 + 13);
    }
  });

  it('Shift+F3 / F4 / F5 cut, copy and paste the whole track', () => {
    handleOriginalFormatKey(key('F3', { shiftKey: true }), makeHost());
    expect(cmd.copyHivelyTrack).toHaveBeenLastCalledWith(7, true);
    handleOriginalFormatKey(key('F4', { shiftKey: true }), makeHost());
    expect(cmd.copyHivelyTrack).toHaveBeenLastCalledWith(7, false);
    handleOriginalFormatKey(key('F5', { shiftKey: true }), makeHost());
    expect(cmd.pasteHivelyTrack).toHaveBeenCalledWith(7);
  });

  it('Space stops and enters edit mode when playing, toggles edit mode when stopped', () => {
    handleOriginalFormatKey(key(' '), makeHost());
    expect(useEditorStore.getState().recordMode).toBe(false);
    useTransportStore.setState({ isPlaying: true });
    handleOriginalFormatKey(key(' '), makeHost());
    expect(cmd.stopPlayback).toHaveBeenCalledTimes(1);
    expect(useEditorStore.getState().recordMode).toBe(true);
  });

  it('Shift+Enter inserts at the cursor; Shift+Backspace deletes the row above and moves up', () => {
    handleOriginalFormatKey(key('Enter', { shiftKey: true }), makeHost(3));
    expect(cmd.insertHivelyRow).toHaveBeenCalledWith(7, 3);
    const host = makeHost(3);
    handleOriginalFormatKey(key('Backspace', { shiftKey: true }), host);
    expect(cmd.deleteHivelyRow).toHaveBeenCalledWith(7, 2);
    expect(host.cursor.rowIndex).toBe(2);
    cmd.deleteHivelyRow.mockClear();
    handleOriginalFormatKey(key('Backspace', { shiftKey: true }), makeHost(0));
    expect(cmd.deleteHivelyRow).not.toHaveBeenCalled();
  });

  it('row edits do nothing outside edit mode', () => {
    useEditorStore.setState({ recordMode: false });
    handleOriginalFormatKey(key('Enter', { shiftKey: true }), makeHost());
    handleOriginalFormatKey(key('Backspace', { shiftKey: true }), makeHost());
    expect(cmd.insertHivelyRow).not.toHaveBeenCalled();
    expect(cmd.deleteHivelyRow).not.toHaveBeenCalled();
  });

  it('Right Alt plays the song, Right Amiga plays the position, Ctrl+S saves', () => {
    handleOriginalFormatKey(key('Alt', { code: 'AltRight', altKey: true }), makeHost());
    handleOriginalFormatKey(key('Meta', { code: 'MetaRight', metaKey: true }), makeHost());
    handleOriginalFormatKey(key('s', { ctrlKey: true }), makeHost());
    expect(cmd.playSong).toHaveBeenCalledTimes(1);
    expect(cmd.playPattern).toHaveBeenCalledTimes(1);
    expect(cmd.saveSong).toHaveBeenCalledTimes(1);
  });

  it('the dry run claims keys without acting; notes and left Alt are not claimed; global scheme claims nothing', () => {
    expect(handleOriginalFormatKey(key('F2'), null, true)).toBe(true);
    expect(useEditorStore.getState().currentOctave).toBe(3);
    expect(handleOriginalFormatKey(key('q'), null, true)).toBe(false);
    expect(handleOriginalFormatKey(key('Alt', { code: 'AltLeft', altKey: true }), null, true)).toBe(false);
    scheme.id = 'fasttracker2';
    expect(handleOriginalFormatKey(key('F1'), makeHost())).toBe(false);
  });
});

describe('HivelyTracker track buffer', () => {
  it('copies, cuts and pastes a whole native track', async () => {
    const edit = await vi.importActual<typeof import('@/components/hively/hivelyEdit')>('@/components/hively/hivelyEdit');
    const step = (note: number) => ({ note, instrument: note ? 1 : 0, fx: 0, fxParam: 0, fxb: 0, fxbParam: 0 });
    useFormatStore.setState({
      hivelyNative: { channels: 4, positions: [], tracks: [{ steps: [step(13), step(0), step(25)] }, { steps: [step(0), step(0), step(0)] }] } as unknown as HivelyNativeData,
    });
    edit.copyHivelyTrack(0, true);
    expect(useFormatStore.getState().hivelyNative!.tracks[0].steps.map((s) => s.note)).toEqual([0, 0, 0]);
    edit.pasteHivelyTrack(1);
    expect(useFormatStore.getState().hivelyNative!.tracks[1].steps.map((s) => s.note)).toEqual([13, 0, 25]);
  });
});
