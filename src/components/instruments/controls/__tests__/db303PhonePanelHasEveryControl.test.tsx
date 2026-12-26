/**
 * MOBILE-BUILD-C: the DB303 panel on a phone in portrait has every control of the desktop panel, always on its
 * section page, and writes through the same handlers (useDB303Panel).
 * Inventory: thoughts/shared/research/db303-phone-inventory-2026-12-24.md (75 controls on the DB303).
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, cleanup, fireEvent } from '@testing-library/react';

vi.mock('@engine/ToneEngine', () => {
  const engine = { instruments: new Map(), getInstrumentAnalyser: () => null, rebuildInstrumentEffects: () => Promise.resolve() };
  return { getToneEngine: () => engine, ToneEngine: { getInstance: () => engine } };
});

import { DEFAULT_TB303 } from '@typedefs/instrument';
import type { TB303Config } from '@typedefs/instrument';
import { JC303StyledKnobPanel } from '../JC303StyledKnobPanel';
import { DB303PhonePanel } from '../DB303PhonePanel';
import { TB303Controls } from '../TB303Controls';

type Panel = typeof JC303StyledKnobPanel;
const withKorg = (on: boolean): TB303Config => ({ ...DEFAULT_TB303, devilFish: { ...DEFAULT_TB303.devilFish, korgEnabled: on } as TB303Config['devilFish'] });
const sorted = (root: Element, selector: string, read: (el: Element) => string) => [...root.querySelectorAll(selector)].map(read).sort();

interface Page { params: string[]; sliders: number; switches: string[]; pressed: number; cells: number; disabled: number; writes: string[] }
/** One entry per tab: what is on screen, and what clicking every switch and option button writes. */
function walk(PanelUnderTest: Panel, config: TB303Config): Page[] {
  const writes: string[] = [];
  const { container, getAllByRole } = render(<PanelUnderTest config={config} onChange={(u) => writes.push(JSON.stringify(u))} />);
  const pages: Page[] = [];
  for (let i = 0; i < getAllByRole('tab').length; i++) {
    fireEvent.click(getAllByRole('tab')[i]);
    writes.length = 0;
    for (const el of container.querySelectorAll('[role="switch"], button[aria-pressed]')) fireEvent.click(el);
    pages.push({
      params: sorted(container, '[data-param]', (el) => el.getAttribute('data-param') ?? ''),
      sliders: container.querySelectorAll('[role="slider"]').length,
      switches: sorted(container, '[role="switch"]', (el) => el.getAttribute('aria-label') ?? ''),
      pressed: container.querySelectorAll('button[aria-pressed]').length,
      cells: [...container.querySelectorAll('[data-section]')].reduce((n, s) => n + (i > 0 && s.getAttribute('role') !== 'tabpanel' ? 0 : s.children.length), 0),
      disabled: container.querySelectorAll('[data-disabled], button:disabled').length,
      writes: [...writes].sort(),
    });
  }
  cleanup();
  return pages;
}

const realMatchMedia = window.matchMedia;
const realSize = { w: window.innerWidth, h: window.innerHeight };
function setScreen(width: number, height: number, coarse: boolean): void {
  Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: width });
  Object.defineProperty(window, 'innerHeight', { configurable: true, writable: true, value: height });
  window.matchMedia = ((query: string) => ({
    media: query, matches: query.includes('pointer: coarse') ? coarse : false, onchange: null,
    addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {}, dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
}

afterEach(() => { cleanup(); window.matchMedia = realMatchMedia; setScreenSize(); });
function setScreenSize(): void {
  Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: realSize.w });
  Object.defineProperty(window, 'innerHeight', { configurable: true, writable: true, value: realSize.h });
}

describe('DB303 panel on a phone', () => {
  it('shows on every tab the controls the desktop panel shows, and they write the same', () => {
    const desktop = walk(JC303StyledKnobPanel, withKorg(true));
    const phone = walk(DB303PhonePanel as Panel, withKorg(true));
    expect(phone).toHaveLength(5);
    phone.forEach((page, i) => {
      expect(page.params, `tab ${i} parameters`).toEqual(desktop[i].params);
      expect(page.sliders, `tab ${i} knobs`).toBe(desktop[i].sliders);
      expect(page.switches, `tab ${i} switches`).toEqual(desktop[i].switches);
      expect(page.pressed, `tab ${i} option buttons`).toBe(desktop[i].pressed);
      expect(page.writes, `tab ${i} writes`).toEqual(desktop[i].writes);
      expect(page.disabled, `tab ${i}: nothing disabled`).toBe(0);
    });
  });

  it('places 75 controls: header 3 (the Model select is the Devil Fish switch), classic 9, then 5, 17, 8, 18 and 15 on the tabs', () => {
    const phone = walk(DB303PhonePanel as Panel, withKorg(true));
    expect(phone.map((p) => p.cells)).toEqual([3 + 9 + 5, 17, 8, 18, 15]);
    expect(phone.reduce((n, p) => n + p.cells, 0)).toBe(75);
  });

  it('keeps the eight Korg knobs on the Mojo page while the Korg filter is off', () => {
    const on = walk(DB303PhonePanel as Panel, withKorg(true))[1];
    const off = walk(DB303PhonePanel as Panel, withKorg(false))[1];
    expect(off.sliders).toBe(on.sliders);
    expect(off.params).toEqual(on.params);
    expect(off.disabled).toBe(0);
  });

  it('opens for a phone in portrait only; a desktop and a phone on its side keep the desktop panel', () => {
    const open = () => render(<TB303Controls config={{ ...DEFAULT_TB303 }} onChange={() => {}} isJC303 />).container;
    setScreen(390, 844, true);
    expect(open().querySelector('[data-db303-phone]')).not.toBeNull();
    cleanup();
    setScreen(844, 390, true);
    expect(open().querySelector('[data-db303-phone]')).toBeNull();
    cleanup();
    setScreen(1280, 900, false);
    const desktop = open();
    expect(desktop.querySelector('[data-db303-phone]')).toBeNull();
    expect(desktop.querySelector('.db303-editor')).not.toBeNull();
  });
});
