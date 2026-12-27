/** A note, a hold command, push to talk or the DJ nudge hung when its key came up in another window or tab. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, renderHook } from '@testing-library/react';

const engine = vi.hoisted(() => ({ triggerNoteAttack: vi.fn(), triggerPolyNoteAttack: vi.fn(), releaseNote: vi.fn(), triggerPolyNoteRelease: vi.fn() }));
vi.mock('@engine/ToneEngine', async (original) => ({ ...(await original<object>()), getToneEngine: () => engine }));
const nudge = vi.hoisted(() => ({ hold: vi.fn(), release: vi.fn() }));
vi.mock('@/engine/dj/DJActions', async (original) => ({ ...(await original<object>()), holdNudgeDeck: nudge.hold, releaseNudgeDeck: nudge.release }));
vi.mock('@/engine/dj/DJEngine', async (original) => ({ ...(await original<object>()), getDJEngine: () => ({}) }));

import { useCursorStore, useInstrumentStore, useTrackerStore, useTransportStore } from '@stores';
import { useEditorStore } from '@stores/useEditorStore';
import { useSettingsStore } from '@stores/useSettingsStore';
import { useUIStore } from '@stores/useUIStore';
import { useVocoderStore } from '@/stores/useVocoderStore';
import { SchemeLoader } from '@engine/keyboard/SchemeLoader';
import type { KeyboardScheme } from '@engine/keyboard/types';
import { destroyKeyboardRouter, initKeyboardRouter } from '@/engine/keyboard/KeyboardRouter';
import { getGlobalRegistry, useGlobalKeyboardHandler } from '@hooks/useGlobalKeyboardHandler';
import { useNoteInput } from '@/hooks/tracker/input/useNoteInput';
import { useDJKeyboardHandler } from '@/components/dj/DJKeyboardHandler';

const leave: [string, () => void][] = [
  ['the window loses focus', () => act(() => { window.dispatchEvent(new Event('blur')); })],
  ['the tab is hidden', () => act(() => { document.dispatchEvent(new Event('visibilitychange')); })],
];

beforeEach(() => {
  vi.clearAllMocks();
  useUIStore.setState({ activeView: 'tracker', modalOpen: null, openModalCount: 0 });
  useVocoderStore.setState({ pttActive: false });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe.each(leave)('when %s', (_name, go) => {
  it('every held note key is released, once', () => {
    useTransportStore.setState({ isPlaying: false });
    useSettingsStore.setState({ midiPolyphonic: true });
    useEditorStore.setState({ recordMode: false, currentOctave: 3 });
    useCursorStore.setState((s) => ({ cursor: { ...s.cursor, channelIndex: 0, rowIndex: 0, noteColumnIndex: 0, columnType: 'note' } }));
    useInstrumentStore.setState({ instruments: [{ id: 1, name: 'one', type: 'synth', synthType: 'Synth' }] as never, currentInstrumentId: 1 });
    useTrackerStore.getState().reset();
    const cursorRef = { get current() { return useCursorStore.getState().cursor; } };
    const { result } = renderHook(() => useNoteInput({ cursorRef, selectionRef: { current: null } } as never));
    for (const key of ['z', 'x']) act(() => { result.current.handleKeyDown(new KeyboardEvent('keydown', { key })); });
    const pressed = engine.triggerPolyNoteAttack.mock.calls.map((c) => c[1]);
    expect(new Set(pressed).size).toBe(2);

    go();
    expect(engine.triggerPolyNoteRelease.mock.calls.map((c) => c[1])).toEqual(pressed);
    go();
    act(() => { result.current.handleKeyUp(new KeyboardEvent('keyup', { key: 'z' })); });
    expect(engine.triggerPolyNoteRelease).toHaveBeenCalledTimes(2);
  });

  it('a held command is released', () => {
    vi.spyOn(SchemeLoader.prototype, 'loadScheme').mockResolvedValue({} as KeyboardScheme);
    vi.spyOn(SchemeLoader.prototype, 'getCommand').mockReturnValue('tracker_fader_cut');
    vi.spyOn(getGlobalRegistry(), 'execute').mockReturnValue(true);
    const release = vi.spyOn(getGlobalRegistry(), 'release').mockReturnValue(true);
    renderHook(() => useGlobalKeyboardHandler());
    fireEvent.keyDown(document.body, { key: 'F9', code: 'F9' });
    expect(release).not.toHaveBeenCalled();

    go();
    expect(release.mock.calls).toEqual([['tracker_fader_cut', 'global']]);
  });

  it('push to talk held with T ends, and push to talk held by a pad stays on', () => {
    useUIStore.setState({ activeView: 'launcher' });
    renderHook(() => useGlobalKeyboardHandler());
    fireEvent.keyDown(document.body, { key: 't', code: 'KeyT' });
    expect(useVocoderStore.getState().pttActive).toBe(true);
    go();
    expect(useVocoderStore.getState().pttActive).toBe(false);

    act(() => useVocoderStore.getState().setPTT(true));
    go();
    expect(useVocoderStore.getState().pttActive).toBe(true);
  });

  it('the held DJ nudge ends', () => {
    useUIStore.setState({ activeView: 'dj' });
    initKeyboardRouter();
    const { unmount } = renderHook(() => useDJKeyboardHandler());
    fireEvent.keyDown(document.body, { key: 'ArrowLeft', code: 'ArrowLeft' });
    expect(nudge.hold).toHaveBeenCalledTimes(1);
    go();
    expect(nudge.release).toHaveBeenCalledTimes(1);
    unmount();
    destroyKeyboardRouter();
  });
});
