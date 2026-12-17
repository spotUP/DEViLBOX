/**
 * The instrument list header sorts the view only: clicking Name reorders the
 * displayed rows, while the store keeps its slot order and ids, and clicking a
 * sorted row still selects that instrument.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { render, cleanup, fireEvent } from '@testing-library/react';
import { InstrumentList } from '../InstrumentList';
import { useInstrumentStore } from '@stores/useInstrumentStore';
import type { InstrumentConfig } from '@typedefs/instrument';

afterEach(cleanup);

describe.each(['ft2', 'default'] as const)('instrument list sort (%s)', (variant) => {
  it('sorts the displayed rows by name and leaves the store order untouched', () => {
    const list = [
      { id: 1, name: 'snare', synthType: 'Synth' },
      { id: 2, name: 'bass', synthType: 'Synth' },
      { id: 3, name: 'kick', synthType: 'Synth' },
    ] as unknown as InstrumentConfig[];
    useInstrumentStore.setState({ instruments: list, currentInstrumentId: 1 });
    const { container, getByTitle } = render(<InstrumentList variant={variant} />);
    const shown = () => Array.from(container.querySelectorAll('[data-instrument-id]')).map((el) => el.getAttribute('data-instrument-id'));

    expect(shown()).toEqual(['1', '2', '3']);
    fireEvent.click(getByTitle('Sort by Name'));
    expect(shown()).toEqual(['2', '3', '1']);
    fireEvent.click(getByTitle('Sort by Name'));
    expect(shown()).toEqual(['1', '3', '2']);

    const store = useInstrumentStore.getState();
    expect(store.instruments.map((i) => [i.id, i.name])).toEqual([[1, 'snare'], [2, 'bass'], [3, 'kick']]);

    fireEvent.click(container.querySelector('[data-instrument-id="3"]')!);
    expect(useInstrumentStore.getState().currentInstrumentId).toBe(3);

    fireEvent.click(getByTitle('Sort by Number'));
    expect(shown()).toEqual(['1', '2', '3']);
  });
});
