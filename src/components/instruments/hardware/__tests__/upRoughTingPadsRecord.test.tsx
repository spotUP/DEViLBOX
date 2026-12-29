/** Record mode of the Up Rough Ting pads: the box view, the desktop view and MIDI write what they play into the pattern. */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';

const engine = vi.hoisted(() => ({ synth: undefined as unknown, ready: Promise.resolve() }));
vi.mock('@engine/ToneEngine', () => ({
  getToneEngine: () => ({
    ensureInstrumentReady: () => engine.ready, triggerNoteAttack: () => {}, triggerNoteRelease: () => {},
    triggerPolyNoteAttack: () => {}, triggerPolyNoteRelease: () => {},
    getInstrument: () => engine.synth, instruments: new Map(), invalidateInstrument: () => {},
  }),
}));

import { getMIDIManager } from '@/midi/MIDIManager';
import type { MIDIMessageType } from '@/midi/types';
import { midiToNoteValue } from '@/lib/tracker/noteValue';
import { TING_FX } from '@/lib/import/formats/commandStreamEffectGlyphs';
import { useCursorStore } from '@stores/useCursorStore';
import { useEditorStore } from '@stores/useEditorStore';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import { useMIDIStore } from '@stores/useMIDIStore';
import { setPlayingPattern } from '@stores/useSplitPatternStore';
import { useTrackerStore } from '@stores/useTrackerStore';
import { useTransportStore } from '@stores/useTransportStore';
import { useUpRoughTingStore } from '@stores/useUpRoughTingStore';
import { withTingKeys } from '@engine/upRoughTing/upRoughTingKit';
import type { UpRoughTingConfig } from '@engine/upRoughTing/upRoughTingParams';
import type { InstrumentConfig } from '@typedefs/instrument';
import { UpRoughTingPanel } from '../up-rough-ting/UpRoughTingPanel';
import { writeTingProject, writeTingStarts } from '../up-rough-ting/tingRecord';

const ID = 1, OFF = 97, LOOP = 3, KEY = 1;
const SOUND = { number: 1, name: 'one', rate: 22050, channels: 1 as const, pcm: btoa('\0'.repeat(300)) };
/** Pad 7 of the front is place 9 of its group, pad 8 is 10. */
const PAD7 = midiToNoteValue(36 + 9), PAD8 = midiToNoteValue(36 + 10);

const setup = (config: UpRoughTingConfig = {}): void => {
  const instrument = { id: ID, name: 'Ting', type: 'synth', synthType: 'UpRoughTing', effects: [], volume: 0, pan: 0, upRoughTing: { sounds: [SOUND], ...config } };
  useInstrumentStore.setState({ instruments: [instrument as unknown as InstrumentConfig], currentInstrumentId: ID });
};
const cell = (channel: number, row: number) => {
  const s = useTrackerStore.getState();
  return s.patterns[s.currentPatternIndex].channels[channel].rows[row];
};
const written = (): string[] => {
  const s = useTrackerStore.getState();
  return s.patterns[s.currentPatternIndex].channels.flatMap((c, ch) => c.rows.flatMap((r, row) => (r.note ? [`${ch}:${row}:${r.note}`] : [])));
};
const pad = (name: string) => screen.getByRole('button', { name });
const down = (name: string) => fireEvent.pointerDown(pad(name));
const up = (name: string) => fireEvent.pointerUp(pad(name));
const tap = (name: string): void => { down(name); up(name); };
const playAt = (currentRow: number): void => useTransportStore.setState({ isPlaying: true, currentRow });
/** What the lights of the synth say: place `place` of group A. */
const lights = (sounding: number, waiting = 0): void => {
  engine.synth = { sounding: [sounding, 0, 0, 0], waiting: [waiting, 0, 0, 0], watchers: new Set(), applyConfig: () => {}, triggerAttack: () => {}, triggerRelease: () => {} };
};
const midi = (type: MIDIMessageType, note: number, velocity: number): void =>
  getMIDIManager().dispatchMessage({ type, channel: 0, note, velocity, data: new Uint8Array([type === 'noteOn' ? 0x90 : 0x80, note, velocity]), timestamp: 0 });

