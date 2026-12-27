/** In the drum pad view the T key plays pad 13 and leaves push to talk alone; in other views it still talks. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, renderHook } from '@testing-library/react';
import { useUIStore } from '@stores/useUIStore';
import { useDrumPadStore } from '@/stores/useDrumPadStore';
import { useVocoderStore } from '@/stores/useVocoderStore';
import { destroyKeyboardRouter, initKeyboardRouter } from '@/engine/keyboard/KeyboardRouter';
import { useGlobalKeyboardHandler } from '@hooks/useGlobalKeyboardHandler';
import { useDrumPadKeyboard } from '../useDrumPadKeyboard';

const T = { key: 't', code: 'KeyT' };
const talking = () => useVocoderStore.getState().pttActive;
const down = vi.fn();
const up = vi.fn();
let pad: HTMLElement;

beforeEach(() => {
  vi.clearAllMocks();
  useUIStore.setState({ modalOpen: null, openModalCount: 0 });
  useVocoderStore.setState({ pttActive: false });
  pad = document.createElement('button');
  pad.dataset.padId = String(useDrumPadStore.getState().getCurrentBankPads()[12].id);
  pad.addEventListener('pointerdown', down);
  pad.addEventListener('pointerup', up);
  document.body.appendChild(pad);
  initKeyboardRouter();
  renderHook(() => { useGlobalKeyboardHandler(); useDrumPadKeyboard(); });
});
afterEach(() => { cleanup(); destroyKeyboardRouter(); pad.remove(); });

describe('the T key', () => {
  it('plays only pad 13 in the drum pad view', () => {
    useUIStore.setState({ activeView: 'drumpad' });
    fireEvent.keyDown(document.body, T);
    expect(down).toHaveBeenCalledTimes(1);
    expect(talking()).toBe(false);
    fireEvent.keyUp(document.body, T);
    expect(up).toHaveBeenCalledTimes(1);
  });

  it('does not end push to talk held by a talk pad or MIDI button', () => {
    useUIStore.setState({ activeView: 'drumpad' });
    act(() => useVocoderStore.getState().setPTT(true));
    fireEvent.keyDown(document.body, T);
    fireEvent.keyUp(document.body, T);
    expect(talking()).toBe(true);
  });

  it.each(['dj', 'vj', 'launcher'] as const)('talks while held in the %s view', (activeView) => {
    useUIStore.setState({ activeView });
    fireEvent.keyDown(document.body, T);
    expect(talking()).toBe(true);
    expect(down).not.toHaveBeenCalled();
    fireEvent.keyUp(document.body, T);
    expect(talking()).toBe(false);
  });

  it('ends push to talk when it comes up after a switch to the drum pad view', () => {
    useUIStore.setState({ activeView: 'launcher' });
    fireEvent.keyDown(document.body, T);
    act(() => useUIStore.setState({ activeView: 'drumpad' }));
    fireEvent.keyUp(document.body, T);
    expect(talking()).toBe(false);
  });
});
