/**
 * Owner, TB-303, 2026-12-25: "it says assigning. when i clicked add lfo the panel was cutoff the dragable divider needs
 * to adapt". Assigning pointed at Add buttons that the 303 does not have, and the split kept its height.
 */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

vi.mock('@/components/tracker/PatternEditorCanvas', () => ({ PatternEditorCanvas: () => null }));
vi.mock('@/engine/ToneEngine', () => {
  const anything: unknown = new Proxy(() => anything, { get: (_t, key) => (key === 'instruments' ? new Map() : key === 'instancesOf' ? () => [] : key === 'then' || typeof key === 'symbol' ? undefined : () => null) });
  return { getToneEngine: () => anything };
});

import { UnifiedInstrumentEditor } from '@/components/instruments/editors/UnifiedInstrumentEditor';
import { useModulationAssign } from '@/components/instruments/modulation/modulationAssign';
import { modulationTargets } from '@/hooks/useInstrumentModulators';
import { applySynthTypeDefaults } from '@stores/instrument/synthTypeDefaults';
import { buildInstrumentConfig, useInstrumentStore } from '@stores/useInstrumentStore';
import { useUIStore } from '@stores/useUIStore';
import type { SynthType } from '@typedefs/instrument';

const stored = () => useInstrumentStore.getState().instruments[0];
const routes = () => (stored().modulators?.routes ?? []).map((r) => r.parameter);
const open = async (synthType: SynthType) => {
  const built = buildInstrumentConfig(0, { synthType });
  applySynthTypeDefaults(built, synthType, false);
  useInstrumentStore.setState({ instruments: [] });
  useInstrumentStore.getState().createInstrument(built);
  const Editor = () => <UnifiedInstrumentEditor instrument={useInstrumentStore((s) => s.instruments[0])} onChange={() => {}} />;
  let view!: ReturnType<typeof render>;
  await act(async () => { view = render(<Editor />); });
  return view.container;
};
const card = (id: string) => within(document.querySelector<HTMLElement>(`[data-source="${id}"]`)!);
/** A new modulator asks for its knob at once (owner 2026-12-25 added an LFO and never got it connected). */
const assignLfo = () => { fireEvent.click(screen.getByText('Add LFO')); expect(card('lfo1').getByText('Assigning').getAttribute('aria-pressed')).toBe('true'); };
/** Marked knobs outside the macro panel, by the name they carry. */
const marked = (root: HTMLElement) => [...root.querySelectorAll<HTMLElement>('[data-choosable]')].map((k) => k.dataset.param).filter((p) => !p?.startsWith('macro.'));
const listed = () => screen.queryAllByText('Add').length;
const body = (root: HTMLElement, param: string) => root.querySelector<HTMLElement>(`[data-param="${param}"] [role="slider"]`)!;

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  useModulationAssign.setState({ assigning: null, shown: {} });
  useUIStore.getState().setModulationPanelHeight(null);
  useUIStore.getState().setModulationPanelOpen(true);
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it('TB-303: assigning marks exactly the knobs an LFO can move, and one click connects one', { timeout: 60_000 }, async () => {
  const root = await open('TB303');
  expect(marked(root)).toEqual([]);
  assignLfo();
  expect(screen.getByRole('status').textContent).toBe('Now click a marked knob, or press Add in the list below. LFO 1 will move it.');
  expect(card('lfo1').getByText('Waiting for you to choose a knob.')).toBeTruthy();
  expect(card('macro1').getByText('Moves no knob yet. Press Assign, then click a knob.')).toBeTruthy();
  expect(marked(root).sort()).toEqual(['accent', 'cutoff', 'decay', 'envMod', 'resonance', 'volume']);
  // No knob is hidden or switched off; the others look and turn as always.
  expect(root.querySelector('[data-param="tuning"]')!.hasAttribute('data-choosable')).toBe(false);
  expect(listed(), 'the delay knobs are not on this page').toBe(modulationTargets(stored()).length - 6);

  const cutoff = body(root, 'cutoff');
  const before = cutoff.getAttribute('aria-valuetext');
  fireEvent.pointerDown(cutoff, { pointerId: 1, pointerType: 'mouse' });
  fireEvent.pointerUp(cutoff, { pointerId: 1, pointerType: 'mouse' });
  fireEvent.click(cutoff);
  fireEvent.doubleClick(cutoff); // a hasty second click must not reset the knob
  expect(routes()).toEqual(['tb303.cutoff']);
  expect(useModulationAssign.getState().assigning).toBeNull();
  expect(marked(root)).toEqual([]);
  expect(cutoff.getAttribute('aria-valuetext')).toBe(before);
  expect(card('lfo1').getByText(modulationTargets(stored()).find((t) => t.parameter === 'tb303.cutoff')!.name)).toBeTruthy();
});

