// Ledger SEQ303-HW-VIEW (owner 2026-12-26: "we have a 303 sequence editor in the app as well it could get the hw via a
// switch maybe"). The grid sequencer has a second view, the drawn TB-303 key section. Both views are one pattern: a
// step typed on the drawn keys is the cell the grid shows, and a note set in the grid is printed on the drawn step key.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, cleanup, fireEvent, act } from '@testing-library/react';

vi.mock('@engine/ToneEngine', () => ({
  getToneEngine: () => new Proxy({ ensureInstrumentReady: () => Promise.resolve() }, { get: (t, k) => (k in t ? (t as Record<string | symbol, unknown>)[k] : () => undefined) }),
}));
vi.mock('../../../hooks/useMIDI', () => ({ useMIDI: () => ({ onMessage: () => () => {} }) }));

import { GridSequencer } from '../GridSequencer';
import { useTrackerStore } from '@stores/useTrackerStore';
import { resetStore } from '@stores/__tests__/_harness';
import { keyNoteValue } from '@/lib/tracker/noteValue';
import { cellHasTd3Flag, TD3_FLAG_ACCENT, TD3_FLAG_SLIDE, TD3_FLAG_TIE } from '@engine/td3Step';

const cell = (row: number) => useTrackerStore.getState().patterns[0].channels[0].rows[row];

beforeEach(() => resetStore(useTrackerStore));
afterEach(cleanup);

describe('the grid sequencer and its drawn TB-303 view are one pattern', () => {
  it('opens on the grid, and keeps the view the user chose', () => {
    const first = render(<GridSequencer channelIndex={0} />);
    expect(first.getByRole('grid')).toBeTruthy();
    fireEvent.click(first.getByRole('tab', { name: 'Hardware view' }));
    expect(first.queryByRole('grid')).toBeNull();
    expect(first.container.querySelector('[data-tb303-hardware] [data-acid-steps]')).toBeTruthy();
    first.unmount();
    expect(render(<GridSequencer channelIndex={0} />).queryByRole('grid')).toBeNull();
  });

  it('writes a step typed on the drawn keys to the cell the grid shows', () => {
    const view = render(<GridSequencer channelIndex={0} />);
    fireEvent.click(view.getByRole('tab', { name: 'Hardware view' }));

    fireEvent.click(view.getByLabelText('Step 3, rest'));
    fireEvent.click(view.getByLabelText('Note E'));
    expect(cell(2).note).toBe(keyNoteValue('E', 3));
    expect(cell(2).instrument).toBeGreaterThan(0);

    fireEvent.click(view.getByRole('button', { name: 'Accent' }));
    fireEvent.click(view.getByRole('button', { name: 'Slide' }));
    fireEvent.click(view.getByRole('button', { name: 'Octave Up' }));
    expect(cellHasTd3Flag(cell(2), TD3_FLAG_ACCENT)).toBe(true);
    expect(cellHasTd3Flag(cell(2), TD3_FLAG_SLIDE)).toBe(true);
    expect(cell(2).note).toBe(keyNoteValue('E', 4));
    expect(view.getByRole('button', { name: 'Octave Up' }).getAttribute('aria-pressed')).toBe('true');
    // Octave Up is the grid's shift of one octave and stops there.
    fireEvent.click(view.getByRole('button', { name: 'Octave Up' }));
    expect(cell(2).note).toBe(keyNoteValue('E', 4));

    // Tie is stored as the grid stores it: command 5 on the row before.
    fireEvent.click(view.getByRole('button', { name: 'Tie' }));
    expect(cellHasTd3Flag(cell(1), TD3_FLAG_TIE)).toBe(true);

    fireEvent.click(view.getByRole('tab', { name: 'Grid view' }));
    expect(view.getByLabelText('Step 3, Note E, Active').getAttribute('aria-pressed')).toBe('true');

    fireEvent.click(view.getByRole('tab', { name: 'Hardware view' }));
    fireEvent.click(view.getByLabelText(/^Step 3, /));
    fireEvent.click(view.getByRole('button', { name: 'Rest' }));
    expect(cell(2).note).toBe(0);
  });

  it('prints a note set in the grid on the drawn step key', async () => {
    const view = render(<GridSequencer channelIndex={0} />);
    // The grid's focus starts on B of step 1, one frame after mount; Enter sets that note.
    await act(() => new Promise((r) => requestAnimationFrame(() => r(undefined))));
    fireEvent.keyDown(view.getByRole('grid'), { key: 'Enter', code: 'Enter' });
    expect(cell(0).note).toBe(keyNoteValue('B', 3));

    fireEvent.click(view.getByRole('tab', { name: 'Hardware view' }));
    expect(view.getByLabelText('Step 1, B-3')).toBeTruthy();
    expect(view.getByLabelText('Note B').getAttribute('aria-pressed')).toBe('true');
  });
});