beforeAll(async () => {
  const manager = getMIDIManager();
  vi.spyOn(manager, 'isSupported').mockReturnValue(true);
  vi.spyOn(manager, 'init').mockResolvedValue(true);
  await useMIDIStore.getState().init();
});
beforeEach(() => {
  localStorage.clear();
  engine.synth = undefined;
  engine.ready = Promise.resolve();
  useUpRoughTingStore.setState({ pads: {}, packs: {} });
  useTrackerStore.getState().reset();
  useTransportStore.setState({ isPlaying: false, isLooping: true, currentRow: 0, speed: 6, timeSignature: [4, 4] });
  useEditorStore.setState({ recordMode: true, editStep: 1, insertMode: false, recQuantEnabled: false });
  useCursorStore.setState((s) => ({ cursor: { ...s.cursor, channelIndex: 0, rowIndex: 0, noteColumnIndex: 0, columnType: 'note' } }));
  setPlayingPattern(useTrackerStore.getState().currentPatternIndex);
  setup();
});
afterEach(cleanup);

describe('Up Rough Ting pads in record mode', () => {
  it('writes a pad of the box view at the cursor and moves by the edit step', () => {
    useEditorStore.setState({ editStep: 2 });
    render(<UpRoughTingPanel instrumentId={ID} />);
    tap('Pad 7');
    tap('Pad 8');
    expect(written()).toEqual([`0:0:${PAD7}`, `0:2:${PAD8}`]);
    expect(cell(0, 0).instrument).toBe(ID);
    expect(useCursorStore.getState().cursor.rowIndex).toBe(4);
  });

  it('writes nothing with record off', () => {
    useEditorStore.setState({ recordMode: false });
    render(<UpRoughTingPanel instrumentId={ID} />);
    tap('Pad 7');
    expect(written()).toEqual([]);
  });

  it('writes at the row that sounds while the song plays, each group in its own channel', () => {
    render(<UpRoughTingPanel instrumentId={ID} />);
    playAt(5);
    tap('Pad 7');
    fireEvent.click(pad('Group B Bass'));
    tap('Pad 7');
    expect(written()).toEqual([`0:5:${PAD7}`, `1:5:${midiToNoteValue(48 + 9)}`]);
    expect(useCursorStore.getState().cursor.rowIndex).toBe(0);
  });

  it('puts a second pad on the row in the next free channel, and the same pad only once', () => {
    render(<UpRoughTingPanel instrumentId={ID} />);
    playAt(5);
    tap('Pad 7');
    tap('Pad 8');
    tap('Pad 7');
    expect(written()).toEqual([`0:5:${PAD7}`, `1:5:${PAD8}`]);
  });

  it('writes the pads of the desktop view, and no note for a punch', () => {
    render(<UpRoughTingPanel instrumentId={ID} />);
    fireEvent.click(screen.getByRole('tab', { name: 'Desktop view' }));
    const punches = document.querySelectorAll('[data-punch] [role="button"]');
    expect(punches.length).toBeGreaterThan(0);
    punches.forEach((punch) => { fireEvent.pointerDown(punch); fireEvent.pointerUp(punch); });
    expect(written()).toEqual([]);
    const first = document.querySelector('[role="button"][data-pad="9"]')!;
    fireEvent.pointerDown(first);
    fireEvent.pointerUp(first);
    expect(written()).toEqual([`0:0:${PAD7}`]);
  });

  it('writes a note off when a Key pad is let go, and none for a Oneshot pad', () => {
    setup({ pad: { 9: { playMode: KEY } } });
    render(<UpRoughTingPanel instrumentId={ID} />);
    playAt(4);
    down('Pad 7');
    playAt(7);
    up('Pad 7');
    playAt(10);
    down('Pad 8');
    playAt(12);
    up('Pad 8');
    expect(written()).toEqual([`0:4:${PAD7}`, `0:7:${OFF}`, `0:10:${PAD8}`]);
  });

  it('keeps the note when a Key pad is let go on its own row, and keeps its channel while held', () => {
    setup({ pad: { 9: { playMode: KEY } } });
    render(<UpRoughTingPanel instrumentId={ID} />);
    playAt(4);
    tap('Pad 7');
    expect(written()).toEqual([`0:4:${PAD7}`, `0:5:${OFF}`]);
    playAt(20);
    down('Pad 7');
    playAt(22);
    tap('Pad 8');
    expect(cell(1, 22).note).toBe(PAD8);
    up('Pad 7');
    expect(cell(0, 22).note).toBe(OFF);
  });

  it('ends a Key pad of the box view that is let go after Keys went on', () => {
    setup({ pad: { 9: { playMode: KEY } } });
    render(<UpRoughTingPanel instrumentId={ID} />);
    playAt(4);
    down('Pad 7');
    fireEvent.click(screen.getAllByRole('button', { name: 'Keys' })[0]);
    playAt(7);
    up('Pad 7');
    expect(written()).toEqual([`0:4:${PAD7}`, `0:7:${OFF}`]);
  });

  it('writes the pad and the played key as effect K in Keys mode', () => {
    useInstrumentStore.setState((s) => ({ instruments: s.instruments.map((i) => ({ ...i, upRoughTing: withTingKeys(i.upRoughTing!, { on: true, pad: 2 }) })) }));
    render(<UpRoughTingPanel instrumentId={ID} />);
    tap('Pad 7');
    expect(cell(0, 0)).toMatchObject({ note: midiToNoteValue(36 + 2), effTyp: TING_FX.key });
    expect(cell(0, 0).eff).toBeGreaterThan(0);
  });

  it('a pad and a bank key of the desktop view play and write the pad itself with Keys on, past the Keys pad', async () => {
    setup(withTingKeys({ pad: { 0: { sound: 1, playMode: LOOP } } }, { on: true, pad: 2 }));
    const padAttack = vi.fn(), triggerAttack = vi.fn();
    engine.synth = { sounding: [0, 0, 0, 0], waiting: [0, 0, 0, 0], watchers: new Set(), applyConfig: () => {}, triggerAttack, padAttack, triggerRelease: () => {} };
    render(<UpRoughTingPanel instrumentId={ID} />);
    fireEvent.click(screen.getByRole('tab', { name: 'Desktop view' }));
    const first = document.querySelector('[role="button"][data-pad="9"]')!;
    fireEvent.pointerDown(first);
    await act(async () => { await engine.ready; });
    fireEvent.pointerUp(first);
    // pad 9 is note 45 (A2): the pad itself, not pad 2 at key 45
    expect(padAttack.mock.calls.map((c) => c[0])).toEqual(['A2']);
    expect(cell(0, 0)).toMatchObject({ note: PAD7, effTyp: 0 });
    fireEvent.click(screen.getByRole('button', { name: /^Loops of A Drums on or off/ }));
    await act(async () => { await engine.ready; });
    expect(padAttack.mock.calls.map((c) => c[0])).toEqual(['A2', 'C2']);
    expect(written()).toContain(`0:1:${midiToNoteValue(36)}`);
    expect(cell(0, 1).effTyp).toBe(0);
  });

  it('writes a Loop pad at the bar where it starts and its note off in the same channel', () => {
    setup({ pad: { 9: { sound: 1, playMode: LOOP } } });
    render(<UpRoughTingPanel instrumentId={ID} />);
    playAt(5); // 4 beats of 24 ticks at speed 6: 16 rows a bar
    tap('Pad 7');
    expect(written()).toEqual([`0:16:${PAD7}`]);
    lights(1 << 9);
    playAt(24);
    tap('Pad 7');
    expect(written()).toEqual([`0:16:${PAD7}`, `0:24:${OFF}`]);
  });

  it('takes the note of a Loop pad away when it is pressed again before its bar', () => {
    setup({ pad: { 9: { sound: 1, playMode: LOOP } } });
    render(<UpRoughTingPanel instrumentId={ID} />);
    playAt(5);
    tap('Pad 7');
    expect(written()).toEqual([`0:16:${PAD7}`]);
    lights(0, 1 << 9);
    playAt(8);
    tap('Pad 7');
    expect(written()).toEqual([]);
  });

  it('puts back the note off that a Loop pad replaced when it is pressed again before its bar', () => {
    setup({ pad: { 9: { sound: 1, playMode: LOOP } } });
    useTrackerStore.getState().setCell(0, 16, { note: OFF, volume: 0x20 });
    const before = cell(0, 16);
    render(<UpRoughTingPanel instrumentId={ID} />);
    playAt(5);
    tap('Pad 7');
    expect(written()).toEqual([`0:16:${PAD7}`]);
    lights(0, 1 << 9);
    playAt(8);
    tap('Pad 7');
    expect(cell(0, 16)).toEqual(before);
  });

  it('records the switch of a bank: its loops at the next bar, and their note offs when it is pressed again', () => {
    setup({ pad: { 0: { sound: 1, playMode: LOOP }, 9: { sound: 1, playMode: LOOP } } });
    render(<UpRoughTingPanel instrumentId={ID} />);
    fireEvent.click(screen.getByRole('tab', { name: 'Desktop view' }));
    const bank = (): void => { fireEvent.click(screen.getByRole('button', { name: /^Loops of A Drums on or off/ })); };
    act(() => playAt(5));
    bank();
    const notes = [cell(0, 16).note, cell(1, 16).note].sort();
    expect(notes).toEqual([midiToNoteValue(36), PAD7].sort());
    lights(1 | 1 << 9);
    act(() => playAt(24));
    bank();
    expect([cell(0, 24).note, cell(1, 24).note]).toEqual([OFF, OFF]);
  });

  it('puts the loops of a bank on one row in step entry, and moves the cursor once', () => {
    setup({ pad: { 0: { sound: 1, playMode: LOOP }, 9: { sound: 1, playMode: LOOP } } });
    render(<UpRoughTingPanel instrumentId={ID} />);
    fireEvent.click(screen.getByRole('tab', { name: 'Desktop view' }));
    fireEvent.click(screen.getByRole('button', { name: /^Loops of A Drums on or off/ }));
    expect([cell(0, 0).note, cell(1, 0).note].every(Boolean)).toBe(true);
    expect(written().length).toBe(2);
    expect(useCursorStore.getState().cursor.rowIndex).toBe(1);
  });

  it('ends a held Key pad also when Record went off before it was let go', () => {
    setup({ pad: { 9: { playMode: KEY } } });
    render(<UpRoughTingPanel instrumentId={ID} />);
    playAt(4);
    down('Pad 7');
    useEditorStore.setState({ recordMode: false });
    playAt(7);
    up('Pad 7');
    expect(written()).toEqual([`0:4:${PAD7}`, `0:7:${OFF}`]);
  });

  it('keeps the note of an earlier loop when that loop was switched without Record since', () => {
    setup({ pad: { 9: { sound: 1, playMode: LOOP } } });
    render(<UpRoughTingPanel instrumentId={ID} />);
    playAt(5);
    tap('Pad 7');
    expect(written()).toEqual([`0:16:${PAD7}`]);
    lights(0); // stopped with the song
    useEditorStore.setState({ recordMode: false });
    tap('Pad 7');
    lights(0, 1 << 9);
    useEditorStore.setState({ recordMode: true });
    tap('Pad 7');
    expect(written()).toEqual([`0:16:${PAD7}`]);
  });

  it('never records a preview instrument from MIDI', () => {
    const preview = { ...useInstrumentStore.getState().instruments[0], id: 999, synthType: 'Synth' } as InstrumentConfig;
    useInstrumentStore.setState({ previewInstrument: preview });
    playAt(3);
    midi('noteOn', 50, 127);
    playAt(6);
    midi('noteOff', 50, 0);
    useInstrumentStore.setState({ previewInstrument: null });
    expect(written()).toEqual([]);
  });

  it('records MIDI of another instrument as the computer keyboard does: note off by Record Release, a chord by multi-channel record', () => {
    useInstrumentStore.setState((s) => ({ instruments: s.instruments.map((i) => ({ ...i, synthType: 'Synth' }) as InstrumentConfig) }));
    useEditorStore.getState().resetKeyTracking();
    useEditorStore.setState({ recReleaseEnabled: true, multiRecEnabled: true });
    playAt(3);
    midi('noteOn', 50, 127);
    midi('noteOn', 54, 127);
    playAt(6);
    midi('noteOff', 50, 0);
    playAt(8);
    midi('noteOff', 54, 0);
    useEditorStore.setState({ recReleaseEnabled: false, multiRecEnabled: false });
    expect(written()).toEqual([`0:3:${midiToNoteValue(50)}`, `0:6:${OFF}`, `1:3:${midiToNoteValue(54)}`, `1:8:${OFF}`]);
  });

  it('writes MIDI pads while the song plays, with their loudness and note off', () => {
    setup({ pad: { 14: { playMode: KEY } } });
    playAt(3);
    midi('noteOn', 50, 127);
    playAt(6);
    midi('noteOff', 50, 0);
    // group B starts one channel to the right of the cursor
    expect(cell(1, 3)).toMatchObject({ note: midiToNoteValue(50), instrument: ID, volume: 0x50 });
    expect(cell(1, 6).note).toBe(OFF);
  });
});

