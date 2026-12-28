/**
 * Up Rough Ting, the drawn box: Live loop, Chop to Pads, Bounce to Pad and Note Repeat by its own keys, a key pressed again
 * doing its second function, and the display marks of the pattern, undo, compressor, synth pad, loop, stretch and channels.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

const engine = vi.hoisted(() => ({ attack: vi.fn(), release: vi.fn(), synth: undefined as unknown }));
vi.mock('@engine/ToneEngine', () => ({
  getToneEngine: () => ({
    ensureInstrumentReady: async () => {}, triggerNoteAttack: engine.attack, triggerNoteRelease: engine.release,
    getInstrument: () => engine.synth, instruments: new Map(), invalidateInstrument: () => {},
  }),
}));
// the print needs the wasm core: here it is four frames
vi.mock('@engine/upRoughTing/upRoughTingBounce', async (actual) => ({
  ...(await actual<typeof import('@engine/upRoughTing/upRoughTingBounce')>()),
  tingOfflineHost: async () => ({}),
  printTingPad: async () => ({ rate: 22050, channels: 1 as const, frames: new Int16Array(4), amplitude: 200, pan: 0 }),
}));

import { useInstrumentStore } from '@stores/useInstrumentStore';
import { useHistoryStore } from '@stores/useHistoryStore';
import { useTrackerStore } from '@stores/useTrackerStore';
import { useTransportStore } from '@stores/useTransportStore';
import { useUpRoughTingStore } from '@stores/useUpRoughTingStore';
import type { InstrumentConfig } from '@typedefs/instrument';
import type { UpRoughTingConfig } from '@engine/upRoughTing/upRoughTingParams';
import { UpRoughTingPanel } from '../up-rough-ting/UpRoughTingPanel';

const ID = 1;
const SOUND = { number: 1, name: 'one', rate: 22050, channels: 1 as const, pcm: btoa('\0'.repeat(300)) };
const STEREO = { number: 2, name: 'two', rate: 22050, channels: 2 as const, pcm: btoa('\0'.repeat(400)) };
const stored = () => useInstrumentStore.getState().instruments.find((i) => i.id === ID)!.upRoughTing!;
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const slider = (name: RegExp) => screen.getByRole('slider', { name });
/** The display text without its line breaks. */
const text = (): string => (screen.getByRole('status', { name: 'Display' }).textContent ?? '').replace(/\s+/g, '');
const lit = (mark: string): boolean => document.querySelector(`[data-mark="${mark}"]`)!.getAttribute('data-lit') === 'true';
const kit = (upRoughTing: UpRoughTingConfig): void => {
  const instrument = { id: ID, name: 'Ting', type: 'synth', synthType: 'UpRoughTing', effects: [], volume: 0, pan: 0, upRoughTing };
  useInstrumentStore.setState({ instruments: [instrument as unknown as InstrumentConfig], currentInstrumentId: ID });
};

/** What the panel uses of the synth. The core takes every live command. */
const fakeSynth = () => {
  const synth = {
    sounding: [0, 0, 0, 0] as readonly number[], waiting: [0, 0, 0, 0] as readonly number[], watchers: new Set<() => void>(), liveState: 0 as 0 | 1 | 2 | 3,
    applyConfig: vi.fn(), triggerAttack: vi.fn(), songAttack: vi.fn(), releaseNote: vi.fn(), triggerRelease: vi.fn(),
    punch: vi.fn<(punch: number, pressure: number) => void>(), liveWindow: vi.fn<(window: { size?: number; start?: number }) => void>(),
    live: vi.fn((state: 0 | 1 | 2) => { synth.liveState = state; }),
  };
  engine.synth = synth;
  return synth;
};

beforeEach(() => {
  localStorage.setItem('devilbox.upRoughTing.view.v1', 'hardware');
  kit({ pad: { 0: { sound: 1 } }, sounds: [SOUND] });
  useUpRoughTingStore.setState({ pads: {}, packs: {} });
  useHistoryStore.setState({ undoStack: [], redoStack: [] });
});
afterEach(() => { cleanup(); vi.clearAllMocks(); engine.synth = undefined; localStorage.clear(); });

