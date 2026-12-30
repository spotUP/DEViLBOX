/**
 * A phone held sideways (owner 2026-12-30, choice B, "Panel at the right, pattern stays in sight"): Options, Order,
 * Pitch and Editor open as a panel at the right, about 370 px wide, with the large buttons of the upright sheets.
 * Nothing dims or covers the pattern at the left, the panel starts under the row of tools so its button stays in
 * reach, a second tap on that button closes it, and its right edge keeps clear of the notch.
 * Before: a half-height bottom sheet over the pattern, holding the small desktop bar (Order: a 55 px column).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

vi.mock('tone', async (original) => ({ ...(await original<object>()), start: vi.fn(async () => {}) }));
vi.mock('@/engine/ToneEngine', () => {
  const engine = new Proxy({ instruments: new Map() } as Record<string, unknown>, { get: (o, name) => (name in o ? o[name as string] : () => undefined) });
  return { getToneEngine: () => engine };
});
const screenSize = vi.hoisted(() => ({ isPhone: true, width: 844, height: 390 }));
vi.mock('@/contexts/ResponsiveContext', () => ({ useResponsiveSafe: () => ({ ...screenSize, isMobile: screenSize.isPhone, isCoarsePointer: screenSize.isPhone }) }));
vi.mock('@hooks/views/useEditorControls', () => ({
  useEditorControls: () => ({
    channelCount: 4, fps: { quality: 'good', averageFps: 60, fps: 60 }, grooveActive: false, grooveTemplateId: 'none',
    handleShowAutoEditor: vi.fn(), handleToggleMute: vi.fn(), handleToggleRecord: vi.fn(),
    maskDisplay: '', masterMuted: false, recordMode: false, statusMessage: '',
  }),
}));
vi.mock('@components/dialogs/GrooveSettingsModal', () => ({ GrooveSettingsModal: () => null }));

import { useMobilePanelStore } from '@stores/useMobilePanelStore';
import { ResponsivePanel } from '@components/layout/responsive/ResponsivePanel';
import { PatternOrderSidebar } from '@components/arrangement/PatternOrderSidebar';
import { PatternBottomBar } from '../../PatternBottomBar';
import { EditorControlsBar } from '../../EditorControlsBar';
import { PanelsGrid, SidewaysPlayButtons, SidewaysTrackerBar } from '../SidewaysTrackerBar';
import { useTransportStore } from '@stores';

const panel = (id = 'pattern-options') => document.querySelector<HTMLElement>(`[data-phone-side-panel="${id}"]`);
const show = (side = true) => render(
  <ResponsivePanel id="pattern-options" title="Options" phone="sheet" {...(side ? { phoneSideways: 'side' as const } : {})}><p>inside</p></ResponsivePanel>,
);

beforeEach(() => {
  Object.assign(screenSize, { isPhone: true, width: 844, height: 390 });
  useMobilePanelStore.setState({ panels: [], openPanelId: 'pattern-options' });
  // Nothing here needs the network; an editor bar that asks gets its answer at once.
  vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 404 })));
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); useMobilePanelStore.setState({ panels: [], openPanelId: null }); });

describe('the panel at the right of a phone held sideways', () => {
  it('is a panel at the right, about 370 px wide and clear of the notch, not a bottom sheet', () => {
    show();
    const aside = panel()!;
    expect(aside).not.toBeNull();
    expect(within(aside).getByText('inside')).toBeTruthy();
    expect(aside.className).toMatch(/\bfixed\b/);
    expect(aside.className).toMatch(/\bright-0\b/);
    expect(aside.style.bottom).toBe('0px');
    expect(aside.classList.contains('phone-side-panel')).toBe(true);
    const css = readFileSync(join(process.cwd(), 'src/index.css'), 'utf-8');
    const rule = css.slice(css.indexOf('\n.phone-side-panel {'), css.indexOf('}', css.indexOf('\n.phone-side-panel {')));
    expect(rule).toContain('width: calc(min(370px, 60vw) + env(safe-area-inset-right, 0px));');
    expect(rule).toContain('padding-right: env(safe-area-inset-right, 0px);');
  });

  it('dims and covers nothing: no backdrop over the pattern', () => {
    show();
    // The bottom sheet lays a full-screen layer down; the panel is the only fixed thing it adds.
    expect(document.querySelector('.fixed.inset-0')).toBeNull();
    expect(panel()!.className).not.toMatch(/\binset-0\b|\bleft-0\b|\binset-x-0\b/);
  });

  it('starts under the row of tools, so the button that opened it stays in reach', () => {
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      const bottom = this.hasAttribute('data-sideways-bar') ? 49 : 0;
      return { x: 0, y: 0, top: 0, left: 0, right: 0, bottom, width: 0, height: bottom, toJSON: () => ({}) } as DOMRect;
    });
    const bar = document.createElement('div');
    bar.setAttribute('data-sideways-bar', '');
    document.body.appendChild(bar);
    show();
    expect(panel()!.style.top).toBe('49px');
    bar.remove();
  });

  it('follows the row of tools when the song starts while it is open: up to the top, and clear of Stop', async () => {
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      const box = this.hasAttribute('data-sideways-bar') ? { top: 0, bottom: 49 } : this.hasAttribute('data-sideways-play') ? { top: 338, bottom: 382 } : { top: 0, bottom: 0 };
      return { x: 0, y: 0, left: 0, right: 0, width: 0, height: box.bottom - box.top, ...box, toJSON: () => ({}) } as DOMRect;
    });
    vi.stubGlobal('innerHeight', 390);
    useTransportStore.setState({ isPlaying: false });
    // As in TrackerView: the row of tools while the song stands, the four buttons at the bottom right while it plays.
    const Tracker: React.FC = () => {
      const playing = useTransportStore((s) => s.isPlaying);
      return (
        <>
          {playing ? <SidewaysPlayButtons onShowKeys={() => {}} /> : <SidewaysTrackerBar onNoteOff={() => {}} onDelete={() => {}} onCopy={() => {}} onCut={() => {}} onPaste={() => {}} />}
          <ResponsivePanel id="pattern-options" title="Options" phone="sheet" phoneSideways="side"><p>inside</p></ResponsivePanel>
        </>
      );
    };
    render(<Tracker />);
    await waitFor(() => expect(panel()!.style.top).toBe('49px'));
    expect(panel()!.style.bottom).toBe('0px');

    act(() => useTransportStore.setState({ isPlaying: true }));
    await waitFor(() => expect(panel()!.style.top).toBe('0px'));
    // 390 - 338 = 52 px of buttons, and 8 px of air
    expect(panel()!.style.bottom).toBe('60px');
    expect(screen.getByRole('button', { name: 'Stop' })).toBeTruthy();

    act(() => useTransportStore.setState({ isPlaying: false }));
    await waitFor(() => expect(panel()!.style.top).toBe('49px'));
    expect(panel()!.style.bottom).toBe('0px');
  });

  it('its close button closes it', () => {
    show();
    fireEvent.click(screen.getByRole('button', { name: 'Close Options' }));
    expect(useMobilePanelStore.getState().openPanelId).toBeNull();
    expect(panel()).toBeNull();
  });

  it('a second tap on the panel\'s button closes it', () => {
    useMobilePanelStore.setState({ panels: [{ id: 'pattern-options', title: 'Options', order: 40 }], openPanelId: null });
    render(<PanelsGrid onPick={() => {}} />);
    const button = () => screen.getByRole('button', { name: 'Options' });
    fireEvent.click(button());
    expect(useMobilePanelStore.getState().openPanelId).toBe('pattern-options');
    expect(button().getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(button());
    expect(useMobilePanelStore.getState().openPanelId).toBeNull();
  });

  it('held upright it is the bottom sheet as before, and so is a panel that did not ask for the side', () => {
    Object.assign(screenSize, { width: 390, height: 660 });
    const upright = show();
    expect(panel()).toBeNull();
    expect(document.querySelector('[data-fit-content]')).not.toBeNull();
    upright.unmount();

    Object.assign(screenSize, { width: 844, height: 390 });
    useMobilePanelStore.setState({ openPanelId: 'pattern-options' });
    show(false);
    expect(panel()).toBeNull();
    expect(document.querySelector('.fixed.inset-0')).not.toBeNull();
  });

  it('Options, Order, Pitch and Editor are the four that open at the side', () => {
    const src = readFileSync(join(process.cwd(), 'src/components/tracker/TrackerView.tsx'), 'utf-8');
    const side = [...src.matchAll(/<ResponsivePanel id="([a-z-]+)"[^>]*phoneSideways="side"/g)].map((m) => m[1]).sort();
    expect(side).toEqual(['editor-controls', 'pattern-options', 'pattern-order', 'pitch']);
    // Pitch: the large-button sheet in both holds
    expect(src).toContain('{responsive.isPhone ? <PhonePitchSheet /> : (');
  });
});

describe('the bodies in the side panel are the large buttons of the upright sheets', () => {
  const fingerSize = (root: HTMLElement) => {
    for (const b of within(root).getAllByRole('button')) {
      if (b.classList.contains('toggle-switch')) continue;
      expect(b.className, b.getAttribute('aria-label') ?? b.textContent ?? '').toMatch(/\bh-11\b/);
    }
  };
  const body = (name: string) => document.querySelector<HTMLElement>(`[data-phone-sheet="${name}"]`)!;

  it('Options', () => {
    const { container } = render(<PatternBottomBar />);
    expect(container.querySelector('[data-pattern-footer]')).toBeNull();
    expect(screen.getByRole('button', { name: 'Fit all channels on the screen' })).toBeTruthy();
    fingerSize(body('options'));
  });

  it('Order', () => {
    render(<PatternOrderSidebar />);
    expect(screen.getByRole('button', { name: 'Add at the end' })).toBeTruthy();
    fingerSize(body('order'));
  });

  it('Editor', () => {
    render(<EditorControlsBar viewMode="tracker" onViewModeChange={() => {}} gridChannelIndex={0} onGridChannelChange={() => {}} />);
    expect(screen.getByRole('button', { name: 'Piano Roll' })).toBeTruthy();
    fingerSize(body('editor'));
  });
});
