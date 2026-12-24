/**
 * Owner 2026-12-24: after a song load the bottom knob row must show the 303 Main page. The open 303 panel turned
 * it to the Oscillator page on mount; only a click on a tab may turn the page.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, cleanup, fireEvent } from '@testing-library/react';

vi.mock('@engine/ToneEngine', () => {
  const engine = { instruments: new Map(), getInstrumentAnalyser: () => null, rebuildInstrumentEffects: () => Promise.resolve() };
  return { getToneEngine: () => engine, ToneEngine: { getInstance: () => engine } };
});

import { useMIDIStore } from '@stores/useMIDIStore';
import { DEFAULT_TB303 } from '@typedefs/instrument';
import { TB303Controls } from '../TB303Controls';

afterEach(cleanup);

describe('DB303 panel and the knob row page', () => {
  it('opens without leaving Main, and a tab click turns the page', () => {
    useMIDIStore.getState().syncKnobsToSynth('TB303');
    const { getAllByRole } = render(<TB303Controls config={{ ...DEFAULT_TB303 }} onChange={() => {}} showFilterCurve={false} showHeader={false} isJC303 />);
    expect(useMIDIStore.getState().nksKnobPage).toBe(0);

    fireEvent.click(getAllByRole('tab').find((tab) => /mojo/i.test(tab.textContent ?? ''))!);
    expect(useMIDIStore.getState().nksKnobPage).toBe(1);
  });
});
