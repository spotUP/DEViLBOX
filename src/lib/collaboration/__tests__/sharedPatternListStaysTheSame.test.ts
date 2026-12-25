/**
 * A pattern deleted by one person of a session stayed in the other person's song, and the order lists drifted apart.
 * Each case records what one side sends for an action, replays it on a copy of the same song, and compares the two.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Pattern } from '@typedefs';
import type { CollaborationClient } from '../CollaborationClient';
import type { DataChannelMsg } from '../types';

vi.mock('@/engine/ToneEngine', () => {
  const engine = new Proxy({}, { get: () => () => Promise.resolve() });
  return { getToneEngine: () => engine };
});

import '@/stores/useCursorStore';
import { useTrackerStore } from '@/stores/useTrackerStore';
import { useHistoryStore } from '@/stores/useHistoryStore';
import { applyRemotePatch, startSongSync, stopSongSync } from '../SongSyncLayer';

const emptyCell = { note: 0, instrument: 0, volume: 0, effTyp: 0, eff: 0, effTyp2: 0, eff2: 0 };
/** Patterns of different length and content, so a mixed-up pattern shows. */
const pattern = (n: number): Pattern => ({
  id: `p${n}`, name: `Pattern ${n}`, length: 8 * (n + 1),
  channels: [{
    id: `c${n}`, name: 'Channel 1', muted: false, solo: false, collapsed: false, volume: 80, pan: 0, instrumentId: null, color: null,
    rows: Array.from({ length: 8 * (n + 1) }, (_, r) => ({ ...emptyCell, note: r === 0 ? 10 + n : 0 })),
  }],
});
const store = () => useTrackerStore.getState();
const load = (order: number[], shown: number, position: number) => {
  store().loadPatterns([0, 1, 2, 3].map(pattern), [...order]);
  useTrackerStore.setState({ currentPatternIndex: shown, currentPositionIndex: position });
};
const song = () => structuredClone({
  patterns: store().patterns.map((p) => ({ id: p.id, name: p.name, length: p.length, rows: p.channels.map((c) => c.rows) })),
  order: store().patternOrder,
  shown: store().currentPatternIndex,
  position: store().currentPositionIndex,
});

/** Both sides hold the same song; one acts, the other gets the messages as they come off the wire. */
function bothSides(order: number[], shown: number, position: number, act: () => void) {
  const sent: DataChannelMsg[] = [];
  const client = { send: (m: DataChannelMsg) => { sent.push(JSON.parse(JSON.stringify(m)) as DataChannelMsg); } } as unknown as CollaborationClient;
  load(order, shown, position);
  startSongSync(client);
  act();
  stopSongSync();
  const sender = song();
  load(order, shown, position);
  startSongSync(client);
  const messages = sent.splice(0);
  const steps = useHistoryStore.getState().undoStack.length;
  for (const m of messages) applyRemotePatch(m);
  expect(sent, 'nothing is sent back').toEqual([]);
  expect(useHistoryStore.getState().undoStack.length, 'no undo step of the other person').toBe(steps);
  return { sender, receiver: song(), messages };
}

describe('the patterns and the order list are the same on both sides of a session', () => {
  afterEach(() => stopSongSync());

  for (const [name, index] of [['first', 0], ['middle', 1], ['last', 3]] as const) {
    it(`after the ${name} pattern is deleted`, () => {
      const { sender, receiver } = bothSides([3, 0, 1, 2, 1], 3, 4, () => store().deletePattern(index));
      expect(sender.patterns).toHaveLength(3);
      expect(receiver).toEqual(sender);
    });
  }

  it('after two patterns are deleted one after the other', () => {
    const { sender, receiver } = bothSides([2, 3, 0, 1], 0, 0, () => { store().deletePattern(2); store().deletePattern(0); });
    expect(sender.patterns.map((p) => p.id)).toEqual(['p1', 'p3']);
    expect(receiver).toEqual(sender);
  });

  it('after two patterns go in one step', () => {
    const { sender, receiver } = bothSides([0, 1, 0], 0, 0, () => {
      useTrackerStore.setState((s) => { s.patterns.splice(2, 2); });
    });
    expect(sender.patterns).toHaveLength(2);
    expect(receiver).toEqual(sender);
  });

  it('after a pattern is cloned in the middle, two are joined, or the order list is edited', () => {
    for (const act of [
      () => store().clonePattern(1),
      () => { store().setCurrentPattern(0); store().joinPatterns(); },
      () => store().addToOrder(3),
    ]) {
      const { sender, receiver } = bothSides([0, 1, 2], 0, 0, act);
      expect(receiver).toEqual(sender);
    }
  });

  it('an order list that names a pattern this song does not have is left out', () => {
    load([0, 1], 0, 0);
    applyRemotePatch({ type: 'pattern_order', order: [0, 9] });
    expect(store().patternOrder).toEqual([0, 1]);
  });

  it('a typed note still goes out as one cell', () => {
    const { messages } = bothSides([0, 1], 0, 0, () => store().setCell(0, 2, { note: 33 }));
    expect(messages.map((m) => m.type)).toEqual(['cell']);
  });
});
