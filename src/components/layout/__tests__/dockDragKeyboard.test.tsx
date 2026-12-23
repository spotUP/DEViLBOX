import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act, cleanup, render, screen, fireEvent } from '@testing-library/react';
import { useState } from 'react';
import { DockHost } from '@components/layout/dock/DockHost';
import { DockZone } from '@components/layout/dock/DockZone';
import { ResponsivePanel } from '@components/layout/responsive/ResponsivePanel';
import { useDockLayoutStore } from '@stores/useDockLayoutStore';

/**
 * Plan thoughts/shared/plans/2026-12-15-panel-docking.md, phase 2: the keyboard sensor on a panel's grip
 * moves `pattern-order` into the left dock zone and back home, without remounting the panel.
 * jsdom has no layout, so drop targets get fixed rects by their `data-dock-target` id.
 */
const RECTS: Record<string, [number, number, number, number]> = {
  'zone:left': [0, 0, 30, 300],
  'zone:right': [900, 0, 30, 300],
  'home:pattern-order': [600, 0, 30, 300],
};

function rect(x: number, y: number, w: number, h: number): DOMRect {
  return { x, y, left: x, top: y, width: w, height: h, right: x + w, bottom: y + h, toJSON: () => ({}) } as DOMRect;
}

const Counter = () => {
  const [n, setN] = useState(0);
  return <button data-testid="counter" onClick={() => setN((v) => v + 1)}>{n}</button>;
};

const tick = () => act(() => new Promise<void>((r) => setTimeout(r, 0)));

/** Pick the panel up, arrow to `target`, drop. */
async function keyboardMove(target: string) {
  const grip = screen.getByRole('button', { name: 'Move Order' });
  grip.focus();
  fireEvent.keyDown(grip, { code: 'Space', key: ' ' });
  await tick(); // the sensor attaches its keydown listener on the next tick
  const isOver = () => document.querySelector(`[data-dock-target="${target}"]`)?.className.includes('bg-accent-primary/20');
  for (let i = 0; i < 4 && !isOver(); i++) {
    fireEvent.keyDown(document.activeElement ?? document, { code: 'ArrowRight', key: 'ArrowRight' });
    await tick();
  }
  expect(isOver()).toBe(true);
  fireEvent.keyDown(document.activeElement ?? document, { code: 'Space', key: ' ' });
  await tick();
}

describe('dock drag with the keyboard', () => {
  beforeEach(() => {
    useDockLayoutStore.setState({ layouts: {} });
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      const id = this.getAttribute('data-dock-target');
      if (id && RECTS[id]) return rect(...RECTS[id]);
      if (this.getAttribute('aria-label') === 'Move Order') return rect(500, 0, 16, 16);
      return rect(0, 0, 0, 0);
    });
    if (!Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = () => {};
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('moves pattern-order to the left zone and back home, keeping its state', async () => {
    render(
      <DockHost view="tracker">
        <div data-dock-frame="tracker">
          <DockZone zone="left" />
          <div data-testid="home-parent">
            <ResponsivePanel id="pattern-order" title="Order" phone="hide"><Counter /></ResponsivePanel>
          </div>
          <DockZone zone="right" />
        </div>
      </DockHost>,
    );
    const counter = () => screen.getByTestId('counter');
    fireEvent.click(counter());
    expect(counter().textContent).toBe('1');

    await keyboardMove('zone:left');
    expect(useDockLayoutStore.getState().layouts.tracker?.panels['pattern-order']).toEqual({ kind: 'dock', zone: 'left', index: 0 });
    expect(counter().closest('[data-dock-slot="zone:left:pattern-order"]')).not.toBeNull();
    expect(counter().textContent).toBe('1');
    // Moved: the header row with the title is always shown.
    expect(screen.getByRole('button', { name: 'Return Order to its home place' })).toBeTruthy();

    await keyboardMove('home:pattern-order');
    expect(useDockLayoutStore.getState().layouts.tracker?.panels['pattern-order']).toBeUndefined();
    expect(counter().closest('[data-testid="home-parent"]')).not.toBeNull();
    expect(counter().textContent).toBe('1');
    expect(document.querySelector('[data-dock-zone]')).toBeNull();
  });
});
