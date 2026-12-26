/**
 * The macro and modulator panel on a Wobble Bass, through the real store: choose a source, connect a knob, change the
 * amount, remove the connection, undo; and the bar under the knob follows the running modulator without a React render.
 */
import React, { Profiler } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, within } from '@testing-library/react';

const synth = vi.hoisted(() => ({ applyConfig: vi.fn(), output: { connect() {}, disconnect() {}, numberOfOutputs: 1 } }));
vi.mock('@/engine/ToneEngine', () => ({
  getToneEngine: () => ({
    instruments: new Map([[1 << 16, synth]]), instancesOf: (id: number) => (id === 1 ? [synth] : []), getInstrumentSynthType: () => 'WobbleBass',
  }),
}));

import { WOBBLE_BASS_LAYOUT } from '@/constants/synthLayouts/wobbleBass';
import { modulationClock, readModulation } from '@/engine/modulation/modulationState';
import { useHistoryStore } from '@/stores/useHistoryStore';
import { useInstrumentStore } from '@/stores/useInstrumentStore';
import { useTrackerStore } from '@/stores/useTrackerStore';
import { useUIStore } from '@/stores/useUIStore';
import { addModulator, setModulationRoute } from '@/stores/instrumentModulators';
import { DEFAULT_WOBBLE_BASS, type InstrumentConfig } from '@typedefs/instrument';
import { DOMSynthPanel } from '../../controls/DOMSynthPanel';
import { WobbleBassControls } from '../../controls/WobbleBassControls';
import { EditorHeader } from '../../shared/EditorHeader';
import { AssignableKnobs } from '../AssignableKnobs';
import { ModulationPanel } from '../ModulationPanel';
import { useModulationAssign } from '../modulationAssign';

class FakeResizeObserver { observe() {} unobserve() {} disconnect() {} }
const LEVEL = 'wobblebass.osc1.level'; // a knob of the first page
const LEVEL_NAME = 'Oscillator 1 Level';
const CUTOFF_NAME = 'Cutoff'; // a knob of another page
const bass = { id: 1, name: 'Bass', type: 'synth', synthType: 'WobbleBass', effects: [], volume: -12, pan: 0, wobbleBass: { ...structuredClone(DEFAULT_WOBBLE_BASS), osc1: { ...DEFAULT_WOBBLE_BASS.osc1, level: 40 } } } as unknown as InstrumentConfig;
const stored = () => useInstrumentStore.getState().instruments[0];
const routes = () => stored().modulators?.routes ?? [];