describe('Up Rough Ting pads by keyboard', () => {
  it.each([' ', 'Enter'])('a held "%s" starts the pad once and never scrolls the page', (key) => {
    render(<UpRoughTingPanel instrumentId={ID} />);
    // fireEvent gives false when the page's own answer to the key is stopped
    expect(fireEvent.keyDown(pad('Pad 7'), { key })).toBe(false);
    expect(fireEvent.keyDown(pad('Pad 7'), { key, repeat: true })).toBe(false);
    expect(written()).toEqual([`0:0:${PAD7}`]);
    fireEvent.keyUp(pad('Pad 7'), { key });
    fireEvent.keyDown(pad('Pad 7'), { key });
    expect(written()).toEqual([`0:0:${PAD7}`, `0:1:${PAD7}`]);
    expect(fireEvent.keyDown(pad('Pad 7'), { key: 'PageDown', repeat: true })).toBe(true);
  });
});

describe('Up Rough Ting sound list while the synth is not ready', () => {
  const press = (name: string) => fireEvent.click(pad(name));
  const open = () => {
    const synth = { sounding: [0, 0, 0, 0], waiting: [0, 0, 0, 0], watchers: new Set(), applyConfig: vi.fn(), songAttack: vi.fn(), releaseNote: vi.fn(), triggerRelease: vi.fn() };
    engine.synth = synth;
    let ready = (): void => {};
    engine.ready = new Promise((resolve) => { ready = resolve; });
    setup({ pad: { 0: { sound: 1, playMode: LOOP } }, sounds: [SOUND, { ...SOUND, number: 27, name: 'two' }] });
    const view = render(<UpRoughTingPanel instrumentId={ID} />);
    press('Sound');
    press('Hear 27 two');
    return { ...view, synth, ready: () => act(async () => { ready(); }) };
  };

  it('plays the chosen sound when the synth is ready and the list still open', async () => {
    const { synth, ready } = open();
    await ready();
    expect(synth.songAttack).toHaveBeenCalledTimes(1);
  });

  it.each(['Cancel', 'Use this sound'])('starts no pad after %s, and the synth has the kit that is shown', async (button) => {
    const { synth, ready } = open();
    press(button);
    await ready();
    expect(synth.songAttack).not.toHaveBeenCalled();
    expect(synth.applyConfig.mock.lastCall![0].pad[0].sound).toBe(button === 'Cancel' ? 1 : 27);
  });

  it('starts no pad for a cancelled choice when the list is open again', async () => {
    const { synth, ready } = open();
    press('Cancel');
    press('Sound');
    await ready();
    expect(synth.songAttack).not.toHaveBeenCalled();
  });

  it('lets the pad go when the panel closes with the list open, before or after the synth is ready', async () => {
    const early = open();
    early.unmount();
    await early.ready();
    expect(early.synth.songAttack).not.toHaveBeenCalled();
    const late = open();
    await late.ready();
    late.synth.releaseNote.mockClear();
    late.unmount();
    expect(late.synth.releaseNote.mock.calls).toEqual([['C2', undefined, -1]]);
  });
});

