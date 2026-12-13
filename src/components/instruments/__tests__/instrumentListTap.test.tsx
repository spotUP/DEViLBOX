/**
 * A finger has no double-click (iOS turns double-tap into zoom): on a coarse
 * pointer one tap on an instrument row opens its editor through the same
 * onEditInstrument path as the mouse double-click. A single mouse click only selects.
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

describe.each(['ft2', 'default'] as const)('instrument list tap (%s)', (variant) => {
  it('opens the editor on a single tap with a finger, and not on a single mouse click', () => {
    const list = [{ id: 1, name: 'kick', synthType: 'Synth' }, { id: 2, name: 'snare', synthType: 'Synth' }] as unknown as InstrumentConfig[];

    stubPointer(false);
    useInstrumentStore.setState({ instruments: list, currentInstrumentId: 1 });
    const mouseEdits: number[] = [];
    const mouse = render(<InstrumentList variant={variant} onEditInstrument={(id) => mouseEdits.push(id)} />);
    fireEvent.click(mouse.container.querySelector('[data-instrument-id="2"]')!);
    expect(mouseEdits).toEqual([]);
    fireEvent.doubleClick(mouse.container.querySelector('[data-instrument-id="2"]')!);
    expect(mouseEdits).toEqual([2]);
    cleanup();

    stubPointer(true);
    useInstrumentStore.setState({ instruments: list, currentInstrumentId: 1 });
    const tapEdits: number[] = [];
    const tap = render(<InstrumentList variant={variant} onEditInstrument={(id) => tapEdits.push(id)} />);
    fireEvent.click(tap.container.querySelector('[data-instrument-id="2"]')!);
    expect(tapEdits).toEqual([2]);
  });
});
