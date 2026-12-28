import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { cleanup, render, screen, fireEvent } from '@testing-library/react';
import { DockHost } from '@components/layout/dock/DockHost';
import { ClaimPanelButtons, PanelBarButtons } from '@components/layout/dock/PanelHeader';
import { ResponsivePanel } from '@components/layout/responsive/ResponsivePanel';
import { setPanelPoppedOut, useDockLayoutStore } from '@stores/useDockLayoutStore';

// The popup itself needs a real browser; assert the one pop-out path is called.
vi.mock('@stores/useDockLayoutStore', async (orig) => ({
  ...(await orig<typeof import('@stores/useDockLayoutStore')>()),
  setPanelPoppedOut: vi.fn(),
}));

const NAMES = ['Move Scopes', 'Pop Scopes out into its own window', 'Hide Scopes'];

/**
 * Owner 2026-12-23: "the move popout and hide icons we have floating on hover now dont work they need a
 * permanent place in the ui". The buttons of a panel at home are in flow and shown without hover.
 * The keyboard move itself is covered by dockDragKeyboard.test.tsx.
 */
describe('window buttons of a panel at home', () => {
  beforeEach(() => {
    useDockLayoutStore.setState({ layouts: {} });
    vi.mocked(setPanelPoppedOut).mockClear();
  });
  afterEach(cleanup);

  const scopes = (body: React.ReactNode = <div>body</div>) => render(
    <DockHost view="tracker">
      <ResponsivePanel id="scopes" title="Scopes" phone="keep">{body}</ResponsivePanel>
    </DockHost>,
  );

  it('shows move, pop out and hide without hover, in flow', () => {
    scopes();
    for (const name of NAMES) {
      const button = screen.getByRole('button', { name });
      for (let el: HTMLElement | null = button; el && !el.dataset.dockPanel; el = el.parentElement) {
        expect(el.className).not.toMatch(/opacity-0|absolute|hover:opacity|w-0|h-0/);
      }
    }
    expect(document.querySelector('[data-dock-grip-anchor]')).toBeNull();
    // A strip is a row: the group at its left edge, then the panel.
    const node = document.querySelector<HTMLElement>('[data-dock-panel="scopes"]')!;
    expect(node.className).toContain('flex');
    expect(node.firstElementChild?.getAttribute('data-dock-buttons')).toBe('scopes');
  });

  it('hides, pops out and can be picked up', () => {
    scopes();
    expect(screen.getByRole('button', { name: 'Move Scopes' }).getAttribute('aria-roledescription')).toBe('draggable');
    fireEvent.click(screen.getByRole('button', { name: 'Pop Scopes out into its own window' }));
    expect(setPanelPoppedOut).toHaveBeenCalledWith('scopes', true, expect.objectContaining({ w: expect.any(Number) }));
    fireEvent.click(screen.getByRole('button', { name: 'Hide Scopes' }));
    expect(useDockLayoutStore.getState().layouts.tracker?.hidden.scopes).toBe(true);
    expect(screen.queryByText('body')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Move Scopes' })).toBeNull();
  });

  it('a panel with its own bar holds the one group in that bar', () => {
    scopes(<div><div data-testid="bar">Title<PanelBarButtons /></div>body</div>);
    for (const name of NAMES) {
      const buttons = screen.getAllByRole('button', { name });
      expect(buttons).toHaveLength(1);
      expect(screen.getByTestId('bar').contains(buttons[0])).toBe(true);
    }
  });

  it('a closed panel that stays mounted draws no button row', () => {
    // Measured 2026-12-28: the closed Dub Deck kept a 27px row of three buttons under the pattern and over the Mixer.
    scopes(<div data-testid="closed"><ClaimPanelButtons /></div>);
    expect(screen.getByTestId('closed')).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
    expect(document.querySelector('[data-dock-buttons]')).toBeNull();
  });

  it('a moved panel has no box of its own and keeps one group in its header row', () => {
    scopes();
    useDockLayoutStore.getState().movePanel('tracker', 'scopes', { kind: 'float', x: 0, y: 0, w: 300, h: 100, z: 1 });
    cleanup();
    scopes();
    expect(document.querySelector<HTMLElement>('[data-dock-panel="scopes"]')!.className).toBe('contents');
    expect(screen.getAllByRole('button', { name: 'Move Scopes' })).toHaveLength(1);
  });

  it('outside a dock host a panel bar draws no buttons', () => {
    render(<PanelBarButtons />);
    expect(screen.queryByRole('button')).toBeNull();
  });
});