describe('Up Rough Ting Note Repeat in record mode', () => {
  it('writes every repeat of a held pad at the row that sounds, as a pad press', () => {
    vi.useFakeTimers();
    try {
      useTransportStore.setState({ bpm: 120 });
      render(<UpRoughTingPanel instrumentId={ID} />);
      fireEvent.click(screen.getByRole('tab', { name: 'Desktop view' }));
      fireEvent.click(screen.getByRole('button', { name: /^Note repeat/ }));
      const first = document.querySelector('[role="button"][data-pad="9"]')!;
      act(() => playAt(4));
      fireEvent.pointerDown(first);
      act(() => playAt(6));
      act(() => { vi.advanceTimersByTime(130); }); // Sixteenth at 120 BPM: every 125 ms
      act(() => playAt(8));
      act(() => { vi.advanceTimersByTime(125); });
      fireEvent.pointerUp(first);
      act(() => playAt(10));
      act(() => { vi.advanceTimersByTime(1000); });
      expect(written()).toEqual([`0:4:${PAD7}`, `0:6:${PAD7}`, `0:8:${PAD7}`]);
    } finally { vi.useRealTimers(); }
  });
});

describe('The loops that start with a project of a pack', () => {
  it('stand on row 0, each group from its own channel, and never in a song that has notes', () => {
    // the file counts from key 7: pad 0 is place 9 of group A, pad 9 is its lowest, pad 21 the lowest of group B
    expect(writeTingStarts(ID, [0, 21])).toBe(2);
    expect(written()).toEqual([`0:0:${PAD7}`, `1:0:${midiToNoteValue(36 + 12)}`]);
    expect(cell(0, 0).instrument).toBe(ID);
    expect(writeTingStarts(ID, [1])).toBe(0);
    expect(written()).toHaveLength(2);
  });

  it('two of one group take two channels', () => {
    expect(writeTingStarts(ID, [0, 1])).toBe(2);
    expect(written()).toEqual([`0:0:${PAD7}`, `1:0:${PAD8}`]);
  });
});

