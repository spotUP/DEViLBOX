/**
 * Ctrl+I opened the instrument window with the Interpolate dialog on top of it, and wrote the interpolation at once.
 * Owner 2026-12-27: Ctrl+I interpolates, nothing else. The cell menu's Interpolate (which shows the key) did nothing.
 */
import { readFileSync } from 'node:fs';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, renderHook, fireEvent, cleanup } from '@testing-library/react';

vi.mock('@/engine/ToneEngine', () => ({ getToneEngine: () => new Proxy({}, { get: () => () => undefined }) }));
vi.mock('@/engine/TrackerReplayer', () => ({
  getTrackerReplayer: () => new Proxy({}, { get: () => () => undefined }),
  peekTrackerReplayer: () => null,
}));

import { useTrackerInput } from '@/hooks/tracker/useTrackerInput';
import { CellContextMenu } from '../CellContextMenu';
import { useTrackerStore, useCursorStore } from '@stores';
import { useFormatStore } from '@stores/useFormatStore';
import { useUIStore } from '@stores/useUIStore';

const noop = () => {};
const channelHandlers = {
  onFillPattern: noop, onClearChannel: noop, onCopyChannel: noop, onCutChannel: noop, onPasteChannel: noop,
  onTranspose: noop, onHumanize: noop, onInterpolate: noop, onAcidGenerator: noop, onRandomize: noop,
};
const realInterpolate = useTrackerStore.getState().interpolateSelection;
const interpolate = vi.fn(realInterpolate);
const volumes = () => useTrackerStore.getState().patterns[0]!.channels[0]!.rows.slice(0, 5).map((r) => r.volume);

beforeEach(() => {
  interpolate.mockClear();
  useFormatStore.setState({ editorMode: 'classic' });
  useUIStore.setState({ modalOpen: null, dialogOpen: null, activeView: 'tracker' });
  useTrackerStore.setState({ currentPatternIndex: 0, interpolateSelection: interpolate });
  const { setCell } = useTrackerStore.getState();
  for (let row = 0; row < 5; row++) setCell(0, row, { volume: row === 0 ? 0x50 : row === 4 ? 0x10 : 0 });
  useCursorStore.setState((s) => ({
    cursor: { ...s.cursor, channelIndex: 0, rowIndex: 0, columnType: 'volume' as const },
    selection: {
      startChannel: 0, endChannel: 0, startRow: 0, endRow: 4,
      startColumn: 'volume' as const, endColumn: 'volume' as const, columnTypes: ['volume' as const],
    },
  }));
});
afterEach(() => {
  cleanup();
  useTrackerStore.setState({ interpolateSelection: realInterpolate });
});

describe('Ctrl+I only interpolates', () => {
  it('one press on a selection interpolates once and opens no window', () => {
    renderHook(() => useTrackerInput());
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'i', ctrlKey: true, bubbles: true, cancelable: true }));
    expect(interpolate).toHaveBeenCalledTimes(1);
    expect(volumes()).toEqual([0x50, 0x40, 0x30, 0x20, 0x10]);
    expect(useUIStore.getState().modalOpen).toBeNull();
    expect(useUIStore.getState().dialogOpen).toBeNull();
  });

  it('the cell menu entry that shows Ctrl+I does the same as the key', () => {
    const menu = render(
      <CellContextMenu position={{ x: 5, y: 5 }} onClose={noop} rowIndex={0} channelIndex={0} channelMenuHandlers={channelHandlers} />,
    );
    fireEvent.click(menu.getByText('Interpolate'));
    expect(interpolate).toHaveBeenCalledTimes(1);
    expect(volumes()).toEqual([0x50, 0x40, 0x30, 0x20, 0x10]);
  });

  // App and TrackerView are too large to mount here, so their own window key handlers are read as source.
  it.each(['src/App.tsx', 'src/components/tracker/TrackerView.tsx'])('%s has no handler of its own for the I key', (file) => {
    expect(readFileSync(file, 'utf8')).not.toMatch(/e\.key(\.toLowerCase\(\))? === 'i'/i);
  });
});
