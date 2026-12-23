/**
 * "the knobs dont move when i select a preset in the sid 303" (2026-12-16).
 *
 * The SID 303 knobs pass `paramKey`, which put `Knob` on the fast path: its memo
 * ignored every `value` change, so a value set outside MIDI and the knob itself
 * (a preset button) never reached the screen. The memo now skips only a value the
 * knob already shows.
 */
import { describe, it, expect, beforeEach } from 'vitest';
import { useEffect, useState } from 'react';
import { render, fireEvent, cleanup, act } from '@testing-library/react';
import { Knob } from '@components/controls/Knob';
import { fireParamLiveSubscribers } from '@/midi/performance/parameterRouter';

beforeEach(() => {
  cleanup();
  Object.defineProperty(HTMLElement.prototype, 'setPointerCapture', { configurable: true, value() {} });
  Object.defineProperty(HTMLElement.prototype, 'releasePointerCapture', { configurable: true, value() {} });
});

let preset: (v: number) => void = () => {};
function PanelKnob() {
  const [v, setV] = useState(0.5);
  useEffect(() => { preset = setV; }, []);
  return <Knob label="Cutoff" value={v} min={0} max={1} onChange={setV} paramKey="test.cutoff" />;
}

const readout = (c: HTMLElement) => c.querySelector('.knob-value')?.textContent;
const pointer = (y: number) => ({ pointerId: 1, pointerType: 'mouse', button: 0, buttons: 1, clientX: 0, clientY: y });

describe('fast-path knob follows a value set elsewhere', () => {
  it('a preset moves the knob', () => {
    const { container } = render(<PanelKnob />);
    expect(readout(container)).toBe('0.5');
    act(() => preset(0.2));
    expect(readout(container)).toBe('0.2');
  });

  it('the same preset again after a drag moves it back', () => {
    const { container } = render(<PanelKnob />);
    const surface = container.querySelector('.knob-body') as HTMLElement;
    fireEvent.pointerDown(surface, pointer(200));
    fireEvent.pointerMove(surface, pointer(125));
    fireEvent.pointerUp(surface, pointer(125));
    expect(readout(container)).toBe('1.0');
    act(() => preset(0.5));
    expect(readout(container)).toBe('0.5');
  });

  it('a preset after a MIDI turn moves the knob', () => {
    const { container } = render(<PanelKnob />);
    act(() => fireParamLiveSubscribers('test.cutoff', 0.9));
    expect(readout(container)).toBe('0.9');
    act(() => preset(0.3));
    expect(readout(container)).toBe('0.3');
  });
});

/** LOG-FREQUENCY-KNOBS-SIBLINGS: a logarithmic knob on a MIDI route that scales linearly. */
describe('logarithmic frequency knob', () => {
  function CutoffKnob() {
    const [v, setV] = useState(20);
    return <Knob label="Cutoff" value={v} min={20} max={10000} logarithmic onChange={setV}
      paramKey="siren.filter.frequency" formatValue={(x) => String(Math.round(x))} />;
  }

  it('shows the frequency the MIDI route writes, not the knob curve of the controller value', () => {
    const { container } = render(<CutoffKnob />);
    act(() => fireParamLiveSubscribers('siren.filter.frequency', 0.5));
    expect(readout(container)).toBe('5010'); // 20 + 0.5 * 9980
  });

  it('half the drag range is the geometric middle', () => {
    const { container } = render(<CutoffKnob />);
    const surface = container.querySelector('.knob-body') as HTMLElement;
    fireEvent.pointerDown(surface, pointer(200));
    fireEvent.pointerMove(surface, pointer(125));
    fireEvent.pointerUp(surface, pointer(125));
    const hz = Number(readout(container));
    expect(hz).toBeGreaterThan(400); // sqrt(20 * 10000) = 447; a linear knob gives 5010
    expect(hz).toBeLessThan(500);
  });
});

/**
 * "the knobs are never turned during the 303 demo in the tour" (2026-12-16).
 *
 * The tour expands the tracker knob panel AND opens the instrument editor: two
 * JC303 panels, so two knobs on paramKey "cutoff". The memo state was keyed by
 * paramKey, so the first knob consumed the news and the visible one skipped it.
 */
let tourSweep: (v: number) => void = () => {};
function TwoPanels() {
  const [v, setV] = useState(0.5);
  useEffect(() => { tourSweep = setV; }, []);
  return (
    <>
      <div data-panel="tracker"><Knob label="Cutoff" value={v} min={0} max={1} onChange={setV} paramKey="test.shared" /></div>
      <div data-panel="editor"><Knob label="Cutoff" value={v} min={0} max={1} onChange={setV} paramKey="test.shared" /></div>
    </>
  );
}

describe('two mounted knobs on one paramKey', () => {
  it('a store write moves both knobs', () => {
    const { container } = render(<TwoPanels />);
    for (const v of [0.3, 0.7, 0.9]) {
      act(() => tourSweep(v));
      expect(readout(container.querySelector('[data-panel="tracker"]') as HTMLElement)).toBe(String(v));
      expect(readout(container.querySelector('[data-panel="editor"]') as HTMLElement)).toBe(String(v));
    }
  });
});
