import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook } from '@testing-library/react';

const A = vi.hoisted(() => ({
  togglePlay: vi.fn(), cueDeck: vi.fn(), setCrossfader: vi.fn(), setDeckSlipEnabled: vi.fn(),
  setDeckRepitchLock: vi.fn(), setDeckKeyLock: vi.fn(), holdNudgeDeck: vi.fn(), releaseNudgeDeck: vi.fn(),
  stepDeckTempo: vi.fn(), setDeckPitch: vi.fn(), setDeckSlipRestart: vi.fn(),
}));
vi.mock('@/engine/dj/DJActions', () => ({
  ...A, nudgeDeck: vi.fn(), setDeckLineLoop: vi.fn(), clearDeckLineLoop: vi.fn(), killAllDecks: vi.fn(), djPanic: vi.fn(),
}));
vi.mock('@/engine/dj/DJEngine', () => ({
  getDJEngine: () => ({ getDeck: () => ({ replayer: { getSongPos: () => 7 } }) }),
}));

import { useUIStore } from '@/stores/useUIStore';
import { useDJStore } from '@/stores/useDJStore';
import { initKeyboardRouter, destroyKeyboardRouter } from '@/engine/keyboard/KeyboardRouter';
import { useDJKeyboardHandler, PITCH_REPEAT_DELAY_MS } from '../DJKeyboardHandler';

const fire = (type: 'keydown' | 'keyup', code: string, init: KeyboardEventInit = {}) =>
  window.dispatchEvent(new KeyboardEvent(type, { bubbles: true, cancelable: true, code, key: code, ...init }));

describe('PT-1210 phase 2 keys on the focus deck', () => {
  let unmount: () => void;
  beforeEach(() => {
    vi.clearAllMocks();
    initKeyboardRouter();
    useUIStore.setState({ activeView: 'dj' });
    useDJStore.getState().setDjFocusDeck('B');
    unmount = renderHook(() => useDJKeyboardHandler()).unmount;
  });
  afterEach(() => {
    unmount();
    destroyKeyboardRouter();
    vi.useRealTimers();
  });

  it('Space plays the focus deck, Shift+Space centres the crossfader', () => {
    fire('keydown', 'Space');
    expect(A.togglePlay).toHaveBeenCalledWith('B');
    fire('keydown', 'Space', { shiftKey: true });
    expect(A.setCrossfader).toHaveBeenCalledWith(0.5);
  });

  it('held nudge: keydown holds, keyup releases, Shift is 6, window blur releases', () => {
    fire('keydown', 'ArrowLeft');
    expect(A.holdNudgeDeck).toHaveBeenCalledWith('B', -1);
    fire('keyup', 'ArrowLeft');
    expect(A.releaseNudgeDeck).toHaveBeenCalledWith('B');
    fire('keydown', 'ArrowRight', { shiftKey: true });
    expect(A.holdNudgeDeck).toHaveBeenLastCalledWith('B', 6);
    A.releaseNudgeDeck.mockClear();
    window.dispatchEvent(new Event('blur'));
    expect(A.releaseNudgeDeck).toHaveBeenCalledWith('B');
  });

  it('Up/Down: one step on press, repeats ignored until 600 ms, fine step is 1/16', () => {
    vi.useFakeTimers();
    fire('keydown', 'ArrowUp');
    fire('keydown', 'ArrowUp', { repeat: true });
    expect(A.stepDeckTempo).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(PITCH_REPEAT_DELAY_MS + 1);
    fire('keydown', 'ArrowUp', { repeat: true });
    expect(A.stepDeckTempo).toHaveBeenCalledTimes(2);
    expect(A.stepDeckTempo).toHaveBeenLastCalledWith('B', 1);
    fire('keydown', 'ArrowDown', { shiftKey: true });
    expect(A.stepDeckTempo).toHaveBeenLastCalledWith('B', -1 / 16);
    expect(16 * (1 / 16)).toBe(1);
  });

  it('Delete resets pitch, Tab toggles key lock, Backspace toggles repitch lock', () => {
    fire('keydown', 'Delete');
    expect(A.setDeckPitch).toHaveBeenCalledWith('B', 0);
    fire('keydown', 'Tab');
    expect(A.setDeckKeyLock).toHaveBeenCalledWith('B', true);
    fire('keydown', 'Backspace');
    expect(A.setDeckRepitchLock).toHaveBeenCalledWith('B', true);
  });

  it('F1 restart, F2 slip restart, F3 cue set, F4 slip; Shift+F1/F2 stay headphone cue', () => {
    useDJStore.getState().setDeckCuePoint('B', 3);
    fire('keydown', 'F1');
    expect(A.cueDeck).toHaveBeenCalledWith('B', 3);
    fire('keydown', 'F2');
    expect(A.setDeckSlipRestart).toHaveBeenCalledWith('B', true);
    fire('keydown', 'F3');
    expect(useDJStore.getState().decks.B.cuePoint).toBe(7);
    fire('keydown', 'F4');
    expect(A.setDeckSlipEnabled).toHaveBeenCalledWith('B', true);
    fire('keydown', 'F1', { shiftKey: true });
    expect(useDJStore.getState().decks.A.pflEnabled).toBe(true);
    expect(A.cueDeck).toHaveBeenCalledTimes(1);
  });
});