it('TB-303: Enter on a marked knob connects it', { timeout: 60_000 }, async () => {
  const root = await open('TB303');
  assignLfo();
  fireEvent.keyDown(body(root, 'resonance'), { key: 'Enter' });
  expect(routes()).toEqual(['tb303.resonance']);
  expect(useModulationAssign.getState().assigning).toBeNull();
});

it('Cancel and Escape end the assignment, and that Escape does not reach the dialog around it', { timeout: 60_000 }, async () => {
  const root = await open('TB303');
  assignLfo();
  fireEvent.click(screen.getByText('Cancel'));
  expect(marked(root)).toEqual([]);
  expect(screen.queryByText('Cancel')).toBeNull();

  const dialog = vi.fn();
  document.addEventListener('keydown', dialog, { capture: true });
  fireEvent.click(card('lfo1').getByText('Assign'));
  fireEvent.keyDown(body(root, 'cutoff'), { key: 'Escape' });
  expect(useModulationAssign.getState().assigning).toBeNull();
  expect(dialog).not.toHaveBeenCalled();
  fireEvent.keyDown(body(root, 'cutoff'), { key: 'Escape' });
  expect(dialog).toHaveBeenCalledTimes(1);
  document.removeEventListener('keydown', dialog, { capture: true });
  expect(routes()).toEqual([]);
});

it.each(['TB303', 'Buzz3o3', 'Buzz3o3DF', 'V2', 'DubSiren', 'Synare', 'SpaceLaser', 'Surge', 'Dexed', 'FurnaceGB', 'Synth', 'Braids', 'WobbleBass'] as SynthType[])(
  '%s: every knob an LFO can move is marked or in the list, once', { timeout: 60_000 }, async (type) => {
    const root = await open(type);
    const onceEach = () => {
      const labels = [...root.querySelectorAll<HTMLElement>('[data-choosable]')].map((k) => k.title || k.getAttribute('aria-label'));
      for (const { name } of modulationTargets(stored())) {
        const inList = screen.queryAllByLabelText(`Add ${name} to LFO 1`).filter((e) => e.tagName === 'BUTTON').length;
        expect(inList > 0, `${name}: marked ${labels.includes(`Add ${name} to LFO 1`)}, in list ${inList}`).toBe(!labels.includes(`Add ${name} to LFO 1`));
      }
    };
    // Most panels load on demand; the first knob outside the macros and modulators says that this one is there.
    const knobs = () => [...root.querySelectorAll('[role="slider"]')].filter((k) => !k.closest('[data-param^="macro."], [data-source]'));
    if (type !== 'Surge') await waitFor(() => expect(knobs().length).toBeGreaterThan(0), { timeout: 30_000 });
    assignLfo();
    onceEach();
    // Synare and Synth open on a drawn panel, whose knobs are marked too (usePanelDrag). Then the knob view.
    const drawn = screen.queryAllByRole('button', { name: /Hardware UI/, pressed: true })[0];
    if (type !== 'Surge' && drawn && !knobs().some((k) => k.closest('.knob-container'))) {
      fireEvent.click(drawn);
      await waitFor(() => expect(knobs().some((k) => k.closest('.knob-container'))).toBe(true), { timeout: 30_000 });
      onceEach();
    }
    const onPanel = { TB303: 6, DubSiren: 9, Synare: 9, WobbleBass: 32 }[type as string];
    if (onPanel) expect(marked(root)).toHaveLength(onPanel);
    expect(screen.getByRole('status').textContent).toMatch(/Now click a marked knob|Now press Add in the list below/);
  });

