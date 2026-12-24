/** GF-5: the kind of a library pattern is chosen when saving, filters the list and can be changed later. */
import 'fake-indexeddb/auto';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

vi.mock('@engine/ToneEngine', () => ({
  getToneEngine: () => ({ disposeInstrument: vi.fn(), invalidateInstrument: vi.fn(), ensureInstrumentReady: vi.fn() }),
}));

import { usePatternLibraryStore } from '@stores/usePatternLibraryStore';
import { PatternLibraryPanel } from '../PatternLibraryPanel';

const listed = () => within(screen.getByRole('listbox', { name: 'Library patterns' })).queryAllByRole('option').map((o) => o.textContent);

/** Opens the select whose trigger starts with the prefix and picks an option from its menu. */
function pick(prefix: string, option: string) {
  fireEvent.click(screen.getByRole('button', { name: new RegExp(`^${prefix}:`) }));
  const matches = screen.getAllByText(option);
  fireEvent.click(matches[matches.length - 1]); // the menu is a portal at the end of the page
}

describe('pattern library panel, kind', () => {
  afterEach(cleanup);

  it('saves with the chosen kind, filters by it and changes it', async () => {
    render(<PatternLibraryPanel />);
    await waitFor(() => expect(usePatternLibraryStore.getState().loaded).toBe(true));
    fireEvent.change(screen.getByLabelText('Name for the saved pattern'), { target: { value: 'Beat' } });
    pick('Kind of the saved pattern', 'Drums');
    expect(usePatternLibraryStore.getState().entries).toHaveLength(0); // choosing a kind does not save
    fireEvent.click(screen.getByRole('button', { name: 'Save current pattern' }));
    await waitFor(() => expect(listed()).toHaveLength(1));
    expect(usePatternLibraryStore.getState().entries[0].kind).toBe('drums');

    pick('Show', 'Bass');
    expect(listed()).toEqual([]);
    pick('Kind', 'Bass');
    await waitFor(() => expect(listed()).toHaveLength(1));
    expect(usePatternLibraryStore.getState().entries[0].kind).toBe('bass');
  });
});
