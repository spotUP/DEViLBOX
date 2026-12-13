/**
 * Space belongs to transport (useTrackerInput: play/stop or record toggle). The Grid's own key
 * handler used to also toggle the focused note on Space, so one press stopped playback AND edited
 * the song. Enter still toggles.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, fireEvent, act } from '@testing-library/react';

const setNote = vi.fn();

vi.mock('../../../hooks/useGridPattern', () => ({
  useGridPattern: () => ({
    gridPattern: { steps: Array.from({ length: 16 }, () => ({ noteIndex: null, octaveShift: 0, accent: false, slide: false })) },
    baseOctave: 3,
    setBaseOctave: vi.fn(),
    maxSteps: 16,
    setMaxSteps: vi.fn(),
    resizeAllPatterns: vi.fn(),
    setNote,
    toggleAccent: vi.fn(),
    toggleSlide: vi.fn(),
    toggleMute: vi.fn(),
    toggleHammer: vi.fn(),
    setOctaveShift: vi.fn(),
    setVelocity: vi.fn(),
    clearAll: vi.fn(),
  }),
}));
vi.mock('../../../hooks/useMIDI', () => ({ useMIDI: () => ({ onMessage: () => () => {} }) }));
vi.mock('@engine/ToneEngine', () => ({ getToneEngine: () => ({ triggerNoteAttack: vi.fn(), triggerNote: vi.fn() }) }));
vi.mock('../GridControls', () => ({ GridControls: () => null }));

import { GridSequencer } from '../GridSequencer';

describe('GridSequencer Space key', () => {
  beforeEach(() => setNote.mockClear());

  it('leaves the song alone on Space and still toggles on Enter', async () => {
    const { getByRole } = render(<GridSequencer channelIndex={0} />);
    // focusedCell is set in a requestAnimationFrame after mount
    await act(() => new Promise((r) => requestAnimationFrame(() => r(undefined))));
    const grid = getByRole('grid');

    fireEvent.keyDown(grid, { key: ' ', code: 'Space' });
    expect(setNote).not.toHaveBeenCalled();

    fireEvent.keyDown(grid, { key: 'Enter', code: 'Enter' });
    expect(setNote).toHaveBeenCalledTimes(1);
  });
});
