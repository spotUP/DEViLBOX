/**
 * Humanize, Strum and Legato in the cell menu did nothing: no caller passed their handlers, and TrackerView
 * never opened the Strum dialog for its command. Each entry is clicked and the cells are read.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, fireEvent, cleanup } from '@testing-library/react';

vi.mock('@/engine/ToneEngine', () => ({ getToneEngine: () => new Proxy({}, { get: () => () => undefined }) }));
vi.mock('@/engine/TrackerReplayer', () => ({
  getTrackerReplayer: () => new Proxy({}, { get: () => () => undefined }),
  peekTrackerReplayer: () => null,
}));

import { CellContextMenu } from '../CellContextMenu';
import trackerViewSource from '../TrackerView.tsx?raw';
import { HumanizeDialog } from '@components/dialogs/HumanizeDialog';
import { StrumDialog } from '@components/dialogs/StrumDialog';
import { useTrackerStore, useCursorStore } from '@stores';
import { useFormatStore } from '@stores/useFormatStore';
import { useUIStore } from '@stores/useUIStore';

const noop = () => {};
const channelHandlers = {
  onFillPattern: noop, onClearChannel: noop, onCopyChannel: noop, onCutChannel: noop, onPasteChannel: noop,
  onTranspose: noop, onHumanize: noop, onInterpolate: noop, onAcidGenerator: noop, onRandomize: noop,
};
const cell = (channel: number, row: number) => useTrackerStore.getState().patterns[0]!.channels[channel]!.rows[row]!;
const select = (endChannel: number, endRow: number) => useCursorStore.setState({
  selection: {
    startChannel: 0, endChannel, startRow: 0, endRow,
    startColumn: 'note', endColumn: 'effParam', columnTypes: ['note', 'instrument', 'volume', 'effTyp', 'effParam'],
  },
});

/** TrackerView is too large to mount: this shows its two dialogs, and the last test reads that it opens them. */
function Host() {
  const dialog = useUIStore((s) => s.dialogOpen);
  return (
    <>
      <CellContextMenu position={{ x: 5, y: 5 }} onClose={noop} rowIndex={0} channelIndex={0} channelMenuHandlers={channelHandlers} />
      <HumanizeDialog isOpen={dialog === 'humanize'} onClose={noop} />
      <StrumDialog isOpen={dialog === 'strum'} onClose={noop} />
    </>
  );
}

beforeEach(() => {
  useFormatStore.setState({ editorMode: 'classic' });
  useUIStore.setState({ modalOpen: null, dialogOpen: null, activeView: 'tracker' });
  useTrackerStore.setState({ currentPatternIndex: 0 });
  const { setCell } = useTrackerStore.getState();
  for (let channel = 0; channel < 3; channel++) {
    for (let row = 0; row < 5; row++) {
      const note = row === 0 || row === 4;
      setCell(channel, row, { note: note ? 49 : 0, instrument: note ? 1 : 0, volume: note ? 0x50 : 0, effTyp: 0, eff: 0 });
    }
  }
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe('the cell menu entries that did nothing', () => {
  it('Humanize varies the volumes of the selected notes', () => {
    select(0, 4);
    vi.spyOn(Math, 'random').mockReturnValue(0); // the lowest draw: 15 percent of 64 = 9 down
    const ui = render(<Host />);
    fireEvent.click(ui.getByText('Humanize'));
    fireEvent.click(ui.getByRole('button', { name: /^Apply/ }));
    expect([0, 1, 4].map((row) => cell(0, row).volume)).toEqual([0x47, 0, 0x47]);
  });

  it('Strum delays the notes of a row channel by channel', () => {
    select(2, 0);
    const ui = render(<Host />);
    fireEvent.click(ui.getByText('Strum/Arpeggiate'));
    fireEvent.click(ui.getByRole('button', { name: /^Apply/ }));
    expect([0, 1, 2].map((ch) => [cell(ch, 0).effTyp, cell(ch, 0).eff])).toEqual([[0, 0], [14, 0xd1], [14, 0xd2]]);
  });

  it('Legato slides into the later note of the selection', () => {
    select(0, 4);
    const ui = render(<Host />);
    fireEvent.click(ui.getByText('Legato (Connect Notes)'));
    expect([0, 4].map((row) => [cell(0, row).effTyp, cell(0, row).eff])).toEqual([[0, 0], [3, 0xff]]);
  });

  it('Legato without a selection changes no cell and says why', () => {
    useCursorStore.setState({ selection: null });
    const before = useTrackerStore.getState().patterns[0];
    const ui = render(<Host />);
    fireEvent.click(ui.getByText('Legato (Connect Notes)'));
    expect(useTrackerStore.getState().patterns[0]).toBe(before);
    expect(useUIStore.getState().statusMessage).toMatch(/select a range/i);
  });

  it.each([['humanize', 'setShowHumanize'], ['strum', 'setShowStrum']])('TrackerView opens a dialog for the %s command', (command, open) => {
    expect(trackerViewSource).toMatch(new RegExp(`case '${command}':\\s+${open}\\(true\\)`));
  });
});
