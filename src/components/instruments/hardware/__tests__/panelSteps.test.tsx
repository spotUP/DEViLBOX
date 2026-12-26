// Owner 2026-12-26: "we could make the hw ui's sequencers work and also make them write or export to pattern data";
// decisions "Steps are the pattern" and "One channel per voice" (ledger PANEL-SEQUENCERS). A lit step key is a note of
// the current pattern: a press writes it with the panel's instrument, a grid edit lights the lamp, and no press ever
// overwrites another note.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, cleanup, fireEvent, act, waitFor } from '@testing-library/react';

const played: string[] = [];
const released: string[] = [];
vi.mock('@engine/ToneEngine', () => ({
  getToneEngine: () => new Proxy({
    ensureInstrumentReady: () => Promise.resolve(),
    triggerNoteAttack: (_id: number, note: string) => { played.push(note); },
    triggerNoteRelease: (_id: number, note: string) => { released.push(note); },
  }, { get: (t, k) => (k in t ? (t as Record<string | symbol, unknown>)[k] : () => undefined) }),
}));

import { HardwareUIWrapper } from '../HardwareUIWrapper';
import { AcidStepRow } from '../AcidStepRow';
import { SynthTypeDispatcher } from '../../editors/SynthTypeDispatcher';
import { InstrumentKnobPanel } from '@components/tracker/InstrumentKnobPanel';
import { useUIStore } from '@stores/useUIStore';
import { DEFAULT_TB303 } from '@typedefs/instrument';
import { useTrackerStore } from '@stores/useTrackerStore';
import { useHistoryStore } from '@stores/useHistoryStore';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { useNotificationStore } from '@stores/useNotificationStore';
import { useCursorStore } from '@stores/useCursorStore';
import { resetStore } from '@stores/__tests__/_harness';
import * as compatibility from '@/lib/formatCompatibility';
import { midiToNoteValue } from '@/lib/tracker/noteValue';
import { cellHasTd3Flag, TD3_FLAG_ACCENT, TD3_FLAG_SLIDE } from '@engine/td3Step';
import type { InstrumentConfig, SynthType } from '@typedefs/instrument';

const ID = 7;
const pattern = () => useTrackerStore.getState().patterns[0];
const cell = (channel: number, row: number) => pattern().channels[channel].rows[row];
const grid = (channel: number, row: number, patch: Parameters<ReturnType<typeof useTrackerStore.getState>['setCell']>[2]) =>
  act(() => useTrackerStore.getState().setCell(channel, row, patch));
/** Every note of the pattern: "channel:row:note:instrument". */
const notes = () => pattern().channels.flatMap((c, channel) => c.rows.flatMap((r, row) => (r.note ? [`${channel}:${row}:${r.note}:${r.instrument}`] : [])));
const mount = (synthType: SynthType) => {
  useInstrumentStore.setState({ instruments: [{ id: ID, name: 'Drums', type: 'synth', synthType, volume: -12, pan: 0 } as unknown as InstrumentConfig] });
  return render(<HardwareUIWrapper synthType={synthType} parameters={{}} onParamChange={() => undefined} instrumentId={ID} />);
};

