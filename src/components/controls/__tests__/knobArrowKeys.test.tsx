/**
 * "click a DB303 knob, press arrow keys: nothing happens" (owner, 2026-12-16).
 *
 * Two faults: the window capture-phase key handlers (tracker navigation) took
 * the arrows before the knob's onKeyDown, and a fast-path knob (paramKey) read
 * its stale `value` prop, so every press after the first landed on one value.
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { useState } from 'react';
import { render, fireEvent, cleanup } from '@testing-library/react';
import { Knob } from '@components/controls/Knob';
import { controlOwnsKey } from '@/lib/keyboard/isTextEntryTarget';

beforeEach(() => cleanup());

function PanelKnob({ max, onSeen }: { max: number; onSeen: (v: number) => void }) {
  const [v, setV] = useState(max / 2);
  return (
    <Knob
      label="Cutoff"
      value={v}
      min={0}
      max={max}
      onChange={(n) => { onSeen(n); setV(n); }}
      paramKey="test.arrow"
    />
  );
}

describe('Knob arrow keys', () => {
  it('steps 1 percent per press, 10 percent with Shift, on a fast-path knob', () => {
    const seen = vi.fn();
    const { getByRole } = render(<PanelKnob max={1} onSeen={seen} />);
    const knob = getByRole('slider');
    fireEvent.keyDown(knob, { key: 'ArrowUp' });
    fireEvent.keyDown(knob, { key: 'ArrowUp' });
    expect(seen).toHaveBeenLastCalledWith(0.52);
    fireEvent.keyDown(knob, { key: 'ArrowDown', shiftKey: true });
    expect(seen).toHaveBeenLastCalledWith(0.42);
  });

  it('moves a 0..127 knob by 1 per press', () => {
    const seen = vi.fn();
    const { getByRole } = render(<PanelKnob max={127} onSeen={seen} />);
    const knob = getByRole('slider');
    fireEvent.keyDown(knob, { key: 'ArrowUp' });
    expect(seen).toHaveBeenLastCalledWith(65);
    fireEvent.keyDown(knob, { key: 'ArrowUp' });
    expect(seen).toHaveBeenLastCalledWith(66);
  });

  it('window key handlers leave a focused knob its stepping keys', () => {
    const { getByRole } = render(<PanelKnob max={1} onSeen={() => {}} />);
    const knob = getByRole('slider');
    const ev = (init: KeyboardEventInit) => {
      const e = new KeyboardEvent('keydown', init);
      Object.defineProperty(e, 'target', { value: knob });
      return e;
    };
    expect(controlOwnsKey(ev({ key: 'ArrowUp' }))).toBe(true);
    expect(controlOwnsKey(ev({ key: 'ArrowLeft', shiftKey: true }))).toBe(true);
    expect(controlOwnsKey(ev({ key: 'ArrowUp', ctrlKey: true }))).toBe(false);
    expect(controlOwnsKey(ev({ key: ' ' }))).toBe(false);
  });
});
