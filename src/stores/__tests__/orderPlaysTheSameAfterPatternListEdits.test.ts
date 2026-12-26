/**
 * Splitting, joining, moving, copying or deleting a pattern renumbers the pattern list. The song order kept its old
 * numbers, so a split lost the second half and a join or move played other patterns than before.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { useTrackerStore } from '../useTrackerStore';
import { useHistoryStore } from '../useHistoryStore';
import { useCursorStore } from '../useCursorStore';
import { EMPTY_CELL, type Pattern } from '@/types/tracker';

/** Pattern `n`: four rows with the notes n1, n2, n3, n4. */
function numbered(n: number): Pattern {
  return {
    id: `p${n}`,
    name: `Pattern ${n}`,
    length: 4,
    channels: [{
      id: `c${n}`, name: 'Channel 1', muted: false, solo: false, collapsed: false, volume: 80, pan: 0, instrumentId: null, color: null,
      rows: [1, 2, 3, 4].map((row) => ({ ...EMPTY_CELL, note: n * 10 + row })),
    }],
  };
}

const st = () => useTrackerStore.getState();
/** The notes the order plays from start to end; a row muted by its slot is 0. */
const music = () => st().patternOrder.flatMap((p, pos) =>
  st().patterns[p].channels[0].rows.map((r) => (st().slotMutes.has(`${pos}:0`) ? 0 : r.note)));
/** What the next undo and redo must bring back. */
const song = () => structuredClone({
  patterns: st().patterns, order: st().patternOrder, position: st().currentPositionIndex, shown: st().currentPatternIndex, mutes: [...st().slotMutes].sort(),
});

function open(count: number, order: number[], position: number, mutes: string[] = [], shown = order[position]): void {
  useTrackerStore.setState({
    patterns: Array.from({ length: count }, (_, i) => numbered(i + 1)),
    patternOrder: order, currentPositionIndex: position, currentPatternIndex: shown, slotMutes: new Set(mutes),
  });
  useCursorStore.setState((s) => ({ cursor: { ...s.cursor, channelIndex: 0, rowIndex: 1 } }));
  useHistoryStore.getState().clearHistory();
}

/** The edit keeps the music; one undo restores the song from before it and one redo the edited one. */
function keepsTheMusic(edit: () => void): void {
  const before = song();
  const played = music();
  edit();
  expect(music()).toEqual(played);
  const after = song();
  expect(useHistoryStore.getState().undoStack).toHaveLength(1);
  st().undoEdit();
  expect(song()).toEqual(before);
  st().redoEdit();
  expect(song()).toEqual(after);
}

describe('the order plays the same music after the pattern list changes', () => {
  beforeEach(() => open(3, [0, 1, 2], 0));

  it('split: the second half follows the first wherever the pattern stood', () => {
    open(3, [0, 1, 2, 1, 0], 3, ['1:0', '4:0']);
    keepsTheMusic(() => st().splitPatternAtCursor());
    expect(st().patternOrder).toEqual([0, 1, 2, 3, 1, 2, 0]);
    expect(st().currentPositionIndex).toBe(4);
    expect([...st().slotMutes].sort()).toEqual(['1:0', '2:0', '6:0']);
  });

  it('join: the joined pattern replaces every pair', () => {
    open(3, [2, 0, 1, 2, 0, 1], 4, ['3:0']);
    keepsTheMusic(() => st().joinPatterns());
    expect(st().patterns).toHaveLength(2);
    expect(st().patternOrder).toEqual([1, 0, 1, 0]);
  });

  it('join: a pattern that also stands alone in the order stays as its own pattern', () => {
    open(3, [0, 1, 2, 1, 0], 0);
    keepsTheMusic(() => st().joinPatterns());
    expect(st().patternOrder).toEqual([0, 3, 2, 1]);
    expect(st().patterns.map((p) => p.length)).toEqual([8, 4, 4, 4]);
    expect(new Set(st().patterns.map((p) => p.id)).size).toBe(4);
  });

  it('join: a pair with different tracks muted keeps its two entries', () => {
    open(2, [0, 1, 0, 1], 0, ['1:0']);
    keepsTheMusic(() => st().joinPatterns());
    expect(st().patternOrder).toEqual([1, 2, 0]);
  });

  it('move: the order follows the pattern, up and down the list', () => {
    open(4, [0, 1, 2, 3, 1], 1);
    keepsTheMusic(() => st().reorderPatterns(0, 2));
    expect(st().patternOrder).toEqual([2, 0, 1, 3, 0]);
    useHistoryStore.getState().clearHistory();
    keepsTheMusic(() => st().reorderPatterns(3, 0));
  });

  it('undo of a split keeps what was edited in another pattern since', () => {
    st().splitPatternAtCursor();
    useTrackerStore.setState((s) => { s.patterns[3].name = 'Edited by the other person'; });
    st().undoEdit();
    expect(st().patterns.map((p) => p.name)).toEqual(['Pattern 1', 'Pattern 2', 'Edited by the other person']);
  });

  it('undo of a split leaves the song alone when a pattern was deleted since', () => {
    st().splitPatternAtCursor();
    st().deletePattern(3);
    const before = song();
    st().undoEdit();
    expect(song()).toEqual(before);
  });

  it('copy: the pattern on screen stays on screen', () => {
    open(3, [0, 1, 2], 2);
    const played = music();
    st().clonePattern(0);
    expect(music()).toEqual(played);
    expect(st().patterns[st().currentPatternIndex].id).toBe('p3');
  });

  it('delete: the other entries keep their position cursor, screen and mutes', () => {
    open(3, [0, 1, 0, 2], 3, ['1:0']);
    st().deletePattern(0);
    expect(st().patternOrder).toEqual([0, 1]);
    expect(st().currentPositionIndex).toBe(1);
    expect(st().patterns[st().currentPatternIndex].id).toBe('p3');
    expect([...st().slotMutes]).toEqual(['0:0']);
  });

  it('delete: removing the only ordered pattern leaves an order that plays', () => {
    open(2, [1], 0);
    st().deletePattern(1);
    expect(st().patternOrder).toEqual([0]);
    expect([st().currentPositionIndex, st().currentPatternIndex]).toEqual([0, 0]);
  });

  it('one undo takes back a delete, a clone or a duplicate, and redo makes it again', () => {
    for (const edit of [() => st().deletePattern(1, true), () => st().clonePattern(0), () => st().duplicatePattern(1)]) {
      open(3, [0, 1, 2, 1], 2, ['0:0', '2:0']);
      const before = song();
      edit();
      const after = song();
      expect(after.patterns).not.toEqual(before.patterns);
      expect(useHistoryStore.getState().undoStack).toHaveLength(1);
      st().undoEdit();
      expect(song()).toEqual(before);
      st().redoEdit();
      expect(song()).toEqual(after);
    }
  });

  it('undo brings back the only ordered pattern; a delete that is no edit of this person leaves no step', () => {
    open(2, [1], 0);
    st().deletePattern(1, true);
    st().undoEdit();
    expect([st().patterns.length, st().patternOrder]).toEqual([2, [1]]);
    useHistoryStore.getState().clearHistory();
    st().deletePattern(1);
    expect(useHistoryStore.getState().undoStack).toHaveLength(0);
  });
});
