/** Owner 2026-12-26, tracker page at 390 x 844: "its not great". The five faults the first round left. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

vi.mock('@/engine/ToneEngine', () => {
  const engine = new Proxy({ instruments: new Map() } as Record<string, unknown>, { get: (o, name) => (name in o ? o[name as string] : () => undefined) });
  return { getToneEngine: () => engine };
});

import { StatusBar } from '../StatusBar';
import { MobilePanelBar } from '../responsive/MobilePanelBar';
import { useMasterEffectsEntry } from '../responsive/useMasterEffectsEntry';
import { useMobilePanelStore } from '@stores/useMobilePanelStore';
import { useMIDIStore } from '@/stores/useMIDIStore';
import { useUIStore } from '@/stores/useUIStore';

const source = (path: string) => readFileSync(join(process.cwd(), 'src', path), 'utf-8');
const classes = (el: Element | null) => (el?.getAttribute('class') ?? '').split(/\s+/);

afterEach(() => {
  cleanup();
  useMobilePanelStore.setState({ panels: [], openPanelId: null });
});

describe('the status row on a phone', () => {
  const statusBar = () => {
    useUIStore.setState({ activeView: 'tracker' });
    useMIDIStore.setState({ isInitialized: true, inputDevices: [{ id: 'a', name: 'IAC Driver Bus 1' }], selectedInputId: 'a' } as never);
    return render(<StatusBar />).container;
  };

  it('wraps inside the screen instead of running wider than it (that drew the scroll bar under it)', () => {
    const row = statusBar().querySelector('[data-status-bar]');
    expect(classes(row)).toEqual(expect.arrayContaining(['flex-wrap', 'sm:flex-nowrap']));
    // Both groups wrap too, and no item breaks inside itself ("Row" over "00/63").
    for (const group of Array.from(row?.children ?? []).filter((c) => c.tagName === 'DIV' && classes(c).includes('flex'))) {
      expect(classes(group)).toEqual(expect.arrayContaining(['flex-wrap', 'whitespace-nowrap', 'sm:flex-nowrap', 'sm:gap-4']));
    }
  });

  it('writes the device name as the device spells it, capitals only from 640 px', () => {
    const name = statusBar().querySelector('[data-knob-device]');
    expect(name?.textContent).toBe('IAC Driver Bus 1');
    expect(classes(name)).not.toContain('uppercase');
    expect(classes(name)).toContain('sm:uppercase');
  });
});

describe('the panel buttons on a phone', () => {
  it('Master Effects stands first and opens the master chain; a desktop has no such button (owner 2026-12-28)', () => {
    const Page = ({ touch }: { touch: boolean }) => { useMasterEffectsEntry(touch); return <MobilePanelBar />; };
    useMobilePanelStore.getState().registerPanel({ id: 'toolbar', title: 'Toolbar', order: 10 });
    const { rerender } = render(<Page touch />);
    expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(['Master Effects', 'Toolbar']);
    fireEvent.click(screen.getByText('Master Effects'));
    expect(useUIStore.getState().modalOpen).toBe('masterFx');
    act(() => useUIStore.getState().closeModal());
    rerender(<Page touch={false} />);
    expect(screen.queryByText('Master Effects')).toBeNull();
  });

  it('the mixer stands second, whatever order its panel registers with (owner 2026-12-28)', () => {
    const { registerPanel } = useMobilePanelStore.getState();
    for (const [id, title, order] of [['toolbar', 'Toolbar', 10], ['pattern-order', 'Order', 30], ['pattern-library', 'Pattern Library', 70], ['mixer', 'Mixer', 80]] as const) registerPanel({ id, title, order });
    const Page = () => { useMasterEffectsEntry(true); return <MobilePanelBar />; };
    render(<Page />);
    expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(['Master Effects', 'Mixer', 'Toolbar', 'Order', 'Pattern Library']);
    fireEvent.click(screen.getByText('Mixer'));
    expect(useMobilePanelStore.getState().openPanelId).toBe('mixer');
  });

  const strip = (scrollWidth: number, clientWidth: number, scrollLeft = 0) => {
    const el = document.querySelector('[data-panel-strip]') as HTMLElement;
    Object.defineProperties(el, {
      scrollWidth: { configurable: true, value: scrollWidth },
      clientWidth: { configurable: true, value: clientWidth },
      scrollLeft: { configurable: true, value: scrollLeft },
    });
    return el;
  };

  it('show an arrow button while buttons remain past the edge, and none at the end', () => {
    act(() => useMobilePanelStore.getState().registerPanel({ id: 'toolbar', title: 'Toolbar', order: 10 }));
    render(<MobilePanelBar />);
    expect(screen.queryByRole('button', { name: 'More panels' })).toBeNull();
    strip(600, 340);
    act(() => { window.dispatchEvent(new Event('resize')); });
    expect(screen.getByRole('button', { name: 'More panels' }).className).toMatch(/min-w-\[44px\] min-h-\[44px\]/);
    fireEvent.scroll(strip(600, 340, 260));
    expect(screen.queryByRole('button', { name: 'More panels' })).toBeNull();
  });

  it('hold the folded Editor and Dub Deck, so neither keeps a 45 px row of its own', () => {
    expect(source('components/tracker/TrackerView.tsx')).toMatch(/<ResponsivePanel id="editor-controls" title="Editor" phone="sheet" phoneSideways="side" tablet="collapse"/);
    const deck = source('components/dub/DubDeckStrip.tsx');
    expect(deck).toMatch(/registerPanel\(\{ id: 'dub-deck', title: 'Dub Deck'[^}]*onPress: \(\) => setStripCollapsed\(false\)/);
    // The closed deck draws nothing at any width (one bottom panel at a time), so the phone needs no rule of its own;
    // on the phone its opener is the panel bar button registered above.
    expect(deck).toContain('const foldedIntoBar = isPhone && deckHidden;');
    expect(deck).toMatch(/contentClassName=\{\s*deckHidden\s*\? 'hidden'/);
    expect(deck).not.toContain('title="Expand Dub Deck"');
  });

  it('a button with its own action runs it and opens no sheet', () => {
    const onPress = vi.fn();
    act(() => useMobilePanelStore.getState().registerPanel({ id: 'dub-deck', title: 'Dub Deck', order: 70, onPress }));
    render(<MobilePanelBar />);
    const button = screen.getByRole('button', { name: 'Dub Deck' });
    expect(button.className).toContain('min-h-[44px]');
    fireEvent.click(button);
    expect(onPress).toHaveBeenCalledTimes(1);
    expect(useMobilePanelStore.getState().openPanelId).toBeNull();
  });
});

it('the channel header does not repeat the instrument name that the bar above shows', () => {
  const canvas = source('components/tracker/PatternEditorCanvas.tsx');
  expect(canvas).toContain("mobileChannel.name !== selectedInstrumentName ? mobileChannel.name : ''");
  expect(canvas).toMatch(/value=\{mobileChannelLabel\}\s+placeholder=\{`Channel \$\{mobileChannelIndex \+ 1\}`\}/);
});
