/**
 * Two whole copies of the stores and the sync layer, joined by a wire: what one person of a session does to the pattern
 * list, the cells, the instruments or the song settings is what the other one has, also while a song is still opening.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { installWasmNodeFetches } from '@lib/import/__tests__/helpers/dwNodeFetch';
import type { Pattern } from '@typedefs';
import type { InstrumentConfig } from '@/types/instrument';
import type { AutomationCurve } from '@/types/automation';
import type { CollaborationClient } from '../CollaborationClient';
import type { DataChannelMsg } from '../types';

/** The decode of the shared song waits for this. */
const gate = vi.hoisted(() => ({ decode: Promise.resolve() as Promise<void> }));

vi.mock('@/engine/ToneEngine', () => {
  const engine = new Proxy({}, { get: () => () => Promise.resolve() });
  return { getToneEngine: () => engine };
});
vi.mock('@/engine/ChannelEffectsManager', () => {
  const manager = new Proxy({}, { get: () => () => Promise.resolve() });
  return { getChannelEffectsManager: () => manager };
});
vi.mock('@stores/useInstrumentTypeStore', () => ({
  useInstrumentTypeStore: { getState: () => ({ resetClassified: () => {}, classifyInstruments: () => {} }) },
}));
vi.mock('@/lib/song/restoreFromStoredBytes', async (orig) => {
  const actual = await orig<typeof import('@/lib/song/restoreFromStoredBytes')>();
  return {
    ...actual,
    restoreFromStoredBytes: async (...a: Parameters<typeof actual.restoreFromStoredBytes>) => {
      await gate.decode;
      return actual.restoreFromStoredBytes(...a);
    },
  };
});

/** One browser: its own module graph, so its own stores and sync state. */
async function browser() {
  vi.resetModules();
  const { useCursorStore } = await import('@/stores/useCursorStore');
  const { useTrackerStore } = await import('@/stores/useTrackerStore');
  const { useInstrumentStore } = await import('@/stores/useInstrumentStore');
  const { useMixerStore } = await import('@/stores/useMixerStore');
  const { useTransportStore } = await import('@/stores/useTransportStore');
  const { useAutomationStore } = await import('@/stores/useAutomationStore');
  const { useSongLoadStore } = await import('@/stores/useSongLoadStore');
  const { useHistoryStore } = await import('@/stores/useHistoryStore');
  const { useFormatStore } = await import('@/stores/useFormatStore');
  const modulators = await import('@/stores/instrumentModulators');
  const hybrid = {
    ...await import('@/lib/song/amigaHybridSongEdits'), ...await import('@/engine/amigahybrid/amigaHybridParams'),
    ...await import('@/lib/import/formats/amigaHybridWasm'), ...await import('@/lib/import/formats/AmigaHybridParser'),
  };
  const sync = await import('../SongSyncLayer');
  const inbox: DataChannelMsg[] = [];
  return {
    sync, inbox, modulators, hybrid, formatStore: useFormatStore, history: useHistoryStore, cursor: useCursorStore, trackerStore: useTrackerStore, automationStore: useAutomationStore,
    tracker: () => useTrackerStore.getState(),
    instruments: () => useInstrumentStore.getState(),
    mixer: () => useMixerStore.getState(),
    transport: () => useTransportStore.getState(),
    loading: () => useSongLoadStore.getState().depth,
    song: () => JSON.parse(JSON.stringify({
      patterns: useTrackerStore.getState().patterns.map((p) => ({ id: p.id, name: p.name, length: p.length, rows: p.channels.map((c) => c.rows) })),
      order: useTrackerStore.getState().patternOrder,
      instruments: useInstrumentStore.getState().instruments.map((i) => ({ id: i.id, name: i.name, volume: i.volume, envelope: i.envelope })),
      volumes: useMixerStore.getState().channels.slice(0, 4).map((c) => c.volume),
      tempo: [useTransportStore.getState().bpm, useTransportStore.getState().speed, useTransportStore.getState().grooveTemplateId],
      curves: useAutomationStore.getState().curves,
    })) as { patterns: Array<{ id: string; rows: Array<Array<{ note: number }>> }>; order: number[] },
  };
}
type Browser = Awaited<ReturnType<typeof browser>>;

let creator: Browser;
let joiner: Browser;

const wireTo = (b: Browser): CollaborationClient =>
  ({ send: (m: DataChannelMsg) => { b.inbox.push(JSON.parse(JSON.stringify(m)) as DataChannelMsg); } }) as unknown as CollaborationClient;
const deliver = (b: Browser) => { for (const m of b.inbox.splice(0)) b.sync.applyRemotePatch(m); };
/** Past the settings interval, with everything on the wire delivered both ways. */
async function settle(): Promise<void> {
  for (let i = 0; i < 2; i++) {
    deliver(joiner); deliver(creator);
    await new Promise((r) => setTimeout(r, 130));
  }
  expect([...joiner.inbox, ...creator.inbox], 'nothing goes back and forth').toEqual([]);
}
const opened = () => vi.waitFor(() => expect(joiner.tracker().patterns[0].id).toBe('p0'), { timeout: 20_000 })
  .then(() => vi.waitFor(() => expect(joiner.loading()).toBe(0), { timeout: 20_000 })).then(() => new Promise((r) => setTimeout(r, 30)));

const cell = (note: number) => ({ note, instrument: 1, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 });
const pattern = (n: number): Pattern => ({
  id: `p${n}`, name: `Pattern ${n}`, length: 8,
  channels: [{
    id: `c${n}`, name: 'Lead', muted: false, solo: false, collapsed: false, volume: 80, pan: 0, instrumentId: null, color: null,
    rows: Array.from({ length: 8 }, (_, r) => cell(10 * (n + 1) + r)),
  }],
});
const instrument = (id: number): InstrumentConfig => ({
  id, name: `Voice ${id}`, type: 'synth', synthType: 'Synth', volume: -6, pan: 0, effects: [],
  envelope: { attack: 10, decay: 200, sustain: 50, release: 300 },
} as unknown as InstrumentConfig);
const curve = (id: string): AutomationCurve => ({
  id, patternId: 'p1', channelIndex: 0, parameter: 'volume', mode: 'curve', interpolation: 'linear', points: [{ row: 0, value: 0.5 }], enabled: true,
} as unknown as AutomationCurve);
/** The notes a person hears from start to end. */
const music = (b: Browser) => { const { patterns, order } = b.song(); return order.flatMap((p) => patterns[p].rows[0].map((r) => r.note)); };

