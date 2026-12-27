/**
 * The effect pad's bar and key: the key turns the window into the pad and can never stay stuck on,
 * the key stays text in a text field, only the Hold button locks it, target and saved sets reach the store.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';

// The sound is tested in src/engine/xypad/__tests__; here the session must not build audio.
const session = vi.hoisted(() => ({ pressBank: vi.fn(), clearBank: vi.fn() }));
vi.mock('@/engine/xypad/padSession', () => ({ startPadSession: () => {}, pressBank: session.pressBank, clearBank: session.clearBank }));

const isolation = vi.hoisted(() => ({ usable: false }));
vi.mock('@hooks/useChannelIsolation', () => ({ useChannelIsolation: () => ({ usable: isolation.usable, reason: null }) }));

import { XyPadBar, XyPadButton } from '../XyPadBar';
import { useMixerStore } from '@stores/useMixerStore';
import { useTransportStore } from '@stores/useTransportStore';
import { DEFAULT_PAD_KEY, DEFAULT_PAD_SETS, DEFAULT_PAD_SLOTS, DEFAULT_PAD_SPACE, useXyPadStore } from '@stores/useXyPadStore';

const state = () => useXyPadStore.getState();
const keyDown = (target: Window | Element = window) => fireEvent.keyDown(target, { key: DEFAULT_PAD_KEY, code: 'Backquote' });
const keyUp = () => fireEvent.keyUp(window, { key: DEFAULT_PAD_KEY, code: 'Backquote' });
const clickHold = () => fireEvent.click(within(screen.getByTestId('pad-layer')).getByRole('button', { name: 'Hold' }));
const status = () => screen.getByTestId('pad-status').textContent;

beforeEach(() => {
  useXyPadStore.setState({
    open: true, hold: false, touch: null, pressed: false, layer: false, error: null, target: 'master',
    padKey: DEFAULT_PAD_KEY, slots: DEFAULT_PAD_SLOTS, sets: DEFAULT_PAD_SETS, space: DEFAULT_PAD_SPACE,
  });
});
afterEach(cleanup);

describe('sample banks in the bar', () => {
  const fresh = () => useXyPadStore.setState({ banks: [0, 1, 2, 3].map(() => ({ state: 'empty' as const, loop: true, level: 1 })) });
  beforeEach(() => { fresh(); session.pressBank.mockClear(); session.clearBank.mockClear(); });
  afterEach(fresh);

  it('the button of a bank says what a press does or what happens: Record, Waiting, Recording, Play, Playing', () => {
    render(<XyPadBar />);
    const words = () => [0, 1, 2, 3].map((i) => screen.getByTestId(`pad-bank-state-${i}`).textContent);
    expect(words()).toEqual(['Record', 'Record', 'Record', 'Record']);
    fireEvent.click(screen.getByRole('button', { name: /^Bank 2, Record\./ }));
    expect(session.pressBank).toHaveBeenCalledWith(1);
    act(() => state().setBankStates(['waiting', 'recording', 'playing', 'stopped']));
    expect(words()).toEqual(['Waiting', 'Recording', 'Playing', 'Play']);
    fireEvent.click(screen.getByRole('button', { name: /^Bank 1, Waiting\./ })); // the second press: the session calls the start off
    expect(session.pressBank).toHaveBeenLastCalledWith(0);
    expect(screen.getByRole('button', { name: 'Bank 2, Recording. End the recording on the beat' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Bank 3, Playing. Stop' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Bank 4, Play. Play' })).toBeTruthy();
    // The words stand in a button of fixed width, so the strip is as wide in every state (it wraps at 360 px as before).
    for (const i of [0, 1, 2, 3]) expect(screen.getByTestId(`pad-bank-state-${i}`).closest('button')?.className).toContain('w-[136px]');
  });

  it('clears only a bank that holds sound, and says the banks are in no song while one does', () => {
    render(<XyPadBar />);
    expect(screen.getByTestId('pad-banks-note').textContent).not.toContain('not saved');
    expect((screen.getByRole('button', { name: 'Clear bank 1' }) as HTMLButtonElement).disabled).toBe(true);
    act(() => state().setBankStates(['stopped', 'empty', 'empty', 'empty']));
    expect(screen.getByTestId('pad-banks-note').textContent).toContain('not saved with a song');
    fireEvent.click(screen.getByRole('button', { name: 'Clear bank 1' }));
    expect(session.clearBank).toHaveBeenCalledWith(0);
    fireEvent.click(screen.getByRole('button', { name: 'Bank 1 loop' }));
    expect(state().banks[0].loop).toBe(false);
  });
});

describe('effect pad aimed at a channel', () => {
  const problem = () => screen.queryByTestId('pad-problem')?.textContent ?? null;
  beforeEach(() => {
    isolation.usable = false;
    useMixerStore.setState({ channelsWithoutSlot: [] });
    useTransportStore.setState({ isPlaying: true });
    useXyPadStore.setState({ target: 'channel:2' });
  });
  afterEach(() => { useTransportStore.setState({ isPlaying: false }); useMixerStore.setState({ channelsWithoutSlot: [] }); });

  it('says so when the player has no separate output, and never claims to play', () => {
    render(<XyPadBar />);
    expect(problem()).toContain('no separate output for Channel 3');
    keyDown();
    expect(status()).toBe('Dry');
    keyUp();
  });

  it('says so when every separate output is taken', () => {
    isolation.usable = true;
    useMixerStore.setState({ channelsWithoutSlot: [2] });
    render(<XyPadBar />);
    expect(problem()).toContain('All separate outputs are in use');
  });

  it('does not call the player unable before the song has played', () => {
    useTransportStore.setState({ isPlaying: false });
    render(<XyPadBar />);
    expect(problem()).toContain('Play the song');
  });

  it('says nothing for a channel it reaches, or for Master', () => {
    isolation.usable = true;
    render(<XyPadBar />);
    expect(problem()).toBeNull();
    keyDown();
    expect(status()).toBe('Playing');
    keyUp();
    cleanup();
    isolation.usable = false;
    useXyPadStore.setState({ target: 'master' });
    render(<XyPadBar />);
    expect(problem()).toBeNull();
  });
});

describe('effect pad bar', () => {
  it('shows nothing until the Effect pad button opens it', () => {
    useXyPadStore.setState({ open: false });
    render(<><XyPadButton /><XyPadBar /></>);
    expect(screen.queryByTestId('pad-bar')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Effect pad' }));
    expect(screen.getByTestId('pad-bar')).toBeTruthy();
    expect(screen.getAllByRole('button', { name: /^Move slot/ })).toHaveLength(4);
  });

  it('key down starts the effect and shows the layer; key up ends both', () => {
    render(<XyPadBar />);
    expect(status()).toBe('Dry');
    keyDown();
    expect(state().touch).not.toBeNull();
    expect(status()).toBe('Playing');
    expect(screen.getByTestId('pad-layer')).toBeTruthy();
    expect(screen.getByTestId('pad-readout').textContent).toContain('1/8  1.50 x'); // values only, no words
    fireEvent.keyDown(window, { key: DEFAULT_PAD_KEY, code: 'Backquote', repeat: true });
    expect(state().touch).not.toBeNull(); // auto-repeat changes nothing
    keyUp();
    expect(state().touch).toBeNull();
    expect(screen.queryByTestId('pad-layer')).toBeNull();
    expect(status()).toBe('Dry');
  });

  it('the pointer steers the effect while the key is down', () => {
    render(<XyPadBar />);
    keyDown();
    fireEvent.pointerMove(screen.getByTestId('pad-layer'), { clientX: window.innerWidth, clientY: 0 });
    expect(state().touch).toEqual({ x: 1, y: 1 });
  });

  it('losing the window ends the touch, so a missed key release cannot leave it on', () => {
    render(<XyPadBar />);
    keyDown();
    fireEvent.blur(window);
    expect(state().touch).toBeNull();
    expect(screen.queryByTestId('pad-layer')).toBeNull();
    // The key release that arrives later does nothing.
    keyUp();
    expect(status()).toBe('Dry');
  });

  it('the key typed in a text field stays text', () => {
    render(<XyPadBar />);
    const field = screen.getByLabelText('Name for a new set');
    const notStopped = keyDown(field);
    expect(notStopped).toBe(true); // not prevented: the field gets the character
    expect(state().touch).toBeNull();
    expect(screen.queryByTestId('pad-layer')).toBeNull();
  });

  it('the key is taken from the view under it', () => {
    render(<XyPadBar />);
    const seen = vi.fn();
    document.body.addEventListener('keydown', seen);
    expect(keyDown(document.body)).toBe(false); // prevented
    expect(seen).not.toHaveBeenCalled();
    document.body.removeEventListener('keydown', seen);
    keyUp();
  });

  it('a click while the key is down does not switch Hold on: letting the key go ends the effect', () => {
    render(<XyPadBar />);
    keyDown();
    fireEvent.pointerDown(screen.getByTestId('pad-layer'));
    fireEvent.pointerUp(screen.getByTestId('pad-layer'));
    expect(state().hold).toBe(false);
    expect(state().touch).not.toBeNull();
    keyUp();
    expect(state().touch).toBeNull();
    expect(status()).toBe('Dry');
  });

  it('the Hold button keeps the effect after the key is let go', () => {
    render(<XyPadBar />);
    keyDown();
    clickHold();
    keyUp();
    expect(state().touch).not.toBeNull();
    expect(status()).toBe('Held');
    fireEvent.click(screen.getByRole('button', { name: 'Hold' }));
    expect(state().touch).toBeNull();
    expect(status()).toBe('Dry');
  });

  it('Hold switched off with its button while the key is still down keeps playing until the key is let go', () => {
    render(<XyPadBar />);
    keyDown();
    clickHold();
    clickHold();
    expect(state().hold).toBe(false);
    expect(state().touch).not.toBeNull();
    keyUp();
    expect(state().touch).toBeNull();
  });

  it('Touch pad gives the same layer without the key: press plays, let go is dry, Close pad ends it', () => {
    render(<XyPadBar />);
    fireEvent.click(screen.getByRole('button', { name: 'Touch pad' }));
    const layer = screen.getByTestId('pad-layer');
    fireEvent.pointerDown(layer, { clientX: 0, clientY: window.innerHeight });
    expect(state().touch).toEqual({ x: 0, y: 0 });
    fireEvent.pointerUp(layer);
    expect(state().touch).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Close pad' }));
    expect(screen.queryByTestId('pad-layer')).toBeNull();
  });

  it('a pointer move that arrives between the key release and the next draw does not start it again', () => {
    render(<XyPadBar />);
    keyDown();
    const layer = screen.getByTestId('pad-layer');
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keyup', { key: DEFAULT_PAD_KEY, code: 'Backquote' }));
      layer.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: 5, clientY: 5 }));
    });
    expect(state()).toMatchObject({ touch: null, pressed: false });
  });

  it('Touch pad: a lost pointer release never leaves the effect on', () => {
    render(<XyPadBar />);
    fireEvent.click(screen.getByRole('button', { name: 'Touch pad' }));
    const layer = screen.getByTestId('pad-layer');
    const lost = [
      () => fireEvent.blur(window),
      () => fireEvent.lostPointerCapture(layer, { pointerId: 1 }),
      () => fireEvent.pointerMove(layer, { pointerId: 1, buttons: 0 }),
    ];
    for (const lose of lost) {
      fireEvent.pointerDown(layer, { pointerId: 1, buttons: 1 });
      fireEvent.pointerMove(layer, { pointerId: 1, buttons: 1, clientX: 9 });
      expect(state().touch).not.toBeNull();
      lose(); // no pointer up
      expect(state()).toMatchObject({ touch: null, pressed: false });
      fireEvent.pointerMove(layer, { pointerId: 1, buttons: 0 });
      expect(state().touch).toBeNull();
    }
  });

  it('Touch pad: only the newest finger steers, and its release ends the effect', () => {
    render(<XyPadBar />);
    fireEvent.click(screen.getByRole('button', { name: 'Touch pad' }));
    const layer = screen.getByTestId('pad-layer');
    fireEvent.pointerDown(layer, { pointerId: 1, buttons: 1 });
    fireEvent.pointerDown(layer, { pointerId: 2, buttons: 1, clientX: 0, clientY: window.innerHeight });
    fireEvent.pointerMove(layer, { pointerId: 1, buttons: 1, clientX: 50 });
    fireEvent.pointerUp(layer, { pointerId: 1 });
    expect(state().touch).toEqual({ x: 0, y: 0 });
    fireEvent.pointerUp(layer, { pointerId: 2 });
    expect(state().touch).toBeNull();
  });

  const escape = () => fireEvent.keyDown(document.body, { key: 'Escape', code: 'Escape' });

  it('Escape ends a stuck key, a held effect and the touch layer', () => {
    render(<XyPadBar />);
    keyDown();
    clickHold();
    escape(); // key still down, Hold on
    expect(state()).toMatchObject({ touch: null, hold: false });
    expect(screen.queryByTestId('pad-layer')).toBeNull();
    fireEvent.keyDown(window, { key: DEFAULT_PAD_KEY, code: 'Backquote', repeat: true });
    expect(state().touch).toBeNull(); // the key's auto-repeat does not start it again
    keyUp();

    keyDown();
    clickHold();
    keyUp();
    expect(status()).toBe('Held');
    escape();
    expect(status()).toBe('Dry');

    fireEvent.click(screen.getByRole('button', { name: 'Touch pad' }));
    escape();
    expect(screen.queryByTestId('pad-layer')).toBeNull();
  });

  it('a lost key release never traps the pointer: Close pad, Command and a second press all end it', () => {
    render(<XyPadBar />);
    const ways = [
      () => fireEvent.click(screen.getByRole('button', { name: 'Close pad' })),
      () => fireEvent.keyDown(window, { key: 'Meta', code: 'MetaLeft' }),
      () => keyDown(),
    ];
    for (const end of ways) {
      keyDown();
      expect(screen.getByTestId('pad-layer')).toBeTruthy();
      end(); // no key release before it
      expect(state().touch).toBeNull();
      expect(screen.queryByTestId('pad-layer')).toBeNull();
    }
  });

  it('shows pictures, not words: one value line and one bar mark per switched-on slot, and a lock for Hold', () => {
    render(<XyPadBar />); // Stutter and Low pass filter are on
    keyDown();
    expect(screen.getByTestId('pad-field')).toBeTruthy();
    expect(screen.getByTestId('pad-lens-value-0').textContent).toBe('1/8  1.50 x');
    expect(screen.getByTestId('pad-lens-value-1').textContent).toMatch(/^\d+ Hz {2}[\d.]+$/);
    expect(screen.queryByTestId('pad-lens-value-2')).toBeNull();
    // No program or parameter names anywhere on the layer: only the two buttons carry words.
    const words = screen.getByTestId('pad-layer').textContent ?? '';
    for (const word of ['Stutter', 'Low pass', 'Cutoff', 'Length', 'Pad on']) expect(words).not.toContain(word);
    expect(screen.getByTestId('pad-slot-mark-0').style.background).toContain('--hue-');
    expect(screen.getByTestId('pad-slot-mark-2').style.background).toBe('');
    expect(screen.queryByTestId('pad-hold-mark')).toBeNull();
    clickHold();
    expect(screen.getByTestId('pad-hold-mark')).toBeTruthy();
    clickHold();
    keyUp();
  });

  it('Escape reaches the view while the pad is idle', () => {
    render(<XyPadBar />);
    expect(escape()).toBe(true);
  });

  it('closing the bar during a touch ends the touch', () => {
    render(<XyPadBar />);
    keyDown();
    fireEvent.click(screen.getByRole('button', { name: 'Close effect pad' }));
    expect(state().open).toBe(false);
    expect(state().touch).toBeNull();
    expect(screen.queryByTestId('pad-layer')).toBeNull();
  });

  it('saves the four slots as a named set and loads it back', () => {
    render(<XyPadBar />);
    state().setSlot(0, { program: 'reverse', depth: 0.4 });
    fireEvent.change(screen.getByLabelText('Name for a new set'), { target: { value: 'My set' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save set' }));
    expect(state().sets.map((s) => s.name)).toContain('My set');
    state().loadSet('Dub wreck');
    expect(state().slots[0].program).toBe('lowPass');
    state().loadSet('My set');
    expect(state().slots[0]).toMatchObject({ program: 'reverse', depth: 0.4 });
  });

  it('has one Space knob, well above 0 at first, kept between sessions and in a saved set', () => {
    render(<XyPadBar />);
    expect(screen.getAllByText('Space')).toHaveLength(1);
    expect(state().space).toBeGreaterThanOrEqual(0.5);
    state().setSpace(0.2);
    expect(JSON.parse(localStorage.getItem('devilbox-xypad-v1') ?? '{}').state.space).toBe(0.2);
    state().saveSet('Dry one');
    state().setSpace(0.9);
    state().loadSet('Dry one');
    expect(state().space).toBe(0.2);
    // A set saved before the pad had Space leaves it where it is.
    state().loadSet('Dub wreck');
    expect(state().space).toBe(0.2);
    state().setSpace(7);
    expect(state().space).toBe(1);
  });

  it('a new target ends a held effect, and the order of the slots can change', () => {
    render(<XyPadBar />);
    state().setHold(true);
    state().touchAt(0.5, 0.5);
    state().letGo();
    state().setTarget('deck:A');
    expect(state()).toMatchObject({ target: 'deck:A', hold: false, touch: null });
    fireEvent.keyDown(screen.getByRole('button', { name: 'Move slot 1' }), { key: 'ArrowRight' });
    expect(state().slots.map((s) => s.program).slice(0, 2)).toEqual(['lowPass', 'stutter']);
  });

  it('starts at full Depth and Space 90: a new pad, every factory set and a changed program', () => {
    const fresh = useXyPadStore.getInitialState();
    expect(fresh.space).toBe(0.9);
    for (const slots of [fresh.slots, ...fresh.sets.map((s) => s.slots)]) expect(slots.map((s) => s.depth)).toEqual([1, 1, 1, 1]);
    for (const { name } of fresh.sets) { state().loadSet(name); expect(state().space, name).toBe(0.9); }
    state().setSlot(0, { program: 'warpsVocoder' });
    expect(state().slots[0]).toMatchObject({ program: 'warpsVocoder', depth: 1 });
  });

  it('lifts the old Space default of a saved pad and keeps what was chosen', async () => {
    const reopen = async (saved: object, version = 1) => {
      useXyPadStore.setState({ space: DEFAULT_PAD_SPACE }); // first: a change is saved at once
      localStorage.setItem('devilbox-xypad-v1', JSON.stringify({ state: { target: 'master', padKey: '#', sets: [], ...saved }, version }));
      await useXyPadStore.persist.rehydrate();
      return state();
    };
    const slots = DEFAULT_PAD_SLOTS.map((s) => ({ ...s, depth: 0.4 }));
    const sets = [{ name: 'Left alone', slots, space: 0.6 }, { name: 'Chosen', slots, space: 0.3 }, { name: 'Before Space', slots }];
    expect(await reopen({ slots, space: 0.6, sets })).toMatchObject({ slots, space: 0.9, padKey: '#' });
    expect(state().sets.map((s) => s.space)).toEqual([0.9, 0.3, undefined]);
    expect((await reopen({ slots, space: 0.35 })).space).toBe(0.35);
    expect((await reopen({ slots })).space).toBe(0.9);
    expect((await reopen({ slots, space: 0.6 }, 2)).space).toBe(0.6);
  });

  it('keeps slots, target, key and sets between sessions, but not Hold', () => {
    state().setHold(true);
    state().setTarget('channel:2');
    const saved = JSON.parse(localStorage.getItem('devilbox-xypad-v1') ?? '{}').state;
    expect(saved.target).toBe('channel:2');
    expect(saved.slots).toHaveLength(4);
    expect(saved.sets.length).toBeGreaterThanOrEqual(3);
    expect(saved.hold).toBeUndefined();
    expect(saved.touch).toBeUndefined();
  });

  it('takes only a symbol as the pad key', () => {
    state().setPadKey('q');
    state().setPadKey('1');
    state().setPadKey('`');
    expect(state().padKey).toBe(DEFAULT_PAD_KEY);
    state().setPadKey('<');
    expect(state().padKey).toBe('<');
  });
});
