import { describe, it, expect, vi, beforeEach } from 'vitest';

const gt = vi.hoisted(() => ({
  gtCopy: vi.fn(), gtPaste: vi.fn(), gtDelete: vi.fn(), gtTranspose: vi.fn(),
  gtInsertRow: vi.fn(), gtDeleteRow: vi.fn(), gtInterpolate: vi.fn(),
  play: vi.fn(), stop: vi.fn(), setMuteMask: vi.fn(),
}));
vi.mock('@/engine/keyboard/commands/transport', () => ({ playSong: vi.fn(), playPattern: vi.fn(), stopPlayback: vi.fn() }));
vi.mock('@/engine/keyboard/commands/playFromCursor', () => ({ playFromCursor: vi.fn() }));
vi.mock('@/engine/keyboard/commands/file', () => ({ saveSong: vi.fn() }));
vi.mock('@/engine/keyboard/commands/channel', () => ({ soloChannel: vi.fn(), unmuteAll: vi.fn() }));
vi.mock('@/components/gtultra/GTBlockOperations', () => ({
  gtCopy: gt.gtCopy, gtPaste: gt.gtPaste, gtDelete: gt.gtDelete, gtTranspose: gt.gtTranspose,
  gtInsertRow: gt.gtInsertRow, gtDeleteRow: gt.gtDeleteRow, gtInterpolate: gt.gtInterpolate,
}));
vi.mock('tone', async (orig) => ({ ...(await orig<object>()), getContext: () => ({ rawContext: { state: 'running', resume: vi.fn() } }) }));
const routing = vi.hoisted(() => ({ registerLoadedSongEngine: vi.fn() }));
vi.mock('@engine/replayer/NativeEngineRouting', () => routing);
const scheme = vi.hoisted(() => ({ id: 'goattracker' }));
vi.mock('@hooks/useEffectiveKeyScheme', () => ({ getEffectiveKeyScheme: () => scheme.id }));

import { handleOriginalFormatKey } from '../originalFormatKeys';
import { useGTUltraStore } from '@/stores/useGTUltraStore';

const key = (k: string, opts: KeyboardEventInit = {}) => new KeyboardEvent('keydown', { key: k, ...opts });
const letter = (c: string, opts: KeyboardEventInit = {}) => key(opts.shiftKey ? c.toUpperCase() : c, { code: `Key${c.toUpperCase()}`, ...opts });

type GTState = ReturnType<typeof useGTUltraStore.getState>;

describe('GoatTracker original keys', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    scheme.id = 'goattracker';
    useGTUltraStore.setState({
      engine: { song: 0, play: gt.play, stop: gt.stop, setMuteMask: gt.setMuteMask } as unknown as GTState['engine'],
      recordMode: false, mutedChannels: new Set<number>(), playing: false, followPlay: false,
      playbackPos: { ...useGTUltraStore.getState().playbackPos, position: 4 },
      cursor: { ...useGTUltraStore.getState().cursor, channel: 1 },
    });
  });

  it('F1 plays from the song start, F2 from the pattern start; Shift/Ctrl turns follow on', async () => {
    // Playing at position 4 of subsong 2: F1 restarts that subsong at order position 0, row 0
    useGTUltraStore.setState({ playing: true, engine: { ...useGTUltraStore.getState().engine, song: 2 } as GTState['engine'] });
    expect(handleOriginalFormatKey(key('F1'), null)).toBe(true);
    await vi.waitFor(() => expect(gt.play).toHaveBeenLastCalledWith(2, 0, 0));
    // Through the shared start path (gtUltraPlay), as the toolbar Play: engine registered, context resumed
    expect(routing.registerLoadedSongEngine).toHaveBeenCalled();
    expect(useGTUltraStore.getState().followPlay).toBe(false);
    expect(useGTUltraStore.getState().playing).toBe(true);
    handleOriginalFormatKey(key('F2', { shiftKey: true }), null);
    await vi.waitFor(() => expect(gt.play).toHaveBeenLastCalledWith(2, 4, 0));
    expect(useGTUltraStore.getState().followPlay).toBe(true);
  });

  it('F4 stops; Shift+F4 mutes the cursor channel', () => {
    useGTUltraStore.setState({ playing: true });
    handleOriginalFormatKey(key('F4'), null);
    expect(gt.stop).toHaveBeenCalled();
    expect(useGTUltraStore.getState().playing).toBe(false);
    handleOriginalFormatKey(key('F4', { shiftKey: true }), null);
    expect([...useGTUltraStore.getState().mutedChannels]).toEqual([1]);
    expect(gt.stop).toHaveBeenCalledTimes(1);
  });

  it('Space toggles record mode and never plays', () => {
    handleOriginalFormatKey(key(' '), null);
    expect(useGTUltraStore.getState().recordMode).toBe(true);
    handleOriginalFormatKey(key(' '), null);
    expect(useGTUltraStore.getState().recordMode).toBe(false);
    expect(gt.play).not.toHaveBeenCalled();
    expect(gt.stop).not.toHaveBeenCalled();
  });

  it('Insert inserts and Delete deletes a row', () => {
    handleOriginalFormatKey(key('Insert'), null);
    handleOriginalFormatKey(key('Delete'), null);
    expect(gt.gtInsertRow).toHaveBeenCalledTimes(1);
    expect(gt.gtDeleteRow).toHaveBeenCalledTimes(1);
  });

  it('Shift Q/A/W/S transpose; Ctrl+A and Ctrl+S stay app keys', () => {
    handleOriginalFormatKey(letter('q', { shiftKey: true }), null);
    handleOriginalFormatKey(letter('a', { shiftKey: true }), null);
    handleOriginalFormatKey(letter('w', { ctrlKey: true }), null);
    handleOriginalFormatKey(letter('s', { shiftKey: true }), null);
    expect(gt.gtTranspose.mock.calls.map((c) => c[0])).toEqual([1, -1, 12, -12]);
    expect(handleOriginalFormatKey(letter('a', { ctrlKey: true }), null, true)).toBe(false);
    expect(handleOriginalFormatKey(letter('s', { ctrlKey: true }), null, true)).toBe(false);
  });

  it('Shift/Ctrl X cuts, C copies, V pastes', () => {
    handleOriginalFormatKey(letter('x', { shiftKey: true }), null);
    expect(gt.gtCopy).toHaveBeenCalledTimes(1);
    expect(gt.gtDelete).toHaveBeenCalledTimes(1);
    handleOriginalFormatKey(letter('c', { ctrlKey: true }), null);
    handleOriginalFormatKey(letter('v', { ctrlKey: true }), null);
    expect(gt.gtCopy).toHaveBeenCalledTimes(2);
    expect(gt.gtPaste).toHaveBeenCalledTimes(1);
  });

  it('dry run claims without acting, and plain letters fall through', () => {
    expect(handleOriginalFormatKey(key('F1'), null, true)).toBe(true);
    expect(gt.play).not.toHaveBeenCalled();
    expect(handleOriginalFormatKey(letter('q'), null, true)).toBe(false);
  });

  it('the global scheme leaves every key alone', () => {
    scheme.id = 'fasttracker2';
    expect(handleOriginalFormatKey(key('F1'), null, true)).toBe(false);
    expect(handleOriginalFormatKey(key(' '), null, true)).toBe(false);
  });
});
