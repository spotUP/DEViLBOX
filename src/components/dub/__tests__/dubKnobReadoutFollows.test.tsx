/**
 * "the values in the dub deck knobs dont change when i twist them" (2026-12-05).
 *
 * The dub deck's encoder knobs (`ControllerShapedDeck`) pass `paramKey`, which
 * puts `Knob` on the imperative fast path: its memo ignores `value` changes so
 * MIDI at ~100 Hz does not re-render. The imperative writer moved the
 * indicator and arc but not the readout, so the knob turned while the number
 * under it stayed at the value it mounted with. These tests drive the knob the
 * way the deck does (owner re-renders with the stored value) and read the text.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { useState } from 'react';
import { render, fireEvent, cleanup, act } from '@testing-library/react';
import { Knob } from '@components/controls/Knob';
import { fireParamLiveSubscribers } from '@/midi/performance/parameterRouter';

beforeEach(() => {
  cleanup();
  Object.defineProperty(HTMLElement.prototype, 'setPointerCapture', { configurable: true, value() {} });
  Object.defineProperty(HTMLElement.prototype, 'releasePointerCapture', { configurable: true, value() {} });
});

/** A dub deck encoder knob: value from the owner's state, fast path on. */
function DeckKnob() {
  const [v, setV] = useState(50);
  return <Knob label="Echo" value={v} min={0} max={100} unit="%" onChange={setV} paramKey="dub.echoWet" />;
}

const readout = (c: HTMLElement) => c.querySelector('.knob-value')?.textContent;
const pointer = (y: number) => ({ pointerId: 1, pointerType: 'mouse', button: 0, buttons: 1, clientX: 0, clientY: y });

describe('dub deck knob readout follows the knob', () => {
  it('a drag changes the number under the knob', () => {
    const { container } = render(<DeckKnob />);
    expect(readout(container)).toBe('50%');
    const surface = container.querySelector('.knob-body') as HTMLElement;
    fireEvent.pointerDown(surface, pointer(200));
    fireEvent.pointerMove(surface, pointer(125)); // half the 150 px range: 50 -> 100
    fireEvent.pointerUp(surface, pointer(125));
    expect(readout(container)).toBe('100%');
  });

  it('a double-click reset changes the number too', () => {
    const { container } = render(<DeckKnob />);
    fireEvent.doubleClick(container.querySelector('.knob-body') as HTMLElement);
    expect(readout(container)).toBe('0.0%');
  });

  it('a MIDI turn through the live path changes the number', () => {
    const { container } = render(<DeckKnob />);
    act(() => fireParamLiveSubscribers('dub.echoWet', 0.25));
    expect(readout(container)).toBe('25%');
  });
});
