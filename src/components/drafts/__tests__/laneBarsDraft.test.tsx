/** The one-bar-per-row lane look: paint, ramp and erase keep the Set / Slide / no-command form. */
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import AutomationLanesLookDraft from '../AutomationLanesLookDraft';
import { barReadout, barValues, cellsFromPoints, eraseBars, paintBars, rampBars, type BarCell } from '@/lib/automation/laneBars';

afterEach(cleanup);

const empty = (): BarCell[] => Array<BarCell>(8).fill(null);

describe('lane bars draft', () => {
  it('turns lane points into Set, Slide and held rows', () => {
    const cells = cellsFromPoints([{ row: 0, value: 0.8 }, { row: 2, value: 0.8 }, { row: 6, value: 0.4 }, { row: 7, value: 0.4 }], 8);
    expect(cells).toEqual([0.8, null, 0.8, 'slide', 'slide', 'slide', 0.4, null]);
    const values = barValues(cells);
    expect(values[1]).toBe(0.8);
    expect(values[4]).toBeCloseTo(0.6);
    expect(values[7]).toBe(0.4);
  });

  it('paints one Set per row, also over rows a fast drag skipped, and splits a ramp it crosses', () => {
    expect(paintBars(empty(), 1, 0, 5, 1)).toEqual([null, 0, 0.25, 0.5, 0.75, 1, null, null]);
    expect(paintBars(empty(), 3, 0.2, 3, 1.7)[3]).toBe(1);
    const split = paintBars(rampBars(empty(), 0, 0, 6, 0.6), 3, 1, 3, 1);
    expect(split).toEqual([0, 'slide', 'slide', 1, 'slide', 'slide', 0.6, null]);
    expect(barValues(split)[4]).toBeCloseTo(1 - 0.4 / 3);
  });

  it('draws a ramp in either direction and holds its end value', () => {
    const down = rampBars(empty(), 5, 0.2, 1, 1);
    expect(down).toEqual([null, 1, 'slide', 'slide', 'slide', 0.2, null, null]);
    expect(barValues(down)).toEqual([null, 1, expect.closeTo(0.8), expect.closeTo(0.6), expect.closeTo(0.4), 0.2, 0.2, 0.2]);
  });

  it('erasing an end of a ramp removes its slides, never leaving a Slide without a target', () => {
    const ramp = rampBars(empty(), 1, 1, 5, 0.2);
    expect(eraseBars(ramp, 5, 5)).toEqual([null, 1, null, null, null, null, null, null]);
    expect(eraseBars(ramp, 3, 3)).toEqual([null, 1, null, null, null, 0.2, null, null]);
    expect(barValues(eraseBars(ramp, 0, 7))).toEqual(Array(8).fill(null));
  });

  it('reads a two-sided value from the middle', () => {
    expect(barReadout(0.62)).toBe('62');
    expect([0.5, 0.2, 1].map((v) => barReadout(v, true))).toEqual(['Centre', 'Left 60', 'Right 100']);
  });

  it('shows the bars beside the other looks', () => {
    render(<AutomationLanesLookDraft />);
    expect(screen.getByText('D. One bar per row')).toBeTruthy();
    expect(screen.getByText('A. Behind the notes')).toBeTruthy();
    expect(screen.getByTestId('bars-TB-303').querySelectorAll('rect').length).toBeGreaterThan(64);
    expect(screen.getByTestId('bars-Kick')).toBeTruthy();
  });

  it('draws bars only: no line over the bars in D or E', () => {
    render(<AutomationLanesLookDraft />);
    for (const id of ['bars-TB-303', 'stripes-TB-303']) {
      expect(screen.getByTestId(id).querySelectorAll('line[stroke-width]').length).toBe(0);
    }
  });

  it('E comes first, opens one stripe on a click without changing the channel width or a value, and closes on Escape', () => {
    render(<AutomationLanesLookDraft />);
    const e = screen.getByText('E. Stripes of bars that open');
    expect(e.compareDocumentPosition(screen.getByText('Today')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const svg = screen.getByTestId('stripes-TB-303');
    const channel = svg.parentElement!.parentElement!;
    const bars = () => [...svg.querySelectorAll('rect[fill-opacity]')].map((r) => r.getAttribute('fill-opacity')).join();
    const closed = bars();
    expect(svg.getAttribute('width')).toBe('56');
    expect(channel.style.width).toBe('206px');

    // The seventh stripe (x 48 to 56): the open lane is 24 wide and lies over the next channel.
    fireEvent.pointerDown(svg, { clientX: 50, clientY: 5 });
    expect(svg.getAttribute('width')).toBe('72');
    expect(channel.style.width).toBe('206px');
    expect(bars()).toBe(closed);

    // A press inside the open lane paints a Set on that row (row 1 held a value, with no command).
    fireEvent.pointerDown(svg, { clientX: 60, clientY: 20 });
    fireEvent.pointerUp(svg);
    expect(bars()).not.toBe(closed);

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(svg.getAttribute('width')).toBe('56');
  });
});
