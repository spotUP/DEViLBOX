/** Up Rough Ting: the live loop plate of the desktop view follows the synth, and the pads of the drawn box punch in effects after Effect pressed twice. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';

const engine = vi.hoisted(() => ({ attack: vi.fn(), release: vi.fn(), synth: undefined as unknown }));
vi.mock('@engine/ToneEngine', () => ({
  getToneEngine: () => ({
    ensureInstrumentReady: async () => {}, triggerNoteAttack: engine.attack, triggerNoteRelease: engine.release,
    getInstrument: () => engine.synth, instruments: new Map(), invalidateInstrument: () => {},
  }),
}));

import { useInstrumentStore } from '@stores/useInstrumentStore';
import { useUpRoughTingStore } from '@stores/useUpRoughTingStore';
import type { InstrumentConfig } from '@typedefs/instrument';
import { UpRoughTingPanel } from '../up-rough-ting/UpRoughTingPanel';
import { TING_LIVE_STATES } from '../up-rough-ting/UpRoughTingDesktop';

const ID = 1;
const VIEW_KEY = 'devilbox.upRoughTing.view.v1';
const SOUND = { number: 1, name: 'one', rate: 22050, channels: 1 as const, pcm: btoa('\0'.repeat(300)) };

/** What the panel uses of the synth. `answer`: the state the core reports after a live command; without it the core has not answered. */
const fakeSynth = (answer?: (state: 0 | 1 | 2) => 0 | 1 | 2 | 3) => {
  const synth = {
    sounding: [0, 0, 0, 0] as readonly number[], waiting: [0, 0, 0, 0] as readonly number[], watchers: new Set<() => void>(), liveState: 0 as 0 | 1 | 2 | 3,
    applyConfig: vi.fn(), triggerAttack: vi.fn(), songAttack: vi.fn(), releaseNote: vi.fn(), triggerRelease: vi.fn(),
    punch: vi.fn<(punch: number, pressure: number) => void>(), liveWindow: vi.fn<(window: { size?: number; start?: number }) => void>(),
    live: vi.fn((state: 0 | 1 | 2) => { if (answer) synth.liveState = answer(state); }),
  };
  engine.synth = synth;
  return synth;
};
const button = (name: RegExp | string): HTMLElement => screen.getByRole('button', { name });
const shown = (): string | null => screen.getByRole('status', { name: /^Live loop: / }).getAttribute('aria-label');

beforeEach(() => {
  const instrument = { id: ID, name: 'Ting', type: 'synth', synthType: 'UpRoughTing', effects: [], volume: 0, pan: 0, upRoughTing: { pad: { 0: { sound: 1 } }, sounds: [SOUND] } };
  useInstrumentStore.setState({ instruments: [instrument as unknown as InstrumentConfig], currentInstrumentId: ID });
  useUpRoughTingStore.setState({ pads: {}, packs: {} });
});
afterEach(() => { cleanup(); vi.clearAllMocks(); engine.synth = undefined; localStorage.clear(); });

