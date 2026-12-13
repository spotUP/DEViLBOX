/**
 * SID Factory II on its original keys (third-party/sidfactory2-src/SIDFactoryII/config.ini Key.ScreenEdit.* and
 * Key.Track.*): the SF2 window listener acts, originalFormatKeys only claims, so the canvas and the global handler
 * step aside and each key acts once. The "Use global keyboard scheme" override hands transport keys back.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';

const transport = vi.hoisted(() => ({ playSong: vi.fn(() => true), stopPlayback: vi.fn(() => true) }));
const file = vi.hoisted(() => ({ saveSong: vi.fn(() => true) }));
vi.mock('@/engine/keyboard/commands/transport', () => ({ playSong: transport.playSong, playPattern: vi.fn(), stopPlayback: transport.stopPlayback }));
vi.mock('@/engine/keyboard/commands/playFromCursor', () => ({ playFromCursor: vi.fn() }));
vi.mock('@/engine/keyboard/commands/file', () => ({ saveSong: file.saveSong }));
vi.mock('@/engine/keyboard/commands/channel', () => ({ soloChannel: vi.fn(), unmuteAll: vi.fn() }));
const scheme = vi.hoisted(() => ({ id: 'sidfactory2' }));
vi.mock('@hooks/useEffectiveKeyScheme', () => ({ getEffectiveKeyScheme: () => scheme.id }));

import { handleOriginalFormatKey } from '../originalFormatKeys';
import { handleSF2KeyDown, isSF2Original } from '@/components/sidfactory2/SF2KeyboardHandler';
import { SCHEME_OWNER, ORIGINAL_SCHEME_LABELS } from '@/lib/tracker/formatModeKeyOwnership';
import { useSF2Store, type SF2SeqEvent } from '@/stores/useSF2Store';

const key = (k: string, opts: KeyboardEventInit = {}) => new KeyboardEvent('keydown', { key: k, ...opts });
const E = (note: number): SF2SeqEvent => ({ note, instrument: 0x80, command: 0x80 });

describe('SID Factory II original keys', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    scheme.id = 'sidfactory2';
    useSF2Store.setState({
      sequences: new Map([[0, [E(1), E(2), E(3), E(4)]]]),
      orderLists: [{ entries: [{ seqIdx: 0, transpose: 0xA0 }], loopIndex: 0, hasLoop: true }],
      orderCursor: 0, trackCount: 1, cursor: { row: 1, channel: 0, column: 2, digit: 0 },
      markStart: null, markEnd: null, undoStack: [], redoStack: [], currentOctave: 3, currentInstrument: 0, editStep: 1,
    });
  });

  it('the SF2 editor owns the sidfactory2 scheme and has an override label', () => {
    expect(SCHEME_OWNER.sidfactory2).toBe('sidfactory2');
    expect(ORIGINAL_SCHEME_LABELS.sidfactory2).toBe('SID Factory II');
    expect(isSF2Original()).toBe(true);
  });

  it('claims F1-F5, Escape, Space, Ctrl+S/P, Insert/Delete/Backspace without acting', () => {
    const claimed = [key('F1'), key('F2'), key('F2', { shiftKey: true }), key('F3'), key('F4'), key('F5'),
      key('F3', { shiftKey: true }), key('F4', { ctrlKey: true }), key('Escape'), key(' '), key(' ', { shiftKey: true }),
      key('s', { ctrlKey: true }), key('p', { ctrlKey: true }), key('Insert'), key('Delete'), key('Backspace')];
    for (const e of claimed) expect(handleOriginalFormatKey(e, null), e.key).toBe(true);
    expect(transport.playSong).not.toHaveBeenCalled();
    expect(file.saveSong).not.toHaveBeenCalled();
    expect(useSF2Store.getState().currentOctave).toBe(3);
    expect(useSF2Store.getState().sequences.get(0)!.map((e) => e.note)).toEqual([1, 2, 3, 4]);
  });

  it('leaves the canvas its cursor keys: note entry, Tab, Shift+arrows, plain arrows', () => {
    for (const e of [key('q'), key('Tab'), key('ArrowDown', { shiftKey: true }), key('ArrowDown')]) {
      expect(handleOriginalFormatKey(e, null), e.key).toBe(false);
    }
  });

  it('the SF2 listener acts on the claimed keys once: F1 plays, F3 octave down, Ctrl+S saves', () => {
    handleSF2KeyDown(key('F1'), true);
    handleSF2KeyDown(key('F3'), true);
    handleSF2KeyDown(key('s', { ctrlKey: true }), true);
    expect(transport.playSong).toHaveBeenCalledTimes(1);
    expect(useSF2Store.getState().currentOctave).toBe(2);
    expect(file.saveSong).toHaveBeenCalledTimes(1);
  });

  it('under the global scheme nothing is claimed and transport keys go back to the global scheme', () => {
    scheme.id = 'fasttracker2';
    expect(isSF2Original()).toBe(false);
    expect(handleOriginalFormatKey(key('F1'), null)).toBe(false);
    expect(handleSF2KeyDown(key('F1'), false)).toBe(false);
    expect(handleSF2KeyDown(key(' '), false)).toBe(false);
    expect(handleSF2KeyDown(key('s', { ctrlKey: true }), false)).toBe(false);
    expect(transport.playSong).not.toHaveBeenCalled();
    // editing keys stay with the SF2 editor
    expect(handleSF2KeyDown(key('Delete'), false)).toBe(true);
    expect(useSF2Store.getState().sequences.get(0)!.map((e) => e.note)).toEqual([1, 3, 4, 0]);
  });
});
