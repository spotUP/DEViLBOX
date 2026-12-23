import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { act, cleanup, render, screen, fireEvent } from '@testing-library/react';
import { useState } from 'react';
import { DockHost, DockSlot } from '@components/layout/dock/DockHost';
import { ResponsivePanel } from '@components/layout/responsive/ResponsivePanel';
import { useDockLayoutStore } from '@stores/useDockLayoutStore';

/**
 * Plan thoughts/shared/plans/2026-12-15-panel-docking.md, phase 1: moving a panel
 * re-parents its node, it never remounts the panel. A child with local state keeps it
 * home -> dock -> float -> home.
 */
const Counter = () => {
  const [n, setN] = useState(0);
  return <button data-testid="counter" onClick={() => setN((v) => v + 1)}>{n}</button>;
};

describe('DockHost keeps panel state while moving', () => {
  beforeEach(() => useDockLayoutStore.setState({ layouts: {} }));
  afterEach(cleanup);

  it('home -> dock -> float -> home keeps the count', () => {
    render(
      <DockHost view="tracker">
        <div data-testid="home-parent">
          <ResponsivePanel id="pattern-order" title="Order" phone="hide"><Counter /></ResponsivePanel>
        </div>
        <DockSlot slot="zone:left:pattern-order" className="zone-left" />
      </DockHost>,
    );
    const counter = () => screen.getByTestId('counter');
    const inside = (sel: string) => counter().closest(sel) !== null;

    expect(inside('[data-testid="home-parent"]')).toBe(true);
    fireEvent.click(counter());
    fireEvent.click(counter());
    expect(counter().textContent).toBe('2');

    act(() => useDockLayoutStore.getState().movePanel('tracker', 'pattern-order', { kind: 'dock', zone: 'left', index: 0 }));
    expect(inside('.zone-left')).toBe(true);
    expect(counter().textContent).toBe('2');
    fireEvent.click(counter());

    act(() => useDockLayoutStore.getState().movePanel('tracker', 'pattern-order', { kind: 'float', x: 10, y: 10, w: 200, h: 200, z: 1 }));
    // The view's FloatLayer (inside DockHost) holds the float window and its slot.
    expect(inside('[data-dock-float="pattern-order"]')).toBe(true);
    expect(counter().textContent).toBe('3');

    act(() => useDockLayoutStore.getState().movePanel('tracker', 'pattern-order', null));
    expect(inside('[data-testid="home-parent"]')).toBe(true);
    expect(counter().textContent).toBe('3');
  });

  it('a placement whose slot is not mounted stays home', () => {
    useDockLayoutStore.getState().movePanel('tracker', 'scopes', { kind: 'dock', zone: 'bottom', index: 0 });
    render(
      <DockHost view="tracker">
        <div data-testid="home-parent">
          <ResponsivePanel id="scopes" title="Scopes" phone="hide"><Counter /></ResponsivePanel>
        </div>
      </DockHost>,
    );
    expect(screen.getByTestId('counter').closest('[data-testid="home-parent"]')).not.toBeNull();
  });
});