describe('Up Rough Ting live loop, desktop view', () => {
  beforeEach(() => { localStorage.setItem(VIEW_KEY, 'desktop'); });

  it('each key sends its own command to the synth', () => {
    const synth = fakeSynth();
    render(<UpRoughTingPanel instrumentId={ID} />);
    fireEvent.click(button(/^Catch the last bar/));
    fireEvent.click(button('Leave the live loop now'));
    fireEvent.click(button('Leave the live loop on the next bar line'));
    expect(synth.live.mock.calls).toEqual([[1], [0], [2]]);
  });

  it('shows the state the synth reports in words, all four, and never the press alone', () => {
    const synth = fakeSynth();
    render(<UpRoughTingPanel instrumentId={ID} />);
    expect(shown()).toBe('Live loop: Off');
    // the core did not take the catch: the plate stays off
    fireEvent.click(button(/^Catch the last bar/));
    expect(shown()).toBe('Live loop: Off');
    expect(button(/^Catch the last bar/).getAttribute('aria-pressed')).toBe('false');
    for (const state of [3, 1, 2, 0] as const) {
      act(() => { synth.liveState = state; for (const tell of synth.watchers) tell(); });
      expect(shown()).toBe(`Live loop: ${TING_LIVE_STATES[state]}`);
      expect(button(/^Catch the last bar/).getAttribute('aria-pressed')).toBe(String(state !== 0));
    }
    expect(new Set(TING_LIVE_STATES).size).toBe(4);
  });

  it('a catch the synth takes shows at once, and leaving shows what the synth says', () => {
    fakeSynth((state) => (state === 1 ? 1 : state === 2 ? 2 : 0));
    render(<UpRoughTingPanel instrumentId={ID} />);
    fireEvent.click(button(/^Catch the last bar/));
    expect(shown()).toBe('Live loop: Playing');
    fireEvent.click(button('Leave the live loop on the next bar line'));
    expect(shown()).toBe('Live loop: Leaving on the next bar');
    fireEvent.click(button('Leave the live loop now'));
    expect(shown()).toBe('Live loop: Off');
  });

  it('the length and start knobs send the window, and a new catch is the whole bar again', () => {
    const synth = fakeSynth((state) => (state === 1 ? 1 : 0));
    render(<UpRoughTingPanel instrumentId={ID} />);
    fireEvent.click(button(/^Catch the last bar/));
    const length = screen.getByRole('slider', { name: /Live loop length/ }), start = screen.getByRole('slider', { name: /Live loop start/ });
    fireEvent.keyDown(length, { key: 'End' });
    expect(synth.liveWindow).toHaveBeenLastCalledWith({ size: 4 });
    fireEvent.keyDown(start, { key: 'End' });
    expect(synth.liveWindow).toHaveBeenLastCalledWith({ start: 255 });
    expect(screen.getByRole('slider', { name: /Live loop length/ }).getAttribute('aria-valuetext') ?? screen.getByRole('slider', { name: /Live loop length/ }).textContent).toContain('1/16 bar');
    fireEvent.click(button('Leave the live loop now'));
    fireEvent.click(button(/^Catch the last bar/));
    expect(screen.getByRole('slider', { name: /Live loop length/ }).getAttribute('aria-valuetext') ?? screen.getByRole('slider', { name: /Live loop length/ }).textContent).toContain('Whole bar');
  });
});

describe('Up Rough Ting punch effects, drawn box', () => {
  beforeEach(() => { localStorage.setItem(VIEW_KEY, 'hardware'); });
  const sent = (synth: ReturnType<typeof fakeSynth>): [number, number][] => synth.punch.mock.calls.map(([p, v]) => [p, v]);
  const arm = (): void => { fireEvent.click(button('Effect')); fireEvent.click(button('Effect')); };

  it('Effect pressed again turns the pads into punch keys: held sends pressure, let go sends 0, and no note plays', () => {
    const synth = fakeSynth();
    render(<UpRoughTingPanel instrumentId={ID} />);
    fireEvent.click(button('Effect'));
    expect(screen.queryByRole('button', { name: /^Pad 7: Stutter/ })).toBeNull();
    fireEvent.click(button('Effect'));
    fireEvent.pointerDown(button(/^Pad 7: Stutter/));
    expect(sent(synth)).toEqual([[0, 64]]);
    fireEvent.pointerUp(button(/^Pad 7: Stutter/));
    expect(sent(synth)).toEqual([[0, 64], [0, 0]]);
    fireEvent.pointerDown(button(/^Pad Dot: Octave Shift/));
    fireEvent.pointerUp(button(/^Pad Dot: Octave Shift/));
    expect(sent(synth).slice(2)).toEqual([[9, 64], [9, 0]]);
    expect(engine.attack).not.toHaveBeenCalled();
    expect(engine.release).not.toHaveBeenCalled();
  });

  it('pads 0 and Enter stay empty', () => {
    const synth = fakeSynth();
    render(<UpRoughTingPanel instrumentId={ID} />);
    arm();
    for (const name of ['Pad 0: no punch effect', 'Pad Enter: no punch effect']) { fireEvent.pointerDown(button(name)); fireEvent.pointerUp(button(name)); }
    expect(synth.punch).not.toHaveBeenCalled();
    expect(engine.attack).not.toHaveBeenCalled();
  });

  it('a lost pointer, a lost window and leaving punch end the punch', () => {
    const synth = fakeSynth();
    render(<UpRoughTingPanel instrumentId={ID} />);
    arm();
    fireEvent.pointerDown(button(/^Pad 4: Low Pass/));
    fireEvent.pointerCancel(button(/^Pad 4: Low Pass/));
    expect(sent(synth)).toEqual([[3, 64], [3, 0]]);
    fireEvent.pointerDown(button(/^Pad 5: High Pass/));
    fireEvent.blur(window);
    expect(sent(synth).slice(2)).toEqual([[4, 64], [4, 0]]);
    fireEvent.pointerDown(button(/^Pad 8: Pitch Fall/));
    fireEvent.click(button('Effect'));
    expect(sent(synth).slice(4)).toEqual([[1, 64], [1, 0]]);
    expect(button('Pad 8')).toBeTruthy();
  });
});
