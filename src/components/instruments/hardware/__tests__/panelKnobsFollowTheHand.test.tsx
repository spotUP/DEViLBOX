// Regression PANEL-KNOBS-RESPOND (owner 2026-12-26: "the knobs are hard to pull", "knobs dont respond as they should").
// The store answers a frame after the write. The old drag took that late answer as its own position, so each step undid
// the one before: a slow 40 px pull moved the knob by 0.007.
import React, { useState } from 'react';
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { flushSync } from 'react-dom';
import { render, cleanup, fireEvent, act } from '@testing-library/react';
import { EurorackKnob } from '../eurorack/EurorackKnob';
import { ESQ1Hardware } from '../ESQ1Hardware';
import { DrawbarSlider } from '../../shared/DrawbarSlider';

// Frames by hand, as in the browser: a callback asked for during a frame runs in the next one, after the next pointer move.
let queue = new Map<number, FrameRequestCallback>();
let ids = 0;
beforeEach(() => {
  queue = new Map();
  vi.stubGlobal('requestAnimationFrame', (fn: FrameRequestCallback) => { queue.set(++ids, fn); return ids; });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => { queue.delete(id); });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
const frame = () => { const due = queue; queue = new Map(); for (const fn of due.values()) act(() => fn(0)); };
const now = (el: Element) => Number(el.getAttribute('aria-valuenow'));

/** A knob on a store that answers one frame late and draws at once, as useSyncExternalStore does. `whole`: it stores whole steps only. */
const Host: React.FC<{ whole?: number; seen?: (v: number) => void }> = ({ whole, seen }) => {
  const [{ value }, setStored] = useState({ value: 0.4 });
  return (
    <svg>
      <EurorackKnob
        cx={0} cy={0} radius={16} label="Cutoff" value={value} defaultValue={0.8} steps={whole}
        onChange={(v) => { const next = whole ? Math.round(v * whole) / whole : v; seen?.(next); requestAnimationFrame(() => flushSync(() => setStored({ value: next }))); }}
      />
    </svg>
  );
};
function pull(el: Element, dx: number, up: number, moves = 30) {
  fireEvent.pointerDown(el, { pointerId: 1, clientX: 100, clientY: 300 });
  for (let i = 1; i <= moves; i++) {
    fireEvent.pointerMove(el, { pointerId: 1, clientX: 100 + (dx * i) / moves, clientY: 300 - (up * i) / moves });
    frame();
  }
}
const settle = () => { for (let i = 0; i < 5; i++) frame(); };

describe('a drawn knob follows the hand', () => {
  it.each([['up', 0, 45, 0.7], ['down', 0, -45, 0.1], ['right', 45, 0, 0.7], ['left', -45, 0, 0.1]])('a slow pull %s moves it the whole way, and it stays there', (_name, dx, up, end) => {
    const knob = render(<Host />).getByRole('slider');
    pull(knob, dx, up);
    expect(now(knob)).toBeCloseTo(end, 3);
    fireEvent.pointerUp(knob, { pointerId: 1 });
    settle();
    expect(now(knob)).toBeCloseTo(end, 3);
  });

  it('a stepped knob turns on a slow pull and rests on a step', () => {
    const knob = render(<Host whole={5} />).getByRole('slider');
    pull(knob, 0, 45);
    fireEvent.pointerUp(knob, { pointerId: 1 });
    settle();
    expect([0.6, 0.8]).toContain(now(knob));
  });

  it('letting go before the next frame keeps the last movement', () => {
    const seen = vi.fn();
    const knob = render(<Host seen={seen} />).getByRole('slider');
    fireEvent.pointerDown(knob, { pointerId: 1, clientX: 0, clientY: 300 });
    fireEvent.pointerMove(knob, { pointerId: 1, clientX: 0, clientY: 270 });
    fireEvent.pointerUp(knob, { pointerId: 1 });
    expect(seen).toHaveBeenCalledTimes(1);
    expect(seen.mock.calls[0][0]).toBeCloseTo(0.6, 3);
  });

  it('a cancelled pointer lets go, and right click goes to the default', () => {
    const knob = render(<Host />).getByRole('slider');
    pull(knob, 0, 30, 3);
    fireEvent.pointerCancel(knob, { pointerId: 1 });
    fireEvent.pointerMove(knob, { pointerId: 1, clientX: 100, clientY: 100 });
    settle();
    expect(now(knob)).toBeCloseTo(0.6, 3);
    fireEvent.contextMenu(knob);
    settle();
    expect(now(knob)).toBeCloseTo(0.8, 3);
  });
});

it('the ESQ-1 data entry slider moves a stepped value on a slow pull', () => {
  const Panel: React.FC = () => {
    const [p, setP] = useState<Record<string, number>>({ waveform: 0 });
    return <ESQ1Hardware parameters={p} onParamChange={(k, v) => requestAnimationFrame(() => flushSync(() => setP((old) => ({ ...old, [k]: v }))))} />;
  };
  const slider = render(<Panel />).getByRole('slider', { name: /Data Entry/ });
  pull(slider, 0, 66);
  fireEvent.pointerUp(slider, { pointerId: 1 });
  settle();
  expect(now(slider)).toBeGreaterThan(0.35);
});

it('a drawbar lets go of a cancelled pointer', () => {
  const onChange = vi.fn();
  const bar = render(<DrawbarSlider name="Drawbar 8" label="8" value={4} color="red" onChange={onChange} />).getByRole('slider');
  fireEvent.pointerDown(bar, { pointerId: 1, clientY: 10 });
  fireEvent.pointerCancel(bar, { pointerId: 1 });
  onChange.mockClear();
  fireEvent.pointerMove(bar, { pointerId: 1, clientY: 50 });
  expect(onChange).not.toHaveBeenCalled();
});
