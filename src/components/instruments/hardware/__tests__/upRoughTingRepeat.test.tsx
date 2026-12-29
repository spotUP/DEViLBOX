/** Note Repeat of Up Rough Ting with Shift: pads that repeat on after they are let go, and with Keys the held keys in press order. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react';

const engine = vi.hoisted(() => ({ attack: vi.fn(), release: vi.fn() }));
vi.mock('@engine/ToneEngine', () => ({
  getToneEngine: () => ({
    ensureInstrumentReady: async () => {}, triggerNoteAttack: engine.attack, triggerNoteRelease: engine.release,
    getInstrument: () => undefined, instruments: new Map(), invalidateInstrument: () => {},
  }),
}));

import { useInstrumentStore } from '@stores/useInstrumentStore';
import { useTransportStore } from '@stores/useTransportStore';
import { useUpRoughTingStore } from '@stores/useUpRoughTingStore';
import type { InstrumentConfig } from '@typedefs/instrument';
import type { UpRoughTingConfig } from '@engine/upRoughTing/upRoughTingParams';
import { UpRoughTingPanel } from '../up-rough-ting/UpRoughTingPanel';
import { useTingRepeat } from '../up-rough-ting/useTingRepeat';

const STEP = 125; // Sixteenth at 120 BPM
const run = (ms: number): void => { act(() => { vi.advanceTimersByTime(ms); }); };

beforeEach(() => { vi.useFakeTimers(); useTransportStore.setState({ bpm: 120, isPlaying: false }); });
afterEach(() => { cleanup(); vi.useRealTimers(); vi.clearAllMocks(); localStorage.clear(); });

/** Every call as pad and + or -, and what sounds by it. */
const repeats = (options?: { latch?: boolean; arpeggio?: boolean }) => {
  const said: string[] = [], down = new Set<number>();
  const play = (pad: number, on: boolean): void => { said.push(`${on ? '+' : '-'}${pad}`); if (on) down.add(pad); else down.delete(pad); };
  const hook = renderHook((p: { on: boolean; latch?: boolean; arpeggio?: boolean }) => useTingRepeat(play, p.on, 3, p), { initialProps: { on: true, ...options } });
  return { ...hook, down, press: (pad: number, on: boolean) => act(() => hook.result.current(pad, on)), take: () => said.splice(0) };
};
const starts = (said: string[]): string => said.filter((s) => s[0] === '+').map((s) => s.slice(1)).join(' ');

describe('Note Repeat latched by Shift', () => {
  it('a pad repeats on after it is let go, beside others, until its next press', () => {
    const r = repeats({ latch: true });
    r.press(3, true); r.press(3, false);
    expect(r.take()).toEqual(['+3']);
    run(2 * STEP);
    expect(r.take()).toEqual(['-3', '+3', '-3', '+3']);
    r.press(5, true); r.press(5, false);
    run(STEP);
    expect(starts(r.take())).toBe('5 3 5');
    r.press(3, true); r.press(3, false);
    run(STEP);
    expect([starts(r.take()), [...r.down]]).toEqual(['5', [5]]);
  });

  it('the Shift key of the keyboard latches the pad it is held for, and only that one; a lost window keeps it', () => {
    const r = repeats();
    fireEvent.keyDown(window, { key: 'Shift', shiftKey: true });
    r.press(3, true); r.press(3, false);
    fireEvent.keyUp(window, { key: 'Shift', shiftKey: false });
    r.press(4, true);
    fireEvent.blur(window);
    r.take();
    run(2 * STEP);
    expect(starts(r.take())).toBe('3 3');
  });

  it('ends when Note Repeat goes off and when the view closes, and leaves nothing sounding', () => {
    const off = repeats({ latch: true });
    off.press(3, true); off.press(3, false);
    off.rerender({ on: false, latch: true });
    run(STEP);
    expect([off.take(), off.down.size]).toEqual([['+3', '-3'], 0]);
    const closed = repeats({ latch: true });
    closed.press(3, true); closed.press(3, false);
    closed.unmount();
    run(STEP);
    expect([closed.take(), closed.down.size]).toEqual([['+3', '-3'], 0]);
  });

  it('without Note Repeat Shift does nothing', () => {
    const r = repeats({ latch: true });
    r.rerender({ on: false, latch: true });
    r.press(3, true); r.press(3, false);
    run(STEP);
    expect(r.take()).toEqual(['+3', '-3']);
  });
});

