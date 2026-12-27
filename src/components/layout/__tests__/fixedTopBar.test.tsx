/**
 * MAIN-MENU-FIXED-BAR: one top bar, the same in every view. It holds the five views and Settings; the Menu
 * button stands left of the song tabs (owner 2026-12-22), or in the bar where a view has no song tabs;
 * the views no longer carry a view switch or a Settings button of their own.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const size = vi.hoisted(() => ({ isPhone: false, isMobile: false }));
vi.mock('@contexts/ResponsiveContext', () => ({ useResponsiveSafe: () => size }));
vi.mock('@engine/ToneEngine', () => {
  const engine: unknown = new Proxy({}, { get: () => () => undefined });
  return { getToneEngine: () => engine, ToneEngine: { getInstance: () => engine } };
});
vi.mock('@stores/useInstrumentTypeStore', () => {
  const state = { results: {}, resetClassified: () => undefined, classifyInstruments: () => undefined };
  const hook = (sel: (s: typeof state) => unknown) => sel(state);
  return { useInstrumentTypeStore: Object.assign(hook, { getState: () => state }) };
});
vi.mock('../MobileMenu', () => ({ MobileMenu: () => <div data-testid="menu" /> }));
vi.mock('../MobileTabBar', () => ({ MobileTabBar: () => null }));
vi.mock('@components/ai/AIPanel', () => ({ AIPanel: () => null }));
vi.mock('@hooks/useAgentLink', () => ({ useAgentLink: () => undefined }));
vi.mock('@components/dialogs/SettingsModal', () => ({ SettingsModal: () => <div data-testid="settings-modal" /> }));

import { AppLayout } from '../AppLayout';
import { useUIStore } from '@stores/useUIStore';
import { useThemeStore } from '@stores/useThemeStore';
import { VIEW_OPTIONS } from '@/constants/viewOptions';
import { MAIN_VIEWS } from '@stores/uiViews';
import { contrastRatio } from '@components/ui/controlColor';
import { quietTextColor } from '../quietText';

const theme = useThemeStore.getState().currentThemeId;
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  Object.assign(size, { isPhone: false, isMobile: false });
  useUIStore.setState({ activeView: 'tracker' });
  useThemeStore.setState({ currentThemeId: theme });
  for (const v of ['--color-bg', '--color-text-muted', '--color-text-secondary']) document.documentElement.style.removeProperty(v);
});

const VIEWS = ['tracker', 'launcher', 'drumpad', 'dj', 'vj'] as const;
const bar = (view: (typeof VIEWS)[number], themeId = 'custom'): HTMLElement => {
  useUIStore.setState({ activeView: view });
  useThemeStore.setState({ currentThemeId: themeId });
  const { container } = render(<AppLayout><div /></AppLayout>);
  const el = container.querySelector<HTMLElement>('[data-navbar]');
  if (!el) throw new Error(`no top bar in the ${view} view`);
  return el;
};

describe('the fixed top bar', () => {
  it('knows the five views', () => {
    expect(VIEW_OPTIONS.map((v) => v.value).sort()).toEqual([...VIEWS].sort());
    for (const view of VIEWS) expect(MAIN_VIEWS as readonly string[]).toContain(view);
  });

  it.each(VIEWS)('shows in the %s view with the five views and Settings, top left, and one Menu', (view) => {
    const el = bar(view);
    expect(el.parentElement?.className).toBe('block');
    const left = el.querySelector('nav')!.firstElementChild!;
    const menus = el.querySelectorAll<HTMLElement>('[data-menu="main-menu"]');
    expect(menus).toHaveLength(1);
    const menu = menus[0];
    // Left of the song tabs; DJ and VJ have no song tabs, there it follows the logo in the bar.
    const tabs = el.querySelector('[data-song-tabs]');
    expect(tabs === null).toBe(view === 'dj' || view === 'vj');
    if (tabs) expect(tabs.firstElementChild!.contains(menu)).toBe(true);
    // Menu and + share one height (owner 2026-12-26). The song tabs fill the row from the Menu's top edge to its
    // bottom line (owner 2026-12-27): no height of their own, and out of the 24 px control height of the pixel looks.
    if (tabs) for (const b of tabs.querySelectorAll<HTMLElement>('button')) {
      const classes = b.className.split(/\s+/);
      const strip = b.closest('.overflow-x-auto');
      if (!strip) { expect(classes, b.title || b.textContent || '').toContain('h-7'); continue; }
      expect(strip.className.split(/\s+/)).toContain('self-stretch');
      expect(strip.className.split(/\s+/)).not.toContain('items-center');
      expect(classes.filter((c) => /^h-/.test(c)), b.textContent || '').toEqual([]);
      expect(b.hasAttribute('data-ft-free-height')).toBe(true);
    }
    expect(menu.textContent).toContain('Menu');
    expect(menu.querySelector('svg.lucide-menu')).not.toBeNull();
    const views = [...left.querySelectorAll<HTMLElement>('[data-view-switcher] button')];
    expect(views.map((b) => b.title)).toEqual(VIEW_OPTIONS.map((v) => v.label));
    expect(views.filter((b) => b.getAttribute('aria-pressed') === 'true').map((b) => b.title)).toEqual([VIEW_OPTIONS.find((v) => v.value === view)!.label]);
    expect(left.querySelector('[data-settings-button]')?.textContent).toContain('Settings');
    // Order: logo, (Menu,) views, Settings.
    const order = ['h1', ...(tabs ? [] : ['[data-menu="main-menu"]']), '[data-view-switcher]', '[data-settings-button]'].map((sel) => [...left.querySelectorAll('*')].indexOf(left.querySelector(sel)!));
    expect(order.every((at) => at >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  it('switches the view and opens Settings from the DJ view', () => {
    vi.useFakeTimers();
    const el = bar('dj');
    fireEvent.click(el.querySelector<HTMLElement>('[data-view-switcher] button[title="Drum Pads"]')!);
    // A fixed step, not runAllTimers: the page polls (server status, status bar) and those intervals never run out.
    act(() => { vi.advanceTimersByTime(10); });
    expect(useUIStore.getState().activeView).toBe('drumpad');
    fireEvent.click(el.querySelector<HTMLElement>('[data-settings-button]')!);
    expect(document.querySelector('[data-testid="settings-modal"]')).not.toBeNull();
  });

  it('gives way to the phone menu in a narrow window, in every view', () => {
    size.isMobile = true;
    for (const view of VIEWS) {
      const el = bar(view);
      expect(el.parentElement?.className, view).toBe('hidden');
      expect(document.querySelector('[data-testid="menu"]'), view).not.toBeNull();
      cleanup();
    }
  });

  it('Modern Dark: the secondary buttons sit behind More and come back when it is pressed; no other theme has More', () => {
    expect(bar('tracker', 'custom').querySelector('[data-more-button]')).toBeNull();
    cleanup();
    const el = bar('tracker', 'modern');
    const more = el.querySelector<HTMLElement>('[data-more-button]')!;
    const hidden = [...el.querySelectorAll<HTMLElement>('[data-more-content]')];
    expect(hidden.length).toBe(2);
    expect(hidden.map((h) => h.className)).toEqual(['hidden', 'hidden']);
    fireEvent.click(more);
    expect(hidden.map((h) => h.className)).toEqual(['contents', 'contents']);
    // Menu, views and Settings are never behind More.
    for (const sel of ['[data-menu="main-menu"]', '[data-view-switcher]', '[data-settings-button]']) expect(el.querySelector(sel)!.closest('[data-more-content]')).toBeNull();
  });
});

describe('the Quiet line', () => {
  const paint = (bg: string, muted: string, secondary: string): void => {
    const root = document.documentElement.style;
    root.setProperty('--color-bg', bg);
    root.setProperty('--color-text-muted', muted);
    root.setProperty('--color-text-secondary', secondary);
  };
  const viewButtons = (el: HTMLElement): HTMLElement[] => [...el.querySelectorAll<HTMLElement>('[data-view-switcher] button')];
  const REST = 'text-[color:var(--quiet-text)]';
  const has = (b: HTMLElement, cls: string): boolean => b.className.split(/\s+/).includes(cls);

  it('inactive views carry the inactive token, the active one does not, and Learn holds exactly Tips, Tour and Tutorial', async () => {
    paint('#141518', '#8e9096', '#acaeb3');
    const el = bar('dj');
    const views = viewButtons(el);
    const active = views.filter((b) => b.getAttribute('aria-pressed') === 'true');
    expect(active.map((b) => b.title)).toEqual(['DJ Mixer']);
    for (const b of views) expect(has(b, REST), b.title).toBe(!active.includes(b));
    expect(has(active[0], 'border-b-accent-primary')).toBe(true);
    // Only Menu has a fill: no primary button left in the bar's left group.
    expect(el.querySelector('nav')!.firstElementChild!.querySelector('.btn-primary')).toBeNull();
    expect(has(el.querySelector<HTMLElement>('[data-settings-button]')!, REST)).toBe(true);

    // The three learning entries are no longer buttons of the bar; they are the Learn dropdown, and nothing else is.
    for (const title of ['Tip of the Day', 'Start guided tour (Ctrl+Shift+T)']) expect(el.querySelector(`button[title="${title}"]`)).toBeNull();
    const learn = el.querySelector<HTMLElement>('[data-menu="learn-menu"]')!;
    expect(learn.textContent).toBe('Learn');
    fireEvent.click(learn);
    const menu = await screen.findByRole('menu');
    expect([...menu.querySelectorAll('[role="menuitem"]')].map((i) => i.textContent?.replace('Ctrl+Shift+T', ''))).toEqual(['Tips', 'Tour', 'Tutorial']);
  });

  it('fades the inactive colour toward the page as far as 4.5:1 allows, from the next stronger token where the inactive one is too weak', () => {
    const read = (bg: string, muted: string, secondary: string) => (v: string): string => ({ '--color-bg': bg, '--color-text-muted': muted, '--color-text-secondary': secondary })[v] ?? '';
    for (const [bg, muted, secondary] of [['#141518', '#8e9096', '#acaeb3'], ['#141518', '#555555', '#acaeb3'], ['#eaebf0', '#6c6d72', '#515257']]) {
      const color = quietTextColor(read(bg, muted, secondary));
      expect(contrastRatio(color, bg)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(color, bg)).toBeLessThan(5.2);
    }
    expect(contrastRatio(quietTextColor(read('#141518', '#8e9096', '#acaeb3')), '#141518')).toBeLessThan(contrastRatio('#8e9096', '#141518'));
    // The Silver 303 print is not faded; no theme applied, or no token strong enough: a theme variable.
    expect(quietTextColor(read('#141518', '#8e9096', '#acaeb3'), false)).toBe('var(--color-text-muted)');
    expect(quietTextColor(() => '')).toBe('var(--color-text-muted)');
    expect(quietTextColor(read('#ffffff', '#999999', '#888888'))).toBe('var(--color-text)');
    paint('#141518', '#8e9096', '#acaeb3');
    expect(bar('tracker').style.getPropertyValue('--quiet-text')).toMatch(/^#/);
  });
});

describe('one entry point per action', () => {
  const read = (...p: string[]): string => readFileSync(resolve(import.meta.dirname, '..', '..', ...p), 'utf8');
  it.each([['dj', 'DJView.tsx'], ['vj', 'VJView.tsx'], ['drumpad', 'DrumPadManager.tsx'], ['launcher', 'ClipLauncherView.tsx']])('%s/%s has no view switch and no Settings button of its own', (dir, file) => {
    const source = read(dir, file);
    expect(source).not.toMatch(/switchView|VIEW_OPTIONS|title="Switch view"|SettingsModal/);
  });
  it('the top bar has no dropdown view switch and no second DJ Sets button', () => {
    const navBar = read('layout', 'NavBar.tsx');
    expect(navBar).not.toMatch(/CustomSelect|DJSetBrowser/);
  });
});
