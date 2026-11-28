import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { useUIStore } from '@/stores/useUIStore';
import { useDJStore } from '@/stores/useDJStore';
import {
  initKeyboardRouter,
  destroyKeyboardRouter,
  registerViewHandler,
  registerViewKeyUpHandler,
} from '@/engine/keyboard/KeyboardRouter';
import { djKeyFromEvent } from '../DJKeyboardHandler';

const fire = (type: 'keydown' | 'keyup', init: KeyboardEventInit) =>
  window.dispatchEvent(new KeyboardEvent(type, { bubbles: true, cancelable: true, ...init }));

describe('PT-1210 phase 1: router + code keys + focus deck', () => {
  beforeEach(() => initKeyboardRouter());
  afterEach(() => destroyKeyboardRouter());

  it('maps Shift+Digit1 to "1" by code, not "!"', () => {
    expect(djKeyFromEvent({ code: 'Digit1', key: '!' })).toBe('1');
    expect(djKeyFromEvent({ code: 'KeyQ', key: 'Q' })).toBe('q');
    expect(djKeyFromEvent({ code: 'Home', key: 'Home' })).toBe('home');
  });

  it('delivers ArrowUp repeats to the DJ view only, and keyup to the keyup handler', () => {
    const down = vi.fn(() => true);
    const up = vi.fn(() => true);
    const offDown = registerViewHandler('dj', down);
    const offUp = registerViewKeyUpHandler('dj', up);
    useUIStore.setState({ activeView: 'dj' });
    fire('keydown', { key: 'ArrowUp', code: 'ArrowUp', repeat: true });
    expect(down).toHaveBeenCalledTimes(1);
    fire('keyup', { key: 'ArrowLeft', code: 'ArrowLeft' });
    expect(up).toHaveBeenCalledTimes(1);

    const trackerDown = vi.fn(() => true);
    const offT = registerViewHandler('tracker', trackerDown);
    useUIStore.setState({ activeView: 'tracker' });
    fire('keydown', { key: 'ArrowUp', code: 'ArrowUp', repeat: true });
    expect(trackerDown).not.toHaveBeenCalled();
    offDown(); offUp(); offT();
  });

  it('focus deck defaults to A and is settable', () => {
    expect(useDJStore.getState().djFocusDeck).toBe('A');
    useDJStore.getState().setDjFocusDeck('C');
    expect(useDJStore.getState().djFocusDeck).toBe('C');
    useDJStore.getState().setDjFocusDeck('A');
  });
});
