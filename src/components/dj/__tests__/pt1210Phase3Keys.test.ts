import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook } from '@testing-library/react';

const A = vi.hoisted(() => ({
  setDeckLineLoop: vi.fn(), clearDeckLineLoop: vi.fn(), cycleDeckPatternLoop: vi.fn(),
  stepDeckSongPos: vi.fn(), moveDeckRows: vi.fn(),
}));
vi.mock('@/engine/dj/DJActions', () => ({
  ...A, togglePlay: vi.fn(), cueDeck: vi.fn(), setCrossfader: vi.fn(), setDeckSlipEnabled: vi.fn(),
  setDeckRepitchLock: vi.fn(), setDeckKeyLock: vi.fn(), holdNudgeDeck: vi.fn(), releaseNudgeDeck: vi.fn(),
  stepDeckTempo: vi.fn(), setDeckPitch: vi.fn(), setDeckSlipRestart: vi.fn(),
  nudgeDeck: vi.fn(), killAllDecks: vi.fn(), djPanic: vi.fn(),
}));
const hot = vi.hoisted(() => ({ triggerHotCue: vi.fn() }));
vi.mock('@/engine/dj/DJBeatJump', () => ({ beatJump: vi.fn(), activateSeratoLoop: vi.fn(), ...hot }));
vi.mock('@/engine/dj/DJEngine', () => ({ getDJEngine: () => ({ getDeck: () => ({ replayer: { getSongPos: () => 7 } }) }) }));

import { useUIStore } from '@/stores/useUIStore';
import { useDJStore } from '@/stores/useDJStore';
import { initKeyboardRouter, destroyKeyboardRouter } from '@/engine/keyboard/KeyboardRouter';
import { useDJKeyboardHandler } from '../DJKeyboardHandler';

const fire = (code: string, init: KeyboardEventInit = {}) => {
  const e = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, code, key: code, ...init });
  window.dispatchEvent(e);
  return e;
};
const deckB = () => useDJStore.getState().decks.B;

describe('PT-1210 phase 3 keys on the focus deck', () => {
  let unmount: () => void;
  beforeEach(() => {
    vi.clearAllMocks();
    initKeyboardRouter();
    useUIStore.setState({ activeView: 'dj' });
    const s = useDJStore.getState();
    s.setDjFocusDeck('B');
    s.setDeckLoop('B', 'off', false);
    s.setDeckLoopSize('B', 4);
    s.setDeckState('B', { totalPositions: 10, cuePoint: 3 });
    unmount = renderHook(() => useDJKeyboardHandler()).unmount;
  });
  afterEach(() => { unmount(); destroyKeyboardRouter(); });

  it('P3-LINE-LOOP: F5 toggles the line loop on the focus deck', () => {
    fire('F5');
    expect(A.setDeckLineLoop).toHaveBeenCalledWith('B', 4);
    expect(deckB().loopActive).toBe(true);
    fire('F5');
    expect(A.clearDeckLineLoop).toHaveBeenCalledWith('B');
    expect(deckB().loopActive).toBe(false);
  });

  it('P3-LOOP-HALF: F6 halves the loop size, minimum 1', () => {
    fire('F6'); expect(deckB().lineLoopSize).toBe(2);
    fire('F6'); fire('F6'); expect(deckB().lineLoopSize).toBe(1);
  });

  it('P3-LOOP-DOUBLE: F7 doubles the loop size, maximum 32', () => {
    for (let n = 0; n < 5; n++) fire('F7');
    expect(deckB().lineLoopSize).toBe(32);
  });

  it('P3-PATTERN-LOOP: F10 cycles the pattern loop on the focus deck', () => {
    fire('F10');
    expect(A.cycleDeckPatternLoop).toHaveBeenCalledWith('B');
  });

  it('P3-PAT-NEXT / P3-PAT-PREV: = and - step the song position', () => {
    fire('Equal'); expect(A.stepDeckSongPos).toHaveBeenLastCalledWith('B', 1);
    fire('Minus'); expect(A.stepDeckSongPos).toHaveBeenLastCalledWith('B', -1);
  });

  it('P3-MOVE-LOOP: Shift+= and Shift+- move by the loop size in rows', () => {
    fire('Equal', { shiftKey: true }); expect(A.moveDeckRows).toHaveBeenLastCalledWith('B', 4);
    fire('Minus', { shiftKey: true }); expect(A.moveDeckRows).toHaveBeenLastCalledWith('B', -4);
  });

  it('P3-CUE-MOVE: Ctrl+= and Ctrl+- move the cue pattern and stop the browser zoom', () => {
    expect(fire('Equal', { ctrlKey: true }).defaultPrevented).toBe(true);
    expect(deckB().cuePoint).toBe(4);
    expect(fire('Minus', { ctrlKey: true }).defaultPrevented).toBe(true);
    fire('Minus', { ctrlKey: true });
    expect(deckB().cuePoint).toBe(2);
  });

  it('displaced keys: hot cues on Alt+F5..F12, deck B all channels on 6', () => {
    fire('F5', { altKey: true }); expect(hot.triggerHotCue).toHaveBeenLastCalledWith('A', 0);
    fire('F8', { altKey: true, shiftKey: true }); expect(hot.triggerHotCue).toHaveBeenLastCalledWith('A', 7);
    fire('F9', { altKey: true }); expect(hot.triggerHotCue).toHaveBeenLastCalledWith('B', 0);
    fire('F10', { altKey: true }); expect(hot.triggerHotCue).toHaveBeenLastCalledWith('B', 1);
    expect(A.cycleDeckPatternLoop).not.toHaveBeenCalled();
    useDJStore.getState().setAllDeckChannels('B', false);
    fire('Digit6');
    expect(deckB().channelMask).toBe(0xFFFF);
  });
});
