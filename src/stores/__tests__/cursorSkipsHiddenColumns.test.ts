import { describe, it, expect, beforeEach } from 'vitest';
import { useTrackerStore } from '../useTrackerStore';
import { useCursorStore } from '../useCursorStore';
import { useFormatStore } from '../useFormatStore';
import { resetStore } from './_harness';

/**
 * The caret steps through exactly the cells the grid draws: a column the format lacks
 * (MOD: volume, second effect) or a channel does not draw (effectCols 1) is never a stop.
 */
function walkRight(steps: number): string[] {
  const out: string[] = [];
  for (let i = 0; i < steps; i++) {
    useCursorStore.getState().moveCursor('right');
    const c = useCursorStore.getState().cursor;
    out.push(`${c.channelIndex}:${c.columnType}`);
  }
  return out;
}

function setEffectCols(n: number | undefined): void {
  const ts = useTrackerStore.getState();
  const patterns = ts.patterns.map((p) => ({
    ...p,
    channels: p.channels.map((ch) => ({ ...ch, channelMeta: { ...(ch.channelMeta ?? { importedFromMOD: false }), effectCols: n } })),
  }));
  useTrackerStore.setState({ patterns } as Partial<ReturnType<typeof useTrackerStore.getState>>);
}

describe('cursor movement skips columns the grid does not draw', () => {
  beforeEach(() => {
    resetStore(useTrackerStore);
    resetStore(useFormatStore);
    useCursorStore.setState({
      cursor: { channelIndex: 0, rowIndex: 0, noteColumnIndex: 0, columnType: 'note', digitIndex: 0 },
      selection: null,
    });
  });

  it('ProTracker: right goes note -> instrument -> effect -> next channel, never volume', () => {
    useFormatStore.setState({ activeFormatId: 'mod' });
    const steps = walkRight(6);
    expect(steps).toEqual(['0:instrument', '0:instrument', '0:effTyp', '0:effParam', '0:effParam', '1:note']);
    expect(steps.some((s) => s.endsWith('volume') || s.endsWith('effTyp2'))).toBe(false);
  });

  it('a channel drawing one effect column never lets the caret onto the second', () => {
    setEffectCols(1);
    const steps = walkRight(12);
    expect(steps.some((s) => s.endsWith('effTyp2') || s.endsWith('effParam2'))).toBe(false);
    expect(steps).toContain('1:note');
  });

  it('a caret on a column the format hides snaps to the note', () => {
    useCursorStore.setState({ cursor: { channelIndex: 0, rowIndex: 0, noteColumnIndex: 0, columnType: 'volume', digitIndex: 1 } });
    useFormatStore.setState({ activeFormatId: 'mod' });
    useCursorStore.getState().snapCursorToShownColumn();
    expect(useCursorStore.getState().cursor.columnType).toBe('note');
  });
});
