/** GF-5 pattern library: save, insert with instruments, bundle file, refusals, undo. */
import 'fake-indexeddb/auto';
import { describe, it, expect, beforeEach, vi } from 'vitest';

// Instrument writes reach for the audio engine; none exists under test.
vi.mock('@engine/ToneEngine', () => ({
  getToneEngine: () => ({ disposeInstrument: vi.fn(), invalidateInstrument: vi.fn(), ensureInstrumentReady: vi.fn() }),
}));
vi.mock('file-saver', () => ({ saveAs: vi.fn() }));

import { saveAs } from 'file-saver';
import { useTrackerStore } from '../useTrackerStore';
import { useInstrumentStore } from '../useInstrumentStore';
import { useHistoryStore } from '../useHistoryStore';
import { useFormatStore } from '../useFormatStore';
import { useCursorStore } from '../useCursorStore';
import { usePatternLibraryStore } from '../usePatternLibraryStore';
import { readStoredPatterns, removeStoredPattern, storePatterns } from '@/lib/patternLibrary/patternLibraryDB';
import { bundleToJson, filterPatterns, parseBundle, sameInstrument } from '@/lib/patternLibrary/patternLibrary';
import { resetStore } from './_harness';

const lib = () => usePatternLibraryStore.getState();
const tracker = () => useTrackerStore.getState();
const instruments = () => useInstrumentStore.getState().instruments;
const bundleFile = (text: string) => new File([text], 'pack.dbpat');

/** A song with two instruments and notes for both in pattern 0. Returns their ids. */
function songWithNotes(): [number, number] {
  const a = useInstrumentStore.getState().createInstrument({ name: 'Lead' });
  const b = useInstrumentStore.getState().createInstrument({ name: 'Bass' });
  useTrackerStore.setState((s) => {
    Object.assign(s.patterns[0].channels[0].rows[0], { note: 49, instrument: a, effTyp: 0, eff: 0 });
    Object.assign(s.patterns[0].channels[1].rows[4], { note: 37, instrument: b });
  });
  return [a, b];
}

/** A different song: no instruments, empty pattern. */
function newSong(): void {
  resetStore(useTrackerStore);
  resetStore(useInstrumentStore);
  useInstrumentStore.setState((s) => { s.instruments = []; });
  useHistoryStore.getState().clearHistory();
}

