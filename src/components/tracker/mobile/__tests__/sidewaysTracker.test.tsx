/**
 * The tracker on a phone held sideways (owner 2026-12-29, "A: piano keys below", and "make them awesome"): one row of
 * tools, the grid over the whole width, two octaves of keys under it, and all of it but the grid gone while the song plays.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { useCursorStore, useTrackerStore, useTransportStore } from '@stores';
import { useEditorStore } from '@stores/useEditorStore';
import { useMixerStore } from '@stores/useMixerStore';
import { useMobilePanelStore } from '@stores/useMobilePanelStore';
import { SIDEWAYS_EDIT_CHANNELS, channelsInSightScale, keepChannelInSight } from '@/lib/tracker/visibleChannels';
import { SidewaysKeys } from '../SidewaysKeys';
import { SidewaysPlayButtons, SidewaysTrackerBar } from '../SidewaysTrackerBar';
import { useMobileTrackerInput } from '../useMobileTrackerInput';

vi.mock('tone', async (original) => ({ ...(await original<object>()), start: vi.fn(async () => {}) }));

const noop = () => {};
const onColumn = (columnType: 'note' | 'volume') => useCursorStore.setState((s) => ({ cursor: { ...s.cursor, columnType } }));
const bar = (more = {}) => render(<SidewaysTrackerBar onNoteOff={noop} onDelete={noop} onCopy={noop} onCut={noop} onPaste={noop} {...more} />);
const tap = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const step = (name: string) => { const b = screen.getByRole('button', { name }); fireEvent.pointerDown(b, { button: 0 }); fireEvent.pointerUp(b, { button: 0 }); };

beforeEach(() => { useEditorStore.setState({ currentOctave: 4, recordMode: false, editStep: 1 }); onColumn('note'); });
afterEach(() => { cleanup(); onColumn('note'); useMobilePanelStore.setState({ panels: [], openPanelId: null }); });

describe('the keys', () => {
  it('are two octaves, from the current one up', () => {
    const notes: number[] = [];
    render(<SidewaysKeys onNoteInput={(n) => notes.push(n)} onHexInput={noop} />);
    expect(screen.getAllByRole('button')).toHaveLength(24);
    for (const name of ['C4', 'C#4', 'C5', 'B5']) tap(name);
    expect(notes).toEqual([49, 50, 61, 72]);
  });

  it('are the sixteen hex keys on a value column', () => {
    onColumn('volume');
    const values: number[] = [];
    render(<SidewaysKeys onNoteInput={noop} onHexInput={(v) => values.push(v)} />);
    tap('Hex 0'); tap('Hex F');
    expect(values).toEqual([0, 15]);
    expect(screen.getAllByRole('button')).toHaveLength(16);
  });
});

describe('the row of tools', () => {
  it('has every tool at 44 px, and opens a value in a box that closes on a press beside it', () => {
    const { container } = bar();
    for (const b of screen.getAllByRole('button')) expect(b.className, b.textContent ?? '').toMatch(/\bh-11\b/);
    const bpm = useTransportStore.getState().bpm;
    tap('BPM');
    tap('BPM up 10');
    expect(useTransportStore.getState().bpm).toBe(bpm + 10);
    step('BPM down');
    expect(useTransportStore.getState().bpm).toBe(bpm + 9);
    fireEvent.pointerDown(container.querySelector('[data-box-backdrop]')!);
    expect(container.querySelector('[data-sideways-box]')).toBeNull();
    act(() => useTransportStore.getState().setBPM(bpm));
  });

  it('has the edit actions, and every registered panel in one box', () => {
    const onCopy = vi.fn(), onPress = vi.fn();
    useMobilePanelStore.getState().registerPanel({ id: 'mixer', title: 'Mixer', order: 1 });
    useMobilePanelStore.getState().registerPanel({ id: 'knob-bank', title: 'Knobs', order: 2, onPress });
    bar({ onCopy });
    tap('Edit'); tap('Copy');
    expect(onCopy).toHaveBeenCalledTimes(1);
    tap('Panels'); tap('Knobs');
    expect(onPress).toHaveBeenCalledTimes(1);
    tap('Panels'); tap('Mixer');
    expect(useMobilePanelStore.getState().openPanelId).toBe('mixer');
  });
});

describe('while the song plays', () => {
  it('Mute works on the channel of the cursor and Keys brings the keys back', () => {
    const onShowKeys = vi.fn();
    render(<SidewaysPlayButtons onShowKeys={onShowKeys} />);
    const muted = () => !!useMixerStore.getState().channels[useCursorStore.getState().cursor.channelIndex]?.muted;
    const before = muted();
    tap('Mute');
    expect(muted()).toBe(!before);
    tap('Mute');
    tap('Keys');
    expect(onShowKeys).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Stop' })).toBeTruthy();
  });
});

describe('typing with Record off', () => {
  it('steps down after each note, so the next one does not overwrite it', () => {
    act(() => useCursorStore.getState().moveCursorToRow(0));
    const { result } = renderHook(() => useMobileTrackerInput());
    for (const note of [49, 53, 56]) act(() => result.current.handleNoteInput(note));
    const s = useTrackerStore.getState(), { channelIndex, rowIndex } = useCursorStore.getState().cursor;
    expect(rowIndex).toBe(3);
    expect(s.patterns[s.currentPatternIndex].channels[channelIndex].rows.slice(0, 3).map((c) => c.note)).toEqual([49, 53, 56]);
  });
});

describe('the channels in sight', () => {
  it('the scale brings the wanted number of drawn channels in, within what can be read and touched', () => {
    expect(channelsInSightScale([200, 0, 200, 200, 200, 200], SIDEWAYS_EDIT_CHANNELS, 756, 40)).toBeCloseTo(0.9);
    expect(channelsInSightScale([500, 500, 500, 500], 4, 756, 40)).toBe(0.7);
    expect(channelsInSightScale([50], 4, 756, 40)).toBe(1.15);
    expect(channelsInSightScale([], 4, 0, 0)).toBe(1);
  });

  it('the grid stays where it is while the cursor channel is in sight', () => {
    expect(keepChannelInSight(0, 190, 190, 760, 3000)).toBe(0);
    expect(keepChannelInSight(0, 760, 190, 760, 3000)).toBe(190);
    expect(keepChannelInSight(950, 190, 190, 760, 3000)).toBe(190);
    expect(keepChannelInSight(0, 2850, 190, 760, 3000)).toBe(2240);
  });
});

it('the Toolbar panel is no longer in the panel row of a phone (owner 2026-12-29)', () => {
  const view = readFileSync(resolve(__dirname, '../../TrackerView.tsx'), 'utf8');
  expect(view).toMatch(/<ResponsivePanel id="toolbar"[^>]* phone="hide" tablet="sheet"/);
});
