/**
 * Two whole copies of the stores and the sync layer, joined by a wire: what one person of a session does to the pattern
 * list, the cells, the instruments or the song settings is what the other one has, also while a song is still opening.
 */
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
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
  const sync = await import('../SongSyncLayer');
  const inbox: DataChannelMsg[] = [];
  return {
    sync, inbox, cursor: useCursorStore, trackerStore: useTrackerStore, automationStore: useAutomationStore,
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
});
