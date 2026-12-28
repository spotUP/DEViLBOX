/**
 * Owner 2026-12-27: Mixer, Dub Deck and the knob bank open the same way. One
 * panel at a time in one place, opening one replaces the other, the dub bus is a
 * light on the Dub Deck button and closing the panel does not stop it, and
 * neither panel goes fullscreen by itself.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { DubDeckStrip } from '@components/dub/DubDeckStrip';
import { MixerDock } from '@components/mixer/MixerPanel';
import { useDrumPadStore } from '@stores/useDrumPadStore';
import { useUIStore } from '@stores/useUIStore';

// The deck wires the audio bus on mount; happy-dom has no AudioContext.
vi.mock('@hooks/drumpad/useMIDIPadRouting', () => {
  const stub: unknown = new Proxy(function () {}, { get: () => stub, apply: () => stub });
  return { ensureDrumPadEngine: () => stub };
});

const Panels = () => (<><DubDeckStrip /><MixerDock /></>);
const mixerShown = () => screen.queryByText('Add Group') !== null;
const deckShown = () => screen.queryByRole('tab', { name: /perform/i }) !== null;

describe('the bottom panels of the tracker', () => {
  beforeAll(() => {
    globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
  });
  beforeEach(() => act(() => {
    useUIStore.setState({ bottomPanel: null, editorFullscreen: false });
    useDrumPadStore.getState().setDubBus({ enabled: false });
  }));
  afterEach(cleanup);

  it('shows one at a time: opening one closes the other', () => {
    render(<Panels />);
    expect([mixerShown(), deckShown()]).toEqual([false, false]);
    act(() => useUIStore.getState().toggleBottomPanel('mixer'));
    expect([mixerShown(), deckShown()]).toEqual([true, false]);
    act(() => useUIStore.getState().toggleBottomPanel('dub'));
    expect([mixerShown(), deckShown()]).toEqual([false, true]);
    act(() => useUIStore.getState().toggleBottomPanel('knobs'));
    expect([mixerShown(), deckShown()]).toEqual([false, false]);
    expect(useUIStore.getState().bottomPanel).toBe('knobs');
  });

  it('closes with the same close button, and closing one that is not open leaves the open one alone', () => {
    render(<Panels />);
    act(() => useUIStore.getState().toggleBottomPanel('mixer'));
    act(() => useUIStore.getState().setBottomPanelOpen('dub', false));
    expect(mixerShown()).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Close the mixer' }));
    expect(mixerShown()).toBe(false);
    act(() => useUIStore.getState().toggleBottomPanel('dub'));
    fireEvent.click(screen.getByRole('button', { name: 'Close Dub Deck' }));
    expect(useUIStore.getState().bottomPanel).toBeNull();
  });

  it('leaves the dub bus on when the Dub Deck closes, with the deck still mounted', () => {
    const { container } = render(<Panels />);
    act(() => useUIStore.getState().toggleBottomPanel('dub'));
    act(() => { useDrumPadStore.getState().setDubBus({ enabled: true }); });
    fireEvent.click(screen.getByRole('button', { name: 'Close Dub Deck' }));
    expect(deckShown()).toBe(false);
    expect(useDrumPadStore.getState().dubBus.enabled).toBe(true);
    act(() => useUIStore.getState().toggleBottomPanel('mixer'));
    expect(useDrumPadStore.getState().dubBus.enabled).toBe(true);
    expect(container.firstElementChild, 'the strip itself stays mounted').not.toBeNull();
  });

  it('never switches editor fullscreen on', async () => {
    render(<Panels />);
    for (const panel of ['dub', 'mixer', 'dub'] as const) {
      act(() => useUIStore.getState().toggleBottomPanel(panel));
      await act(async () => { await new Promise((r) => requestAnimationFrame(() => r(null))); });
      expect(useUIStore.getState().editorFullscreen).toBe(false);
    }
  });
});