let now = 0;
let renders = 0;
const run = (seconds: number) => act(() => { now += seconds; vi.advanceTimersByTime(20); });
const Panel: React.FC = () => {
  const instrument = useInstrumentStore((s) => s.instruments[0]);
  return (
    <Profiler id="panel" onRender={() => { renders++; }}>
      <AssignableKnobs instrumentId={1}>
        <ModulationPanel instrumentId={1} />
        <DOMSynthPanel layout={WOBBLE_BASS_LAYOUT} config={instrument as unknown as Record<string, unknown>} onChange={() => {}} instrumentId={1} />
      </AssignableKnobs>
    </Profiler>
  );
};
const open = () => {
  const view = render(<Panel />);
  const card = (id: string) => within(view.container.querySelector<HTMLElement>(`[data-source="${id}"]`)!);
  const bar = () => view.container.querySelector<HTMLElement>(`[data-modulation-bar="${LEVEL}"]`)!;
  return { ...view, card, bar };
};

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('ResizeObserver', FakeResizeObserver);
  now = 0;
  modulationClock.now = () => now;
  modulationClock.bpm = () => 120;
  useInstrumentStore.setState({ instruments: [bass] });
  useHistoryStore.getState().clearHistory();
  useModulationAssign.setState({ assigning: null, shown: {} });
  useUIStore.setState({ modulationPanelOpen: true, modulationPanelHeight: null });
});
afterEach(() => {
  cleanup();
  useInstrumentStore.setState({ instruments: [] });
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it('shows four macros, every knob, and no Add button until a source is chosen', () => {
  const { container, queryByText, getAllByRole, bar } = open();
  expect([...container.querySelectorAll('[data-source]')].map((e) => e.getAttribute('data-source'))).toEqual(['macro1', 'macro2', 'macro3', 'macro4']);
  expect(queryByText('Add')).toBeNull();
  expect(bar().dataset.modulated).toBe('false');
  for (const knob of getAllByRole('slider')) expect(knob.closest('[data-disabled]')).toBeNull();
});

it('choose a source, connect a knob, change the amount, remove the connection, undo', () => {
  const { card, bar, getByLabelText, getByRole, getAllByRole, getByText, queryByText, queryByLabelText } = open();
  fireEvent.click(card('macro1').getByText('Assign'));
  expect(getByRole('status').textContent).toBe('Now click a marked knob, or press Add in the list below. Macro 1 will move it.');
  // The state is text, never a button (owner 2026-12-26: a button that says "Assigning" is misleading); one button stops, and it says so.
  expect(card('macro1').getByText('Waiting for a knob').closest('button')).toBeNull();
  expect(card('macro1').queryByRole('button', { name: /Assign/ })).toBeNull();
  expect(getAllByRole('button', { name: /Stop|Cancel|Assigning/ }).map((b) => b.textContent)).toEqual(['Stop assigning']);
  // A macro may not move a macro: its own knobs offer no Add.
  expect(queryByLabelText('Add Macro 2 to Macro 1')).toBeNull();
  // A knob of another page has an Add button in the panel; a knob of this page is clicked itself.
  expect(getByLabelText(`Add ${CUTOFF_NAME} to Macro 1`).tagName).toBe('BUTTON');
  expect(getByLabelText(`Add ${LEVEL_NAME} to Macro 1`).getAttribute('role')).toBe('slider');

  fireEvent.click(getByLabelText(`Add ${LEVEL_NAME} to Macro 1`));
  expect(routes()).toEqual([{ sourceId: 'macro1', parameter: LEVEL, amount: 0.5 }]);
  // The connection is made, so the question is over.
  expect(useModulationAssign.getState().assigning).toBeNull();
  expect(queryByText('Add')).toBeNull();
  // A connected knob is not offered a second time.
  fireEvent.click(card('macro1').getByText('Assign'));
  expect(queryByLabelText(`Add ${LEVEL_NAME} to Macro 1`)).toBeNull();
  fireEvent.click(getByText('Stop assigning'));
  expect(useModulationAssign.getState().assigning).toBeNull();
  expect(card('macro1').getByText(LEVEL_NAME)).toBeTruthy();
  expect(bar().dataset.modulated).toBe('true');

  const amount = card('macro1').getByLabelText('Amount (%)');
  fireEvent.keyDown(amount, { key: 'ArrowDown', shiftKey: true });
  fireEvent.keyDown(amount, { key: 'ArrowDown', shiftKey: true });
  expect(routes()[0].amount).toBeLessThan(0.5);
  const turned = routes()[0].amount;
  // The knob of the sound did not move: only the connection changed.
  expect((stored() as unknown as { wobbleBass: { osc1: { level: number } } }).wobbleBass.osc1.level).toBe(40);

  fireEvent.click(getByLabelText(`Remove ${LEVEL_NAME} from Macro 1`));
  expect(routes()).toEqual([]);
  expect(bar().dataset.modulated).toBe('false');
  expect(card('macro1').getByText('Moves no knob yet. Press Assign, then click a knob.')).toBeTruthy();

  const { undoEdit } = useTrackerStore.getState();
  act(() => { undoEdit(); });
  expect(routes()).toEqual([{ sourceId: 'macro1', parameter: LEVEL, amount: turned }]);
  act(() => { undoEdit(); }); // both key presses were one turn of the Amount knob
  expect(routes()).toEqual([{ sourceId: 'macro1', parameter: LEVEL, amount: 0.5 }]);
  act(() => { undoEdit(); });
  expect(routes()).toEqual([]);
});

it('a modulator is added, connected and removed with its connections', () => {
  const { card, getByText, getByLabelText, container } = open();
  fireEvent.click(getByText('Add LFO'));
  expect(stored().modulators?.sources.at(-1)).toMatchObject({ id: 'lfo1', kind: 'lfo', name: 'LFO 1' });
  // A new modulator asks for its knob at once.
  expect(useModulationAssign.getState().assigning).toEqual({ instrumentId: stored().id, sourceId: 'lfo1' });
  // A modulator may move a macro.
  fireEvent.click(getByLabelText('Add Macro 2 to LFO 1'));
  fireEvent.click(card('lfo1').getByText('Assign'));
  fireEvent.click(getByLabelText(`Add ${LEVEL_NAME} to LFO 1`));
  expect(routes().map((r) => r.parameter)).toEqual(['macro.macro2', LEVEL]);
  fireEvent.click(card('lfo1').getByText('Assign'));
  fireEvent.click(getByLabelText('Remove LFO 1'));
  expect(routes()).toEqual([]);
  expect(container.querySelector('[data-source="lfo1"]')).toBeNull();
  expect(useModulationAssign.getState().assigning).toBeNull();
});

it('the bar under the knob follows the running modulator, with no React render', () => {
  act(() => {
    const lfo = addModulator(1, 'lfo')!;
    setModulationRoute(1, lfo, LEVEL, 0.25);
  });
  const { bar } = open();
  const [band, line] = [...bar().children] as HTMLElement[];
  const reading = () => readModulation(stored(), LEVEL)!;
  expect(band.hidden).toBe(false);
  expect(band.style.left).toBe(`${reading().low * 100}%`);
  expect(band.style.width).toBe(`${(reading().high - reading().low) * 100}%`);

  const seen = new Set<string>();
  renders = 0;
  for (let i = 0; i < 8; i++) {
    run(0.06);
    expect(line.style.left).toBe(`${reading().now * 100}%`);
    seen.add(line.style.left);
  }
  expect(seen.size, 'the line moved').toBeGreaterThan(3);
  expect(renders, 'React renders while the bar moved').toBe(0);
});

it('the instrument editor header always shows the macros, and the knobs below offer the connection', () => {
  const Editor: React.FC = () => {
    const instrument = useInstrumentStore((s) => s.instruments[0]);
    return (
      <AssignableKnobs instrumentId={1}>
        <EditorHeader instrument={instrument} onChange={() => {}} vizMode="oscilloscope" onVizModeChange={() => {}} hideVisualization />
        <WobbleBassControls config={instrument.wobbleBass!} instrumentId={1} onChange={() => {}} />
      </AssignableKnobs>
    );
  };
  const { container, getAllByText, getByLabelText } = render(<Editor />);
  expect(container.querySelectorAll('[data-source]').length).toBe(4);

  // Its bottom edge drags; a double-click gives the height back to the content.
  const edge = getByLabelText('Resize macros and modulators');
  const panel = edge.previousElementSibling as HTMLElement;
  Object.defineProperty(panel, 'offsetHeight', { value: 200 });
  fireEvent.keyDown(edge, { key: 'ArrowDown' });
  expect(panel.style.height).toBe('216px');
  fireEvent.doubleClick(edge);
  expect(useUIStore.getState().modulationPanelHeight).toBeNull();
  expect(panel.style.height).toBe('');

  fireEvent.click(getAllByText('Assign')[0]);
  // The knobs of the Wobble Bass editor offer the connection themselves.
  const bar = () => container.querySelector<HTMLElement>(`[data-modulation-bar="${LEVEL}"]`)!;
  fireEvent.click(getByLabelText(`Add ${LEVEL_NAME} to Macro 1`));
  expect(routes()).toEqual([{ sourceId: 'macro1', parameter: LEVEL, amount: 0.5 }]);
  expect(bar().dataset.modulated).toBe('true');
});

it('starts folded, opens from its title, and folding ends a pending connection', () => {
  expect(useUIStore.getInitialState().modulationPanelOpen).toBe(false);
  useUIStore.setState({ modulationPanelOpen: false, modulationPanelHeight: 400 });
  const { container, queryByLabelText, getByRole, getAllByText } = render(
    <EditorHeader instrument={bass} onChange={() => {}} vizMode="oscilloscope" onVizModeChange={() => {}} hideVisualization />,
  );
  const title = () => getByRole('button', { name: 'Macros and modulators' });
  const region = getByRole('region', { name: 'Macros and modulators' });
  expect(title().getAttribute('aria-expanded')).toBe('false');
  expect(container.querySelectorAll('[data-source]').length).toBe(0);
  // Folded it takes one line, whatever height was dragged before.
  expect(queryByLabelText('Resize macros and modulators')).toBeNull();
  expect(region.closest<HTMLElement>('[style*="height"]')).toBeNull();

  fireEvent.click(title());
  expect(title().getAttribute('aria-expanded')).toBe('true');
  expect(container.querySelectorAll('[data-source]').length).toBe(4);
  expect(queryByLabelText('Resize macros and modulators')).not.toBeNull();

  fireEvent.click(getAllByText('Assign')[0]);
  expect(useModulationAssign.getState().assigning).not.toBeNull();
  fireEvent.click(title());
  expect(useModulationAssign.getState().assigning).toBeNull();
  expect(container.querySelectorAll('[data-source]').length).toBe(0);
});

it('folded, the Add buttons are on its one line: a press adds the modulator, unfolds and asks for a knob; Escape stops', () => {
  useUIStore.setState({ modulationPanelOpen: false });
  const { container, getByText, getByRole, queryByText } = open();
  expect(container.querySelectorAll('[data-source]').length).toBe(0);
  for (const label of ['Add LFO', 'Add Envelope', 'Add Step Sequencer']) expect(getByText(label).closest('button')?.disabled).toBe(false);
  fireEvent.click(getByText('Add LFO'));
  expect(useUIStore.getState().modulationPanelOpen).toBe(true);
  expect(container.querySelector('[data-source="lfo1"]')).not.toBeNull();
  expect(useModulationAssign.getState().assigning).toEqual({ instrumentId: 1, sourceId: 'lfo1' });
  // The instruction and the one way to stop stand together in one band across the panel.
  expect(getByRole('status').parentElement?.contains(getByText('Stop assigning'))).toBe(true);
  expect(getByRole('status').textContent).toContain('LFO 1 will move it.');
  fireEvent.keyDown(window, { key: 'Escape' });
  expect(useModulationAssign.getState().assigning).toBeNull();
  expect(queryByText('Stop assigning')).toBeNull();
  expect(getByText('Add LFO')).toBeTruthy();
});
