/** Pasted notes sound as they did where they were copied: the instrument comes along (row PASTE-LOSES-INSTRUMENT). */
import { describe, it, expect, beforeEach, vi } from 'vitest';

// Instrument writes reach for the audio engine; none exists under test.
vi.mock('@engine/ToneEngine', () => ({
  getToneEngine: () => ({
    disposeInstrument: vi.fn(), invalidateInstrument: vi.fn(), ensureInstrumentReady: vi.fn(),
    disposeAllInstruments: vi.fn(), preloadInstruments: () => Promise.resolve(),
  }),
}));

import { useTrackerStore } from '../useTrackerStore';
import { useInstrumentStore } from '../useInstrumentStore';
import { useHistoryStore } from '../useHistoryStore';
import { useFormatStore } from '../useFormatStore';
import { useCursorStore } from '../useCursorStore';
import { useNotificationStore } from '../useNotificationStore';
import { resetStore } from './_harness';

const tracker = () => useTrackerStore.getState();
const inst = () => useInstrumentStore.getState();
const cell = (ch: number, row: number, p = 0) => tracker().patterns[p].channels[ch].rows[row];
const nameAt = (ch: number, row: number) => inst().instruments.find((i) => i.id === cell(ch, row).instrument)?.name;
const names = () => inst().instruments.map((i) => i.name);
const cursorAt = (channelIndex: number, rowIndex: number) =>
  useCursorStore.setState((s) => ({ selection: null, cursor: { ...s.cursor, channelIndex, rowIndex, columnType: 'note' } }));

/** Another song: empty patterns, the given instruments from number 1 on. */
function song(...instrumentNames: string[]): void {
  const { clipboard, trackClipboard, patternClipboard, ...rest } = tracker();
  const carried = Object.fromEntries(Object.entries(rest).filter(([k]) => k.endsWith('ClipboardInstruments')));
  resetStore(useTrackerStore);
  useTrackerStore.setState({ clipboard, trackClipboard, patternClipboard, ...carried });
  inst().reset();
  useInstrumentStore.setState((s) => { s.instruments = []; s.currentInstrumentId = null; });
  for (const name of instrumentNames) inst().createInstrument({ name });
  useHistoryStore.getState().clearHistory();
  cursorAt(0, 0);
}

/** The copied song: number 1 is the Kick, one note of it, copied as block, track and pattern. */
function copyKick(): void {
  song('Kick', 'Other');
  useTrackerStore.setState((s) => { Object.assign(s.patterns[0].channels[0].rows[0], { note: 49, instrument: 1 }); });
  tracker().copySelection();
  tracker().copyTrack(0);
  tracker().copyPattern();
}

describe('paste brings the instrument', () => {
  beforeEach(() => {
    resetStore(useCursorStore);
    useFormatStore.getState().reset();
    useNotificationStore.setState({ notifications: [] });
    useTrackerStore.setState({ clipboard: null, trackClipboard: null, patternClipboard: null });
  });

  const doors: [string, () => void][] = [
    ['paste', () => tracker().paste()],
    ['mix', () => tracker().pasteMix()],
    ['flood', () => tracker().pasteFlood()],
    ['push forward', () => tracker().pastePushForward()],
    ['overflow', () => tracker().pasteOverflow()],
    ['swap', () => tracker().swapSelection()],
    ['track', () => tracker().pasteTrack(0)],
    ['pattern', () => tracker().pastePattern()],
  ];
  it.each(doors)('%s into another song keeps the sound, in one undo step', (_name, paste) => {
    copyKick();
    song('Ting');
    paste();
    expect(cell(0, 0).note).toBe(49);
    expect(nameAt(0, 0)).toBe('Kick');
    expect(names()).toEqual(['Ting', 'Kick']);
    expect(inst().currentInstrumentId).toBe(1);
    tracker().undoEdit();
    expect(cell(0, 0).note).toBe(0);
    expect(names()).toEqual(['Ting']);
  });

  it('a second paste uses the instrument the first one brought, also after an edit', () => {
    copyKick();
    song('Ting');
    tracker().paste();
    inst().updateInstrument(cell(0, 0).instrument, { volume: -20 });
    cursorAt(1, 4);
    tracker().paste();
    expect(names()).toEqual(['Ting', 'Kick']);
    expect(nameAt(1, 4)).toBe('Kick');
  });

  it('an identical instrument in the other song is used', () => {
    copyKick();
    const kick = structuredClone(inst().instruments[0]);
    song('Ting', 'Bass');
    useInstrumentStore.setState((s) => { s.instruments.push({ ...kick, id: 3 }); });
    tracker().paste();
    expect(cell(0, 0).instrument).toBe(3);
    expect(names()).toHaveLength(3);
  });

  it('the same song keeps the number, also when the instrument was edited since the copy', () => {
    copyKick();
    inst().updateInstrument(1, { volume: -20 });
    cursorAt(1, 4);
    tracker().paste();
    expect(cell(1, 4).instrument).toBe(1);
    expect(names()).toEqual(['Kick', 'Other']);
  });

  it('an instrument deleted since the copy comes back, also when its number went to a new one', () => {
    copyKick();
    inst().deleteInstrument(1);
    const other = structuredClone(inst().instruments[0]);
    useInstrumentStore.setState((s) => { s.instruments.unshift({ ...other, id: 1, name: 'New one' }); });
    cursorAt(1, 4);
    tracker().paste();
    expect(nameAt(1, 4)).toBe('Kick');
    expect(names()).toContain('New one');
  });

  it('a full song gets the notes and one notice', () => {
    copyKick();
    song('Ting');
    const one = structuredClone(inst().instruments[0]);
    useInstrumentStore.setState((s) => {
      s.instruments = Array.from({ length: 128 }, (_, i) => ({ ...structuredClone(one), id: i + 1, name: `Full ${i + 1}` }));
    });
    tracker().paste();
    expect(cell(0, 0).note).toBe(49);
    expect(inst().instruments).toHaveLength(128);
    expect(useNotificationStore.getState().notifications).toHaveLength(1);
  });

  it('a song reopened from its tab, without the decoded audio, keeps the number', async () => {
    song('Kick');
    useInstrumentStore.setState((s) => { s.instruments[0].sample = { ...s.instruments[0].sample, url: 'data:audio/wav;base64,AA==', audioBuffer: new ArrayBuffer(4) } as never; });
    useTrackerStore.setState((s) => { Object.assign(s.patterns[0].channels[0].rows[0], { note: 49, instrument: 1 }); });
    tracker().copySelection();
    const saved = structuredClone(inst().instruments);
    delete saved[0].sample!.audioBuffer;
    inst().loadInstruments(saved);
    await Promise.resolve();
    cursorAt(1, 4);
    tracker().paste();
    expect(cell(1, 4).instrument).toBe(1);
    expect(inst().instruments).toHaveLength(1);
  });

  it('notes in the further note columns bring their instruments too', () => {
    song('Kick', 'Other');
    useTrackerStore.setState((s) => {
      Object.assign(s.patterns[0].channels[0].rows[0], { note: 49, instrument: 1, extraNotes: [{ note: 52, instrument: 2 }] });
    });
    tracker().copyTrack(0);
    song('Ting');
    tracker().pasteTrack(0);
    expect(names()).toEqual(['Ting', 'Kick', 'Other']);
    expect(cell(0, 0).extraNotes?.[0].instrument).toBe(3);
  });
});
