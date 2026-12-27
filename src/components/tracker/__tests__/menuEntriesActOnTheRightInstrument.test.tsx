/**
 * An instrument number is an id, not a place in the list: with a gap in the ids the cell menu's Automation, Alt+number,
 * the ProTracker number pad and the MDX export took another instrument or none.
 * Acid Generator and Randomize in the channel menu did nothing in the format views, and Humanize there showed a key
 * that opens the dialog instead.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, render, renderHook, fireEvent, cleanup, waitFor } from '@testing-library/react';

vi.mock('@/engine/ToneEngine', () => ({ getToneEngine: () => new Proxy({}, { get: () => () => undefined }) }));
vi.mock('@/engine/TrackerReplayer', () => ({
  getTrackerReplayer: () => new Proxy({}, { get: () => () => undefined }),
  peekTrackerReplayer: () => null,
}));

import { CellContextMenu } from '../CellContextMenu';
import { useChannelMenuItems, type ChannelMenuHandlers } from '../useChannelMenuItems';
import canvasSource from '../PatternEditorCanvas.tsx?raw';
import type { MenuItem, MenuItemType } from '@components/common/ContextMenu';
import { useCursorStore, useInstrumentStore, useTrackerStore } from '@stores';
import { useEditorStore } from '@stores/useEditorStore';
import { useFormatStore } from '@stores/useFormatStore';
import { getNKSParametersForSynth } from '@/midi/performance/synthParameterMaps';
import { setInstrument2, setInstrument3 } from '@engine/keyboard/commands/instrument';
import { useNoteInput } from '@hooks/tracker/input/useNoteInput';
import { exportToMDX } from '@lib/export/MDXExporter';

const noop = () => {};
const formatViewHandlers: ChannelMenuHandlers = {
  isFormatMode: true,
  onFillPattern: noop, onClearChannel: noop, onCopyChannel: noop, onCutChannel: noop, onPasteChannel: noop,
  onTranspose: noop, onHumanize: noop, onInterpolate: noop,
};
const lanes = (synth: 'TB303' | 'Synth') => getNKSParametersForSynth(synth).filter((p) => p.isAutomatable).slice(0, 8).map((p) => `auto-nks-${p.id}`);
const find = (items: MenuItemType[], id: string): MenuItem | undefined => {
  for (const item of items) {
    if (item.type === 'divider') continue;
    const hit = item.id === id ? item : find(item.submenu ?? [], id);
    if (hit) return hit;
  }
  return undefined;
};
const channelMenu = (handlers: ChannelMenuHandlers) => {
  const pattern = useTrackerStore.getState().patterns[0]!;
  return renderHook(() => useChannelMenuItems(0, pattern.channels[0], pattern.id, handlers)).result.current();
};
const current = () => useInstrumentStore.getState().currentInstrumentId;

beforeEach(() => {
  useFormatStore.setState({ editorMode: 'classic' });
  useTrackerStore.getState().reset();
  // Place 0 is number 1, place 1 is number 3: number 2 is not there.
  useInstrumentStore.setState({
    instruments: [
      { id: 1, name: 'one', type: 'synth', synthType: 'TB303' },
      { id: 3, name: 'three', type: 'synth', synthType: 'Synth' },
    ] as never,
    currentInstrumentId: 1,
  });
});
afterEach(cleanup);

describe('an instrument number is not a place in the list', () => {
  it.each([[1, 'TB303'], [3, 'Synth']] as const)('the cell menu offers the automation lanes of instrument %i', async (id, synth) => {
    expect(lanes('TB303')).not.toEqual(lanes('Synth'));
    useTrackerStore.setState((s) => { s.patterns[0]!.channels[0]!.instrumentId = id; });
    render(<CellContextMenu position={{ x: 5, y: 5 }} onClose={noop} rowIndex={0} channelIndex={0} channelMenuHandlers={formatViewHandlers} />);
    fireEvent.mouseEnter(document.querySelector('[data-menu-id="automation"]')!);
    await waitFor(() => expect(document.querySelector('[data-menu-id^="auto-nks-"]')).not.toBeNull());
    const shown = [...document.querySelectorAll('[data-menu-id^="auto-nks-"]')].map((e) => e.getAttribute('data-menu-id'));
    expect(shown).toEqual(lanes(synth));
  });

  it('Alt+3 selects instrument 3, and Alt+2 changes nothing without an instrument 2', () => {
    setInstrument2();
    expect(current()).toBe(1);
    setInstrument3();
    expect(current()).toBe(3);
  });

  it('the ProTracker number pad selects sample 5 by its number', () => {
    useInstrumentStore.setState({
      instruments: [1, 2, 3, 5, 6].map((id) => ({ id, name: `${id}`, type: 'synth', synthType: 'Synth' })) as never,
    });
    useEditorStore.setState((s) => ({ activeBehavior: { ...s.activeBehavior, ptNumpadSampleSelect: true }, ptSampleBank: 0 }));
    const cursorRef = { get current() { return useCursorStore.getState().cursor; } };
    const { result } = renderHook(() => useNoteInput({ cursorRef, selectionRef: { current: null } } as never));
    act(() => { result.current.handleKeyDown(new KeyboardEvent('keydown', { key: '7', code: 'Numpad7', location: 3 })); });
    expect(current()).toBe(5);
  });

  it('the MDX export writes the voice of the instrument the notes name', () => {
    const voice = (id: number, algorithm: number) => ({
      id, name: `${id}`, type: 'synth', synthType: 'Furnace',
      furnace: { algorithm, feedback: 0, operators: [0, 1, 2, 3].map(() => ({})) },
    });
    const pattern = structuredClone(useTrackerStore.getState().patterns[0]!);
    pattern.channels[0]!.rows[0] = { ...pattern.channels[0]!.rows[0]!, note: 49, instrument: 3 };
    const file = (instruments: object[]) => exportToMDX({
      name: 'x', format: 'XM', patterns: [pattern], instruments, songPositions: [0], songLength: 1,
      restartPosition: 0, numChannels: 1, initialSpeed: 6, initialBPM: 125,
    } as never);
    expect(file([voice(1, 2), voice(3, 5)])).toEqual(file([voice(1, 2), voice(2, 0), voice(3, 5)]));
  });
});

describe('the channel menu in a format view', () => {
  it.each(['fill-acid', 'fill-randomize'])('greys out %s and says why', (id) => {
    const item = find(channelMenu(formatViewHandlers), id)!;
    expect(item.disabled).toBe(true);
    expect(item.title).toMatch(/tracker pattern view/);
  });

  it('keeps both entries working in the tracker view', () => {
    const onAcidGenerator = vi.fn(), onRandomize = vi.fn();
    const items = channelMenu({ ...formatViewHandlers, isFormatMode: false, onAcidGenerator, onRandomize });
    for (const id of ['fill-acid', 'fill-randomize']) {
      expect(find(items, id)!.disabled).toBeFalsy();
      find(items, id)!.onClick!();
    }
    expect(onAcidGenerator).toHaveBeenCalledWith(0);
    expect(onRandomize).toHaveBeenCalledWith(0);
  });

  it('the pattern grid hands the menu no empty stand-in for the two', () => {
    expect(canvasSource).not.toMatch(/on(AcidGenerator|Randomize) \|\|/);
  });

  it('Humanize shows no key, as Ctrl+H opens the dialog', () => {
    expect(find(channelMenu(formatViewHandlers), 'humanize')!.shortcut).toBeUndefined();
  });
});