describe('the arpeggio of Keys', () => {
  it('plays the held keys one at a time in the order they were pressed', () => {
    const r = repeats({ arpeggio: true });
    r.press(9, true); r.press(2, true); r.press(5, true);
    expect(r.take()).toEqual(['+9']);
    run(5 * STEP);
    expect(r.take()).toEqual(['-9', '+2', '-2', '+5', '-5', '+9', '-9', '+2', '-2', '+5']);
  });

  it.each([
    ['the one that sounds', 2, '5 9 5'], ['one before it', 9, '5 2 5'], ['one behind it', 5, '9 2 9'],
  ])('goes on in order when a key is let go: %s', (_, gone, then) => {
    const r = repeats({ arpeggio: true });
    r.press(9, true); r.press(2, true); r.press(5, true);
    run(STEP); // 2 sounds
    r.take();
    r.press(gone, false);
    run(3 * STEP);
    expect(starts(r.take())).toBe(then);
    expect(r.down.size).toBe(1);
    for (const pad of [9, 2, 5]) r.press(pad, false);
    run(2 * STEP);
    expect([starts(r.take()), r.down.size]).toEqual(['', 0]);
  });

  it('one key alone repeats, a latched chord plays on, and Keys off ends it', () => {
    const r = repeats({ arpeggio: true, latch: true });
    r.press(9, true); r.press(9, false);
    run(STEP);
    expect(r.take()).toEqual(['+9', '-9', '+9']);
    r.press(2, true); r.press(2, false);
    run(2 * STEP);
    expect(starts(r.take())).toBe('2 9');
    r.rerender({ on: true, arpeggio: false, latch: true });
    run(STEP);
    expect([starts(r.take()), r.down.size]).toEqual(['', 0]);
  });
});

describe('the box', () => {
  const ID = 1;
  const kit = (upRoughTing: UpRoughTingConfig): void => {
    localStorage.setItem('devilbox.upRoughTing.view.v1', 'hardware');
    useInstrumentStore.setState({ instruments: [{ id: ID, name: 'Ting', type: 'synth', synthType: 'UpRoughTing', effects: [], volume: 0, pan: 0, upRoughTing } as unknown as InstrumentConfig], currentInstrumentId: ID });
    useUpRoughTingStore.setState({ pads: {}, packs: {} });
  };
  const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
  const tap = (name: string): void => { const pad = screen.getByRole('button', { name }); fireEvent.pointerDown(pad); fireEvent.pointerUp(pad); };
  const later = async (ms: number): Promise<void> => { await act(async () => { await vi.advanceTimersByTimeAsync(ms); }); };
  const played = (): string[] => engine.attack.mock.calls.splice(0).map((c) => c[1] as string);

  it('Fine keeps a pad repeating while the group changes under it, and does not choose that pad again', async () => {
    kit({ pad: { 0: { sound: 1 } } });
    render(<UpRoughTingPanel instrumentId={ID} />);
    click('Timing'); click('Timing'); click('Fine');
    tap('Pad Dot');
    await later(1);
    expect(played()).toEqual(['C2']);
    click('Group B Bass');
    await later(2 * STEP);
    expect(played()).toEqual(['C2', 'C2']);
    expect(Math.floor(useUpRoughTingStore.getState().pads[ID] / 12)).toBe(1);
    tap('Pad Dot'); // of group B: another pad, beside the first
    await later(STEP);
    expect(new Set(played())).toEqual(new Set(['C3', 'C2']));
  });

  it('Keys and Note Repeat play a latched chord in press order', async () => {
    kit({ pad: { 0: { sound: 1 } }, keys: { on: 1, pad: 0, scale: 1, key: 0, octave: 0 } } as UpRoughTingConfig);
    render(<UpRoughTingPanel instrumentId={ID} />);
    click('Timing'); click('Timing'); click('Fine');
    tap('Pad 5'); tap('Pad 1'); tap('Pad 3');
    await later(1);
    await later(3 * STEP);
    const [first, second, third, again] = played();
    expect(new Set([first, second, third]).size).toBe(3);
    expect(again).toBe(first);
    const midi = (n: string) => 'C-C#D-D#E-F-F#G-G#A-A#B-'.indexOf(n.slice(0, -1).padEnd(2, '-')) / 2 + 12 * Number(n.slice(-1));
    expect([midi(second) < midi(third), midi(third) < midi(first)]).toEqual([true, true]); // 5, 1, 3
  });
});
