/**
 * A tap on an instrument row selects it and nothing else, with a finger as with a mouse (owner 2026-12-29: "When i tap
 * an instrument in the list it opens it should only select it"). The editor opens by a mouse double-click, or, on a
 * touch screen where there is no double-click, by the row's own Edit button.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, cleanup, fireEvent } from '@testing-library/react';
import { InstrumentList } from '../InstrumentList';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import type { InstrumentConfig } from '@typedefs/instrument';

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

const stubPointer = (coarse: boolean) => vi.stubGlobal('matchMedia', (query: string) => ({
  media: query, matches: query.includes('pointer: coarse') ? coarse : false, onchange: null,
  addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {},
  dispatchEvent: () => false,
}));
const list = [{ id: 1, name: 'kick', synthType: 'Synth' }, { id: 2, name: 'snare', synthType: 'Synth' }] as unknown as InstrumentConfig[];

describe.each(['ft2', 'default'] as const)('instrument list tap (%s)', (variant) => {
  it('a mouse click selects; a double-click opens the editor; a mouse has no Edit button on the row', () => {
    stubPointer(false);
    useInstrumentStore.setState({ instruments: list, currentInstrumentId: 1 });
    const edits: number[] = [];
    const { container } = render(<InstrumentList variant={variant} onEditInstrument={(id) => edits.push(id)} />);
    fireEvent.click(container.querySelector('[data-instrument-id="2"]')!);
    expect(useInstrumentStore.getState().currentInstrumentId).toBe(2);
    expect(edits).toEqual([]);
    fireEvent.doubleClick(container.querySelector('[data-instrument-id="2"]')!);
    expect(edits).toEqual([2]);
    expect(container.querySelector('[data-instrument-edit]')).toBeNull();
  });

  it('a finger tap selects and opens nothing; the row\'s Edit button opens the editor and does not go through the row', () => {
    stubPointer(true);
    useInstrumentStore.setState({ instruments: list, currentInstrumentId: 1 });
    const edits: number[] = [];
    const chosen: number[] = [];
    const { container } = render(<InstrumentList variant={variant} onEditInstrument={(id) => edits.push(id)} onInstrumentChange={(id) => chosen.push(id)} />);
    fireEvent.click(container.querySelector('[data-instrument-id="2"]')!);
    expect(useInstrumentStore.getState().currentInstrumentId).toBe(2);
    expect(edits).toEqual([]);
    const pencils = [...container.querySelectorAll('[data-instrument-edit]')];
    expect(pencils.map((b) => b.getAttribute('aria-label'))).toEqual(['Edit kick', 'Edit snare']);
    chosen.length = 0;
    fireEvent.click(pencils[0]);
    expect(edits).toEqual([1]);
    expect(useInstrumentStore.getState().currentInstrumentId, 'the edited row is the current instrument').toBe(1);
    expect(chosen, 'the Edit button is not a tap on the row').toEqual([]);
  });

  it('a list that opens no editor (the one inside the editor) has no Edit buttons', () => {
    stubPointer(true);
    useInstrumentStore.setState({ instruments: list, currentInstrumentId: 1 });
    const { container } = render(<InstrumentList variant={variant} />);
    expect(container.querySelector('[data-instrument-edit]')).toBeNull();
    fireEvent.click(container.querySelector('[data-instrument-id="2"]')!);
    expect(useInstrumentStore.getState().currentInstrumentId).toBe(2);
  });
});
