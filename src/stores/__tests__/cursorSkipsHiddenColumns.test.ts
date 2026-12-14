import { describe, it, expect, beforeEach } from 'vitest';
import { useTrackerStore } from '../useTrackerStore';
import { useCursorStore } from '../useCursorStore';
import { useFormatStore } from '../useFormatStore';
import { resetStore } from './_harness';
import { lockFormatId } from '@lib/formats/EditableFormatRegistry';
import '@lib/formats/EditableFormatRegistry.builtins';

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
  // Owner report: the caret jumped onto undrawn columns in PreTracker and StarTrekker AM, whose
  // songs carry only an engine field, so lockFormatId must resolve them to a format with a ui block.
  it.each([
    ['PreTracker', { format: 'MOD', preTrackerFileData: new ArrayBuffer(1) }, 'preTracker'],
    ['StarTrekker AM', { format: 'MOD', startrekkerAMFileData: new ArrayBuffer(1) }, 'startrekkerAM'],
  ] as const)('%s: the caret stops on note, instrument and one effect only', (_name, song, id) => {
    const formatId = lockFormatId(song as Parameters<typeof lockFormatId>[0]);
    expect(formatId).toBe(id);
    useFormatStore.setState({ activeFormatId: formatId });
    const steps = walkRight(12);
    expect(steps.some((s) => s.endsWith('volume') || s.endsWith('effTyp2') || s.endsWith('effParam2'))).toBe(false);
    expect(steps).toContain('1:note');
  });
});