describe('two people share one song', { timeout: 60_000 }, () => {
  beforeAll(async () => { creator = await browser(); joiner = await browser(); }, 120_000);

  beforeEach(async () => {
    for (const b of [creator, joiner]) { b.sync.stopSongSync(); b.inbox.length = 0; }
    gate.decode = Promise.resolve();
    creator.tracker().loadPatterns([0, 1, 2, 3].map(pattern), [0, 1, 2, 1, 3]);
    joiner.tracker().loadPatterns([{ ...pattern(7), id: 'own' }], [0]);
    creator.instruments().loadInstruments([instrument(1), instrument(2)]);
    creator.automationStore.getState().loadCurves([]);
    creator.transport().setGrooveTemplate('straight');
    creator.transport().setBPM(125);
    creator.transport().setSpeed(6);
    await new Promise((r) => setTimeout(r, 30));
    creator.sync.startSongSync(wireTo(joiner), true);
    joiner.sync.startSongSync(wireTo(creator), true);
  });

  const join = async () => { creator.sync.sendFullSync(wireTo(joiner)); deliver(joiner); await opened(); await settle(); };

  it('the two browsers do not share stores', () => {
    expect(creator.trackerStore).not.toBe(joiner.trackerStore);
    expect(joiner.tracker().patterns[0].id).toBe('own');
  });

  it('a note typed before the joiner has the song stays out of the creator\'s song', async () => {
    joiner.tracker().setCell(0, 0, { note: 77 });
    deliver(creator);
    await join();
    expect(creator.song().patterns[0].rows[0][0].note).toBe(10);
    expect(joiner.song()).toEqual(creator.song());
  });

  it('notes, a delete and a knob from the creator during the decode are in the joiner\'s song', async () => {
    let decoded = (): void => {};
    gate.decode = new Promise((r) => { decoded = r; });
    creator.sync.sendFullSync(wireTo(joiner));
    deliver(joiner);
    creator.tracker().setCell(0, 2, { note: 55 });
    creator.tracker().deletePattern(2);
    creator.instruments().updateInstrument(2, { volume: -30 });
    await new Promise((r) => setTimeout(r, 130));
    deliver(joiner);
    expect(joiner.tracker().patterns[0].id, 'still decoding').toBe('own');
    decoded();
    await opened();
    await settle();
    expect(joiner.song().patterns.map((p) => p.id)).toEqual(['p0', 'p1', 'p3']);
    expect(joiner.song().patterns[0].rows[0][2].note).toBe(55);
    expect(joiner.instruments().instruments[1].volume).toBe(-30);
    expect(joiner.song()).toEqual(creator.song());
  });

  it('after a delete by one, a note of the other lands in the same pattern on both sides', async () => {
    await join();
    joiner.tracker().deletePattern(1, true);
    await settle();
    expect(creator.song().order).toEqual([0, 1, 2]);
    creator.tracker().setCurrentPattern(1);
    creator.tracker().setCell(0, 5, { note: 66 });
    await settle();
    expect(joiner.song().patterns[1]).toMatchObject({ id: 'p2' });
    expect(joiner.song().patterns[1].rows[0][5].note).toBe(66);
    expect(joiner.song()).toEqual(creator.song());
  });

  const listEdits: Array<[string, (b: Browser) => void]> = [
    ['split', (b) => { b.tracker().setCurrentPattern(1); b.cursor.setState((s) => ({ cursor: { ...s.cursor, rowIndex: 3 } })); b.tracker().splitPatternAtCursor(); }],
    ['join', (b) => { b.tracker().setCurrentPattern(0); b.tracker().joinPatterns(); }],
    ['move', (b) => b.tracker().reorderPatterns(0, 3)],
  ];
  for (const [name, edit] of listEdits) {
    for (const who of ['creator', 'joiner'] as const) {
      it(`a ${name} by the ${who} plays the same music on both sides, and so does its undo`, async () => {
        await join();
        const before = creator.song();
        const heard = music(creator);
        const b = who === 'creator' ? creator : joiner;
        edit(b);
        await settle();
        expect(b.song().patterns).not.toEqual(before.patterns);
        expect(joiner.song()).toEqual(creator.song());
        expect(music(joiner)).toEqual(heard);
        expect(music(creator)).toEqual(heard);
        b.tracker().undoEdit();
        await settle();
        expect(creator.song()).toEqual(before);
        expect(joiner.song()).toEqual(before);
      });
    }
  }

  it('a deleted pattern comes back on both sides with undo', async () => {
    await join();
    const before = creator.song();
    creator.tracker().deletePattern(1, true);
    await settle();
    expect(joiner.song().patterns).toHaveLength(3);
    creator.tracker().undoEdit();
    await settle();
    expect(creator.song()).toEqual(before);
    expect(joiner.song()).toEqual(before);
  });

  const note = (b: Browser, id: string, row: number) => b.song().patterns.find((p) => p.id === id)?.rows[0][row]?.note;
  const type = (b: Browser, id: string, row: number, n: number) => b.tracker().setCell(0, row, { note: n }, b.song().patterns.findIndex((p) => p.id === id));
  const ids = (b: Browser) => b.song().patterns.map((p) => p.id);

  it('undo and redo of a note keep the note the other person typed in the same pattern since', async () => {
    await join();
    type(creator, 'p0', 0, 70);
    await settle();
    type(joiner, 'p0', 5, 71);
    await settle();
    creator.tracker().undoEdit();
    await settle();
    expect([note(creator, 'p0', 0), note(creator, 'p0', 5)]).toEqual([10, 71]);
    expect(joiner.song()).toEqual(creator.song());
    creator.tracker().redoEdit();
    await settle();
    expect([note(creator, 'p0', 0), note(creator, 'p0', 5)]).toEqual([70, 71]);
    expect(joiner.song()).toEqual(creator.song());
  });

  it('undo keeps what the other person put in the same cell since', async () => {
    await join();
    type(creator, 'p0', 0, 70);
    await settle();
    joiner.tracker().setCell(0, 0, { volume: 33 }, 0);
    await settle();
    creator.tracker().undoEdit();
    await settle();
    expect(creator.tracker().patterns[0].channels[0].rows[0]).toMatchObject({ note: 10, volume: 33 });
    type(creator, 'p0', 1, 70);
    await settle();
    type(joiner, 'p0', 1, 71);
    await settle();
    creator.tracker().undoEdit();
    await settle();
    expect(note(creator, 'p0', 1)).toBe(71);
    expect(joiner.song()).toEqual(creator.song());
  });

  it('a note typed while the other person\'s undo is on its way stays on both sides', async () => {
    await join();
    type(creator, 'p0', 0, 70);
    await settle();
    creator.tracker().undoEdit();
    type(joiner, 'p0', 5, 71);
    await settle();
    expect([note(creator, 'p0', 0), note(creator, 'p0', 5)]).toEqual([10, 71]);
    expect(joiner.song()).toEqual(creator.song());
  });

  it('undo goes to the pattern it was typed in after the other person deleted an earlier one', async () => {
    await join();
    type(creator, 'p2', 0, 70);
    await settle();
    joiner.tracker().deletePattern(0, true);
    await settle();
    creator.tracker().undoEdit();
    await settle();
    expect(ids(creator)).toEqual(['p1', 'p2', 'p3']);
    expect([note(creator, 'p1', 0), note(creator, 'p2', 0), note(creator, 'p3', 0)]).toEqual([20, 30, 40]);
    expect(joiner.song()).toEqual(creator.song());
  });

  it('undo of a note in a pattern the other person deleted changes nothing', async () => {
    await join();
    type(creator, 'p1', 0, 70);
    await settle();
    joiner.tracker().deletePattern(1, true);
    await settle();
    const before = creator.song();
    creator.tracker().undoEdit();
    await settle();
    expect(creator.song()).toEqual(before);
    expect(joiner.song()).toEqual(before);
  });

  for (const who of ['creator', 'joiner'] as const) {
    it(`a delete by the ${who} that crosses a note of the other person leaves the same song on both sides, with the note`, async () => {
      await join();
      const [deletes, types] = who === 'creator' ? [creator, joiner] : [joiner, creator];
      deletes.tracker().deletePattern(0, true);
      type(types, 'p1', 5, 71);
      await settle();
      expect(ids(creator)).toEqual(['p1', 'p2', 'p3']);
      expect([note(creator, 'p1', 5), note(creator, 'p2', 5)]).toEqual([71, 35]);
      expect(joiner.song()).toEqual(creator.song());
    });
  }

  it('two deletes that cross, and a note in a pattern being deleted, leave the same song on both sides', async () => {
    await join();
    creator.tracker().deletePattern(0, true);
    joiner.tracker().deletePattern(1, true);
    type(joiner, 'p0', 5, 71);
    await settle();
    expect(ids(creator)).toEqual(['p2', 'p3']);
    expect(creator.song().order).toEqual([0, 1]);
    expect(joiner.song()).toEqual(creator.song());
  });

  it('a move is not undone by old numbers after the other person deleted a pattern, and older notes still are', async () => {
    await join();
    type(creator, 'p2', 0, 70);
    creator.tracker().reorderPatterns(0, 3);
    await settle();
    joiner.tracker().deletePattern(0, true); // p1 stands first now
    await settle();
    const before = creator.song();
    creator.tracker().undoEdit();
    await settle();
    expect(creator.song()).toEqual(before);
    creator.tracker().undoEdit();
    await settle();
    expect(ids(creator)).toEqual(['p2', 'p3', 'p0']);
    expect(note(creator, 'p2', 0)).toBe(30);
    expect(joiner.song()).toEqual(creator.song());
  });

  it('a split is undone with the note the other person typed in the kept part, and not undone when it would lose one', async () => {
    await join();
    const split = async () => {
      creator.tracker().setCurrentPattern(1);
      creator.cursor.setState((s) => ({ cursor: { ...s.cursor, rowIndex: 3 } }));
      creator.tracker().splitPatternAtCursor();
      await settle();
    };
    await split();
    type(joiner, 'p1', 1, 71);
    await settle();
    creator.tracker().undoEdit();
    await settle();
    expect(ids(creator)).toEqual(['p0', 'p1', 'p2', 'p3']);
    expect([note(creator, 'p1', 1), note(creator, 'p1', 6)]).toEqual([71, 26]);
    expect(joiner.song()).toEqual(creator.song());
    await split();
    joiner.tracker().setCell(0, 1, { note: 72 }, 2);
    await settle();
    const before = creator.song();
    creator.tracker().undoEdit();
    await settle();
    expect(creator.song()).toEqual(before);
    expect(joiner.song()).toEqual(before);
  });

  /** One person's list or shape edit, and the note of the other person that crosses it on the wire: pattern, row. */
  const crossings: Array<[string, (b: Browser) => void, [string, number], [string | null, number]]> = [
    ['clone', (b) => b.tracker().clonePattern(0), ['p1', 5], ['p1', 5]],
    ['new pattern and an order entry for it', (b) => b.tracker().multiPatternEdit('Paste', (s) => {
      s.patterns.push({ ...pattern(8), id: 'new' }); s.patternOrder.push(4);
    }), ['p1', 5], ['p1', 5]],
    ['split before the note', (b) => listEdits[0][1](b), ['p1', 5], [null, 2]],
    ['split after the note', (b) => listEdits[0][1](b), ['p1', 1], ['p1', 1]],
    ['split of an earlier pattern', (b) => listEdits[0][1](b), ['p2', 5], ['p2', 5]],
    ['join', (b) => { b.tracker().setCurrentPattern(2); b.tracker().setPatternOrder([0, 1, 2, 3]); b.tracker().joinPatterns(); }, ['p3', 5], ['p2', 13]],
    ['join that keeps one of the two', (b) => listEdits[1][1](b), ['p0', 5], [null, 5]],
    ['move', (b) => b.tracker().reorderPatterns(0, 3), ['p1', 5], ['p1', 5]],
    ['rename', (b) => b.tracker().updatePatternName(1, 'Verse'), ['p1', 5], ['p1', 5]],
    ['longer pattern', (b) => b.tracker().resizePattern(1, 12), ['p1', 5], ['p1', 5]],
    ['shorter pattern', (b) => b.tracker().resizePattern(1, 6), ['p1', 5], ['p1', 5]],
  ];
  const heardNote = (b: Browser, n: number) => b.song().patterns.flatMap((p) => p.rows[0].flatMap((r, row) => (r.note === n ? [[p.id, row]] : [])));
  for (const [name, edit, [id, row], [toId, toRow]] of crossings) {
    for (const who of ['creator', 'joiner'] as const) {
      it(`a ${name} by the ${who} that crosses a note of the other person keeps the note`, async () => {
        await join();
        const [edits, types] = who === 'creator' ? [creator, joiner] : [joiner, creator];
        edit(edits);
        type(types, id, row, 71);
        await settle();
        expect(joiner.song()).toEqual(creator.song());
        expect(heardNote(creator, 71)).toEqual([[toId ?? expect.any(String), toRow]]);
      });
    }
  }

  for (const [name, edit, at, crossing] of [
    ['split', listEdits[0][1], 'p1', 1],
    ['move', listEdits[2][1], 'p1', 5],
    ['clone', (b: Browser) => b.tracker().clonePattern(0), 'p1', 5],
    ['delete', (b: Browser) => b.tracker().deletePattern(0, true), 'p1', 5],
    ['longer pattern', (b: Browser) => b.tracker().resizePattern(1, 12), 'p1', 5],
  ] as Array<[string, (b: Browser) => void, string, number]>) {
    it(`the undo of a ${name} that crosses a note of the other person keeps the note`, async () => {
      await join();
      const before = creator.song();
      edit(creator);
      await settle();
      creator.tracker().undoEdit();
      type(joiner, at, crossing, 71);
      await settle();
      expect(joiner.song()).toEqual(creator.song());
      expect(heardNote(creator, 71)).toEqual([[at, crossing]]);
      expect([ids(creator), creator.song().order]).toEqual([before.patterns.map((p) => p.id), before.order]);
    });
  }

  it('the undo of a join puts a note the other person types meanwhile in the second half back in the second pattern', async () => {
    await join();
    crossings[5][1](creator);
    await settle();
    creator.tracker().undoEdit();
    type(joiner, 'p2', 13, 71);
    await settle();
    expect(heardNote(creator, 71)).toEqual([['p3', 5]]);
    expect(joiner.song()).toEqual(creator.song());
  });

  it('a note in the cut part of a pattern that was split long before goes, and does not land in the split-off pattern', async () => {
    await join();
    listEdits[0][1](creator);
    await settle();
    creator.tracker().resizePattern(1, 8);
    await settle();
    creator.tracker().resizePattern(1, 3);
    type(joiner, 'p1', 5, 71);
    await settle();
    expect([heardNote(creator, 71), heardNote(joiner, 71)]).toEqual([[], []]);
    expect(joiner.song()).toEqual(creator.song());
  });

  it('two list edits that cross keep both patterns, and the same music on both sides', async () => {
    await join();
    creator.tracker().clonePattern(0);
    joiner.tracker().multiPatternEdit('Paste', (s) => { s.patterns.push({ ...pattern(8), id: 'new' }); });
    await settle();
    expect([...ids(joiner)].sort()).toEqual([...ids(creator)].sort());
    expect(ids(creator)).toHaveLength(6);
    expect(music(joiner)).toEqual(music(creator));
    joiner.tracker().addToOrder(joiner.tracker().patterns.findIndex((p) => p.id === 'p2'));
    await settle();
    expect(music(joiner)).toEqual(music(creator));
  });

  it('the shown pattern stays the shown one when the other person puts a pattern before it', async () => {
    await join();
    joiner.tracker().setCurrentPattern(2);
    creator.tracker().clonePattern(0);
    await settle();
    expect(joiner.tracker().patterns[joiner.tracker().currentPatternIndex].id).toBe('p2');
  });

  it('undo takes a newly set pan and probability away on both sides', async () => {
    await join();
    creator.tracker().setCell(0, 2, { pan: 40, probability: 50 }, 0);
    await settle();
    expect(joiner.tracker().patterns[0].channels[0].rows[2]).toMatchObject({ pan: 40, probability: 50 });
    creator.tracker().undoEdit();
    await settle();
    for (const b of [creator, joiner]) {
      const row = b.tracker().patterns[0].channels[0].rows[2];
      expect([row.note, row.pan, row.probability]).toEqual([12, undefined, undefined]);
    }
  });

  it('an undo and a volume of the other person that cross in one cell leave both', async () => {
    await join();
    type(creator, 'p0', 0, 70);
    await settle();
    creator.tracker().undoEdit();
    joiner.tracker().setCell(0, 0, { volume: 33 }, 0);
    await settle();
    for (const b of [creator, joiner]) expect(b.tracker().patterns[0].channels[0].rows[0]).toMatchObject({ note: 10, volume: 33 });
  });

  const points = (b: Browser, id: string) => b.automationStore.getState().curves.find((c) => c.id === id)?.points.map((p) => [p.row, p.value]);
  /** An automation edit with its undo step, as the lanes make it. */
  const automate = (b: Browser, edit: (s: ReturnType<Browser['automationStore']['getState']>) => void) => {
    const before = b.automationStore.getState().curves;
    edit(b.automationStore.getState());
    b.history.getState().pushCurvesAction('Edit automation curve', before, b.automationStore.getState().curves);
  };
  /**
   * Undo or redo of a curve step. The tracker store imports the automation store at that moment, and with two module graphs
   * in one test such an import finds the one loaded last, the joiner's: the creator's undo would change the joiner's curves.
   */
  const stepCurves = async (b: Browser, step: 'undoEdit' | 'redoEdit' = 'undoEdit') => {
    vi.doMock('@/stores/useAutomationStore', () => ({ useAutomationStore: b.automationStore }));
    b.tracker()[step]();
    await vi.dynamicImportSettled();
    vi.doUnmock('@/stores/useAutomationStore');
  };

  it('undo and redo of an automation edit keep what the other person changed in the curves since', async () => {
    await join();
    creator.automationStore.getState().restoreCurves([curve('a'), curve('b')]);
    await settle();
    automate(creator, (s) => s.addPoint('a', 4, 1));
    await settle();
    joiner.automationStore.getState().addPoint('a', 2, 0.25);
    joiner.automationStore.getState().addPoint('b', 6, 0.75);
    await settle();
    await stepCurves(creator);
    await settle();
    for (const b of [creator, joiner]) expect([points(b, 'a'), points(b, 'b')]).toEqual([[[0, 0.5], [2, 0.25]], [[0, 0.5], [6, 0.75]]]);
    await stepCurves(creator, 'redoEdit');
    await settle();
    for (const b of [creator, joiner]) expect(points(b, 'a')).toEqual([[0, 0.5], [2, 0.25], [4, 1]]);
  });

  it('undo of a new automation curve keeps the curve once the other person has drawn in it, and a deleted one stays deleted', async () => {
    await join();
    automate(creator, (s) => s.restoreCurves([curve('a')]));
    await settle();
    joiner.automationStore.getState().addPoint('a', 2, 0.25);
    await settle();
    await stepCurves(creator);
    await settle();
    for (const b of [creator, joiner]) expect(points(b, 'a')).toEqual([[0, 0.5], [2, 0.25]]);
    automate(creator, (s) => s.addPoint('a', 4, 1));
    await settle();
    joiner.automationStore.getState().removeCurve('a');
    await settle();
    await stepCurves(creator);
    await settle();
    for (const b of [creator, joiner]) expect(b.automationStore.getState().curves).toEqual([]);
  });

  /** An instrument edit with its undo step, as the SoundFont and Amiga Hybrid panels make it. */
  const turn = (b: Browser, updates: Partial<InstrumentConfig>, key?: string) => {
    const before = structuredClone(b.instruments().instruments.find((i) => i.id === 1)!);
    b.instruments().updateInstrument(1, updates);
    b.history.getState().pushMultiAction('BULK_BLOCK_EDIT', 'Edit instrument', [], undefined,
      [{ id: 1, before, after: structuredClone(b.instruments().instruments.find((i) => i.id === 1)!) }], key);
  };
  const envelope = (b: Browser) => b.instruments().instruments.find((i) => i.id === 1)?.envelope;

  it('undo and redo of an instrument edit keep what the other person turned on it since', async () => {
    await join();
    turn(creator, { envelope: { attack: 99, decay: 200, sustain: 50, release: 300 } }, 'attack');
    await settle();
    joiner.instruments().updateInstrument(1, { volume: -20, envelope: { attack: 99, decay: 200, sustain: 50, release: 777 } });
    await settle();
    turn(creator, { envelope: { attack: 98, decay: 200, sustain: 50, release: 777 } }, 'attack'); // the same drag goes on
    await settle();
    creator.tracker().undoEdit();
    creator.tracker().undoEdit();
    await settle();
    for (const b of [creator, joiner]) {
      expect(envelope(b)).toEqual({ attack: 10, decay: 200, sustain: 50, release: 777 });
      expect(b.instruments().instruments[0].volume).toBe(-20);
    }
    creator.tracker().redoEdit();
    await settle();
    for (const b of [creator, joiner]) expect(envelope(b)).toMatchObject({ attack: 99, release: 777 });
  });

  it('undo of an instrument edit does not bring back an instrument the other person deleted, nor delete a new one they changed', async () => {
    await join();
    turn(creator, { volume: -20 });
    await settle();
    joiner.instruments().deleteInstrument(1);
    await settle();
    creator.tracker().undoEdit();
    await settle();
    for (const b of [creator, joiner]) expect(b.instruments().instruments.map((i) => i.id)).toEqual([2]);
    creator.instruments().addInstrument(instrument(5));
    creator.history.getState().pushMultiAction('BULK_BLOCK_EDIT', 'New instrument', [], undefined,
      [{ id: 5, before: null, after: structuredClone(creator.instruments().instruments.find((i) => i.id === 5)!) }]);
    await settle();
    joiner.instruments().updateInstrument(5, { volume: -20 });
    await settle();
    creator.tracker().undoEdit();
    await settle();
    for (const b of [creator, joiner]) expect(b.instruments().instruments.map((i) => [i.id, i.volume])).toEqual([[2, -6], [5, -20]]);
  });

  it('undo of a macro keeps the macro the other person turned since', async () => {
    await join();
    const macros = (b: Browser) => b.instruments().instruments[0].modulators?.sources.map((s) => (s.kind === 'macro' ? s.value : null));
    creator.modulators.setMacroValue(1, 'macro1', 0.5, 'drag');
    await settle();
    joiner.modulators.setMacroValue(1, 'macro2', 0.7);
    await settle();
    creator.modulators.setMacroValue(1, 'macro1', 0.6, 'drag');
    creator.tracker().undoEdit();
    creator.tracker().undoEdit();
    await settle();
    for (const b of [creator, joiner]) expect(macros(b)).toEqual([0, 0.7, 0, 0]);
  });

  it('instrument, speed, fader, groove and automation go both ways', async () => {
    await join();
    creator.instruments().updateInstrument(1, { envelope: { attack: 99, decay: 1, sustain: 2, release: 3 } } as Partial<InstrumentConfig>);
    creator.transport().setSpeed(3);
    creator.automationStore.getState().restoreCurves([curve('a'), curve('b')]);
    await settle();
    expect(joiner.automationStore.getState().curves.map((c) => c.id)).toEqual(['a', 'b']);
    expect(joiner.song()).toEqual(creator.song());
    joiner.mixer().setChannelVolume(1, 0.25);
    joiner.instruments().addInstrument(instrument(7));
    joiner.transport().setGrooveTemplate('mpc-62');
    joiner.automationStore.getState().addPoint('b', 4, 1);
    joiner.automationStore.getState().removeCurve('a');
    await settle();
    expect(creator.transport().grooveTemplateId).toBe('mpc-62');
    expect(creator.automationStore.getState().curves).toMatchObject([{ id: 'b', points: [{ row: 0 }, { row: 4 }] }]);
    expect(creator.instruments().instruments.map((i) => i.id)).toEqual([1, 2, 7]);
    expect(creator.song()).toEqual(joiner.song());
  });

  // ─── The same thing changed on both sides before either message arrived ───
  /** Until nothing is on the wire any more, and no timer puts something on it. */
  const quiet = async () => {
    for (let i = 0, still = 0; still < 2; i++) {
      expect(i, 'the two sides come to rest').toBeLessThan(12);
      still = joiner.inbox.length + creator.inbox.length === 0 ? still + 1 : 0;
      deliver(joiner); deliver(creator);
      await new Promise((r) => setTimeout(r, 130));
    }
  };
  /** The song, and the parts of it `song` leaves out. */
  const whole = (b: Browser) => ({
    ...b.song(),
    instruments: JSON.parse(JSON.stringify(b.instruments().instruments)) as unknown,
    strips: JSON.parse(JSON.stringify(b.mixer().channels)) as unknown,
    groups: JSON.parse(JSON.stringify([b.mixer().groups, b.mixer().sendBuses])) as unknown,
  });
  const order = (b: Browser, list: number[]) => b.tracker().setPatternOrder(list);
  const automation = (b: Browser) => b.automationStore.getState();
  const env = (over: object) => ({ envelope: { attack: 10, decay: 200, sustain: 50, release: 300, ...over } }) as Partial<InstrumentConfig>;
  const paste = (b: Browser, id: string) => b.tracker().multiPatternEdit('Paste', (s) => { s.patterns.push({ ...pattern(8), id }); });
  type Edit = (b: Browser) => void;
  const same: Array<[string, Edit, Edit, Edit?]> = [
    ['the same note', (b) => type(b, 'p1', 3, 70), (b) => type(b, 'p1', 3, 71)],
    ['a note and its undo', (b) => { b.tracker().undoEdit(); }, (b) => type(b, 'p1', 3, 71), (b) => type(b, 'p1', 3, 70)],
    ['the order list', (b) => order(b, [3, 2, 1, 0]), (b) => order(b, [0, 0, 1])],
    ['the order list and a delete', (b) => order(b, [3, 2, 1, 0]), (b) => b.tracker().deletePattern(1, true)],
    ['a clone and a new pattern', (b) => b.tracker().clonePattern(0), (b) => paste(b, 'new')],
    ['two moves', (b) => b.tracker().reorderPatterns(0, 3), (b) => b.tracker().reorderPatterns(2, 0)],
    ['two names of one pattern', (b) => b.tracker().updatePatternName(1, 'Verse'), (b) => b.tracker().updatePatternName(1, 'Chorus')],
    ['two lengths of one pattern', (b) => b.tracker().resizePattern(1, 12), (b) => b.tracker().resizePattern(1, 6)],
    ['deletes that leave no pattern', (b) => b.tracker().deletePattern(0, true), (b) => b.tracker().deletePattern(1, true),
      (b) => { b.tracker().deletePattern(3, true); b.tracker().deletePattern(2, true); }],
    ['the same curve', (b) => automation(b).addPoint('a', 4, 1), (b) => automation(b).addPoint('a', 4, 0.25), (b) => automation(b).restoreCurves([curve('a')])],
    ['a curve drawn and deleted', (b) => automation(b).addPoint('a', 4, 1), (b) => automation(b).removeCurve('a'), (b) => automation(b).restoreCurves([curve('a')])],
    ['two new curves', (b) => automation(b).restoreCurves([curve('a')]), (b) => automation(b).restoreCurves([curve('b')])],
    ['two knobs of one group', (b) => b.instruments().updateInstrument(1, env({ attack: 99 })), (b) => b.instruments().updateInstrument(1, env({ release: 777 }))],
    ['the same knob', (b) => b.instruments().updateInstrument(1, { volume: -20 }), (b) => b.instruments().updateInstrument(1, { volume: -30 })],
    ['two new instruments', (b) => { b.instruments().addInstrument(instrument(7)); }, (b) => { b.instruments().addInstrument(instrument(5)); }],
    ['deletes that leave no instrument', (b) => b.instruments().deleteInstrument(1), (b) => b.instruments().deleteInstrument(2)],
    ['the same fader, and two solos', (b) => { b.mixer().setChannelVolume(1, 0.25); b.mixer().setChannelSolo(0, true); },
      (b) => { b.mixer().setChannelVolume(1, 0.75); b.mixer().setChannelSolo(2, true); }],
    ['tempo, speed and groove', (b) => { b.transport().setBPM(140); b.transport().setSpeed(3); b.transport().setGrooveTemplate('mpc-62'); },
      (b) => { b.transport().setBPM(90); b.transport().setSpeed(4); b.transport().setGrooveTemplate('mpc-66'); }],
  ];
  for (const [name, one, other, prepare] of same) {
    for (const [first, second] of [['creator', 'joiner'], ['joiner', 'creator']] as const) {
      it(`${name}, changed by both at the same moment (${first}, ${second}): both hold the same song`, async () => {
        await join();
        const side = { creator, joiner };
        prepare?.(side[first]);
        await quiet();
        one(side[first]);
        other(side[second]);
        await new Promise((r) => setTimeout(r, 130)); // the settings of both are on the wire
        await quiet();
        expect(whole(joiner)).toEqual(whole(creator));
      });
    }
  }

  // ─── The effects and settings of an Amiga Hybrid song, which live in the bytes of its file ───
  describe('an Amiga Hybrid song', () => {
    let restoreFetch = (): void => {};
    beforeAll(() => { restoreFetch = installWasmNodeFetches([['amiga-hybrid', 'AmigaHybrid']]); });
    afterAll(() => restoreFetch());

    const file = (b: Browser) => b.formatStore.getState().amigaHybridFileData!;
    const blocks = async (b: Browser) => b.hybrid.readHybridSong(await b.hybrid.getAmigaHybridWasm(), file(b));
    const value = async (b: Browser, key: string) => b.hybrid.hybridSongValue(await blocks(b), b.hybrid.hybridSongParam(key)!);
    const turn = (b: Browser, key: string, v: number) => b.hybrid.setHybridSongValue(b.hybrid.hybridSongParam(key)!, v);
    const both = async (...keys: string[]) => {
      expect(await blocks(joiner), 'both hold the same effects and settings').toEqual(await blocks(creator));
      const saved = joiner.formatStore.getState().uadeEditableFileData;
      const m = await joiner.hybrid.getAmigaHybridWasm();
      expect(joiner.hybrid.readHybridSong(m, saved!), 'the saved file holds what plays').toEqual(await blocks(joiner));
      return Promise.all(keys.map((k) => value(creator, k)));
    };
    /** Undo or redo, in the file of this browser only until its message is delivered. The tracker store imports the song edits at that moment: see stepCurves. */
    const undo = async (b: Browser, step: 'undoEdit' | 'redoEdit' = 'undoEdit') => {
      const other = b === creator ? joiner : creator;
      const [mine, theirs] = [file(b), file(other)];
      vi.doMock('@/lib/song/amigaHybridSongEdits', () => b.hybrid);
      b.tracker()[step]();
      await vi.dynamicImportSettled();
      vi.doUnmock('@/lib/song/amigaHybridSongEdits');
      await vi.waitFor(() => expect(file(b), 'the undo writes the file of its own browser').not.toBe(mine));
      expect(file(other), 'and not the file of the other').toBe(theirs);
    };

    const joinHybrid = async () => {
      const bytes = new Uint8Array(readFileSync('public/data/songs/amiga-hybrid/test-song-effects.hyb'));
      const song = await creator.hybrid.parseAmigaHybridFile(bytes.slice().buffer, 'test.hyb');
      creator.formatStore.setState({
        amigaHybridFileData: song.amigaHybridFileData, uadeEditableFileData: song.uadeEditableFileData,
        uadeEditableFileName: 'test.hyb', uadePatternLayout: song.uadePatternLayout, songFormat: 'AmigaHybrid',
      } as never);
      creator.tracker().loadPatterns(song.patterns, song.songPositions);
      creator.instruments().loadInstruments(song.instruments);
      await new Promise((r) => setTimeout(r, 30));
      creator.history.getState().clearHistory();
      joiner.formatStore.setState({ amigaHybridFileData: null });
      creator.sync.sendFullSync(wireTo(joiner));
      deliver(joiner);
      await vi.waitFor(() => expect(file(joiner)).toBeTruthy(), { timeout: 20_000 });
      await vi.waitFor(() => expect(joiner.loading()).toBe(0), { timeout: 20_000 });
      await new Promise((r) => setTimeout(r, 30));
      await settle();
      expect(joiner.hybrid.loadedHybridSong(), 'the joiner can read the effects before any edit').toBeTruthy();
      await both();
    };

    for (const [a, b] of [['creator', 'joiner'], ['joiner', 'creator']] as const) {
      it(`undo by the ${a} keeps the effect the ${b} changed since, on both sides`, async () => {
        await joinHybrid();
        const [one, other] = a === 'creator' ? [creator, joiner] : [joiner, creator];
        const [level, decay] = await both('masterLevel', 'reverbDecay');
        await turn(one, 'masterLevel', 77);
        await settle();
        expect(await both('masterLevel', 'reverbDecay'), 'the edit is on both sides').toEqual([77, decay]);
        await turn(other, 'reverbDecay', 33);
        await settle();
        expect(await both('masterLevel', 'reverbDecay')).toEqual([77, 33]);
        await undo(one);
        await settle();
        expect(await both('masterLevel', 'reverbDecay')).toEqual([level, 33]);
        await undo(one, 'redoEdit');
        await settle();
        expect(await both('masterLevel', 'reverbDecay')).toEqual([77, 33]);
      });
    }

    it('undo of a switch keeps the switch beside it, and the same knob stays as the other person set it', async () => {
      await joinHybrid();
      const [reverb, chorus] = await both('reverbOn', 'chorusOn');
      await turn(creator, 'reverbOn', 1 - reverb);
      await settle();
      await turn(joiner, 'chorusOn', 1 - chorus); // a bit of the same byte
      await settle();
      await undo(creator);
      await settle();
      expect(await both('reverbOn', 'chorusOn')).toEqual([reverb, 1 - chorus]);
      await turn(creator, 'masterLevel', 77);
      await settle();
      await turn(joiner, 'masterLevel', 88);
      await settle();
      await undo(creator);
      await settle();
      expect(await both('masterLevel')).toEqual([88]);
    });

    it('a knob turned on after the other person\'s change is a step of its own', async () => {
      await joinHybrid();
      const [level] = await both('masterLevel');
      await turn(creator, 'masterLevel', 77);
      await settle();
      await turn(joiner, 'reverbDecay', 33);
      await settle();
      await turn(creator, 'masterLevel', 78);
      await settle();
      await undo(creator);
      await settle();
      expect(await both('masterLevel', 'reverbDecay')).toEqual([77, 33]);
      await undo(creator);
      await settle();
      expect(await both('masterLevel', 'reverbDecay')).toEqual([level, 33]);
    });

    it('undo of the mix rate keeps the tempo the other person set since', async () => {
      await joinHybrid();
      await turn(creator, 'mixRate', 1);
      await settle();
      await turn(joiner, 'tempo', 90);
      await settle();
      const [tempo] = await both('tempo');
      await undo(creator);
      await settle();
      const [rate, kept] = await both('mixRate', 'tempo');
      expect(rate).toBe(0);
      expect(Math.abs(kept - tempo)).toBeLessThanOrEqual(1); // whole samples per tick
    });

    it('undo of a delay time leaves a delay the other person has switched on since playable', async () => {
      await joinHybrid();
      const was = await blocks(creator);
      const off = { ...was, effects: was.effects.map((v, i) => (i === 4 ? 0 : v)), song: was.song.map((v, i) => (i === 8 ? v & ~2 : v)) };
      await creator.hybrid.restoreHybridSong(off);
      await settle();
      expect(await both('delay2On', 'delay2Left')).toEqual([0, 0]);
      await turn(creator, 'delay2Left', 9);
      await settle();
      await turn(joiner, 'delay2On', 1);
      await settle();
      await undo(creator);
      await settle();
      expect(await both('delay2On', 'delay2Left')).toEqual([1, 1]);
    });

    const crossed: [string, [string, number], [string, number]][] = [
      ['the same knob', ['masterLevel', 77], ['masterLevel', 88]],
      ['two knobs', ['masterLevel', 77], ['reverbDecay', 33]],
      ['the mix rate and the tempo', ['mixRate', 1], ['tempo', 90]],
    ];
    for (const [name, one, other] of crossed) {
      it(`${name}, changed by both at the same moment: both hold the same`, async () => {
        await joinHybrid();
        await Promise.all([turn(creator, one[0], one[1]), turn(joiner, other[0], other[1])]);
        await new Promise((r) => setTimeout(r, 130));
        await quiet();
        await both();
        if (name === 'two knobs') expect(await both('masterLevel', 'reverbDecay')).toEqual([77, 33]);
      });
    }
  });

  for (const [a, b] of [['creator', 'joiner'], ['joiner', 'creator']] as const) {
    const pick = (n: string) => (n === 'creator' ? creator : joiner);
    const settings = async () => { await new Promise((r) => setTimeout(r, 130)); await settle(); await settle(); };

    it(`the undo of a curve point by the ${a} that crosses another point of the same curve keeps that point`, async () => {
      await join();
      pick(a).automationStore.getState().restoreCurves([curve('a')]); await settle();
      automate(pick(a), (s) => s.addPoint('a', 4, 1)); await settle();
      await stepCurves(pick(a));
      expect(points(pick(a), 'a')).toEqual([[0, 0.5]]);
      pick(b).automationStore.getState().addPoint('a', 2, 0.25);
      await settings();
      for (const side of [creator, joiner]) expect(points(side, 'a')).toEqual([[0, 0.5], [2, 0.25]]);
    });

    it(`the undo of an envelope knob by the ${a} that crosses another knob of the envelope keeps that knob`, async () => {
      await join();
      turn(pick(a), { envelope: { attack: 99, decay: 200, sustain: 50, release: 300 } }); await settle();
      pick(a).tracker().undoEdit();
      pick(b).instruments().updateInstrument(1, { envelope: { attack: 99, decay: 200, sustain: 50, release: 777 } });
      await settings();
      for (const side of [creator, joiner]) expect(envelope(side)).toEqual({ attack: 10, decay: 200, sustain: 50, release: 777 });
    });
  }

  it('a long run of edits by both, with messages arriving late and in part, ends in the same song', async () => {
    await join();
    let seed = 7;
    const rnd = (n: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor((seed / 2147483648) * n); };
    const at = (b: Browser) => rnd(b.tracker().patterns.length);
    const edits: Edit[] = [
      ...Array.from({ length: 5 }, () => (b: Browser) => b.tracker().setCell(0, rnd(3), { note: 1 + rnd(90) }, at(b))),
      (b) => order(b, Array.from({ length: 1 + rnd(4) }, () => at(b))),
      (b) => b.tracker().clonePattern(at(b)),
      (b) => b.tracker().deletePattern(at(b), true),
      (b) => b.tracker().reorderPatterns(at(b), at(b)),
      (b) => b.tracker().resizePattern(at(b), 4 + rnd(8)),
      (b) => { b.tracker().undoEdit(); },
      (b) => automation(b).restoreCurves([{ ...curve(`c${rnd(3)}`), points: [{ row: 0, value: rnd(9) / 10 }] } as AutomationCurve]),
      (b) => b.instruments().updateInstrument(1, env({ attack: rnd(99) })),
      (b) => b.mixer().setChannelVolume(1, rnd(99) / 100),
    ];
    for (let round = 0; round < 8; round++) {
      for (let i = 0; i < 25; i++) {
        edits[rnd(edits.length)](rnd(2) ? creator : joiner);
        const to = rnd(2) ? creator : joiner;
        for (const m of to.inbox.splice(0, rnd(4))) to.sync.applyRemotePatch(m);
        if (rnd(5) === 0) await new Promise((r) => setTimeout(r, 110));
      }
      await quiet();
      expect(whole(joiner), `round ${round}`).toEqual(whole(creator));
    }
  });

  it('a peer on an older version gets no message it does not know, and its changes go in', async () => {
    await join();
    type(creator, 'p1', 3, 70);
    type(joiner, 'p1', 3, 71);
    for (const m of creator.inbox.splice(0)) {
      const old = { ...m } as Record<string, unknown>; // what the older version sends: no numbers
      delete old.n;
      delete old.seen;
      creator.sync.applyRemotePatch(old as unknown as DataChannelMsg);
    }
    await new Promise((r) => setTimeout(r, 250));
    expect(joiner.inbox.map((m) => m.type)).toEqual(['cell']);
    expect(note(creator, 'p1', 3)).toBe(71);
  });
});