describe('Up Rough Ting box: the keys reach what the desktop view does', () => {
  it('Loop: Plus catches the last bar, Minus leaves on the bar, Loop again leaves now, the knobs set length and start, and the loop mark follows the synth', () => {
    const synth = fakeSynth();
    render(<UpRoughTingPanel instrumentId={ID} />);
    press('Loop');
    expect(synth.live).not.toHaveBeenCalled(); // the first press only opens the mode
    expect([lit('loop'), text()]).toEqual([false, expect.stringContaining('LiveloopOff')]);
    press('Plus');
    expect([synth.live.mock.calls, lit('loop'), text()]).toEqual([[[1]], true, expect.stringContaining('LiveloopPlaying')]);
    press('Minus');
    expect([synth.live.mock.calls, lit('loop')]).toEqual([[[1], [2]], true]);
    press('Loop');
    expect([synth.live.mock.calls, lit('loop')]).toEqual([[[1], [2], [0]], false]);
    fireEvent.keyDown(slider(/^Knob X: Length/), { key: 'End' });
    fireEvent.keyDown(slider(/^Knob Y: Start/), { key: 'ArrowUp' });
    const windows = synth.liveWindow.mock.calls.map(([window]) => window);
    expect(windows.some((w) => (w.size ?? 0) > 0)).toBe(true);
    expect(windows.some((w) => (w.start ?? 0) > 0)).toBe(true);
    expect(stored()).toEqual({ pad: { 0: { sound: 1 } }, sounds: [SOUND] }); // the live loop is not a value of the kit
  });

  it('Chop: Minus and Plus choose the parts, Chop again fills the pads in one undo step, and the undo mark lights', () => {
    render(<UpRoughTingPanel instrumentId={ID} />);
    press('Chop');
    expect([text(), lit('undo')]).toEqual([expect.stringContaining('4parts'), false]);
    press('Plus');
    expect(text()).toContain('8parts');
    press('Minus'); press('Minus');
    expect(text()).toContain('4parts');
    expect(stored().pad).toEqual({ 0: { sound: 1 } });
    press('Chop');
    // the sound is 150 frames
    expect(stored().pad).toEqual({
      0: { sound: 1 }, 1: { sound: 1, trimStart: 0, trimLength: 37 }, 2: { sound: 1, trimStart: 37, trimLength: 37 },
      3: { sound: 1, trimStart: 74, trimLength: 37 }, 4: { sound: 1, trimStart: 111, trimLength: 39 },
    });
    expect([useHistoryStore.getState().undoStack.length, lit('undo')]).toEqual([1, true]);
    act(() => useTrackerStore.getState().undoEdit());
    expect([stored().pad, lit('undo')]).toEqual([{ 0: { sound: 1 } }, false]);
  });

  it('Commit: the first press changes nothing, Commit again prints the pad to the first empty pad in one undo step', async () => {
    render(<UpRoughTingPanel instrumentId={ID} />);
    press('Commit');
    expect(text()).toContain('Commitagain');
    expect(stored().sounds).toHaveLength(1);
    press('Commit');
    await waitFor(() => expect(stored().sounds).toHaveLength(2));
    expect(stored().sounds![1].name).toMatch(/^Bounce of /);
    expect(stored().pad![1]).toMatchObject({ sound: stored().sounds![1].number, amplitude: 200 });
    expect([useHistoryStore.getState().undoStack.length, lit('undo')]).toEqual([1, true]);
  });

  it('Timing: Minus and Plus choose the Timing, Timing again switches Note Repeat, and a held pad repeats only while it is on', async () => {
    useTransportStore.setState({ bpm: 120, isPlaying: false });
    render(<UpRoughTingPanel instrumentId={ID} />);
    const pad = screen.getByRole('button', { name: 'Pad Dot' });
    const held = async (ms: number): Promise<number> => {
      engine.attack.mockClear();
      fireEvent.pointerDown(pad);
      await act(async () => { await new Promise((done) => setTimeout(done, ms)); });
      fireEvent.pointerUp(pad);
      return engine.attack.mock.calls.length;
    };
    press('Timing');
    expect(text()).toContain('NoteRepeatOffTimingSixteenth');
    press('Plus'); press('Plus'); press('Plus'); // stays on the last Timing
    expect(text()).toContain('TimingThirty-second');
    expect(await held(300)).toBe(1); // Note Repeat is off: one note
    press('Timing');
    expect(text()).toContain('NoteRepeatOnTimingThirty-second');
    expect(await held(300)).toBeGreaterThanOrEqual(3); // Thirty-second at 120 BPM: every 62.5 ms
    press('Timing');
    expect(text()).toContain('NoteRepeatOff');
    expect(await held(300)).toBe(1);
  });
});

