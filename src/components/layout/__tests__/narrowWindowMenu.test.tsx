/** A narrow desktop window gets the phone's hamburger menu in place of the NavBar, but no bottom tab bar. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';

const size = vi.hoisted(() => ({ isPhone: false, isMobile: false }));
vi.mock('@contexts/ResponsiveContext', () => ({ useResponsiveSafe: () => size }));
vi.mock('../NavBar', () => ({ NavBar: () => <div data-testid="navbar" /> }));
vi.mock('../MobileMenu', () => ({ MobileMenu: () => <div data-testid="menu" /> }));
vi.mock('../MobileTabBar', () => ({ MobileTabBar: () => <div data-testid="tabs" /> }));
vi.mock('@components/ai/AIPanel', () => ({ AIPanel: () => null }));

import { AppLayout } from '../AppLayout';
import { useUIStore } from '@stores/useUIStore';

afterEach(() => { cleanup(); useUIStore.setState({ activeView: 'tracker' }); });

const show = (isMobile: boolean, isPhone: boolean, activeView: 'tracker' | 'dj' = 'tracker') => {
  Object.assign(size, { isMobile, isPhone });
  useUIStore.setState({ activeView });
  render(<AppLayout><div /></AppLayout>);
  return {
    menu: !!screen.queryByTestId('menu'),
    tabs: !!screen.queryByTestId('tabs'),
    bar: screen.queryByTestId('navbar')?.parentElement?.className === 'block',
  };
};

describe('hamburger menu by window size', () => {
  it('replaces the NavBar in a narrow desktop window', () => {
    expect(show(true, false)).toEqual({ menu: true, tabs: false, bar: false });
  });
  it('stays away in a wide window', () => {
    expect(show(false, false)).toEqual({ menu: false, tabs: false, bar: true });
  });
  it('keeps the tab bar on a phone', () => {
    expect(show(true, true)).toEqual({ menu: true, tabs: true, bar: false });
  });
  it('replaces the NavBar in the DJ view too: that view has no view switch of its own', () => {
    expect(show(true, false, 'dj')).toEqual({ menu: true, tabs: false, bar: false });
    cleanup();
    expect(show(false, false, 'dj')).toEqual({ menu: false, tabs: false, bar: true });
  });
});