describe('The patterns and scenes of a project of a pack (synthetic project)', () => {
  const project = {
    name: 'P01', other: 0, synths: [], pads: [], starts: [],
    patterns: [
      { group: 0, number: 1, bars: 1, notes: [0, 1, 2, 3, 4].map((pad) => ({ tick: 24 * pad, pad, key: 60, velocity: 127, length: 24 })) },
      { group: 0, number: 2, bars: 1, notes: [{ tick: 0, pad: 0, key: 60, velocity: 127, length: 24 }] },
    ],
    scenes: [{ number: 1, patterns: [1, 0, 0, 0] }, { number: 2, patterns: [2, 0, 0, 0] }], song: [2, 1],
  };

  it('stand behind the patterns of the song, in the order of its song, and go away with one Undo', () => {
    const before = useTrackerStore.getState();
    const { told } = writeTingProject(ID, project);
    const s = useTrackerStore.getState(), n = before.patterns.length;
    expect(told[0]).toBe('2 scenes as patterns with 6 notes');
    expect(s.patterns).toHaveLength(n + 2);
    expect(s.patternOrder).toEqual([n + 1, n]);
    expect(s.currentPatternIndex).toBe(n + 1);
    expect(new Set(s.patterns.map((p) => p.channels.length))).toEqual(new Set([5]));
    expect(written()).toEqual([`0:0:${PAD7}`]);
    useTrackerStore.getState().undoEdit();
    expect(useTrackerStore.getState().patternOrder).toEqual(before.patternOrder);
    expect(useTrackerStore.getState().patterns.every((p) => p.channels.every((c) => c.rows.every((r) => !r.note)))).toBe(true);
  });

  it('are not written over a song that has notes, nor at another speed, and the answer says so', () => {
    useTransportStore.setState({ speed: 3 });
    expect(writeTingProject(ID, project).told).toEqual(['patterns and scenes not written: the song does not play at speed 6']);
    useTransportStore.setState({ speed: 6 });
    useTrackerStore.getState().setCell(0, 5, { note: PAD8, instrument: ID });
    const { patterns, patternOrder } = useTrackerStore.getState();
    expect(writeTingProject(ID, project)).toEqual({ starts: 0, told: ['patterns and scenes not written: the song has notes already'] });
    expect(useTrackerStore.getState().patterns).toBe(patterns);
    expect(useTrackerStore.getState().patternOrder).toBe(patternOrder);
  });
});