describe('Up Rough Ting box: the display marks', () => {
  const marks = (): Record<string, boolean> => Object.fromEntries(['synthPad', 'stretch', 'compressor', 'channelOne', 'channelTwo'].map((m) => [m, lit(m)]));
  const none = { synthPad: false, stretch: false, compressor: false, channelOne: false, channelTwo: false };

  it('a mono sample lights one ring, a stereo sample both, a synth pad the synth mark and no ring, an empty pad none', () => {
    kit({ pad: { 0: { sound: 1 }, 1: { sound: 2 }, 2: { source: 1, synthPreset: 1 } }, sounds: [SOUND, STEREO] });
    useUpRoughTingStore.setState({ pads: { [ID]: 0 }, packs: {} });
    render(<UpRoughTingPanel instrumentId={ID} />);
    expect(marks()).toEqual({ ...none, channelOne: true });
    act(() => useUpRoughTingStore.setState({ pads: { [ID]: 1 } }));
    expect(marks()).toEqual({ ...none, channelOne: true, channelTwo: true });
    act(() => useUpRoughTingStore.setState({ pads: { [ID]: 2 } }));
    expect(marks()).toEqual({ ...none, synthPad: true });
    act(() => useUpRoughTingStore.setState({ pads: { [ID]: 3 } }));
    expect(marks()).toEqual(none);
  });

  it('a sample stretched to the tempo or to bars lights the stretch mark, reversed does not, and the Master Compressor Drive lights the compressor mark', () => {
    for (const [timeMode, stretch] of [[0, false], [1, true], [2, true], [3, false]] as const) {
      kit({ pad: { 0: { sound: 1, timeMode } }, sounds: [SOUND] });
      render(<UpRoughTingPanel instrumentId={ID} />);
      expect(marks()).toEqual({ ...none, channelOne: true, stretch });
      cleanup();
    }
    kit({ pad: { 0: { sound: 1 } }, sounds: [SOUND], master: { 0: { masterDrive: 1 } } });
    render(<UpRoughTingPanel instrumentId={ID} />);
    expect(marks()).toEqual({ ...none, channelOne: true, compressor: true });
  });

  it('the empty pattern mark is lit until the open pattern holds a note', () => {
    render(<UpRoughTingPanel instrumentId={ID} />);
    const { patterns, currentPatternIndex } = useTrackerStore.getState();
    const before = patterns;
    try {
      act(() => useTrackerStore.setState({ patterns: patterns.map((p, i) => (i !== currentPatternIndex ? p : { ...p, channels: p.channels.map((c) => ({ ...c, rows: c.rows.map((r) => ({ ...r, note: 0 })) })) })) }));
      expect(lit('emptyPattern')).toBe(true);
      act(() => useTrackerStore.setState({ patterns: useTrackerStore.getState().patterns.map((p, i) => (i !== currentPatternIndex ? p : { ...p, channels: p.channels.map((c, n) => ({ ...c, rows: c.rows.map((r, row) => (n || row ? r : { ...r, note: 49 })) })) })) }));
      expect(lit('emptyPattern')).toBe(false);
    } finally { act(() => useTrackerStore.setState({ patterns: before })); }
  });
});
