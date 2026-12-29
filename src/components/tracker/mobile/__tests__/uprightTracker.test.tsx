/**
 * The tracker on a phone held upright (owner 2026-12-29, "A: two rows on top, 17 pattern rows"): two rows of tools take
 * the place of the transport row, the instrument row, the panel strip, the channel header and the status line. Nothing
 * of those is lost: it is in a box under the rows.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';

vi.mock('tone', async (original) => ({ ...(await original<object>()), start: vi.fn(async () => {}) }));
vi.mock('@/engine/ToneEngine', () => {
  const engine = new Proxy({ instruments: new Map() } as Record<string, unknown>, { get: (o, name) => (name in o ? o[name as string] : () => undefined) });
  return { getToneEngine: () => engine };
});
const screenSize = vi.hoisted(() => ({ isPhone: true, width: 390, height: 660 }));
vi.mock('@/contexts/ResponsiveContext', () => ({ useResponsiveSafe: () => ({ ...screenSize, isMobile: screenSize.isPhone, isCoarsePointer: screenSize.isPhone }) }));

import { useCursorStore, useTrackerStore, useTransportStore } from '@stores';
import { useEditorStore } from '@stores/useEditorStore';
import { useUIStore } from '@stores/useUIStore';
import { useMixerStore } from '@stores/useMixerStore';
import { useMobilePanelStore } from '@stores/useMobilePanelStore';
import { StatusBar } from '@components/layout/StatusBar';
import { KnobRow } from '@components/layout/KnobRow';
import type { KnobBank } from '@components/layout/useKnobBank';
import { UprightTrackerBar } from '../UprightTrackerBar';

const tap = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const step = (name: string) => { const b = screen.getByRole('button', { name }); fireEvent.pointerDown(b, { button: 0 }); fireEvent.pointerUp(b, { button: 0 }); };
const source = (path: string) => readFileSync(resolve(__dirname, '../../../..', path), 'utf8');
const channels = () => { const s = useTrackerStore.getState(); return s.patterns[s.currentPatternIndex].channels; };

beforeEach(() => {
  Object.assign(screenSize, { isPhone: true, width: 390, height: 660 });
  useUIStore.setState({ activeView: 'tracker' });
  useEditorStore.setState({ recordMode: false });
  act(() => useCursorStore.getState().moveCursorToChannelAndColumn(0, 'note'));
});
afterEach(() => { cleanup(); useMobilePanelStore.setState({ panels: [], openPanelId: null }); useUIStore.getState().setBottomPanelOpen('knobs', false); });

describe('the two rows', () => {
  it('are Record, Play, Pattern, BPM, Panels and the instrument, the channel, Mute, Solo, each 44 px high', () => {
    const { container } = render(<UprightTrackerBar />);
    const rows = Array.from(container.querySelectorAll('[data-upright-bar] > div')).map((row) => within(row as HTMLElement).getAllByRole('button').map((b) => b.getAttribute('aria-label')));
    expect(rows).toEqual([['Record', 'Play Song', 'Pattern', 'BPM', 'Panels'], ['Instruments', 'Channel', 'Mute', 'Solo']]);
    for (const b of screen.getAllByRole('button')) expect(b.className, b.getAttribute('aria-label') ?? '').toMatch(/\bh-11\b/);
  });

  it('Pattern and BPM open a stepper under the rows that closes on a press beside it', () => {
    const { container } = render(<UprightTrackerBar />);
    const bpm = useTransportStore.getState().bpm;
    tap('BPM'); tap('BPM up 10'); step('BPM down');
    expect(useTransportStore.getState().bpm).toBe(bpm + 9);
    fireEvent.pointerDown(container.querySelector('[data-box-backdrop]')!);
    expect(container.querySelector('[data-upright-box]')).toBeNull();
    act(() => useTransportStore.getState().setBPM(bpm));
    tap('Pattern');
    expect(screen.getByRole('button', { name: 'Pattern up' })).toBeTruthy();
  });

  it('Mute and Solo work on the channel of the cursor', () => {
    render(<UprightTrackerBar />);
    tap('Mute');
    expect(useMixerStore.getState().channels[0]?.muted).toBe(true);
    expect(screen.getByRole('button', { name: 'Mute' }).getAttribute('aria-pressed')).toBe('true');
    tap('Mute'); tap('Solo');
    expect(useMixerStore.getState().channels[0]?.soloed).toBe(true);
    tap('Solo');
  });

  it('the channel button lists every channel, goes to the one tapped and renames the one the cursor is on', () => {
    render(<UprightTrackerBar />);
    tap('Channel');
    expect(screen.getAllByRole('button', { name: /^Go to channel/ })).toHaveLength(channels().length);
    tap('Go to channel 2');
    expect(useCursorStore.getState().cursor.channelIndex).toBe(1);
    tap('Channel');
    const before = channels()[1].name;
    fireEvent.change(screen.getByLabelText('Channel name'), { target: { value: 'Lead' } });
    expect(channels()[1].name).toBe('Lead');
    expect(screen.getByRole('button', { name: 'Channel' }).textContent).toBe('Lead');
    act(() => useTrackerStore.getState().updateChannelName(1, before ?? ''));
  });
});

describe('what the status line held', () => {
  it('the line is gone on a phone held upright, and Knobs and the loudness meter are panels', () => {
    const { container } = render(<><UprightTrackerBar /><StatusBar /></>);
    expect(container.querySelector('[data-status-bar]')!.className).toMatch(/\bhidden\b/);
    tap('Panels');
    expect(screen.getByRole('button', { name: 'Loudness meter' })).toBeTruthy();
    // Row, column and mode, and the state of the sound, are read in the same box.
    const info = container.querySelector('[data-status-info]')!;
    expect(info.textContent).toMatch(/Row\s*00\/\d+/);
    expect(info.textContent).toMatch(/Mode:/);
    expect(info.textContent).toMatch(/Audio (Active|Off)/);
  });

  it('the loudness meter has its own way out, above the tab bar', () => {
    const { container } = render(<><UprightTrackerBar /><StatusBar /></>);
    tap('Panels'); tap('Loudness meter');
    const meter = container.querySelector('[data-phone-loudness]')!;
    expect(meter.className).toContain('--mobile-tab-bar-height');
    tap('Close the loudness meter');
    expect(container.querySelector('[data-phone-loudness]')).toBeNull();
  });

  it('a desktop and a tablet keep the line', () => {
    Object.assign(screenSize, { isPhone: false, width: 1280, height: 800 });
    const { container } = render(<StatusBar />);
    expect(container.querySelector('[data-status-bar]')!.className).not.toMatch(/\bhidden\b/);
  });

  it('panels stand in the order of the old panel strip: Master Effects and Mixer first', () => {
    for (const [id, title, order] of [['pattern-order', 'Order', 30], ['mixer', 'Mixer', 70], ['master-effects', 'Master Effects', 99]] as const)
      useMobilePanelStore.getState().registerPanel({ id, title, order });
    const { container } = render(<UprightTrackerBar />);
    tap('Panels');
    expect(within(container.querySelector('[data-upright-box]') as HTMLElement).getAllByRole('button').map((b) => b.textContent)).toEqual(['Master Effects', 'Mixer', 'Order']);
    tap('Order');
    expect(useMobilePanelStore.getState().openPanelId).toBe('pattern-order');
  });
});

describe('the knob bank', () => {
  const bank = { pageKnobs: [], showPageNav: true, pageLabel: 'WobbleBass', effectivePage: 0, effectiveTotalPages: 2,
    handlePrevPage: vi.fn(), handleNextPage: vi.fn() } as unknown as KnobBank;

  it('has its pages and its way back in one row of 44 px buttons', () => {
    useUIStore.getState().setBottomPanelOpen('knobs', true);
    render(<KnobRow bank={bank} closeRow />);
    tap('Next knobs');
    expect(bank.handleNextPage).toHaveBeenCalledTimes(1);
    for (const b of screen.getAllByRole('button')) expect(b.className).toMatch(/\bh-11\b/);
    tap('Close the knob bank');
    expect(useUIStore.getState().bottomPanel).not.toBe('knobs');
  });

  it('takes the place of the keys', () => {
    expect(source('components/tracker/TrackerView.tsx')).toMatch(/inputDockShown && !sideways && !\(upright && knobsOpen\)/);
  });
});

describe('the view', () => {
  const view = source('components/tracker/TrackerView.tsx');
  it('gives a phone held upright the two rows, and a tablet the bars it had', () => {
    expect(view).toMatch(/\{upright && <UprightTrackerBar/);
    expect(view).toMatch(/touchLayout\.touch && !responsive\.isPhone && \(\s*<MobileTransportBar/);
    expect(view).toMatch(/\{!responsive\.isPhone && <MobilePanelBar \/>\}/);
  });
  it('the grid draws no channel header of its own there, except for a format with its own columns', () => {
    expect(view).toMatch(/channelInBar=\{upright\}/);
    expect(source('components/tracker/PatternEditorCanvas.tsx')).toMatch(/isMobile && \(!channelInBar \|\| isFormatMode\) &&/);
  });
});
