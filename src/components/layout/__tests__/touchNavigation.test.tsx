/**
 * Touch navigation (owner 2026-12-20): Tracker, DJ, Pads, Browse and Menu. A bottom bar on a phone in
 * portrait, a side rail on a tablet and on a phone in landscape, nothing on a desktop.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';

interface Size { isPhone: boolean; isMobile: boolean; isCoarsePointer: boolean; width: number; height: number }
const size = vi.hoisted((): Size => ({ isPhone: false, isMobile: false, isCoarsePointer: false, width: 1440, height: 900 }));
const menuProps = vi.hoisted((): { last: { open?: boolean; onOpenChange?: (open: boolean) => void } | null } => ({ last: null }));
vi.mock('@contexts/ResponsiveContext', () => ({ useResponsiveSafe: () => size }));
vi.mock('../NavBar', () => ({ NavBar: () => <div data-testid="navbar" /> }));
vi.mock('../MobileMenu', () => ({
  MobileMenu: (props: { open?: boolean; onOpenChange?: (open: boolean) => void }) => {
    menuProps.last = props;
    return <div data-testid="menu" data-open={String(props.open)} />;
  },
}));
vi.mock('@components/ai/AIPanel', () => ({ AIPanel: () => null }));
vi.mock('@hooks/useAgentLink', () => ({ useAgentLink: () => undefined }));

import { AppLayout } from '../AppLayout';
import { MobileTabBar } from '../MobileTabBar';
import { useUIStore } from '@stores/useUIStore';

afterEach(() => { cleanup(); menuProps.last = null; useUIStore.setState({ activeView: 'tracker' }); });

const labels = () => screen.getAllByRole('button').map((b) => b.textContent);
const layout = (s: Partial<Size>, onLoad = vi.fn()) => {
  Object.assign(size, { isPhone: false, isMobile: false, isCoarsePointer: false, width: 1440, height: 900 }, s);
  render(<AppLayout onLoad={onLoad}><div /></AppLayout>);
  const nav = screen.queryByRole('navigation', { name: 'Views' });
  return {
    nav: nav?.getAttribute('data-orientation') ?? null,
    topBar: screen.queryByTestId('navbar')?.parentElement?.className === 'block',
    padded: !!document.querySelector('main')?.className.includes('mobile-bottom-padding'),
    onLoad,
  };
};

describe('touch navigation entries', () => {
  it('shows Tracker, DJ, Pads, Browse and Menu, in that order, in the bar and in the rail', () => {
    render(<MobileTabBar />);
    expect(labels()).toEqual(['Tracker', 'DJ', 'Pads', 'Browse', 'Menu']);
    cleanup();
    render(<MobileTabBar orientation="rail" />);
    expect(labels()).toEqual(['Tracker', 'DJ', 'Pads', 'Browse', 'Menu']);
  });

  it('switches the real view store, and opens the browser and the menu through its callbacks', () => {
    const onBrowse = vi.fn();
    const onShowMenu = vi.fn();
    render(<MobileTabBar onBrowse={onBrowse} onShowMenu={onShowMenu} />);
    fireEvent.click(screen.getByText('DJ'));
    expect(useUIStore.getState().activeView).toBe('dj');
    expect(screen.getByText('DJ').closest('button')?.getAttribute('aria-current')).toBe('page');
    fireEvent.click(screen.getByText('Pads'));
    expect(useUIStore.getState().activeView).toBe('drumpad');
    fireEvent.click(screen.getByText('Browse'));
    fireEvent.click(screen.getByText('Menu'));
    expect(onBrowse).toHaveBeenCalledTimes(1);
    expect(onShowMenu).toHaveBeenCalledTimes(1);
    expect(useUIStore.getState().activeView).toBe('drumpad');
  });
});

describe('touch navigation by device', () => {
  it('is a bottom bar on a phone in portrait, with room kept under the view', () => {
    expect(layout({ isPhone: true, isMobile: true, isCoarsePointer: true, width: 390, height: 844 }))
      .toMatchObject({ nav: 'bar', topBar: false, padded: true });
  });
  it('is a side rail on a phone in landscape', () => {
    expect(layout({ isPhone: true, isCoarsePointer: true, width: 844, height: 390 }))
      .toMatchObject({ nav: 'rail', topBar: false, padded: false });
  });
  it('is a side rail on a tablet, portrait and landscape', () => {
    expect(layout({ isCoarsePointer: true, width: 820, height: 1180 })).toMatchObject({ nav: 'rail', topBar: false, padded: false });
    cleanup();
    expect(layout({ isCoarsePointer: true, width: 1180, height: 820 })).toMatchObject({ nav: 'rail', topBar: false, padded: false });
  });
  it('is absent on a desktop, wide or narrow: the desktop keeps its top bar or its own menu button', () => {
    expect(layout({})).toMatchObject({ nav: null, topBar: true, padded: false });
    expect(screen.queryByTestId('menu')).toBeNull();
    cleanup();
    expect(layout({ isMobile: true, width: 600 })).toMatchObject({ nav: null, topBar: false, padded: false });
    expect(menuProps.last?.onOpenChange).toBeUndefined();
  });
  it('opens the one menu from the Menu entry and the song browser from Browse', () => {
    const { onLoad } = layout({ isCoarsePointer: true, width: 820, height: 1180 });
    expect(screen.getByTestId('menu').getAttribute('data-open')).toBe('false');
    fireEvent.click(screen.getByText('Menu'));
    expect(screen.getByTestId('menu').getAttribute('data-open')).toBe('true');
    fireEvent.click(screen.getByText('Browse'));
    expect(onLoad).toHaveBeenCalledTimes(1);
  });
});