describe('pattern library', () => {
  beforeEach(async () => {
    for (const p of await readStoredPatterns()) await removeStoredPattern(p.id);
    resetStore(usePatternLibraryStore);
    resetStore(useCursorStore);
    useFormatStore.getState().reset();
    newSong();
    await lib().load();
  });

  it('save then insert in another song gives equal cells and instruments', async () => {
    const [a, b] = songWithNotes();
    const savedCells = structuredClone(tracker().patterns[0].channels.map((c) => c.rows));
    const savedInstruments = structuredClone(instruments());
    const entry = await lib().saveCurrent('Riff');
    expect(entry?.instruments.map((i) => i.id).sort()).toEqual([a, b].sort());
    expect((await readStoredPatterns()).map((p) => p.name)).toEqual(['Riff']);

    newSong();
    expect(lib().insert(entry!.id, 'new-pattern')).toBe(true);
    const added = tracker().patterns.at(-1)!;
    expect(tracker().patternOrder.at(-1)).toBe(tracker().patterns.length - 1);
    expect(instruments()).toHaveLength(2);
    // Each cell plays the instrument it was saved with, whatever number it got.
    added.channels.forEach((channel, c) => channel.rows.forEach((cell, r) => {
      const was = savedCells[c][r];
      expect({ ...cell, instrument: 0 }).toEqual({ ...was, instrument: 0 });
      if (was.instrument) {
        const now = instruments().find((i) => i.id === cell.instrument)!;
        expect(sameInstrument(now, savedInstruments.find((i) => i.id === was.instrument)!)).toBe(true);
      }
    }));
  });

  it('instruments move to free numbers, and an identical one is used again', async () => {
    songWithNotes();
    const entry = (await lib().saveCurrent('Riff'))!;
    const lead = structuredClone(entry.instruments.find((i) => i.name === 'Lead')!);
    const bass = entry.instruments.find((i) => i.name === 'Bass')!;

    newSong();
    // The song holds something else on the saved numbers, and the same Lead on number 5.
    useInstrumentStore.getState().createInstrument({ name: 'Other 1' });
    useInstrumentStore.getState().createInstrument({ name: 'Other 2' });
    useInstrumentStore.getState().addInstrument({ ...lead, id: 5 });
    const before = instruments().length;

    expect(lib().insert(entry.id, 'new-pattern')).toBe(true);
    expect(instruments()).toHaveLength(before + 1); // only Bass is new
    const added = tracker().patterns.at(-1)!;
    expect(added.channels[0].rows[0].instrument).toBe(5);
    const bassId = added.channels[1].rows[4].instrument;
    expect([1, 2, 5]).not.toContain(bassId);
    expect(sameInstrument(instruments().find((i) => i.id === bassId)!, bass)).toBe(true);

    // A second insert adds no instrument at all.
    expect(lib().insert(entry.id, 'new-pattern')).toBe(true);
    expect(instruments()).toHaveLength(before + 1);
  });

  it('a selection is saved as its block and pasted at the cursor', async () => {
    songWithNotes();
    useCursorStore.setState({ selection: { startChannel: 1, endChannel: 1, startRow: 4, endRow: 7, startColumn: 'note', endColumn: 'note', columnTypes: ['note'] } });
    const entry = (await lib().saveCurrent('Bass bit'))!;
    expect([entry.channels.length, entry.rows, entry.instruments.length]).toEqual([1, 4, 1]);
    useCursorStore.setState({ selection: null, cursor: { ...useCursorStore.getState().cursor, channelIndex: 2, rowIndex: 8 } });
    expect(lib().insert(entry.id, 'at-cursor')).toBe(true);
    expect(tracker().patterns[0].channels[2].rows[8].note).toBe(37);
  });

  it('a bundle file round trip keeps cells and sample bytes', async () => {
    songWithNotes();
    const entry = (await lib().saveCurrent('Riff'))!;
    const withAudio = { ...entry, instruments: [{ ...entry.instruments[0], sample: { ...(entry.instruments[0].sample ?? {}), audioBuffer: new Uint8Array([1, 2, 3, 250]).buffer } }, entry.instruments[1]] } as typeof entry;
    expect(parseBundle(bundleToJson([withAudio]))).toEqual([withAudio]);

    lib().exportBundle([entry.id]);
    const blob = vi.mocked(saveAs).mock.calls.at(-1)![0] as Blob;
    expect(vi.mocked(saveAs).mock.calls.at(-1)![1]).toBe('pattern-library.dbpat');
    expect(await lib().importBundle(bundleFile(await blob.text()))).toBe(1);
    const stored = await readStoredPatterns();
    expect(stored).toHaveLength(2); // added beside the one already there
    expect(stored.map(({ id: _id, ...rest }) => rest)).toEqual([entry, entry].map(({ id: _id, ...rest }) => rest));
  });

  it('a broken bundle stores nothing and says why', async () => {
    songWithNotes();
    const entry = (await lib().saveCurrent('Riff'))!;
    await removeStoredPattern(entry.id);
    const good = JSON.parse(bundleToJson([entry, entry]));
    good.patterns[1].channels[0].rows.pop(); // second pattern is damaged, the first is fine
    await expect(lib().importBundle(bundleFile(JSON.stringify(good)))).rejects.toThrow(/pattern 2 channel 1 does not have 64 rows/);
    await expect(lib().importBundle(bundleFile('not json'))).rejects.toThrow(/not a pattern library bundle/);
    await expect(lib().importBundle(bundleFile(JSON.stringify({ ...good, schema: 99 })))).rejects.toThrow(/version 99/);
    expect(await readStoredPatterns()).toEqual([]);
  });

  it('a song whose format cannot take the pattern is left unchanged', async () => {
    songWithNotes();
    useTrackerStore.setState((s) => { s.patterns[0].channels[0].rows[0].volume = 0x90; }); // a volume column command
    const entry = (await lib().saveCurrent('Riff'))!;

    newSong();
    useFormatStore.setState({ songFormat: 'MOD' }); // MOD has no volume column
    const patterns = tracker().patterns;
    const order = tracker().patternOrder;
    expect(lib().insert(entry.id, 'new-pattern')).toBe(false);
    expect(lib().insert(entry.id, 'at-cursor')).toBe(false);
    expect(tracker().patterns).toBe(patterns);
    expect(tracker().patternOrder).toBe(order);
    expect(instruments()).toEqual([]);
    expect(useHistoryStore.getState().undoStack).toHaveLength(0);
  });

  it('a pattern with more channels than the song is refused whole', async () => {
    songWithNotes();
    const entry = (await lib().saveCurrent('Riff'))!;
    useCursorStore.setState({ cursor: { ...useCursorStore.getState().cursor, channelIndex: 1, rowIndex: 0 } });
    const patterns = tracker().patterns;
    expect(lib().insert(entry.id, 'at-cursor')).toBe(false);
    expect(tracker().patterns).toBe(patterns);
  });

  it('undo of an insert takes the pattern, the order entry and the instruments out again', async () => {
    songWithNotes();
    const entry = (await lib().saveCurrent('Riff'))!;
    newSong();
    useInstrumentStore.getState().createInstrument({ name: 'Own' }); // the store never drops its last instrument
    const own = structuredClone(instruments());
    const patterns = structuredClone(tracker().patterns);
    const order = [...tracker().patternOrder];

    lib().insert(entry.id, 'new-pattern');
    expect(useHistoryStore.getState().undoStack).toHaveLength(1);
    tracker().undoEdit();
    expect(tracker().patterns).toEqual(patterns);
    expect(tracker().patternOrder).toEqual(order);
    expect(instruments()).toEqual(own);

    tracker().redoEdit();
    expect(tracker().patterns).toHaveLength(patterns.length + 1);
    expect(instruments()).toHaveLength(3);
  });

  it('rename and delete with undo reach the stored library', async () => {
    songWithNotes();
    const entry = (await lib().saveCurrent('Riff'))!;
    await lib().rename(entry.id, 'Main riff');
    expect((await readStoredPatterns())[0].name).toBe('Main riff');
    await lib().remove(entry.id);
    expect(await readStoredPatterns()).toEqual([]);
    const { useNotificationStore } = await import('../useNotificationStore');
    useNotificationStore.getState().notifications.at(-1)!.action!.run();
    await vi.waitFor(async () => expect(await readStoredPatterns()).toHaveLength(1));
    expect(lib().entries.map((e) => e.name)).toEqual(['Main riff']);
  });

  it('a kind chosen at saving is stored, filtered on, and can be changed', async () => {
    songWithNotes();
    const beat = (await lib().saveCurrent('Beat', 'drums'))!;
    await lib().saveCurrent('Line', 'bass');
    await lib().saveCurrent('Plain');
    const names = (kind: string, query = '') => filterPatterns(lib().entries, query, kind).map((e) => e.name).sort();
    expect(names('all')).toEqual(['Beat', 'Line', 'Plain']);
    expect([names('drums'), names('bass'), names('melody'), names('other')]).toEqual([['Beat'], ['Line'], [], ['Plain']]);
    expect(names('drums', 'line')).toEqual([]);

    const storedKind = async () => (await readStoredPatterns()).find((p) => p.id === beat.id)?.kind;
    expect(await storedKind()).toBe('drums');
    await lib().setKind(beat.id, 'melody');
    expect([names('drums'), names('melody'), await storedKind()]).toEqual([[], ['Beat'], 'melody']);
    await lib().setKind(beat.id, undefined);
    expect([names('other'), await storedKind()]).toEqual([['Beat', 'Plain'], undefined]);
  });

  it('an entry stored before kinds existed loads and counts as Other', async () => {
    songWithNotes();
    const { kind: _kind, ...old } = (await lib().saveCurrent('Old'))!;
    expect('kind' in old).toBe(false);
    await storePatterns([old]);
    await lib().load();
    expect(filterPatterns(lib().entries, '', 'all')).toHaveLength(1);
    expect(filterPatterns(lib().entries, '', 'other')).toHaveLength(1);
  });

  it('a bundle carries the kind, and one without or with an unknown kind still imports', async () => {
    songWithNotes();
    const entry = (await lib().saveCurrent('Beat', 'drums'))!;
    await removeStoredPattern(entry.id);
    const doc = JSON.parse(bundleToJson([entry, entry, entry, entry]));
    delete doc.patterns[1].kind;
    doc.patterns[2].kind = 'polka';
    doc.patterns[3].kind = 7;
    expect(await lib().importBundle(bundleFile(JSON.stringify(doc)))).toBe(4);
    const kinds = (await readStoredPatterns()).map((p) => p.kind);
    expect(kinds.filter((k) => k === 'drums')).toHaveLength(1);
    expect(kinds.filter((k) => k === undefined)).toHaveLength(3);
  });
});
