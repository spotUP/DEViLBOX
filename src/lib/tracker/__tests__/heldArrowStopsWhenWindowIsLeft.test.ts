/** The pattern cursor ran up by itself: the arrow's release went to another window or tab, so the held-key loop never ended. */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { startHeldRepeat } from '../cursorNavigation';
import { attachFormatKeyboard, type FormatKeyHost } from '@/components/tracker/formatKeyboard';
import { HIVELY_COLUMNS } from '@/components/hively/hivelyAdapter';

describe('held arrow key', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });

  const leave: [string, () => void][] = [
    ['the window loses focus', () => window.dispatchEvent(new Event('blur'))],
    ['the tab is hidden', () => document.dispatchEvent(new Event('visibilitychange'))],
  ];
  for (const [name, go] of leave) {
    it(`stops moving when ${name}, and a new press moves again`, () => {
      const holder = { current: 0 };
      const step = vi.fn();
      startHeldRepeat(holder, () => true, step); // the release is never seen
      vi.advanceTimersByTime(1000);
      const moved = step.mock.calls.length;
      expect(moved).toBeGreaterThan(5);

      go();
      vi.advanceTimersByTime(1000);
      expect(step).toHaveBeenCalledTimes(moved);

      startHeldRepeat(holder, () => true, step);
      vi.advanceTimersByTime(1000);
      expect(step.mock.calls.length).toBeGreaterThan(moved + 5);
      go();
    });
  }

  it('still stops on a normal release', () => {
    const holder = { current: 0 };
    let held = true;
    const step = vi.fn();
    startHeldRepeat(holder, () => held, step);
    vi.advanceTimersByTime(500);
    held = false;
    const moved = step.mock.calls.length;
    vi.advanceTimersByTime(500);
    expect(step).toHaveBeenCalledTimes(moved);
    expect(holder.current).toBe(0);
  });
});

describe('held arrow key in a format editor', () => {
  const setup = () => {
    const cursor = { channelIndex: 0, rowIndex: 0, columnIndex: 0 };
    const host = {
      columns: HIVELY_COLUMNS, channels: [{ label: 'CH0', patternLength: 16, rows: [] }],
      isPlaying: () => false, playbackRow: () => 0,
      getCursor: () => cursor, setCursor: () => {}, getSelection: () => null, setSelection: () => {},
      copy: () => {}, clearSelection: () => {}, paste: () => {}, transpose: () => {},
      hexTyped: { current: null }, heldArrow: { current: null }, arrowRaf: { current: 0 },
    } as FormatKeyHost;
    let owner: FormatKeyHost | null = host;
    const detach = attachFormatKeyboard(() => owner);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', cancelable: true }));
    expect(host.heldArrow.current).not.toBeNull();
    return { host, detach, moveFocusAway: () => { owner = null; } };
  };

  it('is released when focus moved to another editor before the key came up', () => {
    const { host, detach, moveFocusAway } = setup();
    moveFocusAway();
    window.dispatchEvent(new KeyboardEvent('keyup', { key: 'ArrowDown' }));
    expect(host.heldArrow.current).toBeNull();
    detach();
  });

  it('is released when the editor closes', () => {
    const { host, detach } = setup();
    detach();
    expect(host.heldArrow.current).toBeNull();
  });
});