it.each(['Synare', 'Synth'] as SynthType[])('%s: a click on a marked knob of the drawn panel connects it', { timeout: 60_000 }, async (type) => {
  const root = await open(type);
  await waitFor(() => expect(root.querySelector('svg [role="slider"]')).not.toBeNull(), { timeout: 30_000 });
  assignLfo();
  const knob = root.querySelector<SVGElement>('svg [role="slider"][data-choosable]')!;
  expect(knob, 'a drawn knob is marked').not.toBeNull();
  expect(knob.getAttribute('aria-label')).toMatch(/^Add .+ to LFO 1$/);
  fireEvent.pointerDown(knob);
  expect(routes()).toHaveLength(1);
  expect(useModulationAssign.getState().assigning).toBeNull();
  expect(root.querySelector('svg [data-choosable]'), 'the marks are gone').toBeNull();
});

/** A layout for happy-dom: the content is `content()` high, and the panel shows as much of it as its style allows. */
const layOut = (panel: HTMLElement, content: () => number) => {
  const shown = () => (panel.style.height ? parseFloat(panel.style.height) : Math.max(parseFloat(panel.style.minHeight) || 0, content()));
  Object.defineProperty(panel, 'scrollHeight', { configurable: true, get: () => Math.max(content(), shown()) });
  for (const p of ['clientHeight', 'offsetHeight']) Object.defineProperty(panel, p, { configurable: true, get: shown });
  return shown;
};
const splitOf = () => {
  const edge = screen.getByLabelText('Resize macros and modulators');
  return { edge, panel: edge.previousElementSibling as HTMLElement };
};
const cards = () => document.querySelectorAll('[data-source]').length;

it('a dragged split grows when Add LFO would be hidden, follows back, and obeys the next drag', { timeout: 60_000 }, async () => {
  await open('TB303');
  const { edge, panel } = splitOf();
  const shown = layOut(panel, () => 50 + cards() * 40); // 210 with the four macros
  fireEvent.keyDown(edge, { key: 'ArrowDown' });
  expect(shown()).toBe(226);

  fireEvent.click(screen.getByText('Add LFO')); // 250: hidden at 226
  expect(shown()).toBe(250);
  fireEvent.click(screen.getByText('Add Envelope'));
  expect(shown()).toBe(290);
  fireEvent.click(screen.getByLabelText('Remove Envelope 1'));
  fireEvent.click(screen.getByLabelText('Remove LFO 1'));
  expect(shown(), "never below the owner's own height").toBe(226);

  fireEvent.click(screen.getByText('Add LFO'));
  fireEvent.keyDown(edge, { key: 'ArrowUp' });
  expect(shown(), 'a drag wins over the content').toBe(234);
});

it('a dragged split with room to spare keeps its size, and what does not fit has a visible scroll bar', { timeout: 60_000 }, async () => {
  await open('TB303');
  const { edge, panel } = splitOf();
  layOut(panel, () => 50 + cards() * 40);
  act(() => useUIStore.getState().setModulationPanelHeight(400));
  fireEvent.click(screen.getByText('Add LFO'));
  expect(panel.style.height).toBe('400px');
  expect(panel.className).toContain('overflow-y-auto');
  expect(panel.className).toContain('scrollbar-always');
  fireEvent.doubleClick(edge);
  expect(panel.style.height).toBe('');
});

it('an instrument that already has an LFO opens with all of it shown, whatever height was dragged before', { timeout: 60_000 }, async () => {
  await open('TB303');
  fireEvent.click(screen.getByText('Add LFO'));
  const withLfo = stored();
  cleanup();
  useUIStore.getState().setModulationPanelHeight(60);
  await act(async () => { render(<UnifiedInstrumentEditor instrument={withLfo} onChange={() => {}} />); });
  const { panel } = splitOf();
  expect(panel.style.height).toBe('');
  expect(panel.style.maxHeight).toBe('');
  expect(panel.style.minHeight).toBe('60px');
});

it('macros stand in their own row, and the list of further knobs scrolls in itself with every name in full', { timeout: 60_000 }, async () => {
  await open('TB303');
  assignLfo();
  expect(card('lfo1').getByText('Assigning').closest('[data-source]')!.parentElement).not.toBe(document.querySelector('[data-source="macro1"]')!.parentElement);
  const list = document.querySelector<HTMLElement>('[data-more-knobs]')!;
  expect(list.className).toContain('overflow-y-auto');
  expect(list.querySelector('.truncate')).toBeNull();
});
