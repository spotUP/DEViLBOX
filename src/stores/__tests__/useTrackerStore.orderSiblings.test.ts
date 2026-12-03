import { describe, it, expect, beforeEach } from 'vitest';
import { useTrackerStore } from '../useTrackerStore';
import { computeEffectiveSongOrder } from '@/lib/tracker/playbackOrder';

// Order [0,1,2,3] over four patterns, cursor on position `cur`, slot 2:0 muted.
function setup(cur: number): void {
  const s = useTrackerStore.getState();
  while (useTrackerStore.getState().patterns.length < 4) s.importPattern(structuredClone(s.patterns[0]));
  useTrackerStore.setState({
    patternOrder: [0, 1, 2, 3], currentPositionIndex: cur, currentPatternIndex: cur,
    slotMutes: new Set(['2:0']),
  });
}

const st = () => useTrackerStore.getState();

// The cursor stays on the entry it was on, and the shown pattern is what that position holds.
function expectCursorOn(pos: number, pattern: number): void {
  expect(st().currentPositionIndex).toBe(pos);
  expect(st().currentPatternIndex).toBe(pattern);
  expect(st().patternOrder[pos]).toBe(pattern);
}

describe('order edits keep the cursor on its entry', () => {
  beforeEach(() => setup(2));

  it('insertInOrder before the cursor', () => {
    st().insertInOrder(3, 0);
    expectCursorOn(3, 2);
  });

  it('insertInOrder at the cursor lands the cursor on the new entry (remove+insert replaces a slot)', () => {
    st().removeFromOrder(2);
    st().insertInOrder(0, 2);
    expect(st().patternOrder).toEqual([0, 1, 0, 3]);
    expectCursorOn(2, 0);
  });

  it('addToOrder at a position before the cursor', () => {
    st().addToOrder(3, 1);
    expectCursorOn(3, 2);
  });

  it('duplicatePosition before the cursor', () => {
    st().duplicatePosition(0);
    expectCursorOn(3, 2);
  });

  it('deepClonePosition before the cursor', () => {
    st().deepClonePosition(0);
    expectCursorOn(3, 2);
  });
});

describe('order edits move slot mutes with their position', () => {
  beforeEach(() => setup(0));

  it('insert before a muted slot shifts its key', () => {
    st().insertInOrder(0, 1);
    expect([...st().slotMutes]).toEqual(['3:0']);
  });

  it('remove before a muted slot shifts its key', () => {
    st().removeFromOrder(0);
    expect([...st().slotMutes]).toEqual(['1:0']);
  });

  it('removing the muted slot drops its key', () => {
    st().removeFromOrder(2);
    expect([...st().slotMutes]).toEqual([]);
  });
});

describe('positions appended after import play', () => {
  beforeEach(() => setup(0));

  it('the song length covers a position added past the import-time length', () => {
    st().addToOrder(1);
    expect(st().patternOrder.length).toBe(5);
    expect(computeEffectiveSongOrder(false, st().patternOrder, 0).songLength).toBe(5);
  });
});
