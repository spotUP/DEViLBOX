/**
 * An effect started by a drum pad ends when the pad is let go, whatever happened in between: the
 * start still waiting for the beat, another program loaded, or a program with other pads.
 */
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const fx = vi.hoisted(() => ({
  sounding: new Set<string>(),
  quantize: 'beat' as 'off' | 'beat',
  beat: [] as (() => void)[],
  midi: null as ((message: object) => void) | null,
}));
vi.mock('../../../midi/MIDIManager', () => ({
  getMIDIManager: () => ({
    addMessageHandler: (handler: (message: object) => void) => { fx.midi = handler; },
    removeMessageHandler: () => { fx.midi = null; },
  }),
}));

vi.mock('../../../engine/drumpad/DjFxActions', () => ({
  fireDjFx: (id: string) => { fx.sounding.add(id); return true; },
  releaseDjFx: (id: string) => { fx.sounding.delete(id); },
}));
// The next beat comes when the test says so; the returned function takes the wait back.
vi.mock('../../../engine/dj/DJQuantizedFX', () => ({
  getQuantizeMode: () => fx.quantize,
  quantizeAction: (_deck: string, action: () => void) => {
    let live = true;
    fx.beat.push(() => { if (live) action(); });
    return () => { live = false; };
  },
}));
vi.mock('../../../engine/drumpad/DrumPadEngine', () => ({
  DrumPadEngine: class {
    constructor() { return new Proxy(this, { get: () => () => undefined }); }
  },
}));
vi.mock('../../../engine/drumpad/NoteRepeatEngine', () => ({
  NoteRepeatEngine: class {
    constructor() { return new Proxy(this, { get: () => () => undefined }); }
  },
}));
vi.mock('../../../audio/AudioContextSingleton', () => ({ getAudioContext: () => ({ state: 'running', destination: {} }) }));

import { useMIDIPadRouting, getHeldDrumPads } from '../useMIDIPadRouting';
import { padMidiXY } from '../../../engine/xypad/padSession';
import { useXyPadStore } from '../../../stores/useXyPadStore';
import { useDrumPadStore } from '../../../stores/useDrumPadStore';
import { createEmptyProgram, type DrumPad, type DrumProgram } from '../../../types/drumpad';

const STUTTER = 'fx_stutter_8' as DrumPad['djFxAction'];
const program = (id: string, patch: Partial<DrumPad>): DrumProgram => {
  const made = createEmptyProgram(id, id);
  made.pads[0] = { ...made.pads[0], ...patch };
  return made;
};
const nextBeat = () => act(() => { fx.beat.splice(0).forEach((fire) => fire()); });

function pads(playMode: DrumPad['playMode']) {
  useDrumPadStore.setState({
    programs: new Map([
      ['one', program('one', { djFxAction: STUTTER, playMode })],
      ['two', program('two', {})],
    ]),
    currentProgramId: 'one',
  });
  const { result } = renderHook(() => useMIDIPadRouting());
  return {
    press: () => act(() => result.current.triggerPad(1, 100)),
    letGo: () => act(() => result.current.releasePad(1)),
    panic: () => act(() => result.current.releaseAllHeld()),
  };
}

beforeEach(() => { fx.sounding.clear(); fx.beat.length = 0; fx.quantize = 'beat'; });
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe('drum pad effect', () => {
  it('sounds from the beat until the pad is let go', () => {
    const pad = pads('sustain');
    pad.press();
    nextBeat();
    expect(fx.sounding.size).toBe(1);
    expect(useDrumPadStore.getState().activeFxPads.has(1)).toBe(true);
    pad.letGo();
    expect(fx.sounding.size).toBe(0);
    expect(getHeldDrumPads()).toEqual([]);
  });

  it('let go before the beat, it never starts and stays off', () => {
    const pad = pads('sustain');
    pad.press();
    pad.letGo();
    nextBeat();
    expect(fx.sounding.size).toBe(0);
    expect(getHeldDrumPads()).toEqual([]);
  });

  it('a latching pad pressed off again before the beat stays off', () => {
    const pad = pads('toggle');
    pad.press(); pad.letGo();
    pad.press(); pad.letGo();
    nextBeat();
    expect(fx.sounding.size).toBe(0);
  });

  it('a latching pad stays on after let go and ends at the next press', () => {
    const pad = pads('toggle');
    pad.press(); pad.letGo(); nextBeat();
    expect(fx.sounding.size).toBe(1);
    pad.press(); pad.letGo(); nextBeat();
    expect(fx.sounding.size).toBe(0);
  });

  it('a oneshot pad tapped before the beat still fires on the beat', () => {
    const pad = pads('oneshot');
    pad.press(); pad.letGo(); nextBeat();
    expect(fx.sounding.size).toBe(1);
  });

  it('Release all ends an effect that still waits for the beat', () => {
    const pad = pads('sustain');
    pad.press();
    pad.panic();
    nextBeat();
    expect(fx.sounding.size).toBe(0);
  });

  it.each(['letGo', 'panic'] as const)('another program loaded while the pad is down: %s still ends it', (way) => {
    fx.quantize = 'off';
    const pad = pads('sustain');
    pad.press();
    expect(fx.sounding.size).toBe(1);
    act(() => useDrumPadStore.setState({ currentProgramId: 'two' }));
    pad[way]();
    expect(fx.sounding.size).toBe(0);
  });
});

describe('MIDI drum pad effect', () => {
  it('another bank chosen while the pad is down: the note off still ends it', () => {
    fx.quantize = 'off';
    pads('sustain');
    useDrumPadStore.setState({ currentBank: 'A' });
    const note = (type: string) => act(() => fx.midi?.({ type, channel: 9, note: 36, velocity: 100 }));
    note('noteOn');
    expect(fx.sounding.size).toBe(1);
    act(() => useDrumPadStore.getState().setBank('B'));
    note('noteOff');
    expect(fx.sounding.size).toBe(0);
    useDrumPadStore.setState({ currentBank: 'A' });
  });
});

describe('joystick on the X/Y effect pad', () => {
  it('needs a pad under a finger: a latched pad does not hold the touch', async () => {
    vi.useFakeTimers();
    fx.quantize = 'off';
    const pad = pads('toggle');
    useXyPadStore.setState({ open: true, touch: null, pressed: false, hold: false });
    pad.press();
    expect(padMidiXY(0.2, null)).toBe(true);
    await vi.dynamicImportSettled();
    expect(useXyPadStore.getState().touch).not.toBeNull();
    pad.letGo(); // latched: its own effect stays on
    await vi.advanceTimersByTimeAsync(100);
    expect(useXyPadStore.getState().touch).toBeNull();
    expect(padMidiXY(0.8, null)).toBe(false);
    expect(useXyPadStore.getState().touch).toBeNull();
    useXyPadStore.setState({ open: false });
  });
});
