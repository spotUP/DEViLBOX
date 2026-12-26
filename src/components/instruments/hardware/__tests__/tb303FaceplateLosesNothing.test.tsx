/**
 * DB303-REPLACE-HARDWARE-FACEPLATE: the TB-303 faceplate is the DB303 panel. Nothing of the earlier faceplate and
 * nothing of the DB303 editor is lost, no control is there twice, and its controls write the config the engine reads.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, cleanup, fireEvent } from '@testing-library/react';

vi.mock('@engine/ToneEngine', () => {
  const engine = { instruments: new Map(), getInstrumentAnalyser: () => null, rebuildInstrumentEffects: () => Promise.resolve() };
  return { getToneEngine: () => engine, ToneEngine: { getInstance: () => engine } };
});

import { useInstrumentStore } from '@stores/useInstrumentStore';
import { DEFAULT_TB303, type InstrumentConfig } from '@typedefs/instrument';
import { TB303Controls } from '../../controls/TB303Controls';
import { HardwareUIWrapper } from '../HardwareUIWrapper';

/** Inventory BEFORE: every control of the earlier TB303Hardware.tsx (git show 44cfc8befc:src/components/instruments/hardware/TB303Hardware.tsx). */
const BEFORE_KNOBS = ['cutoff', 'resonance', 'envMod', 'decay', 'tuning', 'volume', 'accent'] as const;
/** Its Saw and Square buttons set `waveform`; the DB303 panel has the same parameter as one control. */
const BEFORE_WAVEFORM = 'waveform';
/** Normal, Pattern, Write and Track had no handler (the tracker is the sequencer): not carried over. */

interface Inventory { params: string[]; sliders: string[]; switches: string[]; buttons: string[]; selects: number }
function inventory(root: HTMLElement): Inventory {
  // The step keys in the unit's key section are the tracker's pattern, not a control of the DB303 (panelSteps.test.tsx)
  const texts = (selector: string, read: (el: Element) => string) => [...root.querySelectorAll(selector)].filter((el) => !el.closest('[data-acid-steps]')).map(read).sort();
  return {
    params: texts('[data-param]', (el) => el.getAttribute('data-param') ?? ''),
    sliders: texts('[role="slider"]', (el) => el.getAttribute('aria-label') ?? ''),
    switches: texts('[role="switch"]', (el) => el.getAttribute('aria-label') ?? ''),
    buttons: texts('button', (el) => (el.getAttribute('aria-label') ?? el.textContent ?? '').trim()),
    selects: texts('[role="combobox"],select', () => '').length,
  };
}

const seed = () => useInstrumentStore.setState({ instruments: [{ id: 1, name: 'Acid', synthType: 'TB303', tb303: { ...DEFAULT_TB303 } } as InstrumentConfig] });
const faceplate = () => render(<HardwareUIWrapper synthType="TB303" parameters={{}} onParamChange={() => {}} instrumentId={1} />);

afterEach(() => { cleanup(); useInstrumentStore.setState({ instruments: [] }); });

describe('TB-303 faceplate is the DB303 panel', () => {
  it('has every control of the DB303 editor panel, each once', () => {
    seed();
    const editor = inventory(render(<TB303Controls config={{ ...DEFAULT_TB303 }} onChange={() => {}} showFilterCurve={false} showHeader={false} isJC303 />).container);
    cleanup();
    const plate = faceplate().container;
    // The step keys under the panel are the tracker's pattern, not a control of the DB303 (panelSteps.test.tsx)
    const steps = plate.querySelector('[data-acid-steps]');
    expect(steps).not.toBeNull();
    const after = inventory(plate);
    expect(editor.sliders.length).toBeGreaterThanOrEqual(8);
    expect(after).toEqual(editor);
    expect(new Set(after.params).size, 'no parameter on two controls').toBe(after.params.length);
  });

  it('keeps every working control of the earlier faceplate', () => {
    seed();
    const after = inventory(faceplate().container);
    for (const key of [...BEFORE_KNOBS, BEFORE_WAVEFORM]) expect(after.params, key).toContain(key);
  });

  it('a knob writes instrument.tb303, the config the DB303 engine reads', () => {
    seed();
    const { container } = faceplate();
    const cutoff = container.querySelector('[data-param="cutoff"] [role="slider"]') as HTMLElement;
    expect(cutoff).not.toBeNull();
    const before = useInstrumentStore.getState().instruments[0].tb303!.filter.cutoff;
    fireEvent.keyDown(cutoff, { key: 'ArrowUp' });
    expect(useInstrumentStore.getState().instruments[0].tb303!.filter.cutoff).not.toBe(before);
  });
});
