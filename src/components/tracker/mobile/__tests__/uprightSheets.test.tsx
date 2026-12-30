/**
 * The sheets of a phone held upright (owner 2026-12-29, "B: everything on one sheet as large buttons and steppers"):
 * Options, Order, Pitch and Editor are built from the same stores as the desktop bars, with 44 px buttons and whole
 * words, and a sheet opens at the height of what is in it. Tour faults F3, F8, F11.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';

vi.mock('tone', async (original) => ({ ...(await original<object>()), start: vi.fn(async () => {}) }));
vi.mock('@/engine/ToneEngine', () => {
  const engine = new Proxy({ instruments: new Map() } as Record<string, unknown>, { get: (o, name) => (name in o ? o[name as string] : () => undefined) });
  return { getToneEngine: () => engine };
});
const screenSize = vi.hoisted(() => ({ isPhone: true, width: 390, height: 660 }));
vi.mock('@/contexts/ResponsiveContext', () => ({ useResponsiveSafe: () => ({ ...screenSize, isMobile: screenSize.isPhone, isCoarsePointer: screenSize.isPhone }) }));
const handlers = vi.hoisted(() => ({ auto: vi.fn(), mute: vi.fn() }));
vi.mock('@hooks/views/useEditorControls', () => ({
  useEditorControls: () => ({
    channelCount: 4, fps: { quality: 'good', averageFps: 60, fps: 60 }, grooveActive: false, grooveTemplateId: 'none',
    handleShowAutoEditor: handlers.auto, handleToggleMute: handlers.mute, handleToggleRecord: vi.fn(),
    maskDisplay: '', masterMuted: false, recordMode: false, statusMessage: '',
  }),
}));
vi.mock('@components/dialogs/GrooveSettingsModal', () => ({ GrooveSettingsModal: () => <div data-testid="groove-dialog" /> }));

import { useTrackerStore, useTransportStore } from '@stores';
import { useEditorStore } from '@stores/useEditorStore';
import { useUIStore } from '@stores/useUIStore';
import { useAudioStore } from '@stores/useAudioStore';
import { useSettingsStore } from '@stores/useSettingsStore';
import { useMobilePanelStore } from '@stores/useMobilePanelStore';
import { ResponsivePanel } from '@components/layout/responsive/ResponsivePanel';
import { PatternOrderSidebar } from '@components/arrangement/PatternOrderSidebar';
import { PhonePitchSheet } from '@components/transport/DJPitchSlider';
import { PatternBottomBar } from '../../PatternBottomBar';
import { EditorControlsBar } from '../../EditorControlsBar';

const tap = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const step = (name: string) => { const b = screen.getByRole('button', { name }); fireEvent.pointerDown(b, { button: 0 }); fireEvent.pointerUp(b, { button: 0 }); };
const sheet = (name: string) => document.querySelector<HTMLElement>(`[data-phone-sheet="${name}"]`);
const allTargetsAreForAFinger = (root: HTMLElement) => {
  for (const b of within(root).getAllByRole('button')) {
    if (b.classList.contains('toggle-switch')) continue;
    expect(b.className, b.getAttribute('aria-label') ?? b.textContent ?? '').toMatch(/\bh-11\b/);
  }
};

beforeEach(() => { Object.assign(screenSize, { isPhone: true, width: 390, height: 660 }); });
afterEach(() => { cleanup(); useMobilePanelStore.setState({ panels: [], openPanelId: null }); });

describe('the Options sheet', () => {
  it('has Step, Octave and Zoom as steppers that write the stores', () => {
    useEditorStore.setState({ editStep: 1, currentOctave: 4 });
    render(<PatternBottomBar />);
    step('Step up'); step('Octave down');
    expect(useEditorStore.getState().editStep).toBe(2);
    expect(useEditorStore.getState().currentOctave).toBe(3);
    act(() => useUIStore.getState().setTrackerScale(1));
    step('Zoom up');
    expect(useUIStore.getState().trackerZoom).toBe(110);
    // A zoom step takes the size from fit, the Fit button gives it back
    expect(useSettingsStore.getState().fitAllChannelsTracker).toBe(false);
    tap('Fit all channels on the screen');
    expect(useSettingsStore.getState().fitAllChannelsTracker).toBe(true);
  });

  it('names every column in whole words and switches it', () => {
    render(<PatternBottomBar />);
    for (const name of ['Note', 'Instrument', 'Volume', 'Effect 1', 'Effect 2', 'Probability']) expect(screen.getAllByRole('button', { name }).length).toBeGreaterThan(0);
    const before = useEditorStore.getState().columnVisibility.probability;
    tap('Probability');
    expect(useEditorStore.getState().columnVisibility.probability).toBe(!before);
    expect(screen.getByRole('button', { name: 'Probability' }).getAttribute('aria-pressed')).toBe(String(!before));
  });

  it('keeps the paste mode and the paste mask', () => {
    render(<PatternBottomBar />);
    tap('Flood fill');
    expect(useEditorStore.getState().pasteMode).toBe('flood');
    tap('Overwrite');
    const mask = useEditorStore.getState().pasteMask;
    const into = screen.getByText('Paste into').parentElement!;
    fireEvent.click(within(into).getByRole('button', { name: 'Volume' }));
    expect(useEditorStore.getState().pasteMask).not.toBe(mask);
    fireEvent.click(within(into).getByRole('button', { name: 'Volume' }));
  });

  it('has only 44 px buttons, and none of the desktop bar', () => {
    const { container } = render(<PatternBottomBar />);
    expect(container.querySelector('[data-pattern-footer]')).toBeNull();
    allTargetsAreForAFinger(sheet('options')!);
  });

  // Owner 2026-12-30, choice B: held sideways the same large buttons stand in a panel at the right. It was the
  // small desktop bar in a half sheet. (sidewaysSidePanels.test.tsx has the panel.)
  it('is the same large-button body when the phone is held sideways, and the desktop bar off a phone', () => {
    Object.assign(screenSize, { width: 844, height: 390 });
    const sideways = render(<PatternBottomBar />);
    expect(sideways.container.querySelector('[data-pattern-footer]')).toBeNull();
    allTargetsAreForAFinger(sheet('options')!);
    sideways.unmount();

    Object.assign(screenSize, { isPhone: false, width: 1440, height: 900 });
    const desktop = render(<PatternBottomBar />);
    expect(desktop.container.querySelector('[data-pattern-footer]')).not.toBeNull();
    expect(sheet('options')).toBeNull();
  });
});

describe('the Order sheet', () => {
  beforeEach(() => {
    const s = useTrackerStore.getState();
    while (useTrackerStore.getState().patternOrder.length < 3) s.addToOrder(0);
    act(() => s.setCurrentPosition(0, true));
  });

  it('is a list as wide as the sheet, a row a position with the name of its pattern', () => {
    render(<PatternOrderSidebar />);
    const rows = sheet('order')!.querySelectorAll('[data-order-rows] > div');
    expect(rows.length).toBe(useTrackerStore.getState().patternOrder.length);
    const pattern = useTrackerStore.getState().patterns[useTrackerStore.getState().patternOrder[0]];
    expect(rows[0].textContent).toContain(pattern.name || 'Pattern 0');
    expect(rows[0].getAttribute('data-current')).toBe('true');
    allTargetsAreForAFinger(sheet('order')!);
  });

  it('a tap on a row goes there; Move down, Duplicate and Remove work on the row that is lit', () => {
    render(<PatternOrderSidebar />);
    const rows = () => sheet('order')!.querySelectorAll('[data-order-rows] > div');
    fireEvent.click(within(rows()[1] as HTMLElement).getAllByRole('button')[0]);
    expect(useTrackerStore.getState().currentPositionIndex).toBe(1);
    const length = useTrackerStore.getState().patternOrder.length;
    tap('Duplicate');
    expect(useTrackerStore.getState().patternOrder.length).toBe(length + 1);
    tap('Remove');
    expect(useTrackerStore.getState().patternOrder.length).toBe(length);
    act(() => useTrackerStore.getState().setCurrentPosition(0, true));
    expect((screen.getByRole('button', { name: 'Move up' }) as HTMLButtonElement).disabled).toBe(true);
    tap('Move down');
    expect(useTrackerStore.getState().currentPositionIndex).toBe(1);
  });

  it('keeps the menu of the right button behind the three dots of a row', () => {
    render(<PatternOrderSidebar />);
    tap('More for position 1');
    expect(screen.getByText('Set pattern...')).toBeTruthy();
    expect(screen.getByText('Remove position')).toBeTruthy();
  });
});

describe('the Pitch sheet', () => {
  it('steps by a semitone, resets, and switches Key Lock', () => {
    act(() => useTransportStore.getState().setGlobalPitch(0));
    render(<PhonePitchSheet />);
    step('Semitones up'); step('Semitones up');
    expect(useTransportStore.getState().globalPitch).toBe(2);
    tap('Reset to 0');
    expect(useTransportStore.getState().globalPitch).toBe(0);
    const lock = useTransportStore.getState().trackerKeyLock;
    tap('Key Lock');
    expect(useTransportStore.getState().trackerKeyLock).toBe(!lock);
    tap('Key Lock');
    allTargetsAreForAFinger(sheet('pitch')!);
  });
});

describe('the Editor sheet', () => {
  const show = (onViewModeChange = vi.fn(), onToggleVoicePanel = vi.fn()) => {
    render(<EditorControlsBar viewMode="tracker" onViewModeChange={onViewModeChange} gridChannelIndex={0} onGridChannelChange={() => {}} onToggleVoicePanel={onToggleVoicePanel} />);
    return { onViewModeChange, onToggleVoicePanel };
  };

  it('has the choice of view first, as buttons', () => {
    const { onViewModeChange } = show();
    const first = sheet('editor')!.querySelector('section')!;
    expect(first.textContent).toContain('View');
    fireEvent.click(within(first).getByRole('button', { name: 'Piano Roll' }));
    expect(onViewModeChange).toHaveBeenCalledWith('pianoroll');
    expect(within(first).getByRole('button', { name: 'Tracker' }).getAttribute('aria-pressed')).toBe('true');
  });

  it('keeps limiter, master mute, automation, voice and groove; a tool that opens something closes the sheet', () => {
    const { onToggleVoicePanel } = show();
    const limiter = useAudioStore.getState().masterLimiterEnabled;
    tap('Limiter');
    expect(useAudioStore.getState().masterLimiterEnabled).toBe(!limiter);
    tap('Limiter');
    tap('Mute');
    expect(handlers.mute).toHaveBeenCalled();
    useMobilePanelStore.setState({ openPanelId: 'editor-controls' });
    tap('Automation');
    expect(handlers.auto).toHaveBeenCalled();
    expect(useMobilePanelStore.getState().openPanelId).toBeNull();
    tap('Voice to notes');
    expect(onToggleVoicePanel).toHaveBeenCalled();
    tap('Groove');
    expect(screen.getByTestId('groove-dialog')).toBeTruthy();
  });

  it('does not say twice what the Panels box and the top row have', () => {
    show();
    const names = within(sheet('editor')!).getAllByRole('button').map((b) => b.textContent);
    for (const gone of ['Mixer', 'Dub Deck', 'Library', 'REC']) expect(names).not.toContain(gone);
    allTargetsAreForAFinger(sheet('editor')!);
  });
});

describe('a sheet of a phone held upright', () => {
  const open = (height?: 'tall') => {
    render(<ResponsivePanel id="pattern-options" title="Options" phone="sheet" phoneHeight={height}><div>inside</div></ResponsivePanel>);
    act(() => useMobilePanelStore.getState().openPanel('pattern-options'));
  };

  it('opens at the height of what is in it', () => {
    open();
    expect(document.querySelector('[data-fit-content]')).not.toBeNull();
  });

  it('opens tall when it holds a list or an editor', () => {
    open('tall');
    expect(screen.getByText('inside')).toBeTruthy();
    expect(document.querySelector('[data-fit-content]')).toBeNull();
  });

  it('opens at its snap points when the phone is held sideways', () => {
    Object.assign(screenSize, { width: 844, height: 390 });
    open();
    expect(document.querySelector('[data-fit-content]')).toBeNull();
  });
});