beforeEach(() => {
  resetStore(useTrackerStore);
  useHistoryStore.getState().clearHistory();
  useNotificationStore.setState({ notifications: [] });
  useCursorStore.setState((s) => ({ cursor: { ...s.cursor, channelIndex: 0 } }));
  played.length = 0;
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

/** The machine, how it enters its step mode, how it chooses the snare, and the notes it writes for bass drum and snare. */
const MACHINES: Array<{ type: SynthType; event: 'pointerDown' | 'click'; open: string[]; snare: string[]; kickName: string; snareName: string; kick: number; snareNote: number }> = [
  { type: 'TR909', event: 'pointerDown', open: ['Pattern Write'], snare: ['Instrument Select', 'Play Snare Drum'], kickName: 'Bass Drum', snareName: 'Snare Drum', kick: 60, snareNote: 61 },
  { type: 'MAMETR707', event: 'pointerDown', open: ['Edit'], snare: ['Voice', 'Play Snare Drum 1'], kickName: 'Bass Drum 1', snareName: 'Snare Drum 1', kick: 36, snareNote: 38 },
  { type: 'TR808', event: 'click', open: [], snare: ['Steps of Snare Drum'], kickName: 'Bass Drum', snareName: 'Snare Drum', kick: 60, snareNote: 61 },
];

describe.each(MACHINES)('$type step keys are the pattern', ({ type, event, open, snare, kickName, snareName, kick, snareNote }) => {
  const start = () => {
    const view = mount(type);
    const press = (name: string | RegExp) => fireEvent[event](view.getAllByRole('button', { name })[0]);
    open.forEach((name) => press(name));
    return { ...view, press };
  };
  const step = (n: number, voice: string, state: string) => `Step ${n}, ${voice}, ${state}`;

  it('a press writes the note with the instrument, the third press clears it, and each press is one undo step', () => {
    const { press, getByRole } = start();
    press(step(5, kickName, 'off'));
    expect(notes()).toHaveLength(1);
    const channel = Number(notes()[0].split(':')[0]);
    expect(cell(channel, 4)).toMatchObject({ note: midiToNoteValue(kick), instrument: ID });
    expect(useHistoryStore.getState().undoStack.length).toBe(1);
    expect(played).toEqual([]);
    press(step(5, kickName, 'on'));
    const second = type === 'TR808' ? 'accent' : 'soft';
    expect(getByRole('button', { name: step(5, kickName, second) })).toBeTruthy();
    press(step(5, kickName, second));
    expect(notes()).toEqual([]);
    expect(getByRole('button', { name: step(5, kickName, 'off') })).toBeTruthy();
    act(() => { for (let i = 0; i < 2; i++) useTrackerStore.getState().undoEdit(); });
    expect(getByRole('button', { name: step(5, kickName, 'on') })).toBeTruthy();
    act(() => useTrackerStore.getState().undoEdit());
    expect(notes()).toEqual([]);
  });

  it('a note typed in the grid lights the key, on the page it is on, and one of another instrument does not', () => {
    const { getByRole, press } = start();
    grid(1, 2, { note: midiToNoteValue(kick), instrument: ID });
    grid(2, 3, { note: midiToNoteValue(kick), instrument: ID + 1 });
    grid(1, 20, { note: midiToNoteValue(kick), instrument: ID });
    expect(getByRole('button', { name: step(3, kickName, 'on') })).toBeTruthy();
    expect(getByRole('button', { name: step(4, kickName, 'off') })).toBeTruthy();
    press(/^(Page )?Forward$/);
    expect(getByRole('button', { name: step(21, kickName, 'on') })).toBeTruthy();
  });

  it('a second voice gets a channel of its own and overwrites nothing', () => {
    const { press } = start();
    grid(1, 0, { note: 40, instrument: 3 });
    press(step(1, kickName, 'off'));
    press(step(2, kickName, 'off'));
    const kickChannel = pattern().channels.findIndex((c) => c.rows[0].instrument === ID);
    snare.forEach((name) => press(name));
    press(step(1, snareName, 'off'));
    const snareChannel = pattern().channels.findIndex((c) => c.rows[0].note === midiToNoteValue(snareNote) && c.rows[0].instrument === ID);
    expect(new Set([1, kickChannel, snareChannel]).size).toBe(3);
    expect(notes().sort()).toEqual([
      `1:0:40:3`, `${kickChannel}:0:${midiToNoteValue(kick)}:${ID}`, `${kickChannel}:1:${midiToNoteValue(kick)}:${ID}`, `${snareChannel}:0:${midiToNoteValue(snareNote)}:${ID}`,
    ].sort());
  });
});

describe('the channel of a new voice', () => {
  const fill = () => pattern().channels.forEach((_, channel) => grid(channel, 0, { note: 40, instrument: 3 }));

  it('is a new channel when every channel has notes', () => {
    const count = pattern().channels.length;
    const { getByRole } = mount('TR808');
    fill();
    fireEvent.click(getByRole('button', { name: 'Step 2, Bass Drum, off' }));
    expect(pattern().channels.length).toBe(count + 1);
    expect(cell(count, 1)).toMatchObject({ note: midiToNoteValue(60), instrument: ID });
  });

  it('is refused with a notice when the song cannot take another: nothing is written', () => {
    vi.spyOn(compatibility, 'channelCountIsFixed').mockReturnValue(true);
    const { getByRole } = mount('TR808');
    fill();
    const before = notes();
    fireEvent.click(getByRole('button', { name: 'Step 2, Bass Drum, off' }));
    expect(notes()).toEqual(before);
    expect(useNotificationStore.getState().notifications.map((n) => n.message).join()).toContain('No free channel for this voice');
  });
});

describe('303 step keys', () => {
  it('a piano key plays its note while held and releases it, with or without a chosen step', async () => {
    const { getByRole } = render(<AcidStepRow instrumentId={ID} unit />);
    const key = getByRole('button', { name: 'Note D' });
    played.length = 0;
    released.length = 0;
    fireEvent.pointerDown(key);
    await waitFor(() => expect(played).toEqual(['D2']));
    expect(key.getAttribute('aria-pressed')).toBe('true');
    fireEvent.pointerUp(key);
    expect(released).toEqual(['D2']);
    // Playing wrote nothing: only a click with a chosen step in Pitch Mode writes.
    expect(notes()).toEqual([]);
  });

  it('a chosen step takes pitch, accent, slide, an octave and a rest, all in the pattern', () => {
    const { getByRole } = render(<AcidStepRow instrumentId={ID} />);
    const click = (name: string | RegExp) => fireEvent.click(getByRole('button', { name }));
    click('Step 3, rest');
    click('Note D#');
    const channel = Number(notes()[0].split(':')[0]);
    expect(cell(channel, 2)).toMatchObject({ note: midiToNoteValue(39), instrument: ID });
    click('Accent');
    click('Slide');
    expect([TD3_FLAG_ACCENT, TD3_FLAG_SLIDE].map((f) => cellHasTd3Flag(cell(channel, 2), f))).toEqual([true, true]);
    expect(getByRole('button', { name: /^Step 3, .*, accent, slide$/ })).toBeTruthy();
    click('Octave Up');
    expect(cell(channel, 2).note).toBe(midiToNoteValue(51));
    // The next step goes to the same channel.
    click('Step 4, rest');
    click('Note C');
    expect(cell(channel, 3).note).toBe(midiToNoteValue(48));
    click(/^Step 3, /);
    click('Rest');
    expect(cell(channel, 2).note).toBe(0);
    expect(cellHasTd3Flag(cell(channel, 2), TD3_FLAG_ACCENT)).toBe(false);
  });

  it.each(['TB303', 'Atek303', 'Bass303', 'MiniTone303'] as SynthType[])('the %s panel has them', (type) => {
    const { container } = mount(type);
    expect(container.querySelectorAll('[data-acid-steps]').length).toBe(1);
  });

  // The TB-303 editor mounts the DB303 panel itself, not the faceplate: without its own row the keys were in the pop-out only.
  it('the TB-303 editor has them, in the key section of the drawn unit', async () => {
    const instrument = { id: ID, name: 'Acid', type: 'synth', synthType: 'TB303', tb303: { ...DEFAULT_TB303 }, volume: -12, pan: 0 } as unknown as InstrumentConfig;
    useInstrumentStore.setState({ instruments: [instrument] });
    const noop = () => undefined;
    const { container } = render(
      <SynthTypeDispatcher editorMode="tb303" instrument={instrument} handleChange={noop} onChange={noop} vizMode={'oscilloscope' as never}
        setVizMode={noop} uiMode="simple" setUIMode={noop} vstUiMode="custom" setVstUiMode={noop} isBaked={false} isBaking={false}
        handleBake={async () => {}} handleBakePro={async () => {}} handleUnbake={noop} />,
    );
    await waitFor(() => expect(container.querySelector('[data-panel-fill]')).not.toBeNull(), { timeout: 15000 });
    const keys = container.querySelectorAll('[data-acid-steps]');
    expect(keys.length).toBe(1);
    // Round 2: the keys stand in the key section of the drawn unit, as on a real 303
    expect(container.querySelector('[data-tb303-hardware] [data-acid-step-slot]')!.contains(keys[0]), 'the keys stand in the unit').toBe(true);
  });

  // Owner 2026-12-26: "i dont see a step row" - the panel above the pattern drew the 303 without its keys.
  it('the TB-303 panel above the pattern has them', async () => {
    useInstrumentStore.setState({
      instruments: [{ id: ID, name: 'Acid', type: 'synth', synthType: 'TB303', tb303: { ...DEFAULT_TB303 }, effects: [], volume: -12, pan: 0 } as unknown as InstrumentConfig],
      currentInstrumentId: ID,
    });
    useUIStore.setState({ knobPanelCollapsed: false });
    const { container } = render(<InstrumentKnobPanel />);
    await waitFor(() => expect(container.querySelector('[data-panel-fill]')).not.toBeNull(), { timeout: 15000 });
    expect(container.querySelectorAll('[data-acid-steps]').length).toBe(1);
  });
});
